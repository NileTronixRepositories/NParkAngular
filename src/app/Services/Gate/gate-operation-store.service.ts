import { Injectable, OnDestroy, inject } from '@angular/core';
import {
  BehaviorSubject,
  Observable,
  Subscription,
  catchError,
  filter,
  interval,
  map,
  of,
  switchMap,
  takeWhile,
  tap,
} from 'rxjs';
import {
  GateOperationResponse,
  PendingExitRequest,
  PersistedGateOperationRef,
  isInFlightGateOperationStatus,
  isTerminalGateOperationStatus,
  isUnresolvedGateOperationStatus,
  shouldAcceptIncomingOperationState,
} from '../../Domain/Gate/gate-operation.models';
import { AuthService } from '../Auth/auth-service';
import { DashboardHubService } from '../OverView/dashboard-hub.service';
import { GateOperationService } from './gate-operation.service';

const STORAGE_KEY = 'npark_active_gate_operations_v2';
const PENDING_EXIT_REQUEST_STORAGE_KEY = 'npark_pending_exit_request_v1';

@Injectable({ providedIn: 'root' })
export class GateOperationStoreService implements OnDestroy {
  private readonly auth = inject(AuthService);

  private get storageKey(): string {
    const gateId = String(this.auth.getGateId() ?? '')
      .trim()
      .toLowerCase();
    const userId = String(this.auth.userId ?? '')
      .trim()
      .toLowerCase();
    if (!gateId && !userId) return STORAGE_KEY;
    return `${STORAGE_KEY}:${gateId}:${userId}`;
  }

  private readonly api = inject(GateOperationService);
  private readonly hub = inject(DashboardHubService);

  private readonly operationsById = new Map<string, GateOperationResponse>();
  private readonly operationsSubject = new BehaviorSubject<GateOperationResponse[]>([]);
  private readonly operationUpdatesSubject = new BehaviorSubject<GateOperationResponse | null>(null);
  private readonly subscriptions = new Subscription();
  private readonly pollingSubs = new Map<string, Subscription>();

  readonly operations$: Observable<GateOperationResponse[]> =
    this.operationsSubject.asObservable();

  readonly operationUpdates$: Observable<GateOperationResponse> =
    this.operationUpdatesSubject.asObservable().pipe(
      filter((op): op is GateOperationResponse => op !== null),
    );

  constructor() {
    this.subscriptions.add(
      this.hub.gateOperationStatusChanged$.subscribe((op) => {
        if (!this.matchesCurrentGateScope(op.gateId)) return;
        this.upsertOperation(op, false);
      }),
    );

    this.subscriptions.add(
      this.hub.reconnected$.subscribe(() => {
        this.refreshAllUnresolved();
      }),
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.stopAllPolling();
  }

  upsertOperation(op: GateOperationResponse, isAuthoritativeRest: boolean = true): GateOperationResponse {
    if (!op?.operationId) return op;

    const existing = this.operationsById.get(op.operationId);
    if (!shouldAcceptIncomingOperationState(existing, op, isAuthoritativeRest)) {
      return existing!;
    }

    this.operationsById.set(op.operationId, op);
    this.syncPersistedRef(op);
    this.emitSnapshot(op);

    if (isTerminalGateOperationStatus(op.status)) {
      this.stopPolling(op.operationId);
    }

    return op;
  }

  getById(operationId: string): GateOperationResponse | undefined {
    return this.operationsById.get(operationId);
  }

  getLatestForTicket(ticketId: string): GateOperationResponse | undefined {
    const target = String(ticketId).toLowerCase();
    let latest: GateOperationResponse | undefined;
    for (const op of this.operationsById.values()) {
      if (op.ticketId && String(op.ticketId).toLowerCase() === target) {
        if (!latest || op.createdAtUtc > latest.createdAtUtc) {
          latest = op;
        }
      }
    }
    return latest;
  }

  /**
   * Starts REST fallback polling for an in-flight operation.
   * Never converts a local poll cap into a confirmed failure — preserves last known backend status.
   */
  startPolling(operationId: string, intervalMs: number = 2000, maxAttempts: number = 20): void {
    if (!operationId) return;
    const existing = this.operationsById.get(operationId);
    if (existing && isTerminalGateOperationStatus(existing.status)) {
      this.stopPolling(operationId);
      return;
    }
    this.stopPolling(operationId);

    let attempts = 0;
    const sub = interval(intervalMs)
      .pipe(
        takeWhile(() => {
          const current = this.operationsById.get(operationId);
          if (current && !isInFlightGateOperationStatus(current.status)) {
            return false;
          }
          attempts++;
          return attempts <= maxAttempts;
        }),
        switchMap(() =>
          this.api.getOperation(operationId).pipe(
            map((res) => res.body),
            catchError(() => of(null)),
          ),
        ),
        filter((op): op is GateOperationResponse => op !== null),
        tap((op) => this.upsertOperation(op, true)),
      )
      .subscribe({
        complete: () => {
          this.pollingSubs.delete(operationId);
        },
      });

    this.pollingSubs.set(operationId, sub);
  }

  stopPolling(operationId: string): void {
    const sub = this.pollingSubs.get(operationId);
    if (sub) {
      sub.unsubscribe();
      this.pollingSubs.delete(operationId);
    }
  }

  resetSession(): void {
    this.stopAllPolling();
    this.operationsById.clear();
    this.operationsSubject.next([]);
    this.operationUpdatesSubject.next(null);
  }

  stopAllPolling(): void {
    for (const sub of this.pollingSubs.values()) {
      sub.unsubscribe();
    }
    this.pollingSubs.clear();
  }

  refreshOperation(operationId: string): Observable<GateOperationResponse | null> {
    return this.api.getOperation(operationId).pipe(
      map((res) => (res.body ? this.upsertOperation(res.body, true) : null)),
      catchError(() => of(this.operationsById.get(operationId) ?? null)),
    );
  }

  recoverForGate(
    gateId: string,
    controllerId?: string | number | null,
    ticketId?: string | null,
  ): Observable<GateOperationResponse[]> {
    const persisted = this.readPersistedRefs().filter(
      (ref) => !gateId || String(ref.gateId).toLowerCase() === String(gateId).toLowerCase(),
    );

    return this.api
      .listOperations({
        ticketId: ticketId ?? undefined,
        controllerId: controllerId ?? undefined,
      })
      .pipe(
        map((ops) => {
          const merged: GateOperationResponse[] = [];
          for (const op of ops) {
            const updated = this.upsertOperation(op, true);
            merged.push(updated);
            if (isInFlightGateOperationStatus(updated.status)) {
              this.startPolling(updated.operationId);
            }
          }

          // Also refresh any persisted operation IDs not returned in the filtered list
          for (const ref of persisted) {
            if (!this.operationsById.has(ref.operationId) && isUnresolvedGateOperationStatus(ref.status)) {
              this.refreshOperation(ref.operationId).subscribe();
            }
          }

          return merged;
        }),
        catchError(() => of([])),
      );
  }

  refreshAllUnresolved(): void {
    const unresolvedIds = new Set<string>();

    for (const op of this.operationsById.values()) {
      if (isUnresolvedGateOperationStatus(op.status)) {
        unresolvedIds.add(op.operationId);
      }
    }

    for (const ref of this.readPersistedRefs()) {
      if (isUnresolvedGateOperationStatus(ref.status) && this.matchesCurrentGateScope(ref.gateId)) {
        unresolvedIds.add(ref.operationId);
      }
    }

    for (const opId of unresolvedIds) {
      this.refreshOperation(opId).subscribe();
    }
  }

  getPersistedRefsForGate(gateId: string): PersistedGateOperationRef[] {
    return this.readPersistedRefs().filter(
      (r) => String(r.gateId).toLowerCase() === String(gateId).toLowerCase(),
    );
  }

  clearPersistedOperation(operationId: string): void {
    const refs = this.readPersistedRefs().filter((r) => r.operationId !== operationId);
    this.writePersistedRefs(refs);
  }

  savePendingExitRequest(request: PendingExitRequest): PendingExitRequest {
    const normalized: PendingExitRequest = {
      requestId: String(request.requestId ?? '').trim(),
      ticketId: String(request.ticketId ?? '').trim(),
      gateId: String(request.gateId ?? '').trim(),
      userId: String(request.userId ?? '').trim(),
      createdAtUtc: String(request.createdAtUtc ?? '').trim() || new Date().toISOString(),
    };
    if (!normalized.requestId || !normalized.ticketId) {
      return normalized;
    }

    const existing = this.readPendingExitRequests().filter(
      (item) =>
        !(
          this.sameScopeKey(item.userId, normalized.userId) &&
          this.sameScopeKey(item.gateId, normalized.gateId) &&
          this.sameScopeKey(item.ticketId, normalized.ticketId)
        ),
    );
    existing.unshift(normalized);
    this.writePendingExitRequests(existing.slice(0, 20));
    return normalized;
  }

  getPendingExitRequest(
    userId: string,
    gateId: string,
    ticketId: string,
  ): PendingExitRequest | null {
    const targetTicket = String(ticketId ?? '').trim();
    if (!targetTicket) return null;

    return (
      this.readPendingExitRequests().find(
        (item) =>
          this.sameScopeKey(item.userId, userId) &&
          this.sameScopeKey(item.gateId, gateId) &&
          this.sameScopeKey(item.ticketId, targetTicket),
      ) ?? null
    );
  }

  getPendingExitRequestsForContext(userId: string, gateId: string): PendingExitRequest[] {
    return this.readPendingExitRequests().filter(
      (item) =>
        this.sameScopeKey(item.userId, userId) &&
        this.sameScopeKey(item.gateId, gateId),
    );
  }

  clearPendingExitRequest(
    userId: string,
    gateId: string,
    ticketId: string,
    requestId?: string,
  ): void {
    const targetTicket = String(ticketId ?? '').trim();
    if (!targetTicket) return;
    const targetRequestId = requestId ? String(requestId).trim() : null;

    const remaining = this.readPendingExitRequests().filter((item) => {
      const sameScope =
        this.sameScopeKey(item.userId, userId) &&
        this.sameScopeKey(item.gateId, gateId) &&
        this.sameScopeKey(item.ticketId, targetTicket);
      if (!sameScope) return true;
      if (targetRequestId) {
        return !this.sameScopeKey(item.requestId, targetRequestId);
      }
      return false;
    });

    this.writePendingExitRequests(remaining);
  }

  private matchesCurrentGateScope(eventGateId: string | number | null | undefined): boolean {
    if (!this.auth.hasGateScope()) return true;
    const target = String(eventGateId ?? '').trim();
    if (!target) return true;
    return this.sameScopeKey(target, String(this.auth.getGateId() ?? ''));
  }

  private sameScopeKey(a: string | null | undefined, b: string | null | undefined): boolean {
    return String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
  }

  private readPendingExitRequests(): PendingExitRequest[] {
    if (typeof sessionStorage === 'undefined') return [];
    try {
      const raw = sessionStorage.getItem(PENDING_EXIT_REQUEST_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : [];
      return list
        .filter(
          (item): item is PendingExitRequest =>
            !!item &&
            typeof item === 'object' &&
            typeof item.requestId === 'string' &&
            item.requestId.trim().length > 0 &&
            typeof item.ticketId === 'string' &&
            item.ticketId.trim().length > 0,
        )
        .map((item) => ({
          requestId: item.requestId.trim(),
          ticketId: item.ticketId.trim(),
          gateId: String(item.gateId ?? '').trim(),
          userId: String(item.userId ?? '').trim(),
          createdAtUtc: String(item.createdAtUtc ?? '').trim() || new Date().toISOString(),
        }));
    } catch {
      return [];
    }
  }

  private writePendingExitRequests(items: PendingExitRequest[]): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      if (items.length === 0) {
        sessionStorage.removeItem(PENDING_EXIT_REQUEST_STORAGE_KEY);
      } else {
        sessionStorage.setItem(PENDING_EXIT_REQUEST_STORAGE_KEY, JSON.stringify(items));
      }
    } catch {
      // Ignore storage quota/availability errors
    }
  }

  private emitSnapshot(updated: GateOperationResponse): void {
    this.operationsSubject.next(Array.from(this.operationsById.values()));
    this.operationUpdatesSubject.next(updated);
  }

  private syncPersistedRef(op: GateOperationResponse): void {
    const refs = this.readPersistedRefs().filter((r) => r.operationId !== op.operationId);

    if (isUnresolvedGateOperationStatus(op.status)) {
      refs.unshift({
        gateId: op.gateId,
        controllerId: op.controllerId,
        entryRequestId: op.entryRequestId ?? null,
        ticketId: op.ticketId,
        operationId: op.operationId,
        operationType: op.operationType,
        status: op.status,
        completionMode: op.completionMode,
        updatedAtUtc: new Date().toISOString(),
      });
    }

    this.writePersistedRefs(refs.slice(0, 20));
  }

  private readPersistedRefs(): PersistedGateOperationRef[] {
    if (typeof sessionStorage === 'undefined') return [];
    try {
      const raw = sessionStorage.getItem(this.storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writePersistedRefs(refs: PersistedGateOperationRef[]): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      if (refs.length === 0) {
        sessionStorage.removeItem(this.storageKey);
      } else {
        sessionStorage.setItem(this.storageKey, JSON.stringify(refs));
      }
    } catch {
      // Ignore storage quota errors
    }
  }
}
