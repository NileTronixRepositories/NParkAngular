import { LocalPrintJobRequest } from './local-print.service';

export type TicketIssuanceUiState =
  | 'Idle'
  | 'CreatingTicket'
  | 'AwaitingEntryConfirmation'
  | 'PreparingPrint'
  | 'SubmittingPrint'
  | 'Completed'
  | 'PrintFailed'
  | 'PartialPrintFailure'
  | 'PrintOutcomeUnknown';

export type PrintPreparationIssue =
  | 'missing_qr_printer'
  | 'missing_receipt_printer'
  | 'invalid_qr_data';

export type PrintDocumentKind = 'qr' | 'receipt';

export interface IsolatedTicketPrintContext {
  readonly contextId: string;
  readonly entryRequestId: string | null;
  readonly ticketId: string | number;
  readonly ticketInfo: string | null;
  readonly vehicleNumber: string | null;
  readonly price: number | null;
  readonly createdAt: string | null;
  readonly isSubscriber: boolean;
  readonly qrData: string | null;
  readonly qrType: 'image' | 'text' | null;
  readonly gateNumber: string | number;
  readonly isExitGate: boolean;
  readonly qrPrinterName: string | null;
  readonly receiptPrinterName: string | null;
  readonly printQrRequired: boolean;
  readonly printReceiptRequired: boolean;
}

export interface PrintRecoveryRecord {
  readonly context: IsolatedTicketPrintContext;
  readonly retryJobs: LocalPrintJobRequest[];
  readonly pendingDocumentKinds: PrintDocumentKind[];
  readonly succeededJobNames: string[];
  readonly outcomeState: 'PrintFailed' | 'PartialPrintFailure' | 'PrintOutcomeUnknown';
  readonly message: string;
  readonly preparationIssues: PrintPreparationIssue[];
}

export function isTicketIssuanceProcessing(state: TicketIssuanceUiState): boolean {
  return (
    state === 'CreatingTicket' ||
    state === 'AwaitingEntryConfirmation' ||
    state === 'PreparingPrint' ||
    state === 'SubmittingPrint'
  );
}

export function isInitialPrintStage(state: TicketIssuanceUiState): boolean {
  return state === 'PreparingPrint' || state === 'SubmittingPrint';
}
