import { EntranceLeaf, PricingCatalog, pricingLabel } from '../../../Domain/Pricing/pricing-tree';
import { PricingTree } from '../../../Shared/pricing-tree/pricing-tree';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import {
  EntryRequestResponse,
  ParkingCardSummaryDto,
  isEntryRequestFailed,
  isEntryRequestInFlight,
  isEntryRequestIssued,
} from '../../../Domain/tickets/tickets.model';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  OperationalConfigErrorKind,
  OperationalConfigStatus,
} from '../../../Domain/parking-config/parking-config.model';
import {
  PrintRecoveryRecord,
  TicketIssuanceUiState,
  isTicketIssuanceProcessing,
} from '../../../Services/Print/ticket-issuance-ui.models';

export type LprMembershipStatus = 'idle' | 'checking' | 'subscriber' | 'non-subscriber' | 'error';

@Component({
  selector: 'app-issue-ticket-block-component',
  standalone: true,
  imports: [CommonModule, FormsModule, PricingTree],
  templateUrl: './issue-ticket-block-component.html',
  styleUrls: ['./issue-ticket-block-component.css'],
})
export class IssueTicketBlockComponent {
  @Input({ required: true }) t!: (key: string) => string;

  @Input() cardNumber: string = '';
  @Input() cardSummary: ParkingCardSummaryDto | null = null;
  @Input() adding = false;
  @Input() lprVehicleNumber: string | null = null;
  @Input() lprMembershipStatus: LprMembershipStatus = 'idle';
  @Input() lprCardNumber: string | null = null;
  @Input() selectedPricingSchemaId = '';
  @Input() pricingCatalog: PricingCatalog<EntranceLeaf> | null = null;
  @Input() pricingSchemasLoading = false;
  @Input() pricingSchemasError: string | null = null;
  @Input() showPricingSchemas = false;
  @Input() operationalConfigStatus: OperationalConfigStatus = 'Loading';
  @Input() operationalConfigError: string | null = null;
  @Input() operationalConfigErrorKind: OperationalConfigErrorKind | null = null;
  @Input() hasVehicleImages = false;
  @Input() showMissingLprVehicleHint = false;

  @Input() currentIssuedQr: string | null = null;
  @Input() currentIssuedQrType: 'image' | 'text' | null = null;

  @Input() lastIssuedTicketId: string | number | null = null;
  @Input() lastIssuedTicketInfo: string | null = null;
  @Input() lastIssuedVehicleNumber: string | null = null;
  @Input() lastIssuedPrice: number | null = null;
  @Input() lastIssuedCreatedAt: string | null = null;

  // PR #10 ACK-based Entry Request inputs
  @Input() activeEntryRequest: EntryRequestResponse | null = null;
  @Input() entryRequestRetrying = false;
  @Input() transportReplayAvailable = false;
  @Input() printRetryAvailable = false;
  @Input() printErrorMessage: string | null = null;
  @Input() issuanceUiState: TicketIssuanceUiState = 'Idle';
  @Input() issuanceCompletedWithoutPrint = false;
  @Input() reprintingActive = false;
  @Input() previousUnresolvedPrintRecovery: PrintRecoveryRecord | null = null;
  @Input() entryFailureMessage: string | null = null;
  @Input() entryErrorMessage: string | null = null;

  // Bug #2, #3, #5 inputs
  @Input() submissionOutcomeUnknown = false;
  @Input() entryStatusPanelDismissed = false;
  @Input() hasHiddenUnresolvedPaidRequest = false;
  @Input() entryRecoveryError: string | null = null;
  @Input() automaticEntryRequest: EntryRequestResponse | null = null;
  @Input() automaticEntryRetrying = false;
  @Input() automaticEntryFailureMessage: string | null = null;

  @Output() createTicketClicked = new EventEmitter<void>();
  @Output() clearCardSummaryClicked = new EventEmitter<Event>();
  @Output() selectedPricingSchemaIdChange = new EventEmitter<string>();
  @Output() retryOperationalConfigClicked = new EventEmitter<void>();
  @Output() reauthenticateOperationalConfigClicked = new EventEmitter<void>();
  @Output() retryPricingSchemasClicked = new EventEmitter<void>();
  @Output() retryEntryRequestClicked = new EventEmitter<void>();
  @Output() refreshEntryRequestClicked = new EventEmitter<void>();
  @Output() retryTransportSubmitClicked = new EventEmitter<void>();
  @Output() retryRecoveryClicked = new EventEmitter<void>();
  @Output() reopenUnresolvedPaidClicked = new EventEmitter<void>();
  @Output() reprintIssuedTicketClicked = new EventEmitter<void>();
  @Output() retryPreviousUnresolvedPrintClicked = new EventEmitter<void>();
  @Output() dismissPreviousUnresolvedPrintClicked = new EventEmitter<void>();
  @Output() clearEntryRequestClicked = new EventEmitter<void>();
  @Output() clearEntryErrorClicked = new EventEmitter<void>();
  @Output() retryAutomaticEntryClicked = new EventEmitter<void>();
  @Output() refreshAutomaticEntryClicked = new EventEmitter<void>();
  @Output() dismissAutomaticEntryClicked = new EventEmitter<void>();

  get isIssuanceProcessing(): boolean {
    return isTicketIssuanceProcessing(this.issuanceUiState);
  }

  get isIssuancePrintingStage(): boolean {
    return (
      this.issuanceUiState === 'PreparingPrint' ||
      this.issuanceUiState === 'SubmittingPrint'
    );
  }

  get isPrintOutcomeWarning(): boolean {
    return (
      this.issuanceUiState === 'PrintFailed' ||
      this.issuanceUiState === 'PartialPrintFailure' ||
      this.issuanceUiState === 'PrintOutcomeUnknown'
    );
  }

  get showUnifiedIssuanceBanner(): boolean {
    return this.issuanceUiState !== 'Idle';
  }

  get showIssuedReceiptCard(): boolean {
    return (
      !!this.lastIssuedTicketId ||
      (!!this.activeEntryRequest && !this.entryStatusPanelDismissed && this.isEntryIssued)
    );
  }

  get showStandaloneIssuanceBanner(): boolean {
    if (!this.showUnifiedIssuanceBanner) return false;
    if (this.issuanceUiState === 'Completed' && this.showIssuedReceiptCard) return false;
    return true;
  }

  get issuedReceiptHeadline(): string {
    if (this.issuanceUiState === 'Completed') {
      return this.unifiedIssuanceStatusMessage;
    }
    if (this.activeEntryRequest && !this.entryStatusPanelDismissed && this.isEntryIssued) {
      return this.entryStatusLabel;
    }
    return this.t('entry_status_completed');
  }

  get showStandaloneEntryError(): boolean {
    const message = this.entryErrorMessage?.trim();
    if (!message) return false;
    if (this.submissionOutcomeUnknown) return false;
    if (
      this.activeEntryRequest &&
      !this.entryStatusPanelDismissed &&
      this.isEntryFailed &&
      this.entryFailureMessage === message
    ) {
      return false;
    }
    return true;
  }

  get unifiedIssuanceStatusMessage(): string {
    switch (this.issuanceUiState) {
      case 'CreatingTicket':
        return this.t('issuance_state_creating');
      case 'AwaitingEntryConfirmation':
        return this.t('issuance_state_confirming');
      case 'PreparingPrint':
        return this.t('issuance_state_preparing_print');
      case 'SubmittingPrint':
        return this.t('issuance_state_submitting_print');
      case 'Completed':
        return this.issuanceCompletedWithoutPrint
          ? this.t('issuance_state_completed_no_print')
          : this.t('issuance_state_completed');
      case 'PrintFailed':
        return this.t('issuance_state_print_failed');
      case 'PartialPrintFailure':
        return this.t('issuance_state_partial_print_failed');
      case 'PrintOutcomeUnknown':
        return this.t('issuance_state_print_unknown');
      default:
        return '';
    }
  }

  get isEntryInFlight(): boolean {
    return isEntryRequestInFlight(this.activeEntryRequest);
  }

  get isEntryFailed(): boolean {
    return isEntryRequestFailed(this.activeEntryRequest);
  }

  get isEntryIssued(): boolean {
    return isEntryRequestIssued(this.activeEntryRequest);
  }

  get isAutomaticInFlight(): boolean {
    return isEntryRequestInFlight(this.automaticEntryRequest);
  }

  get isAutomaticFailed(): boolean {
    return isEntryRequestFailed(this.automaticEntryRequest);
  }

  get isAutomaticIssued(): boolean {
    return isEntryRequestIssued(this.automaticEntryRequest);
  }

  getStatusLabelFor(req: EntryRequestResponse | null): string {
    if (!req) return '';
    if (isEntryRequestIssued(req)) return this.t('entry_status_completed');
    switch (req.status) {
      case 'Pending':
        return this.t('entry_status_pending');
      case 'Published':
        return this.t('entry_status_published');
      case 'Acknowledged':
        return this.t('entry_status_acknowledged');
      case 'TimedOut':
        return this.t('entry_status_timed_out');
      case 'Unknown':
        return this.t('entry_status_unknown');
      case 'Failed':
        return this.t('entry_status_failed');
      default:
        return this.t('entry_status_pending');
    }
  }

  get entryStatusLabel(): string {
    return this.getStatusLabelFor(this.activeEntryRequest);
  }

  get automaticEntryStatusLabel(): string {
    return this.getStatusLabelFor(this.automaticEntryRequest);
  }

  get headerIdentifier(): string {
    return (
      this.lprVehicleNumber ||
      this.lprCardNumber?.trim() ||
      this.cardSummary?.cardNumber?.trim() ||
      this.cardNumber?.trim() ||
      ''
    );
  }

  get headerIdentifierLabel(): string {
    if (this.lprVehicleNumber?.trim()) return this.t('vehicle_number');
    return this.t('cardNumber');
  }

  get showVisitorOptions(): boolean {
    return (
      !this.cardSummary &&
      (this.lprMembershipStatus === 'idle' || this.lprMembershipStatus === 'non-subscriber')
    );
  }

  get shouldShowMissingLprVehicleHint(): boolean {
    return this.showMissingLprVehicleHint && !this.cardSummary;
  }

  get isOperationalConfigLoading(): boolean {
    return this.operationalConfigStatus === 'Loading';
  }

  get isOperationalConfigReady(): boolean {
    return this.operationalConfigStatus === 'Ready';
  }

  get isOperationalConfigError(): boolean {
    return this.operationalConfigStatus === 'Error';
  }

  get requiresReauthenticationForConfig(): boolean {
    return (
      this.operationalConfigErrorKind === 'Unauthorized' ||
      this.operationalConfigErrorKind === 'Forbidden' ||
      this.operationalConfigErrorKind === 'GateMismatch'
    );
  }

  get selectedPricingSchema() {
    return this.pricingCatalog?.byId.get(this.selectedPricingSchemaId);
  }

  get selectedPricingLabel(): string {
    const schema = this.selectedPricingSchema;
    if (!schema) return '';
    return pricingLabel(schema.name, this.pricingCatalog?.parentById.get(schema.id)?.name);
  }

  get selectedTariffAmount(): number | null {
    return this.selectedPricingSchema?.salary ?? null;
  }

  get isSelectedTariffFree(): boolean {
    return this.selectedTariffAmount !== null && Math.round(this.selectedTariffAmount * 100) === 0;
  }

  get canSubmitEntranceVisitorTicket(): boolean {
    if (!this.isOperationalConfigReady || this.adding) return false;
    if (!this.showPricingSchemas) return true;
    return (
      !this.pricingSchemasLoading && !this.pricingSchemasError &&
      this.lprMembershipStatus !== 'checking' && !!this.selectedPricingSchema &&
      this.selectedTariffAmount !== null &&
      this.selectedTariffAmount >= 0
    );
  }

  onCreateTicket(): void {
    if (this.adding || !this.canSubmitEntranceVisitorTicket) return;
    this.createTicketClicked.emit();
  }

  onClearCardSummary(event: Event): void {
    this.clearCardSummaryClicked.emit(event);
  }

  onPricingSchemaChange(value: string): void {
    if (this.pricingCatalog?.byId.has(value)) this.selectedPricingSchemaIdChange.emit(value);
  }


}
