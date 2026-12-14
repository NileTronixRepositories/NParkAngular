import { CollectDailyTicketsResponse } from './tickets.model';
import { CollectExceedTransactionsResponse } from '../TicketExceedTransaction/ticket-exceed-transaction.models';

export type SettlementPartStatus = 'collected' | 'empty' | 'failed';

export type CombinedExitSettlementStatus = 'collected' | 'partial' | 'empty' | 'failed';

export interface SettlementPartOutcome<T> {
  status: SettlementPartStatus;
  data: T | null;
  error: unknown | null;
  errorCode: string | null;
  errorMessage: string | null;
  isUncertainNetworkError: boolean;
}

export interface ExitGateSettlementResult {
  status: CombinedExitSettlementStatus;
  base: SettlementPartOutcome<CollectDailyTicketsResponse>;
  exceed: SettlementPartOutcome<CollectExceedTransactionsResponse>;
  /** Calculated exclusively from confirmed backend settlement responses */
  totalConfirmedAmount: number;
  baseConfirmedAmount: number;
  exceedConfirmedAmount: number;
  baseConfirmedCount: number;
  exceedConfirmedCount: number;
  baseTransactionId: string | null;
  exceedTransactionId: string | null;
}

export const TICKETS_NONE_TO_COLLECT_CODE = 'Tickets.NoneToCollect';

/**
 * Returns true ONLY when the error is specifically the backend empty-settlement
 * code `Tickets.NoneToCollect` — never for auth, network, or server failures.
 */
export function isNoneToCollectError(error: unknown, extractedCodes: string[]): boolean {
  const err = error as Record<string, any> | null | undefined;
  const status = typeof err?.['status'] === 'number' ? err['status'] : null;

  if (status === 0 || status === 401 || status === 403 || (status !== null && status >= 500)) {
    return false;
  }

  return extractedCodes.some(
    (code) => code.trim().toLowerCase() === TICKETS_NONE_TO_COLLECT_CODE.toLowerCase(),
  );
}

export function buildExitGateSettlementResult(
  base: SettlementPartOutcome<CollectDailyTicketsResponse>,
  exceed: SettlementPartOutcome<CollectExceedTransactionsResponse>,
): ExitGateSettlementResult {
  const baseCollected = base.status === 'collected';
  const exceedCollected = exceed.status === 'collected';
  const baseFailed = base.status === 'failed';
  const exceedFailed = exceed.status === 'failed';

  let status: CombinedExitSettlementStatus;
  if ((baseCollected || exceedCollected) && (baseFailed || exceedFailed)) {
    status = 'partial';
  } else if (baseCollected || exceedCollected) {
    status = 'collected';
  } else if (baseFailed || exceedFailed) {
    status = 'failed';
  } else {
    status = 'empty';
  }

  const baseConfirmedAmount = baseCollected ? Number(base.data?.totalPriceCollected ?? 0) : 0;
  const exceedConfirmedAmount = exceedCollected
    ? Number(exceed.data?.totalExceedAmountCollected ?? 0)
    : 0;
  const totalConfirmedAmount = Number((baseConfirmedAmount + exceedConfirmedAmount).toFixed(2));

  const baseConfirmedCount = baseCollected ? Number(base.data?.totalTicketsCollected ?? 0) : 0;
  const exceedConfirmedCount = exceedCollected
    ? Number(exceed.data?.totalTransactionsCollected ?? 0)
    : 0;

  const baseTransactionId =
    baseCollected && base.data?.transactionId ? String(base.data.transactionId) : null;
  const exceedTransactionId =
    exceedCollected && exceed.data?.collectionTransactionId
      ? String(exceed.data.collectionTransactionId)
      : null;

  return {
    status,
    base,
    exceed,
    totalConfirmedAmount,
    baseConfirmedAmount,
    exceedConfirmedAmount,
    baseConfirmedCount,
    exceedConfirmedCount,
    baseTransactionId,
    exceedTransactionId,
  };
}
