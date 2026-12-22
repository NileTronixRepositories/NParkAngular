export type DurationTypeValue = 1 | 2 | 3;

export type MembershipActionType = 1 | 2;

export type MembershipSettlementStatus = 'Settled' | 'Unsettled';

export type MembershipReceiptSettlementStatus = 'Unsettled' | 'NotApplicable';

export type FinancialOperationState =
  | 'Idle'
  | 'Reviewing'
  | 'AwaitingConfirmation'
  | 'Submitting'
  | 'Succeeded'
  | 'DefinitivelyRejected'
  | 'OutcomeUnknown';

export interface SubscriptionPlan {
  id: string;
  name: string;
  pricingSchemeType: number;
  price: number;
  durationType: DurationTypeValue;
  durationValue: number;
  startTime?: string | null;
  endTime?: string | null;
  description?: string | null;
}

export interface MembershipPurchase {
  requestId: string;
  pricingSchemeId: string;
  expectedAmount: number;
  expectedDurationType: DurationTypeValue;
  expectedDurationValue: number;
  paymentConfirmed: boolean;
}

export interface RenewMembershipRequest extends MembershipPurchase {
  expectedEndDate: string;
}

export interface MembershipReceipt {
  membershipId: string;
  historyId: string;
  transactionId: string | null;
  requestId: string;
  pricingSchemeId: string;
  previousEndDate: string | null;
  periodStartDate: string;
  newEndDate: string;
  amount: number;
  paymentConfirmed: boolean;
  settlementStatus: MembershipReceiptSettlementStatus;
}

export interface MembershipHistoryItem {
  historyId: string;
  membershipId: string;
  memberName: string;
  requestId: string;
  action: MembershipActionType;
  previousPricingSchemeId: string | null;
  previousPricingSchemeName: string | null;
  pricingSchemeId: string;
  pricingSchemeName: string;
  pricingSchemePrice: number;
  durationType: DurationTypeValue;
  durationValue: number;
  startTime: string | null;
  endTime: string | null;
  previousEndDate: string | null;
  periodStartDate: string;
  newEndDate: string;
  performedByUserId: string;
  performedByName: string;
  performedAtUtc: string;
  businessDate: string;
  transactionId: string | null;
}

export interface MembershipPaymentLine {
  transactionId: string;
  membershipId: string;
  historyId: string;
  requestId: string;
  memberName: string;
  transactionType: MembershipActionType;
  pricingSchemeId: string;
  pricingSchemeName: string;
  durationType: DurationTypeValue;
  durationValue: number;
  amount: number;
  receivedByUserId: string;
  receivedByName: string;
  gateId: string | null;
  paymentConfirmedAtUtc: string;
  businessDate: string;
  settlementId: string | null;
  settledAtUtc: string | null;
  settlementStatus: MembershipSettlementStatus;
}

export interface MembershipSettlementPreviewRequest {
  employeeUserId: string;
  transactionIds: string[];
}

export interface MembershipSettlementPreview {
  employeeUserId: string;
  employeeName: string;
  transactions: MembershipPaymentLine[];
  totalAmount: number;
  transactionCount: number;
  eligible: boolean;
  unavailableIds: string[];
  alreadySettledIds: string[];
}

export interface ConfirmMembershipSettlementRequest {
  requestId: string;
  employeeUserId: string;
  transactionIds: string[];
  expectedTotalAmount: number;
}

export interface MembershipSettlementResult {
  settlementId: string;
  requestId: string;
  supervisorUserId: string;
  supervisorName: string;
  employeeUserId: string;
  employeeName: string;
  gateId: string | null;
  totalAmount: number;
  transactionCount: number;
  settledAtUtc: string;
  businessDate: string;
  transactions: MembershipPaymentLine[];
}

export interface MembershipRevenueTotals {
  totalMembershipRevenue: number;
  newMembershipRevenue: number;
  membershipRenewalRevenue: number;
  settledMembershipRevenue: number;
  unsettledMembershipRevenue: number;
  newMembershipTransactionsCount: number;
  renewalTransactionsCount: number;
  settledMembershipTransactionsCount: number;
  unsettledMembershipTransactionsCount: number;
}

export interface MembershipReportPage<T> {
  from: string | null;
  to: string | null;
  pageNumber: number;
  pageSize: number;
  totalItems: number;
  data: T[];
}

export interface MembershipPaymentReport extends MembershipReportPage<MembershipPaymentLine> {
  employeeUserId: string | null;
  employeeName: string | null;
  totals: MembershipRevenueTotals & {
    transactionCount: number;
  };
}

export interface MembershipSettlementReport extends MembershipReportPage<MembershipSettlementResult> {
  totalAmount: number;
  transactionCount: number;
}

export interface MembershipHistoryQuery {
  from?: string;
  to?: string;
  employeeUserId?: string;
  pageNumber?: number;
  pageSize?: number;
}

export interface MembershipTransactionsQuery {
  from?: string;
  to?: string;
  employeeUserId?: string;
  membershipId?: string;
  transactionType?: MembershipActionType | '' | null;
  pageNumber?: number;
  pageSize?: number;
}

export interface MembershipSettlementsQuery {
  from?: string;
  to?: string;
  employeeUserId?: string;
  supervisorUserId?: string;
  pageNumber?: number;
  pageSize?: number;
}

export type PendingFinancialOperationKind = 'create' | 'renew' | 'settlement';

export interface PendingFinancialOperationRecord {
  kind: PendingFinancialOperationKind;
  requestId: string;
  actorKey: string;
  gateId: string | null;
  createdAtIso: string;
  targetId?: string;
  summaryLabel: string;
  amount: number;
  /**
   * Non-sensitive payload for JSON replay (renew / settlement).
   * Creation payloads containing PII or binary attachments are NEVER persisted to browser storage.
   */
  replayPayload?: RenewMembershipRequest | ConfirmMembershipSettlementRequest;
  canReplayFromStorage: boolean;
  conflictDetected?: boolean;
}
