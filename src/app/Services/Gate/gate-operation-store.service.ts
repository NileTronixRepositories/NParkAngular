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
  exhaustMap,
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
  validExitOperation,
  newerOperation,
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
  private readonly operationUpdatesSubject = new BehaviorSubject<GateOperationResponse | null>(
    null,
  );
  private readonly subscriptions = new Subscription();
  private readonly pollingSubs = new Map<string, Subscription>();

  readonly operations$: Observable<GateOperationResponse[]> = this.operationsSubject.asObservable();

  readonly operationUpdates$: Observable<GateOperationResponse> = this.operationUpdatesSubject
    .asObservable()
    .pipe(filter((op): op is GateOperationResponse => op !== null));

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

  upsertOperation(
    op: GateOperationResponse,
    isAuthoritativeRest: boolean = true,
  ): GateOperationResponse {
    if (
      !op?.operationId ||
      !this.matchesCurrentGateScope(op.gateId) ||
      (op.operationType === 'Exit' && !validExitOperation(op))
    )
      return op;

    const existing = this.operationsById.get(op.operationId);
    if (!shouldAcceptIncomingOperationState(existing, op, isAuthoritativeRest)) {
      return existing!;
    }

    if (this.operationsById.size >= 256 && !existing) {
      const oldest = Array.from(this.operationsById.values()).find((item) =>
        isTerminalGateOperationStatus(item.status),
      );
      if (oldest) this.operationsById.delete(oldest.operationId);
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
      if (
        op.operationType === 'Exit' &&
        op.ticketId &&
        String(op.ticketId).toLowerCase() === target
      ) {
        if (!latest || newerOperation(op, latest)) {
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
    if (this.pollingSubs.has(operationId)) return;
    const token = this.currentToken();
    if (token === null && typeof this.auth.activeToken === 'function') return;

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
        exhaustMap(() =>
          this.api.getOperation(operationId).pipe(
            map((res) =>
              res.body?.operationId === operationId && this.currentToken() === token
                ? res.body
                : null,
            ),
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
    const token = this.currentToken();
    if (token === null && typeof this.auth.activeToken === 'function') return of(null);
    return this.api.getOperation(operationId).pipe(
      map(({ body }) => {
        if (
          this.currentToken() !== token ||
          !body ||
          body.operationId !== operationId ||
          !this.matchesCurrentGateScope(body.gateId)
        )
          return null;
        this.upsertOperation(body);
        return this.getById(operationId) ?? null;
      }),
      catchError(() => of(null)),
    );
  }

  recoverForGate(
    gateId: string,
    controllerId?: string | number | null,
    ticketId?: string | null,
  ): Observable<GateOperationResponse[]> {
    const token = this.currentToken();
    if (token === null && typeof this.auth.activeToken === 'function') return of([]);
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
          if (token !== this.currentToken() || !this.matchesCurrentGateScope(gateId)) return [];
          for (const op of ops) {
            if (
              !this.matchesCurrentGateScope(op.gateId) ||
              (op.operationType === 'Exit' && !validExitOperation(op))
            )
              continue;
            const updated = this.upsertOperation(op, true);
            merged.push(updated);
            if (isInFlightGateOperationStatus(updated.status)) {
              this.startPolling(updated.operationId);
            }
          }

          // Also refresh any persisted operation IDs not returned in the filtered list
          for (const ref of persisted) {
            if (
              !this.operationsById.has(ref.operationId) &&
              isUnresolvedGateOperationStatus(ref.status)
            ) {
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
      sessionId: request.sessionId,
      occupancyId: request.occupancyId,
      requestId: String(request.requestId ?? '').trim(),
      ticketId: String(request.ticketId ?? '').trim(),
      gateId: String(request.gateId ?? '').trim(),
      userId: String(request.userId ?? '').trim(),
      createdAtUtc: String(request.createdAtUtc ?? '').trim() || new Date().toISOString(),
    };
    const grant = this.auth.exitSession();
    if (
      !grant?.occupancyId ||
      normalized.sessionId !== grant.sessionId ||
      normalized.occupancyId !== grant.occupancyId ||
      !this.sameScopeKey(normalized.gateId, grant.gateId) ||
      !this.sameScopeKey(normalized.userId, grant.userId) ||
      !normalized.requestId ||
      !normalized.ticketId
    ) {
      throw new Error('Invalid exit request scope');
    }

    const original = this.getPendingExitRequest(
      normalized.userId,
      normalized.gateId,
      normalized.ticketId,
    );
    if (original && original.requestId !== normalized.requestId)
      throw new Error('Unresolved exit request');
    const existing = this.readPendingExitRequests().filter(
      (item) =>
        !(
          this.sameScopeKey(item.userId, normalized.userId) &&
          this.sameScopeKey(item.gateId, normalized.gateId) &&
          this.sameScopeKey(item.ticketId, normalized.ticketId)
        ),
    );
    existing.unshift(normalized);
    this.writePendingExitRequests(existing);
    if (
      this.getPendingExitRequest(request.userId, request.gateId, request.ticketId)?.requestId !==
      request.requestId
    )
      throw new Error('Request persistence failed');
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
      (item) => this.sameScopeKey(item.userId, userId) && this.sameScopeKey(item.gateId, gateId),
    );
  }

  clearPendingExitRequest(
    userId: string,
    gateId: string,
    ticketId: string,
    requestId: string,
  ): void {
    const targetTicket = String(ticketId ?? '').trim();
    if (!targetTicket) return;
    if (!requestId?.trim()) return;

    const remaining = this.readPendingExitRequests().filter((item) => {
      const sameScope =
        this.sameScopeKey(item.userId, userId) &&
        this.sameScopeKey(item.gateId, gateId) &&
        this.sameScopeKey(item.ticketId, targetTicket);
      return !sameScope || !this.sameScopeKey(item.requestId, requestId);
    });

    this.writePendingExitRequests(remaining);
  }

  private currentToken(): string | null | undefined {
    return typeof this.auth.activeToken === 'function' ? this.auth.activeToken() : this.auth.token;
  }

  private matchesCurrentGateScope(eventGateId: string | number | null | undefined): boolean {
    if (!this.auth.hasGateScope()) return false;
    const target = String(eventGateId ?? '').trim();
    if (!target) return false;
    return this.sameScopeKey(target, String(this.auth.getGateId() ?? ''));
  }

  private sameScopeKey(a: string | null | undefined, b: string | null | undefined): boolean {
    return (
      String(a ?? '')
        .trim()
        .toLowerCase() ===
      String(b ?? '')
        .trim()
        .toLowerCase()
    );
  }

  private get pendingKey(): string {
    const session = this.auth.exitSession();
    return session
      ? [PENDING_EXIT_REQUEST_STORAGE_KEY, session.sessionId, session.occupancyId].join(':')
      : PENDING_EXIT_REQUEST_STORAGE_KEY;
  }

  private readPendingExitRequests(): PendingExitRequest[] {
    if (typeof sessionStorage === 'undefined') return [];
    try {
      const grant = this.auth.exitSession();
      if (!grant?.occupancyId) return [];
      const raw = sessionStorage.getItem(this.pendingKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object'
          ? [parsed]
          : [];
      return list
        .filter(
          (item): item is PendingExitRequest =>
            !!item &&
            typeof item === 'object' &&
            item.sessionId === grant.sessionId &&
            item.occupancyId === grant.occupancyId &&
            typeof item.requestId === 'string' &&
            item.requestId.trim().length > 0 &&
            typeof item.ticketId === 'string' &&
            item.ticketId.trim().length > 0,
        )
        .map((item) => ({
          sessionId: item.sessionId,
          occupancyId: item.occupancyId,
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
        sessionStorage.removeItem(this.pendingKey);
      } else {
        sessionStorage.setItem(this.pendingKey, JSON.stringify(items));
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
