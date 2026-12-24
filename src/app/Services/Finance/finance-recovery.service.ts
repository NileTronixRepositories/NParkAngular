import { Injectable, signal } from '@angular/core';
import {
  BasePaymentReceipt,
  BasePaymentRecoveryRecord,
  MAX_SANCTION_IDEMPOTENCY_KEY_LENGTH, validBusinessDate, isPositiveMoney,
  PendingGateSettlementRecovery,
  PendingSanctionRecoveryRecord,
  PendingSettlementRecoveryRecord,
} from '../../Domain/finance/finance.models';

const BASE_PAYMENT_RECOVERY_KEY = 'npark_fin_v2_base_payment_recovery_v1';
const BASE_PAYMENT_RECEIPTS_KEY = 'npark_fin_v2_base_payment_receipts_v1';
const SANCTION_RECOVERY_KEY = 'npark_fin_v2_sanction_recovery_v1';
const SETTLEMENT_RECOVERY_KEY = 'npark_fin_v2_settlement_recovery_v1';
const GATE_SETTLEMENT_RECOVERY_KEY = 'npark_fin_v2_gate_settlement_recovery_v1';

export interface FinanceActorScope {
  actorId: string;
  gateId: string;
}

/**
 * Durable, minimal recovery storage for Finance V2 operations:
 * - Base payment attempts and confirmed receipts (one logical receipt per ticketId)
 * - Sanction payment attempts (isolated by cashier, gate, and ticket)
 * - Parking settlement confirmations (isolated by supervisor and gate)
 *
 * Security invariants:
 * - NEVER stores passwords, JWTs, supervisor credentials, or PII.
 * - Strictly isolates recovery records by normalized actor identity and gate ID.
 * - Preserves unresolved records across browser reload and authentication context changes.
 * - Returns explicit persistence failure booleans so callers can prevent dispatch when
 *   required recovery metadata cannot be safely retained.
 */
@Injectable({
  providedIn: 'root',
})
export class FinanceRecoveryService {
  private readonly _version = signal(0);
  readonly version = this._version.asReadonly();

  private normalizeScopeValue(value: string | number | null | undefined): string {
    return String(value ?? '').trim().toLowerCase();
  }

  private normalizeScope(scope: FinanceActorScope | null | undefined): FinanceActorScope | null {
    if (!scope) return null;
    const actorId = this.normalizeScopeValue(scope.actorId);
    const gateId = this.normalizeScopeValue(scope.gateId);
    if (!actorId || !gateId) return null;
    return { actorId, gateId };
  }

  // ==================== BASE PAYMENT RECOVERY (WP D) ====================

  saveBasePaymentAttempt(
    record: Omit<BasePaymentRecoveryRecord, 'createdAtUtc'> & { createdAtUtc?: string },
  ): boolean {
    const scope = this.normalizeScope({ actorId: record.cashierId, gateId: record.gateId });
    const ticketId = String(record.ticketId ?? '').trim();
    if (!scope || !ticketId) return false;

    const full: BasePaymentRecoveryRecord = {
      ticketId,
      expectedBasePrice: Number(record.expectedBasePrice.toFixed(2)),
      cashierId: scope.actorId,
      gateId: scope.gateId,
      status: record.status,
      createdAtUtc: record.createdAtUtc ?? new Date().toISOString(),
      lastErrorCode: record.lastErrorCode ?? null,
      lastErrorMessage: record.lastErrorMessage ?? null,
      receipt: record.receipt ?? null,
    };

    const existing = this.readList<BasePaymentRecoveryRecord>(BASE_PAYMENT_RECOVERY_KEY).filter(
      (item) =>
        !(
          this.normalizeScopeValue(item.ticketId) === this.normalizeScopeValue(ticketId) &&
          this.normalizeScopeValue(item.cashierId) === scope.actorId &&
          this.normalizeScopeValue(item.gateId) === scope.gateId
        ),
    );
    existing.push(full);
    return this.writeList(BASE_PAYMENT_RECOVERY_KEY, existing);
  }

  getBasePaymentAttemptsForScope(scopeInput: FinanceActorScope): BasePaymentRecoveryRecord[] {
    this._version();
    const scope = this.normalizeScope(scopeInput);
    if (!scope) return [];

    return this.readList<BasePaymentRecoveryRecord>(BASE_PAYMENT_RECOVERY_KEY).filter(
      (item) =>
        this.normalizeScopeValue(item.cashierId) === scope.actorId &&
        this.normalizeScopeValue(item.gateId) === scope.gateId,
    );
  }

  getBasePaymentAttempt(
    scopeInput: FinanceActorScope,
    ticketId: string,
  ): BasePaymentRecoveryRecord | null {
    const normTicket = this.normalizeScopeValue(ticketId);
    if (!normTicket) return null;
    return (
      this.getBasePaymentAttemptsForScope(scopeInput).find(
        (item) => this.normalizeScopeValue(item.ticketId) === normTicket,
      ) ?? null
    );
  }

  clearBasePaymentAttempt(scopeInput: FinanceActorScope, ticketId: string): void {
    const scope = this.normalizeScope(scopeInput);
    const normTicket = this.normalizeScopeValue(ticketId);
    if (!scope || !normTicket) return;

    const filtered = this.readList<BasePaymentRecoveryRecord>(BASE_PAYMENT_RECOVERY_KEY).filter(
      (item) =>
        !(
          this.normalizeScopeValue(item.ticketId) === normTicket &&
          this.normalizeScopeValue(item.cashierId) === scope.actorId &&
          this.normalizeScopeValue(item.gateId) === scope.gateId
        ),
    );
    this.writeList(BASE_PAYMENT_RECOVERY_KEY, filtered);
  }

  /**
   * Stores exactly ONE logical verified base payment receipt per ticketId within the actor/gate scope.
   * Subsequent reads (e.g. when source transitions from 'Ticket' to 'Archive') update the single record.
   */
  saveVerifiedBasePaymentReceipt(receipt: BasePaymentReceipt): boolean {
    const scope = this.normalizeScope({ actorId: receipt.cashierId, gateId: receipt.gateId });
    const ticketId = String(receipt.ticketId ?? '').trim();
    if (!scope || !ticketId) return false;

    const existing = this.readList<BasePaymentReceipt>(BASE_PAYMENT_RECEIPTS_KEY).filter(
      (item) => this.normalizeScopeValue(item.ticketId) !== this.normalizeScopeValue(ticketId),
    );
    existing.push({
      ...receipt,
      ticketId,
      amount: Number(receipt.amount.toFixed(2)),
    });
    return this.writeList(BASE_PAYMENT_RECEIPTS_KEY, existing);
  }

  getVerifiedBasePaymentReceipt(
    scopeInput: FinanceActorScope,
    ticketId: string,
  ): BasePaymentReceipt | null {
    this._version();
    const scope = this.normalizeScope(scopeInput);
    const normTicket = this.normalizeScopeValue(ticketId);
    if (!scope || !normTicket) return null;

    return (
      this.readList<BasePaymentReceipt>(BASE_PAYMENT_RECEIPTS_KEY).find(
        (item) =>
          this.normalizeScopeValue(item.ticketId) === normTicket &&
          this.normalizeScopeValue(item.cashierId) === scope.actorId &&
          this.normalizeScopeValue(item.gateId) === scope.gateId,
      ) ?? null
    );
  }

  // ==================== SANCTION PAYMENT RECOVERY (WP E) ====================

  savePendingSanction(
    record: Omit<PendingSanctionRecoveryRecord, 'createdAtUtc'> & { createdAtUtc?: string },
  ): boolean {
    const scope = this.normalizeScope({ actorId: record.cashierId, gateId: record.gateId });
    const ticketId = String(record.ticketId ?? '').trim();
    const idempotencyKey = String(record.idempotencyKey ?? '').trim();

    if (
      !scope ||
      !ticketId ||
      !idempotencyKey ||
      idempotencyKey.length > MAX_SANCTION_IDEMPOTENCY_KEY_LENGTH ||
      !Array.isArray(record.sanctionIds) ||
      !validBusinessDate(record.expectedValidExitDate) || !isPositiveMoney(record.expectedAmount) ||
      record.sanctionIds.some(id => !id?.trim()) || new Set(record.sanctionIds).size !== record.sanctionIds.length ||
      record.sanctionIds.length === 0
    ) {
      return false;
    }

    const full: PendingSanctionRecoveryRecord = {
      ticketId,
      sanctionIds: [...record.sanctionIds],
      expectedAmount: Number(record.expectedAmount.toFixed(2)),
      expectedValidExitDate: String(record.expectedValidExitDate ?? '').trim(),
      idempotencyKey,
      cashierId: scope.actorId,
      gateId: scope.gateId,
      status: record.status,
      createdAtUtc: record.createdAtUtc ?? new Date().toISOString(),
      lastErrorCode: record.lastErrorCode ?? null,
      lastErrorMessage: record.lastErrorMessage ?? null,
    };

    const existing = this.readList<PendingSanctionRecoveryRecord>(SANCTION_RECOVERY_KEY).filter(
      (item) =>
        !(
          this.normalizeScopeValue(item.ticketId) === this.normalizeScopeValue(ticketId) &&
          this.normalizeScopeValue(item.cashierId) === scope.actorId &&
          this.normalizeScopeValue(item.gateId) === scope.gateId
        ),
    );
    existing.push(full);
    return this.writeList(SANCTION_RECOVERY_KEY, existing);
  }

  getPendingSanctionsForScope(scopeInput: FinanceActorScope): PendingSanctionRecoveryRecord[] {
    this._version();
    const scope = this.normalizeScope(scopeInput);
    if (!scope) return [];

    return this.readList<PendingSanctionRecoveryRecord>(SANCTION_RECOVERY_KEY).filter(
      (item) =>
        this.normalizeScopeValue(item.cashierId) === scope.actorId &&
        this.normalizeScopeValue(item.gateId) === scope.gateId,
    );
  }

  getPendingSanctionForTicket(
    scopeInput: FinanceActorScope,
    ticketId: string,
  ): PendingSanctionRecoveryRecord | null {
    const normTicket = this.normalizeScopeValue(ticketId);
    if (!normTicket) return null;
    return (
      this.getPendingSanctionsForScope(scopeInput).find(
        (item) => this.normalizeScopeValue(item.ticketId) === normTicket,
      ) ?? null
    );
  }

  clearPendingSanction(scopeInput: FinanceActorScope, ticketId: string): void {
    const scope = this.normalizeScope(scopeInput);
    const normTicket = this.normalizeScopeValue(ticketId);
    if (!scope || !normTicket) return;

    const filtered = this.readList<PendingSanctionRecoveryRecord>(SANCTION_RECOVERY_KEY).filter(
      (item) =>
        !(
          this.normalizeScopeValue(item.ticketId) === normTicket &&
          this.normalizeScopeValue(item.cashierId) === scope.actorId &&
          this.normalizeScopeValue(item.gateId) === scope.gateId
        ),
    );
    this.writeList(SANCTION_RECOVERY_KEY, filtered);
  }

  // ==================== PARKING SETTLEMENT RECOVERY (WP I) ====================

  savePendingSettlement(
    record: Omit<PendingSettlementRecoveryRecord, 'createdAtUtc'> & { createdAtUtc?: string },
  ): boolean {
    const scope = this.normalizeScope({
      actorId: record.supervisorUserId,
      gateId: record.gateId,
    });
    const requestId = String(record.requestId ?? '').trim();
    const employeeUserId = String(record.employeeUserId ?? '').trim();

    if (!scope || !requestId || !employeeUserId || !record.items?.length) {
      return false;
    }

    const full: PendingSettlementRecoveryRecord = {
      requestId,
      employeeUserId,
      gateId: String(record.gateId).trim(),
      supervisorUserId: scope.actorId,
      items: record.items.map((i) => ({
        category: i.category,
        sourceRecordId: String(i.sourceRecordId).trim(),
      })),
      expectedTotalAmount: Number(record.expectedTotalAmount.toFixed(2)),
      status: record.status,
      createdAtUtc: record.createdAtUtc ?? new Date().toISOString(),
      lastErrorCode: record.lastErrorCode ?? null,
      lastErrorMessage: record.lastErrorMessage ?? null,
    };

    const existing = this.readList<PendingSettlementRecoveryRecord>(SETTLEMENT_RECOVERY_KEY).filter(
      (item) => this.normalizeScopeValue(item.requestId) !== this.normalizeScopeValue(requestId),
    );
    existing.push(full);
    return this.writeList(SETTLEMENT_RECOVERY_KEY, existing);
  }

  getPendingSettlementsForScope(scopeInput: FinanceActorScope): PendingSettlementRecoveryRecord[] {
    this._version();
    const scope = this.normalizeScope(scopeInput);
    if (!scope) return [];

    return this.readList<PendingSettlementRecoveryRecord>(SETTLEMENT_RECOVERY_KEY).filter(
      (item) =>
        this.normalizeScopeValue(item.supervisorUserId) === scope.actorId &&
        this.normalizeScopeValue(item.gateId) === scope.gateId,
    );
  }

  clearPendingSettlement(scopeInput: FinanceActorScope, requestId: string): void {
    const scope = this.normalizeScope(scopeInput);
    const normReq = this.normalizeScopeValue(requestId);
    if (!scope || !normReq) return;

    const filtered = this.readList<PendingSettlementRecoveryRecord>(SETTLEMENT_RECOVERY_KEY).filter(
      (item) =>
        !(
          this.normalizeScopeValue(item.requestId) === normReq &&
          this.normalizeScopeValue(item.supervisorUserId) === scope.actorId &&
          this.normalizeScopeValue(item.gateId) === scope.gateId
        ),
    );
    this.writeList(SETTLEMENT_RECOVERY_KEY, filtered);
  }

  // ==================== UNIFIED GATE SETTLEMENT RECOVERY (WP J) ====================

  savePendingGateSettlement(
    record: Omit<PendingGateSettlementRecovery, 'createdAtUtc'> & { createdAtUtc?: string },
  ): boolean {
    const scope = this.normalizeScope({
      actorId: record.supervisorUserId,
      gateId: record.gateId,
    });
    const requestId = String(record.requestId ?? '').trim();
    const snapshotToken = String(record.snapshotToken ?? '').trim();

    if (!scope || !requestId || !snapshotToken || !isPositiveMoney(record.expectedTotalAmount)) {
      return false;
    }

    const full: PendingGateSettlementRecovery = {
      requestId,
      supervisorUserId: scope.actorId,
      gateId: String(record.gateId).trim(),
      expectedTotalAmount: Number(record.expectedTotalAmount.toFixed(2)),
      snapshotToken,
      createdAtUtc: record.createdAtUtc ?? new Date().toISOString(),
      status: record.status ?? 'Submitting',
      lastErrorCode: record.lastErrorCode ?? null,
      lastErrorMessage: record.lastErrorMessage ?? null,
    };

    const existing = this.readList<PendingGateSettlementRecovery>(
      GATE_SETTLEMENT_RECOVERY_KEY,
    ).filter(
      (item) => this.normalizeScopeValue(item.requestId) !== this.normalizeScopeValue(requestId),
    );
    existing.push(full);
    return this.writeList(GATE_SETTLEMENT_RECOVERY_KEY, existing);
  }

  getPendingGateSettlementsForScope(
    scopeInput: FinanceActorScope,
  ): PendingGateSettlementRecovery[] {
    this._version();
    const scope = this.normalizeScope(scopeInput);
    if (!scope) return [];

    return this.readList<PendingGateSettlementRecovery>(GATE_SETTLEMENT_RECOVERY_KEY).filter(
      (item) =>
        this.normalizeScopeValue(item.supervisorUserId) === scope.actorId &&
        this.normalizeScopeValue(item.gateId) === scope.gateId,
    );
  }

  getLatestPendingGateSettlement(
    scopeInput: FinanceActorScope,
  ): PendingGateSettlementRecovery | null {
    const list = this.getPendingGateSettlementsForScope(scopeInput);
    return list.length ? list[list.length - 1] : null;
  }

  clearPendingGateSettlement(scopeInput: FinanceActorScope, requestId: string): void {
    const scope = this.normalizeScope(scopeInput);
    const normReq = this.normalizeScopeValue(requestId);
    if (!scope || !normReq) return;

    const filtered = this.readList<PendingGateSettlementRecovery>(
      GATE_SETTLEMENT_RECOVERY_KEY,
    ).filter(
      (item) =>
        !(
          this.normalizeScopeValue(item.requestId) === normReq &&
          this.normalizeScopeValue(item.supervisorUserId) === scope.actorId &&
          this.normalizeScopeValue(item.gateId) === scope.gateId
        ),
    );
    this.writeList(GATE_SETTLEMENT_RECOVERY_KEY, filtered);
  }

  // ==================== DURABLE STORAGE HELPERS ====================

  private readList<T>(key: string): T[] {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeList<T>(key: string, items: T[]): boolean {
    try {
      if (items.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(items));
      }
      this._version.update((v) => v + 1);
      return true;
    } catch {
      return false;
    }
  }
}
