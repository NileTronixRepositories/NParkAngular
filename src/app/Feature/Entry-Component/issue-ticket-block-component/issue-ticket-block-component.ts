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

type LprMembershipStatus = 'idle' | 'checking' | 'subscriber' | 'non-subscriber' | 'error';

@Component({
  selector: 'app-issue-ticket-block-component',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './issue-ticket-block-component.html',
  styleUrls: ['./issue-ticket-block-component.css'],
})
export class IssueTicketBlockComponent {
  @Input({ required: true }) t!: (key: string) => string;
  @Input() isRTL = false;

  @Input() cardNumber: string = '';
  @Input() cardSummary: ParkingCardSummaryDto | null = null;
  @Input() adding = false;
  @Input() lprVehicleNumber: string | null = null;
  @Input() lprMembershipStatus: LprMembershipStatus = 'idle';
  @Input() lprCardNumber: string | null = null;
  @Input() selectedPricingSchemaId = '';
  @Input() pricingSchemas: {
    id: string;
    name: string;
    description?: string | null;
    salary?: number | null;
  }[] = [];
  @Input() pricingSchemasLoading = false;
  @Input() showPricingSchemas = true;
  @Input() hasVehicleImages = false;
  @Input() showMissingLprVehicleHint = false;

  @Input() currentIssuedQr: string | null = null;
  @Input() currentIssuedQrType: 'image' | 'text' | null = null;

  @Input() lastIssuedTicketId: string | number | null = null;
  @Input() lastIssuedTicketInfo: string | null = null;
  @Input() lastIssuedVehicleNumber: string | null = null;
  @Input() lastIssuedPrice: number | null = null;
  @Input() lastIssuedCreatedAt: string | null = null;
  @Input() lastIssuedCollected: boolean = false;
  @Input() cashierConfirming: boolean = false;

  // PR #10 ACK-based Entry Request inputs
  @Input() activeEntryRequest: EntryRequestResponse | null = null;
  @Input() entryRequestRetrying = false;
  @Input() transportReplayAvailable = false;
  @Input() printRetryAvailable = false;
  @Input() printErrorMessage: string | null = null;
  @Input() entryFailureMessage: string | null = null;

  // Bug #2, #3, #5 inputs
  @Input() submissionOutcomeUnknown = false;
  @Input() entryStatusPanelDismissed = false;
  @Input() hasHiddenUnresolvedPaidRequest = false;
  @Input() entryRecoveryError: string | null = null;
  @Input() automaticEntryRequest: EntryRequestResponse | null = null;
  @Input() automaticEntryRetrying = false;
  @Input() automaticEntryFailureMessage: string | null = null;

  @Output() createTicketClicked = new EventEmitter<void>();
  @Output() confirmCashierClicked = new EventEmitter<void>();
  @Output() clearCardSummaryClicked = new EventEmitter<Event>();
  @Output() selectedPricingSchemaIdChange = new EventEmitter<string>();
  @Output() retryEntryRequestClicked = new EventEmitter<void>();
  @Output() refreshEntryRequestClicked = new EventEmitter<void>();
  @Output() retryTransportSubmitClicked = new EventEmitter<void>();
  @Output() confirmUnresolvedSubmissionClicked = new EventEmitter<void>();
  @Output() retryRecoveryClicked = new EventEmitter<void>();
  @Output() reopenUnresolvedPaidClicked = new EventEmitter<void>();
  @Output() reprintIssuedTicketClicked = new EventEmitter<void>();
  @Output() clearEntryRequestClicked = new EventEmitter<void>();
  @Output() retryAutomaticEntryClicked = new EventEmitter<void>();
  @Output() refreshAutomaticEntryClicked = new EventEmitter<void>();
  @Output() dismissAutomaticEntryClicked = new EventEmitter<void>();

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
      this.lprVehicleNumber?.trim() ||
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

  get shouldShowMissingLprVehicleHint(): boolean {
    return this.showMissingLprVehicleHint && !this.cardSummary;
  }

  qrDataUrl(text: string): string {
    return `data:text/plain,${encodeURIComponent(text ?? '')}`;
  }

  onCreateTicket(): void {
    if (this.adding) return;
    this.createTicketClicked.emit();
  }

  onConfirmCashier(): void {
    if (!this.lastIssuedTicketId || this.lastIssuedCollected || this.cashierConfirming) return;
    this.confirmCashierClicked.emit();
  }

  onClearCardSummary(event: Event): void {
    this.clearCardSummaryClicked.emit(event);
  }

  onPricingSchemaChange(value: string): void {
    this.selectedPricingSchemaIdChange.emit(value);
  }
}
