import type { DashboardMetadata, FinancialTotals, Pagination } from '../DashboardV2/contracts';
export type FinanceUUID = string;
export type FinanceDateOnly = string; // YYYY-MM-DD (Africa/Cairo)
export type FinanceUtcIso = string; // ISO 8601 UTC with Z
export type FinanceMoney = number;

export type PaymentCategory = 'Base' | 'Sanction' | 'Membership';
export type ParkingPaymentCategory = 'Base' | 'Sanction';
export type MembershipAction = 'Creation' | 'Renewal';
export type FinancePricingMode = 'Enter' | 'Exit' | null;

export type PaymentSourceRepresentation =
  | 'PendingEntry'
  | 'Ticket'
  | 'Archive'
  | 'Sanction'
  | 'Membership';

export type SettlementItemSource =
  | 'PendingEntryPayment'
  | 'Ticket'
  | 'TicketArchive'
  | 'TicketExceedTransaction';

export type FinanceOperationState =
  | 'Idle'
  | 'Reviewing'
  | 'Previewing'
  | 'AwaitingConfirmation'
  | 'Submitting'
  | 'Confirmed'
  | 'DefinitivelyRejected'
  | 'OutcomeUnknown';

export interface FinanceFilter {
  employeeUserId?: FinanceUUID;
  gateId?: FinanceUUID;
  from?: FinanceDateOnly;
  to?: FinanceDateOnly;
  pageNumber?: number;
  pageSize?: number;
}

export interface FinancePaymentFilter extends FinanceFilter {
  category?: PaymentCategory;
}

export interface FinanceBreakdown {
  baseCount: number;
  baseAmount: FinanceMoney;
  sanctionCount: number;
  sanctionAmount: FinanceMoney;
  membershipCount: number;
  membershipAmount: FinanceMoney;
  transactionCount: number;
}

export interface FinancePage<T> {
  pagination: Pagination;
  totals: FinancialTotals;
  data: T[];
  metadata: DashboardMetadata;
}

export interface EmployeeBalance extends FinanceBreakdown {
  employeeUserId: FinanceUUID | null;
  gateId: FinanceUUID | null;
  cashierName?: string | null;
  gateNumber?: number | null;
  totalAmount: FinanceMoney;
}

export interface FinancePaymentLine {
  category: PaymentCategory;
  sourceRecordId: FinanceUUID;
  source: PaymentSourceRepresentation | null;
  referenceId: FinanceUUID;
  amount: FinanceMoney;
  employeeUserId: FinanceUUID | null;
  gateId: FinanceUUID | null;
  paymentConfirmedAtUtc: FinanceUtcIso | null;
  businessDate: FinanceDateOnly | null;
  legacyDate: boolean;
  pricingMode: FinancePricingMode;
  settled: boolean;
  settlementId: FinanceUUID | null;
  ambiguous: boolean;
}

export interface FinancePaymentKey {
  category: ParkingPaymentCategory;
  sourceRecordId: FinanceUUID;
}

export interface ParkingSettlementSelection {
  employeeUserId: FinanceUUID;
  items: FinancePaymentKey[];
}

export interface ParkingSettlementPreview {
  employeeUserId: FinanceUUID;
  gateId: FinanceUUID;
  eligible: boolean;
  transactionCount: number;
  totalAmount: FinanceMoney;
  items: FinancePaymentLine[];
  unavailable: FinancePaymentKey[];
  alreadySettled: FinancePaymentKey[];
}

export interface ParkingSettlementConfirmation extends ParkingSettlementSelection {
  requestId: FinanceUUID;
  expectedTotalAmount: FinanceMoney;
}

export interface ParkingSettlementItem extends FinancePaymentKey {
  ticketId: FinanceUUID;
  source: SettlementItemSource;
  amount: FinanceMoney;
  paymentConfirmedAtUtc: FinanceUtcIso | null;
  pricingMode: FinancePricingMode;
}

export interface ParkingSettlementReceipt {
  settlementId: FinanceUUID;
  requestId: FinanceUUID;
  supervisorUserId: FinanceUUID;
  employeeUserId: FinanceUUID;
  gateId: FinanceUUID;
  settledAtUtc: FinanceUtcIso;
  businessDate: FinanceDateOnly;
  transactionCount: number;
  totalAmount: FinanceMoney;
  items: ParkingSettlementItem[];
}

export interface ParkingSettlementHistory {
  pageNumber: number;
  pageSize: number;
  totalItems: number;
  totalAmount: FinanceMoney;
  transactionCount: number;
  data: ParkingSettlementReceipt[];
}

// ==================== Base Payment Verification & Recovery (WP D) ====================

export interface BasePaymentVerificationRequest {
  ticketId: FinanceUUID;
  expectedBasePrice: FinanceMoney;
}

export interface BasePaymentReceipt {
  ticketId: FinanceUUID;
  status: 'Confirmed';
  source: 'Ticket' | 'Archive';
  amount: FinanceMoney;
  cashierId: FinanceUUID;
  gateId: FinanceUUID;
  paymentConfirmedAtUtc: FinanceUtcIso;
  pricingMode: 'Enter' | 'Exit';
}

export type BasePaymentAttemptStatus = 'Submitting' | 'OutcomeUnknown' | 'Confirmed';

export interface BasePaymentRecoveryRecord {
  ticketId: FinanceUUID;
  expectedBasePrice: FinanceMoney;
  cashierId: string;
  gateId: string;
  status: BasePaymentAttemptStatus;
  createdAtUtc: FinanceUtcIso;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
  receipt?: BasePaymentReceipt | null;
}

// ==================== Sanction Payment Recovery (WP E) ====================

export interface PendingSanctionRecoveryRecord {
  ticketId: FinanceUUID;
  sanctionIds: FinanceUUID[];
  expectedAmount: FinanceMoney;
  expectedValidExitDate: FinanceDateOnly;
  idempotencyKey: string;
  cashierId: string;
  gateId: string;
  status: 'Submitting' | 'OutcomeUnknown';
  createdAtUtc: FinanceUtcIso;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
}

// ==================== Parking Settlement Recovery (WP I) ====================

export interface PendingSettlementRecoveryRecord {
  requestId: FinanceUUID;
  employeeUserId: FinanceUUID;
  gateId: FinanceUUID;
  supervisorUserId: string;
  items: FinancePaymentKey[];
  expectedTotalAmount: FinanceMoney;
  status: 'Submitting' | 'OutcomeUnknown' | 'RequestConflict';
  createdAtUtc: FinanceUtcIso;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
}

// ==================== Temporary Supervisor Auth Context (WP J) ====================

export interface TemporarySupervisorSession {
  expiresAt?: number;
  token: string;
  supervisorUserId: string;
  supervisorName: string | null;
  gateId: string;
  role: string;
  permissions: string[];
}

// ==================== Constants & Exact Monetary Helpers ====================

export const MAX_PARKING_SETTLEMENT_ITEMS = 100;
export const MAX_FINANCE_PAGE_SIZE = 100;
export const DEFAULT_FINANCE_PAGE_SIZE = 25;
export const MAX_INT32 = 2_147_483_647;
export const MAX_SANCTION_IDEMPOTENCY_KEY_LENGTH = 100;
export const MAX_FINANCE_TO_DATE_EXCLUSIVE = '9999-12-31';
export const MAX_FINANCE_EXPLORER_SPAN_DAYS = 366;

export function makePaymentItemKey(category: PaymentCategory, sourceRecordId: string): string {
  return `${category}:${String(sourceRecordId ?? '').trim().toLowerCase()}`;
}

export function isParkingCategory(category: PaymentCategory): category is ParkingPaymentCategory {
  return category === 'Base' || category === 'Sanction';
}

export function isPaymentSelectableForParkingSettlement(
  line: FinancePaymentLine,
  selectedEmployeeId?: string | null,
  selectedGateId?: string | null,
): boolean {
  if (!line || !isParkingCategory(line.category)) return false;
  if (line.settled || line.settlementId || line.ambiguous) return false;
  if (!line.employeeUserId || !line.gateId) return false;
  if (!line.sourceRecordId || !isPositiveMoney(line.amount)) return false;

  if (
    selectedEmployeeId &&
    line.employeeUserId.toLowerCase() !== selectedEmployeeId.trim().toLowerCase()
  ) {
    return false;
  }

  if (selectedGateId && line.gateId.toLowerCase() !== selectedGateId.trim().toLowerCase()) {
    return false;
  }

  return true;
}

/**
 * Converts a finite monetary number to integer minor units (piastres/cents) safely.
 */
export function toMinorUnits(amount: number | null | undefined): number {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100);
}

/**
 * Converts integer minor units back to a 2-decimal number.
 */
export function fromMinorUnits(minorUnits: number): number {
  if (!Number.isFinite(minorUnits)) return 0;
  return Math.round(minorUnits) / 100;
}

export function sumMoneyAmounts(amounts: readonly (number | null | undefined)[]): number {
  const totalMinor = amounts.reduce<number>((sum, val) => sum + toMinorUnits(val), 0);
  return fromMinorUnits(totalMinor);
}

export function moneyEquals(a: number | null | undefined, b: number | null | undefined): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return false;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return toMinorUnits(a) === toMinorUnits(b);
}

export function isValidNonNegativeMoney(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (value < 0) return false;
  // Ensure at most 2 decimal places (decimal(18,2))
  const scaled = value * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

export function isPositiveMoney(value: unknown): value is number {
  return isValidNonNegativeMoney(value) && toMinorUnits(value) > 0;
}

export function formatMoney(amount: number | null | undefined): string {
  const safe = fromMinorUnits(toMinorUnits(amount));
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function isValidDateOnly(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function validateFinanceDateRange(
  from?: string | null,
  to?: string | null,
  maxSpanDays?: number,
): {
  valid: boolean;
  reason?: 'invalidFrom' | 'invalidTo' | 'toTooLarge' | 'fromAfterTo' | 'rangeTooWide';
} {
  const f = from?.trim() || '';
  const t = to?.trim() || '';

  if (f && !isValidDateOnly(f)) {
    return { valid: false, reason: 'invalidFrom' };
  }
  if (t && !isValidDateOnly(t)) {
    return { valid: false, reason: 'invalidTo' };
  }
  if (t && t >= MAX_FINANCE_TO_DATE_EXCLUSIVE) {
    return { valid: false, reason: 'toTooLarge' };
  }
  if (f && t && f > t) {
    return { valid: false, reason: 'fromAfterTo' };
  }
  if (f && t && maxSpanDays && maxSpanDays > 0) {
    const [fy, fm, fd] = f.split('-').map(Number);
    const [ty, tm, td] = t.split('-').map(Number);
    const diffDays = Math.round(
      (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000,
    );
    if (diffDays >= maxSpanDays) {
      return { valid: false, reason: 'rangeTooWide' };
    }
  }
  return { valid: true };
}

export function getCairoTodayDateOnly(now: Date = new Date()): FinanceDateOnly {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = fmt.formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

export function deriveReceiptBreakdown(receipt: ParkingSettlementReceipt | null | undefined): {
  baseCount: number;
  baseAmount: number;
  sanctionCount: number;
  sanctionAmount: number;
} {
  if (!receipt?.items?.length) {
    return { baseCount: 0, baseAmount: 0, sanctionCount: 0, sanctionAmount: 0 };
  }
  let baseCount = 0;
  let baseMinor = 0;
  let sanctionCount = 0;
  let sanctionMinor = 0;

  for (const item of receipt.items) {
    if (item.category === 'Base') {
      baseCount += 1;
      baseMinor += toMinorUnits(item.amount);
    } else if (item.category === 'Sanction') {
      sanctionCount += 1;
      sanctionMinor += toMinorUnits(item.amount);
    }
  }

  return {
    baseCount,
    baseAmount: fromMinorUnits(baseMinor),
    sanctionCount,
    sanctionAmount: fromMinorUnits(sanctionMinor),
  };
}

export function isUncertainFinanceHttpOutcome(err: unknown): boolean {
  const e = err as Record<string, any> | null | undefined;
  const status = typeof e?.['status'] === 'number' ? e['status'] : null;
  if (status === 0 || status === 408 || (status !== null && status >= 200 && status < 300) || status === 429 || (status !== null && status >= 500)) {
    return true;
  }
  if (e?.['name'] === 'TimeoutError') {
    return true;
  }
  return false;
}

export function validBusinessDate(date: unknown): date is string {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;
}

export function validConfirmationTime(value: unknown): boolean {
  return typeof value === 'string' && validBusinessDate(value.slice(0,10)) &&
    /T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$/.test(value) && Number.isFinite(Date.parse(value));
}

export interface GateCategoryTotals {
  baseAmount: number;
  baseCount: number;
  sanctionAmount: number;
  sanctionCount: number;
  membershipAmount: number;
  membershipCount: number;
  newMembershipAmount: number;
  newMembershipCount: number;
  renewalAmount: number;
  renewalCount: number;
  settlementEligibleCount: number;
  reviewCount: number;
}

export interface GateOutstandingBalance extends GateCategoryTotals {
  gateId: string;
  currency: string;
  totalOutstandingAmount: number;
  totalPaymentCount: number;
  settlementEligibleAmount: number;
  reviewAmount: number;
  employees: GateEmployeeBalance[];
  transactions: GatePaymentPage;
}

export interface GateEmployeeBalance extends GateCategoryTotals {
  employeeUserId: string | null;
  employeeName: string | null;
  paymentCount: number;
  outstandingAmount: number;
  settlementEligibleAmount: number;
  reviewAmount: number;
}

export interface GatePaymentPage {
  pageNumber: number;
  pageSize: number;
  employeeUserId: string | null;
  totalItems: number;
  filteredOutstandingAmount: number;
  data: GatePayment[];
}

export interface GatePayment {
  sourceRecordId: string;
  ticketId: string | null;
  entryRequestId: string | null;
  ticketNumber: string | null;
  vehicleNumber: string | null;
  cardNumber: string | null;
  employeeUserId: string | null;
  employeeName: string | null;
  paymentGateId: string;
  paymentConfirmedAtUtc: string | null;
  businessDate: string | null;
  legacyDate: boolean;
  amount: number;
  pricingMode: string | null;
  category: PaymentCategory;
  source: 'PendingEntry' | 'Ticket' | 'Archive' | 'Sanction' | 'Membership';
  lifecycleStatus: string | null;
  settled: boolean;
  ambiguous: boolean;
  settlementEligible: boolean;
  membershipId: string | null;
  membershipTransactionId: string | null;
  membershipAction: MembershipAction | null;
  memberName: string | null;
}

// ==================== Unified Whole-Drawer Gate Settlement (WP H, I, J) ====================

export interface GateSettlementPreview extends Omit<GateOutstandingBalance, 'transactions'> {
  transactionCount: number;
  canSettle: boolean;
  blockingReasons: string[];
  snapshotToken: string;
}

export interface ConfirmGateSettlementRequest {
  requestId: FinanceUUID;
  expectedTotalAmount: FinanceMoney;
  snapshotToken: string;
}

export interface GateSettlementPaymentLine {
  category: PaymentCategory;
  sourceRecordId: FinanceUUID;
  source: PaymentSourceRepresentation;
  ticketId: FinanceUUID | null;
  entryRequestId: FinanceUUID | null;
  ticketNumber: string | null;
  vehicleNumber: string | null;
  cardNumber: string | null;
  membershipId: FinanceUUID | null;
  membershipTransactionId: FinanceUUID | null;
  memberName: string | null;
  employeeUserId: FinanceUUID | null;
  employeeName: string | null;
  paymentGateId: FinanceUUID;
  paymentConfirmedAtUtc: FinanceUtcIso | null;
  businessDate: FinanceDateOnly | null;
  legacyDate: boolean;
  amount: FinanceMoney;
  pricingMode: FinancePricingMode;
  lifecycleStatus: string | null;
}

export interface GateSettlementItem {
  componentSettlementId: FinanceUUID;
  membershipAction: MembershipAction | null;
  payment: GateSettlementPaymentLine;
}

export interface GateSettlementReceipt extends GateCategoryTotals {
  gateSettlementId: FinanceUUID;
  requestId: FinanceUUID;
  gateId: FinanceUUID;
  supervisorUserId: FinanceUUID;
  supervisorName: string;
  settledAtUtc: FinanceUtcIso;
  businessDate: FinanceDateOnly;
  currency: string;
  totalAmount: FinanceMoney;
  transactionCount: number;
  employees: GateEmployeeBalance[];
  parkingSettlementIds: FinanceUUID[];
  membershipSettlementIds: FinanceUUID[];
  items: GateSettlementItem[];
}

export interface GateSettlementHistory {
  pageNumber: number;
  pageSize: number;
  totalItems: number;
  totalAmount: FinanceMoney;
  transactionCount: number;
  data: GateSettlementReceipt[];
}

export interface PendingGateSettlementRecovery {
  requestId: FinanceUUID;
  supervisorUserId: string;
  gateId: FinanceUUID;
  expectedTotalAmount: FinanceMoney;
  snapshotToken: string;
  createdAtUtc: FinanceUtcIso;
  status?: 'Submitting' | 'OutcomeUnknown' | 'RequestConflict';
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
}

export interface GatePaymentMetadata {
  ticketNumber: string | null;
  vehicleNumber: string | null;
  cardNumber: string | null;
  employeeName: string | null;
}

export type SettlementExplorerView = 'Lines' | 'Receipts';

export interface SettlementExplorerFilter {
  view?: SettlementExplorerView;
  parkingOnly?: boolean;
  cashierId?: FinanceUUID;
  paymentGateId?: FinanceUUID;
  supervisorId?: FinanceUUID;
  paymentCategory?: PaymentCategory;
  settlementId?: FinanceUUID;
  sourceRecordId?: FinanceUUID;
  ticketId?: FinanceUUID;
  from?: FinanceDateOnly;
  to?: FinanceDateOnly;
  pageNumber?: number;
  pageSize?: number;
}

export interface SettlementExplorerReceiptRow {
  settlementId: FinanceUUID;
  gateSettlementId?: FinanceUUID | null;
  componentSettlementId?: FinanceUUID | null;
  settledAtUtc: FinanceUtcIso | null;
  supervisorId: FinanceUUID | null;
  lineCount: number;
  amount: FinanceMoney;
  drillDown?: unknown;
}

export interface SettlementExplorerLineRow {
  settlementId: FinanceUUID | null;
  gateSettlementId?: FinanceUUID | null;
  componentSettlementId?: FinanceUUID | null;
  settledAtUtc: FinanceUtcIso | null;
  supervisorId: FinanceUUID | null;
  cashierId: FinanceUUID | null;
  paymentGateId: FinanceUUID | null;
  category: PaymentCategory;
  sourceRecordId: FinanceUUID;
  referenceId: FinanceUUID | null;
  amount: FinanceMoney;
  businessDate: FinanceDateOnly | null;
  pricingMode: FinancePricingMode;
}

export interface SettlementExplorerPage<T> {
  view: SettlementExplorerView;
  pagination: Pagination;
  totals: FinancialTotals;
  totalAmount: FinanceMoney;
  data: T[];
  metadata: DashboardMetadata;
}
