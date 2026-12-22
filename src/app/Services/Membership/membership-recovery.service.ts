import { Injectable, inject, signal } from '@angular/core';
import {
  PendingFinancialOperationKind,
  PendingFinancialOperationRecord,
} from '../../Domain/Membership/membership-finance.models';
import { AuthService } from '../Auth/auth-service';

const RECOVERY_STORAGE_KEY = 'npark_pending_membership_ops_v1';

/**
 * Classifies whether an HTTP error represents an uncertain financial outcome
 * where the backend may have committed or processed the operation (or where
 * auth/scope/transport prevented learning the authoritative result).
 *
 * Only definitive 4xx business rejections (e.g. 400/404/409 domain conflicts/422)
 * prove that the original request was not accepted.
 */
export function isUncertainFinancialOutcome(err: any, codes: string[]): boolean {
  const status = Number(err?.status ?? 0);

  // Explicit uncertain/retryable backend error codes always require recovery
  if (
    codes.includes('Membership.WriteFailed') ||
    codes.includes('Membership.ConcurrencyConflict') ||
    codes.includes('Membership.RequestIdConflict')
  ) {
    return true;
  }

  // Network disconnect, timeout, lost response, rate limit, or any 5xx server/gateway failure
  if (status === 0 || status === 408 || status === 429 || status >= 500 || err?.name === 'TimeoutError') {
    return true;
  }

  // Auth/scope expiration during a recovery attempt does not prove the original op was rejected
  if (status === 401 || status === 403) {
    return true;
  }

  return false;
}

/**
 * Persists non-sensitive metadata for unresolved financial operations (create, renew, settlement)
 * scoped strictly by unique authenticated actor identity and gate scope.
 * Never persists PII (national IDs, phone numbers, member photos, or uploaded files)
 * and never falls back to role as an actor identity.
 */
@Injectable({
  providedIn: 'root',
})
export class MembershipRecoveryService {
  private readonly auth = inject(AuthService);

  /** Monotonic signal bumped on every storage mutation so UI computeds react immediately. */
  private readonly _version = signal(0);
  readonly version = this._version.asReadonly();

  getCurrentActorScope(): { actorKey: string; gateId: string | null } | null {
    if (!this.auth.isLoggedIn()) return null;
    // Never use role as fallback financial identity when a unique actor identity is absent
    const actor = this.auth.userId || this.auth.userName;
    if (!actor || !String(actor).trim()) return null;

    const rawGate = this.auth.getGateId();
    const gateId =
      rawGate !== null && rawGate !== undefined && String(rawGate).trim() !== ''
        ? String(rawGate).trim()
        : null;

    return {
      actorKey: String(actor).trim().toLowerCase(),
      gateId,
    };
  }

  savePending(
    record: Omit<PendingFinancialOperationRecord, 'actorKey' | 'gateId' | 'createdAtIso'>,
  ): PendingFinancialOperationRecord | null {
    const scope = this.getCurrentActorScope();
    if (!scope) return null;

    const fullRecord: PendingFinancialOperationRecord = {
      ...record,
      actorKey: scope.actorKey,
      gateId: scope.gateId,
      createdAtIso: new Date().toISOString(),
    };

    const existing = this.readAll().filter(
      (item) => !(item.kind === fullRecord.kind && item.requestId === fullRecord.requestId),
    );
    existing.push(fullRecord);
    this.writeAll(existing);
    return fullRecord;
  }

  getPendingForCurrentActor(
    kind?: PendingFinancialOperationKind,
    targetId?: string,
  ): PendingFinancialOperationRecord[] {
    this._version();
    const scope = this.getCurrentActorScope();
    if (!scope) return [];

    return this.readAll().filter((item) => {
      if (item.actorKey !== scope.actorKey) return false;
      if ((item.gateId ?? null) !== (scope.gateId ?? null)) return false;
      if (kind && item.kind !== kind) return false;
      if (targetId && item.targetId !== targetId) return false;
      return true;
    });
  }

  hasPendingForCurrentActor(
    kind?: PendingFinancialOperationKind,
    targetId?: string,
  ): boolean {
    return this.getPendingForCurrentActor(kind, targetId).length > 0;
  }

  clearPending(requestId: string): void {
    const filtered = this.readAll().filter((item) => item.requestId !== requestId);
    this.writeAll(filtered);
  }

  clearPendingByKind(kind: PendingFinancialOperationKind, targetId?: string): void {
    const scope = this.getCurrentActorScope();
    if (!scope) return;

    const filtered = this.readAll().filter((item) => {
      const sameActor =
        item.actorKey === scope.actorKey && (item.gateId ?? null) === (scope.gateId ?? null);
      if (!sameActor) return true;
      if (item.kind !== kind) return true;
      if (targetId && item.targetId !== targetId) return true;
      return false;
    });
    this.writeAll(filtered);
  }

  clearAllForActor(actorKey?: string | null): void {
    if (!actorKey) {
      this.writeAll([]);
      return;
    }
    const normalized = actorKey.trim().toLowerCase();
    const filtered = this.readAll().filter((item) => item.actorKey !== normalized);
    this.writeAll(filtered);
  }

  private readAll(): PendingFinancialOperationRecord[] {
    try {
      const raw = sessionStorage.getItem(RECOVERY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeAll(records: PendingFinancialOperationRecord[]): void {
    try {
      if (!records.length) {
        sessionStorage.removeItem(RECOVERY_STORAGE_KEY);
      } else {
        sessionStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(records));
      }
    } catch {
      // Storage unavailable (private mode/quota); in-memory state still governs active session
    } finally {
      this._version.update((v) => v + 1);
    }
  }
}
