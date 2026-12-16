export type GateOperationType = 'Entry' | 'Exit' | 'Manual' | 'LockCardButton';

export type GateOperationCompletionMode = 'Hardware' | 'Software';

export type GateOperationStatus =
  | 'Pending'
  | 'Published'
  | 'Acknowledged'
  | 'Completed'
  | 'Failed'
  | 'TimedOut'
  | 'Unknown';

export interface OpenGateRequest {
  controllerId: string;
  operationType: 'Entry' | 'Manual';
  ticketId?: string;
  requestId?: string;
}

export function generateGateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface GateOperationResponse {
  operationId: string;
  entryRequestId?: string | null;
  ticketId: string | null;
  gateId: string;

  commandId: string;
  controllerId: number;

  operationType: GateOperationType;
  status: GateOperationStatus;
  completionMode: GateOperationCompletionMode;

  isAcknowledged: boolean;
  ticketExited: boolean;
  archived: boolean;

  createdAtUtc: string;
  publishedAtUtc: string | null;
  acknowledgedAtUtc: string | null;
  completedAtUtc: string | null;

  ackStatusCode: number | null;

  retryAllowed: boolean;
  requiresReconciliation: boolean;
  reasonCode: string | null;
  reasonMessage?: string | null;
  isAutomaticVisitorEntry?: boolean;

  topic: string;
  payload: string;
}

export interface GateOperationListFilter {
  ticketId?: string | null;
  controllerId?: number | string | null;
  status?: GateOperationStatus | null;
}

export interface ReconcileNonExecutionRequest {
  evidence: string;
}

export interface PersistedGateOperationRef {
  gateId: string;
  controllerId: number | string | null;
  entryRequestId?: string | null;
  ticketId: string | null;
  operationId: string;
  operationType: GateOperationType;
  status: GateOperationStatus;
  completionMode?: GateOperationCompletionMode;
  updatedAtUtc: string;
}

export interface PendingExitRequest {
  requestId: string;
  ticketId: string;
  gateId: string;
  userId: string;
  createdAtUtc: string;
}

export function isUncertainHttpOutcome(err: any): boolean {
  if (!err) return false;
  const status = err?.status;
  return (
    status === 0 ||
    status === 408 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    err?.name === 'TimeoutError'
  );
}

const OPERATION_TYPE_MAP: Record<string, GateOperationType> = {
  '1': 'Entry',
  '2': 'Exit',
  '3': 'Manual',
  '4': 'LockCardButton',
  entry: 'Entry',
  exit: 'Exit',
  manual: 'Manual',
  lockcardbutton: 'LockCardButton',
};

const COMPLETION_MODE_MAP: Record<string, GateOperationCompletionMode> = {
  '0': 'Hardware',
  '1': 'Software',
  hardware: 'Hardware',
  software: 'Software',
};

const OPERATION_STATUS_MAP: Record<string, GateOperationStatus> = {
  '1': 'Pending',
  '2': 'Published',
  '3': 'Acknowledged',
  '4': 'Completed',
  '5': 'Failed',
  '6': 'TimedOut',
  '7': 'Unknown',
  pending: 'Pending',
  published: 'Published',
  acknowledged: 'Acknowledged',
  completed: 'Completed',
  failed: 'Failed',
  timedout: 'TimedOut',
  unknown: 'Unknown',
};

const STATUS_PROGRESSION_RANK: Record<GateOperationStatus, number> = {
  Pending: 1,
  Published: 2,
  Acknowledged: 3,
  Unknown: 4,
  TimedOut: 4,
  Failed: 4,
  Completed: 5,
};

export function normalizeGateOperationType(raw: unknown): GateOperationType {
  if (raw == null) return 'Manual';
  const key = String(raw).trim().toLowerCase();
  return OPERATION_TYPE_MAP[key] ?? 'Manual';
}

export function normalizeGateOperationCompletionMode(raw: unknown): GateOperationCompletionMode {
  if (raw == null) return 'Hardware';
  const key = String(raw).trim().toLowerCase();
  return COMPLETION_MODE_MAP[key] ?? 'Hardware';
}

export function normalizeGateOperationStatus(raw: unknown): GateOperationStatus {
  if (raw == null) return 'Unknown';
  const key = String(raw).trim().toLowerCase();
  return OPERATION_STATUS_MAP[key] ?? 'Unknown';
}

export function normalizeGateOperationResponse(raw: any): GateOperationResponse {
  const commandIdRaw = raw?.commandId ?? raw?.CommandId ?? '';
  const ackCodeRaw = raw?.ackStatusCode ?? raw?.AckStatusCode;

  return {
    operationId: String(raw?.operationId ?? raw?.OperationId ?? raw?.id ?? raw?.Id ?? ''),
    entryRequestId: raw?.entryRequestId ?? raw?.EntryRequestId ?? null,
    ticketId: raw?.ticketId ?? raw?.TicketId ?? null,
    gateId: String(raw?.gateId ?? raw?.GateId ?? ''),

    // Always preserve commandId as a decimal string (64-bit safe)
    commandId: commandIdRaw == null ? '' : String(commandIdRaw),
    controllerId: Number(raw?.controllerId ?? raw?.ControllerId ?? 0),

    operationType: normalizeGateOperationType(raw?.operationType ?? raw?.OperationType),
    status: normalizeGateOperationStatus(raw?.status ?? raw?.Status),
    completionMode: normalizeGateOperationCompletionMode(
      raw?.completionMode ?? raw?.CompletionMode,
    ),

    isAcknowledged: !!(raw?.isAcknowledged ?? raw?.IsAcknowledged),
    ticketExited: !!(raw?.ticketExited ?? raw?.TicketExited),
    archived: !!(raw?.archived ?? raw?.Archived),

    createdAtUtc: String(raw?.createdAtUtc ?? raw?.CreatedAtUtc ?? ''),
    publishedAtUtc: raw?.publishedAtUtc ?? raw?.PublishedAtUtc ?? null,
    acknowledgedAtUtc: raw?.acknowledgedAtUtc ?? raw?.AcknowledgedAtUtc ?? null,
    completedAtUtc: raw?.completedAtUtc ?? raw?.CompletedAtUtc ?? null,

    ackStatusCode:
      ackCodeRaw === null || ackCodeRaw === undefined || ackCodeRaw === ''
        ? null
        : Number(ackCodeRaw),

    retryAllowed: !!(raw?.retryAllowed ?? raw?.RetryAllowed),
    requiresReconciliation: !!(raw?.requiresReconciliation ?? raw?.RequiresReconciliation),
    reasonCode: raw?.reasonCode ?? raw?.ReasonCode ?? null,
    reasonMessage: raw?.reasonMessage ?? raw?.ReasonMessage ?? null,
    isAutomaticVisitorEntry: !!(raw?.isAutomaticVisitorEntry ?? raw?.IsAutomaticVisitorEntry),

    topic: String(raw?.topic ?? raw?.Topic ?? ''),
    payload: String(raw?.payload ?? raw?.Payload ?? ''),
  };
}

export function isSoftwareCompletionMode(
  op: Pick<GateOperationResponse, 'completionMode'> | null | undefined,
): boolean {
  return op?.completionMode === 'Software';
}

export function isTerminalGateOperationStatus(status: GateOperationStatus): boolean {
  return (
    status === 'Completed' ||
    status === 'Failed' ||
    status === 'TimedOut' ||
    status === 'Unknown'
  );
}

export function isFailedGateOperationStatus(status: GateOperationStatus): boolean {
  return status === 'Failed' || status === 'TimedOut';
}

export function isUnresolvedGateOperationStatus(status: GateOperationStatus): boolean {
  return status === 'Pending' || status === 'Published' || status === 'Acknowledged';
}

export function isInFlightGateOperationStatus(status: GateOperationStatus): boolean {
  return status === 'Pending' || status === 'Published' || status === 'Acknowledged';
}

export function isUncertainGateOutcome(status: GateOperationStatus): boolean {
  return status === 'Unknown';
}

export function isCompletedExitOperation(op: GateOperationResponse | null | undefined): boolean {
  return (
    !!op &&
    op.operationType === 'Exit' &&
    op.status === 'Completed' &&
    op.ticketExited &&
    op.archived
  );
}

export function isCompletedEntryOperation(op: GateOperationResponse | null | undefined): boolean {
  return !!op && op.operationType === 'Entry' && op.status === 'Completed';
}

export function shouldAcceptIncomingOperationState(
  existing: GateOperationResponse | undefined,
  incoming: GateOperationResponse,
  isAuthoritativeRest: boolean = false,
): boolean {
  if (!existing) return true;
  if (isAuthoritativeRest) return true;
  if (existing.operationId !== incoming.operationId) return true;

  const existingRank = STATUS_PROGRESSION_RANK[existing.status] ?? 0;
  const incomingRank = STATUS_PROGRESSION_RANK[incoming.status] ?? 0;

  if (existing.status === 'Completed' && incoming.status !== 'Completed') {
    return false;
  }

  return incomingRank >= existingRank;
}
