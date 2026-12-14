import { Injectable, inject } from '@angular/core';
import {
  PendingFinancialOperationKind,
  PendingFinancialOperationRecord,
} from '../../Domain/Membership/membership-finance.models';
import { AuthService } from '../Auth/auth-service';

const RECOVERY_STORAGE_KEY = 'npark_pending_membership_ops_v1';

/**
 * Persists non-sensitive metadata for unresolved financial operations (create, renew, settlement)
 * scoped strictly by authenticated actor and gate scope.
 * Never persists PII (national IDs, phone numbers, member photos, or uploaded files).
 */
@Injectable({
  providedIn: 'root',
})
export class MembershipRecoveryService {
  private readonly auth = inject(AuthService);

  getCurrentActorScope(): { actorKey: string; gateId: string | null } | null {
    if (!this.auth.isLoggedIn()) return null;
    const actor = this.auth.userId || this.auth.userName || this.auth.role;
    if (!actor) return null;
    const rawGate = this.auth.getGateId();
    const gateId = rawGate !== null && rawGate !== undefined && String(rawGate).trim() !== ''
      ? String(rawGate)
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
    }
  }
}
