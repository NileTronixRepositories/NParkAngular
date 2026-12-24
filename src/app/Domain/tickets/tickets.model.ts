import {
  GateOperationCompletionMode,
  GateOperationStatus,
  normalizeGateOperationCompletionMode,
  normalizeGateOperationStatus,
} from '../Gate/gate-operation.models';

export type TicketAction = 'IN' | 'OUT';
export type OrderSort = 'Newest' | 'Oldest';

export interface SearchTicketRequest {
  searchText?: string | null;
  startDate?: string | null;
  orderSort?: OrderSort;
  pageNumber?: number;
  pageSize?: number;
}

export interface SearchTicketResponse {
  id: string;
  startDate: string;
  vehicleNumber: string | null;
  cardNumber: string | null;
  uniqueCode: string;
  isSubscribe: boolean;
  price: number;
}

export interface TicketDto {
  id: number | string;
  plate: string;
  action: TicketAction | '';
  time: string;
  gate: string;

  price?: number;
  isCollectedByCashier?: boolean;

  info?: string;

  ticketNumber?: string;
  qrCode?: string | null;
  customerName?: string | null;
  phone?: string | null;
  cardNumber?: string | null;
  plateNumber?: string;
  entryConfirmationStatus?: EntryConfirmationStatus;
  entryConfirmedAtUtc?: string | null;
  validExitDate?: string | null;
  eligibility?: ExitEligibility | null;
}

export type EntryConfirmationStatus = 'Legacy' | 'Pending' | 'Confirmed';

export function normalizeEntryConfirmationStatus(raw: unknown): EntryConfirmationStatus {
  if (raw === 0 || String(raw ?? '').trim().toLowerCase() === 'legacy') return 'Legacy';
  if (raw === 1 || String(raw ?? '').trim().toLowerCase() === 'pending') return 'Pending';
  if (raw === 2 || String(raw ?? '').trim().toLowerCase() === 'confirmed') return 'Confirmed';
  return 'Legacy';
}

export interface ExitEligibilityFailure {
  code: string;
  message: string;
}

export interface ExitEligibility {
  isValidForExit: boolean;
  reasonCode: string;
  reasonMessage: string;

  validExitDate: string | null;

  requiresBasePayment: boolean;
  requiresOvernightPenalty: boolean;
  hasOutstandingSanctions: boolean;

  basePrice: number;
  exceedPrice: number;
  totalPrice: number;

  paidAmount: number;
  outstandingAmount: number;

  requiredOvernightAmount: number;
  requiredOvernightSanctionId?: string | null;

  operationId: string | null;
  existingOperationId: string | null;

  failureReasons: ExitEligibilityFailure[];
}

export function normalizeExitEligibility(raw: any, fallback?: any): ExitEligibility | null {
  const src = raw ?? fallback;
  if (!src || typeof src !== 'object') return null;

  const basePrice = Number(src.basePrice ?? src.BasePrice ?? 0);
  const exceedPrice = Number(src.exceedPrice ?? src.ExceedPrice ?? 0);
  const totalPrice = Number(src.totalPrice ?? src.TotalPrice ?? basePrice + exceedPrice);
  const operationId = src.operationId ?? src.OperationId ?? src.existingOperationId ?? src.ExistingOperationId ?? null;
  const rawFailures = src.failureReasons ?? src.FailureReasons;
  const failureReasons: ExitEligibilityFailure[] = Array.isArray(rawFailures)
    ? rawFailures.map((f: any) => ({
        code: String(f?.code ?? f?.Code ?? ''),
        message: String(f?.message ?? f?.Message ?? ''),
      }))
    : [];

  return {
    isValidForExit: !!(src.isValidForExit ?? src.IsValidForExit),
    reasonCode: String(src.reasonCode ?? src.ReasonCode ?? ''),
    reasonMessage: String(src.reasonMessage ?? src.ReasonMessage ?? ''),
    validExitDate: src.validExitDate ?? src.ValidExitDate ?? null,
    requiresBasePayment: !!(src.requiresBasePayment ?? src.RequiresBasePayment),
    requiresOvernightPenalty: !!(src.requiresOvernightPenalty ?? src.RequiresOvernightPenalty),
    hasOutstandingSanctions: !!(src.hasOutstandingSanctions ?? src.HasOutstandingSanctions),
    basePrice,
    exceedPrice,
    totalPrice,
    paidAmount: Number(src.paidAmount ?? src.PaidAmount ?? 0),
    outstandingAmount: Number(src.outstandingAmount ?? src.OutstandingAmount ?? 0),
    requiredOvernightAmount: Number(
      src.requiredOvernightAmount ?? src.RequiredOvernightAmount ?? 0,
    ),
    requiredOvernightSanctionId:
      src.requiredOvernightSanctionId ?? src.RequiredOvernightSanctionId ?? null,
    operationId,
    existingOperationId:
      src.existingOperationId ?? src.ExistingOperationId ?? operationId,
    failureReasons,
  };
}

export enum TicketCollectionTransactionType {
  EnterTickets = 1,
  ExceedTransactions = 2,
  ExitTickets = 3,
  ParkingBatch = 4,
}

export type EntryRequestStatus =
  | 'Prepared'
  | 'InProgress'
  | 'Acknowledged'
  | 'AttemptFailed'
  | 'Issued';

export interface EntryRequestResponse {
  entryRequestId: string;
  operationId: string | null;
  commandId: string | null;
  status: GateOperationStatus;
  entryStatus: EntryRequestStatus;
  completionMode?: GateOperationCompletionMode;
  isAutomatic: boolean;
  isSubscriber: boolean;
  ticketIssued: boolean;
  paymentConfirmed: boolean;
  paidAmount: number;
  retryAllowed: boolean;
  requiresReconciliation?: boolean;
  reasonCode: string | null;
  reasonMessage: string | null;
  ticketId: string | null;
  qrCode: string | number[] | null;
  ticketInfo: string | null;
  vehicleNumber: string | null;
  cardNumber: string | null;
  price: number | null;
  createdAt: string | null;
  validExitDate: string | null;
  entryConfirmationStatus: EntryConfirmationStatus | null;
  isCashierCollected: boolean;
  gateId?: string | null;
  controllerId?: number | null;
  ackStatusCode?: number | null;
}

export interface RetryEntryAttemptRequest {
  attemptRequestId: string;
}

export interface EntryPaymentSummary {
  entryRequestId: string;
  paymentSourceId: string;
  cashierId: string | null;
  cashierName?: string | null;
  gateId: string | null;
  gateNumber?: number | null;
  amount: number;
  confirmedAtUtc: string;
  settledBy: string | null;
  settledByName?: string | null;
  settledAt: string | null;
  entryStatus: EntryRequestStatus | string;
}

const ENTRY_REQUEST_STATUS_MAP: Record<string, EntryRequestStatus> = {
  '0': 'Prepared',
  '1': 'InProgress',
  '2': 'Acknowledged',
  '3': 'AttemptFailed',
  '4': 'Issued',
  prepared: 'Prepared',
  inprogress: 'InProgress',
  acknowledged: 'Acknowledged',
  attemptfailed: 'AttemptFailed',
  issued: 'Issued',
};

export function normalizeEntryRequestStatus(raw: unknown): EntryRequestStatus {
  if (raw == null) return 'InProgress';
  const key = String(raw).trim().toLowerCase();
  return ENTRY_REQUEST_STATUS_MAP[key] ?? 'InProgress';
}

export function normalizeEntryPaymentSummary(raw: any): EntryPaymentSummary {
  return {
    entryRequestId: String(raw?.entryRequestId ?? raw?.EntryRequestId ?? ''),
    paymentSourceId: String(
      raw?.paymentSourceId ?? raw?.PaymentSourceId ?? raw?.entryRequestId ?? raw?.EntryRequestId ?? '',
    ),
    cashierId: raw?.cashierId ?? raw?.CashierId ?? null,
    cashierName: raw?.cashierName ?? raw?.CashierName ?? null,
    gateId: raw?.gateId ?? raw?.GateId ?? null,
    gateNumber:
      raw?.gateNumber != null || raw?.GateNumber != null
        ? Number(raw?.gateNumber ?? raw?.GateNumber)
        : null,
    amount: Number(raw?.amount ?? raw?.Amount ?? 0),
    confirmedAtUtc: String(raw?.confirmedAtUtc ?? raw?.ConfirmedAtUtc ?? ''),
    settledBy: raw?.settledBy ?? raw?.SettledBy ?? null,
    settledByName: raw?.settledByName ?? raw?.SettledByName ?? null,
    settledAt: raw?.settledAt ?? raw?.SettledAt ?? null,
    entryStatus: normalizeEntryRequestStatus(raw?.entryStatus ?? raw?.EntryStatus ?? 'AttemptFailed'),
  };
}

export function normalizeEntryRequestResponse(raw: any): EntryRequestResponse {
  const src = raw?.data ?? raw?.Data ?? raw ?? {};
  const ticketIdRaw = src.ticketId ?? src.TicketId ?? src.id ?? src.Id ?? null;
  const ticketId =
    ticketIdRaw !== null && ticketIdRaw !== undefined && String(ticketIdRaw).trim() !== ''
      ? String(ticketIdRaw).trim()
      : null;

  const entryRequestIdRaw = src.entryRequestId ?? src.EntryRequestId ?? '';
  const operationIdRaw = src.operationId ?? src.OperationId ?? null;
  const commandIdRaw = src.commandId ?? src.CommandId ?? null;
  const ackCodeRaw = src.ackStatusCode ?? src.AckStatusCode;

  const hasExplicitStatus = src.status !== undefined || src.Status !== undefined;
  const hasExplicitEntryStatus = src.entryStatus !== undefined || src.EntryStatus !== undefined;

  // Backward-compatibility: if a legacy 200 IssuedTicketResponse arrives without status/entryStatus
  const isLegacyImmediateTicket = !hasExplicitStatus && !hasExplicitEntryStatus && !!ticketId;

  const status: GateOperationStatus = isLegacyImmediateTicket
    ? 'Completed'
    : normalizeGateOperationStatus(src.status ?? src.Status ?? 'Pending');

  const entryStatus: EntryRequestStatus = isLegacyImmediateTicket
    ? 'Issued'
    : normalizeEntryRequestStatus(src.entryStatus ?? src.EntryStatus ?? 'InProgress');

  const ticketIssued = isLegacyImmediateTicket
    ? true
    : (src.ticketIssued ?? src.TicketIssued) === true;

  const rawConfirm = src.entryConfirmationStatus ?? src.EntryConfirmationStatus;
  let entryConfirmationStatus: EntryConfirmationStatus | null = null;
  if (rawConfirm !== undefined && rawConfirm !== null && String(rawConfirm).trim() !== '') {
    entryConfirmationStatus = normalizeEntryConfirmationStatus(rawConfirm);
  } else if (ticketIssued && status === 'Completed' && entryStatus === 'Issued') {
    entryConfirmationStatus = 'Confirmed';
  }

  const priceRaw = src.price ?? src.Price;
  const paidAmountRaw = src.paidAmount ?? src.PaidAmount;

  return {
    entryRequestId: String(entryRequestIdRaw ?? ''),
    operationId: operationIdRaw != null && String(operationIdRaw).trim() !== '' ? String(operationIdRaw) : null,
    // Always preserve commandId as a decimal string (64-bit safe)
    commandId: commandIdRaw != null && String(commandIdRaw).trim() !== '' ? String(commandIdRaw) : null,
    status,
    entryStatus,
    completionMode:
      src.completionMode !== undefined || src.CompletionMode !== undefined
        ? normalizeGateOperationCompletionMode(src.completionMode ?? src.CompletionMode)
        : undefined,
    isAutomatic: Boolean(src.isAutomatic ?? src.IsAutomatic),
    isSubscriber: Boolean(src.isSubscriber ?? src.IsSubscriber),
    ticketIssued,
    paymentConfirmed: (src.paymentConfirmed ?? src.PaymentConfirmed) === true,
    paidAmount:
      paidAmountRaw !== undefined && paidAmountRaw !== null && paidAmountRaw !== ''
        ? Number(paidAmountRaw)
        : priceRaw !== undefined && priceRaw !== null && priceRaw !== ''
          ? Number(priceRaw)
          : 0,
    retryAllowed: (src.retryAllowed ?? src.RetryAllowed) === true,
    requiresReconciliation: Boolean(src.requiresReconciliation ?? src.RequiresReconciliation),
    reasonCode: src.reasonCode ?? src.ReasonCode ?? null,
    reasonMessage: src.reasonMessage ?? src.ReasonMessage ?? null,
    ticketId,
    qrCode: src.qrCode ?? src.QrCode ?? null,
    ticketInfo: src.ticketInfo ?? src.TicketInfo ?? null,
    vehicleNumber: src.vehicleNumber ?? src.VehicleNumber ?? null,
    cardNumber: src.cardNumber ?? src.CardNumber ?? null,
    price:
      priceRaw !== undefined && priceRaw !== null && priceRaw !== '' ? Number(priceRaw) : null,
    createdAt: src.createdAt ?? src.CreatedAt ?? null,
    validExitDate: src.validExitDate ?? src.ValidExitDate ?? null,
    entryConfirmationStatus,
    isCashierCollected: Boolean(
      src.isCashierCollected ?? src.IsCashierCollected ?? src.paymentConfirmed ?? src.PaymentConfirmed,
    ),
    gateId: src.gateId ?? src.GateId ?? null,
    controllerId:
      src.controllerId != null || src.ControllerId != null
        ? Number(src.controllerId ?? src.ControllerId)
        : null,
    ackStatusCode:
      ackCodeRaw === null || ackCodeRaw === undefined || ackCodeRaw === ''
        ? null
        : Number(ackCodeRaw),
  };
}

export function isEntryRequestIssued(res: EntryRequestResponse | null | undefined): boolean {
  return (
    !!res &&
    res.status === 'Completed' &&
    res.entryStatus === 'Issued' &&
    res.ticketIssued === true &&
    !!res.ticketId &&
    res.entryConfirmationStatus === 'Confirmed'
  );
}

export function isEntryRequestInFlight(res: EntryRequestResponse | null | undefined): boolean {
  if (!res || isEntryRequestIssued(res) || isEntryRequestFailed(res)) return false;
  return (
    res.status === 'Pending' ||
    res.status === 'Published' ||
    res.status === 'Acknowledged' ||
    res.entryStatus === 'Prepared' ||
    res.entryStatus === 'InProgress' ||
    res.entryStatus === 'Acknowledged'
  );
}

export function isEntryRequestFailed(res: EntryRequestResponse | null | undefined): boolean {
  if (!res || isEntryRequestIssued(res)) return false;
  return (
    res.status === 'Failed' ||
    res.status === 'TimedOut' ||
    res.status === 'Unknown' ||
    res.entryStatus === 'AttemptFailed'
  );
}

export interface IssuedTicketResponse {
  success: boolean;
  qrCode: string | number[];
  ticketId: string;
  createdAt: string;
  price: number;

  ticketInfo?: string;
  vehicleNumber?: string;

  validExitDate: string;
  entryConfirmationStatus: EntryConfirmationStatus;
  isCashierCollected: boolean;
}

export interface TicketDetailsDto {
  id: number | string;
  plate: string;
  dateTime: string;
  endDate: string;
  price: number;
  exceedPrice: number;
  totalPrice: number;
}

export interface ScanTicketResponse {
  id: string;
  startDate: string;
  ticketNumber: string;
  price: number;
  isCollectedByCashier: boolean;
  ticketInfo: string;
  validExitDate?: string | null;
  isValidForExit?: boolean;
  reasonCode?: string;
  reasonMessage?: string;
  eligibility?: ExitEligibility | null;
  failureReasons?: ExitEligibilityFailure[];
}

/**
 * Raw row from API used for entry/exit tables
 */
export interface TicketEntryDto {
  startDate: string;

  // Internal GUIDs
  id?: string;
  Id?: string;
  ticketId?: string;
  TicketId?: string;

  ticketNumber: string;

  price: number;
  isCollectedByCashier: boolean;

  ticketInfo?: string;

  name?: string;
  Name?: string;
  customerName?: string;
  CustomerName?: string;

  phone?: string;
  Phone?: string;

  cardNumber?: string | null;
  CardNumber?: string | null;

  plate?: string;
  Plate?: string;

  gate?: string;
  Gate?: string;
}

export interface TicketTableResponseDto {
  totalPrice: number;
  ticketInfo: TicketEntryDto[];
}

export interface CollectCashierRequest {
  ticketId: string;
  expectedBasePrice?: number;
}

export interface ParkingCardSummaryDto {
  name?: string;
  phone?: string;
  nationalId?: string;
  vehicleNumber?: string;
  cardNumber?: string | null;
  createdAt?: string;
  endDate?: string;
  price?: number;
}

export interface SubscriberSummary {
  name: string;
  cardNumber: string | null;
  vehicleNumber: string;
  endDate: string;
}

export interface VehicleMembershipLookupResponse {
  isExist: boolean;
  summary?: SubscriberSummary | null;
  cardNumber?: string | null;
  vehicleNumber?: string | null;
}

export interface MembershipCheckResponse {
  isExist: boolean;
  cardNumber?: string | null;
  vehicleNumber?: string | null;
  summary?: ParkingCardSummaryDto | null;
}

export interface CardMembershipCheckResponse {
  isMember: boolean;
  cardNumber?: string | null;
  vehicleNumber?: string | null;
  summary?: ParkingCardSummaryDto | null;
}

export interface AddTicketRequest {
  clientRequestId?: string;
  vehicleNumber?: string;
  isSubscriber: boolean;
  cardNumber?: string | null;
  scannerPhoto?: File | null;
  pricingSchemaId?: string;
  /** Finance V2: Confirmed displayed tariff amount (including explicit 0 for free entrance tariff). Omit for Exit Pricing or Subscriber. */
  expectedBasePrice?: number | null;
  scannedFile?: File;
  ticketsImages?: File[];
  vehicleImages?: File[];
}

export interface CollectDailyTicketsResponse {
  transactionId?: string | null;
  gateId: number | string;
  gateName?: string | null;
  collectedBy?: string | null;
  collectedName?: string | null;
  date: string;

  totalAmount: number;
  totalPriceCollected: number;
  totalTicketsCollected: number;
  totalPaymentCount?: number;
  totalUncollectedAmount?: number;
  pendingEntryPayments?: EntryPaymentSummary[];

  lines?: {
    responsibleUserId: string;
    responsibleUserName: string;
    ticketsCount: number;
    totalOriginalPrice: number;
  }[];

  ticketCollectDetails: {
    ticketId?: string | null;
    responsibleUserId?: string | null;
    responsibleUserName?: string | null;
    collectedAt: string;
    ticketNumber: string;
    source?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    price: number;
    vehicleNumber?: string | null;
    cardNumber?: string | null;
    isSubscriber?: boolean;
    gateId?: string | null;
    gateNumber?: number | null;
    gateType?: number | string | null;
    exitGateId?: string | null;
    extraFields?: Record<string, unknown>;
  }[];
}

export interface UncollectedEnterTicketDto {
  ticketId: string;
  ticketUniqueCode: string;
  source: string;
  startDate: string;
  endDate: string | null;
  originalPrice: number;
  vehicleNumber: string | null;
  cardNumber: string | null;
  isSubscriber: boolean;
  gateId: string;
  exitGateId: string | null;
}

export interface UncollectedEnterTicketsResponse {
  gateId: string;
  totalTicketsCount: number;
  totalOriginalPrice: number;
  totalPaymentCount?: number;
  totalUncollectedAmount?: number;
  tickets: UncollectedEnterTicketDto[];
  pendingEntryPayments?: EntryPaymentSummary[];
}

export interface CollectedEnterTicketDto extends UncollectedEnterTicketDto {
  responsibleUserId: string;
  responsibleUserName?: string | null;
  collectedAt: string;
}

export interface CollectEnterTicketsResponse {
  transactionId: string;
  gateId: string;
  collectedBy: string;
  collectedName: string;
  collectedAt: string;
  totalTicketsCollected: number;
  totalOriginalPriceCollected: number;
  totalPaymentCount?: number;
  totalUncollectedAmount?: number;
  pendingEntryPayments?: EntryPaymentSummary[];
  lines: {
    responsibleUserId: string;
    responsibleUserName: string;
    ticketsCount: number;
    totalOriginalPrice: number;
  }[];
  tickets: CollectedEnterTicketDto[];
}

export interface CalculateSalaryResponse {
  ticketId: string;
  enterDate: string;

  /** Base parking fee only (V2 semantic change: does NOT include sanctions). */
  totalSalary: number;

  basePrice: number;
  exceedPrice: number;
  totalPrice: number;

  paidAmount: number;
  outstandingAmount: number;

  quotedSanctions: number;
  requiredOvernightAmount: number;

  validExitDate: string;
  reasonCode: string;

  requiresOvernightPenalty: boolean;

  isExitValid: boolean;
  isValidForExit: boolean;
  isCollectByCashier: boolean;
}

export interface ValidateExitByVehicleNumberResponse {
  ticketId: string | null;
  vehicleNumber: string | null;
  ticketNumber: string | null;
  cardNumber: string | null;
  startDate: string | null;
  endDate: string | null;
  isValidForExit: boolean;
  reasonCode?: string;
  reasonMessage?: string;
  validExitDate?: string | null;
  requiresBasePayment?: boolean;
  requiresOvernightPenalty?: boolean;
  hasOutstandingSanctions?: boolean;
  outstandingAmount?: number;
  existingOperationId?: string | null;
  eligibility?: ExitEligibility | null;
  failureReasons?: ExitEligibilityFailure[];
}

export interface ValidateExitByTextRequest {
  text: string;
}

export interface ValidateExitByTextResponse {
  ticketId: string | null;
  inputText: string;
  matchType: 'QrCode' | 'QrCodeHex' | 'CardNumber' | 'VehicleNumber' | null;
  ticketNumber: string | null;
  cardNumber: string | null;
  vehicleNumber: string | null;
  startDate: string | null;
  endDate: string | null;
  isValidForExit: boolean;
  reasonCode?: string;
  reasonMessage?: string;
  validExitDate?: string | null;
  requiresBasePayment?: boolean;
  requiresOvernightPenalty?: boolean;
  hasOutstandingSanctions?: boolean;
  outstandingAmount?: number;
  existingOperationId?: string | null;
  eligibility?: ExitEligibility | null;
  failureReasons?: ExitEligibilityFailure[];
}

export interface TicketDetailsFilterRequest {
  pageNumber?: number;
  pageSize?: number;
  orderSort?: 'Newest' | 'Oldest';
  searchText?: string;
  fromDate?: string;
  toDate?: string;
  gateId?: string;
  isCollected?: boolean;
  isSubscriber?: boolean;
}

export interface TicketAttachmentDetailsDto {
  attachmentId: string;
  filePath: string;
}

export interface TicketDetailsItemDto {
  ticketId: string;
  startDate: string;
  endDate: string | null;
  price: number;
  exceedPrice: number;
  totalPrice: number;
  vehicleNumber: string | null;
  isCollected: boolean;
  collectedBy: string | null;
  collectedDate: string | null;
  uniqueCode: string;
  gateId: string;
  exitGateId: string | null;
  userId: string;
  isCashierCollected: boolean;
  isSubscriber: boolean;
  subscriberNationalId: string | null;
  cardNumber: string | null;
  attachments: TicketAttachmentDetailsDto[];
}
