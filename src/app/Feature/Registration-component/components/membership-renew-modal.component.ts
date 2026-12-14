import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  FinancialOperationState,
  MembershipReceipt,
  RenewMembershipRequest,
  SubscriptionPlan,
} from '../../../Domain/Membership/membership-finance.models';
import { ParkingMembershipDto } from '../../../Domain/registration/registration-model';
import { LanguageService } from '../../../Services/i18n/language-service';
import { MembershipFinanceService } from '../../../Services/Membership/membership-finance.service';
import { MembershipRecoveryService } from '../../../Services/Membership/membership-recovery.service';
import {
  computeIndicativeRenewalPreview,
  formatCairoWallClock,
  formatEgp,
  formatSubscriptionDuration,
  generateRequestId,
  isCairoDateExpired,
} from '../../../Services/Membership/membership-date.util';
import { ErrorExtractorService } from '../../../Services/Shared/error-extractor.service';
import { ToastServices } from '../../../Services/Toster/toast-services';

@Component({
  selector: 'app-membership-renew-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './membership-renew-modal.component.html',
  styleUrl: './membership-renew-modal.component.css',
})
export class MembershipRenewModalComponent implements OnInit, OnChanges {
  public readonly lang = inject(LanguageService);
  private readonly financeSvc = inject(MembershipFinanceService);
  private readonly recoverySvc = inject(MembershipRecoveryService);
  private readonly errorExtractor = inject(ErrorExtractorService);
  private readonly toast = inject(ToastServices);

  @Input({ required: true }) membership!: ParkingMembershipDto;
  @Input() plans: SubscriptionPlan[] = [];
  @Input() loadingPlans = false;

  @Output() closed = new EventEmitter<void>();
  @Output() renewed = new EventEmitter<{ receipt: MembershipReceipt; planName: string }>();
  @Output() reloadRequested = new EventEmitter<{ plans?: boolean; memberships?: boolean }>();

  selectedPlanId = signal<string>('');
  paymentConfirmed = signal<boolean>(false);
  opState = signal<FinancialOperationState>('Reviewing');
  errorMessage = signal<string | null>(null);
  conflictNeedsRefresh = signal<boolean>(false);

  // Frozen confirmed payload & UUID for idempotent replay
  private activePayload = signal<RenewMembershipRequest | null>(null);
  private lastKnownEndDate: string | null = null;
  private lastQuoteKey: string | null = null;

  selectedPlan = computed<SubscriptionPlan | null>(() => {
    const id = this.selectedPlanId();
    if (!id) return null;
    return this.plans.find((p) => p.id === id) ?? null;
  });

  isExpired = computed(() => isCairoDateExpired(this.membership?.endDate));

  isFreePlan = computed(() => {
    const plan = this.selectedPlan();
    return !!plan && Number(plan.price ?? 0) === 0;
  });

  indicativePreview = computed(() => {
    const plan = this.selectedPlan();
    if (!plan || !this.membership) return null;
    return computeIndicativeRenewalPreview(
      this.membership.endDate,
      plan.durationType,
      plan.durationValue,
    );
  });

  isSubmitting = computed(() => this.opState() === 'Submitting');
  isOutcomeUnknown = computed(() => this.opState() === 'OutcomeUnknown');
  isFrozen = computed(() => this.isSubmitting() || this.isOutcomeUnknown());

  canSubmit = computed(() => {
    if (this.isFrozen() || this.loadingPlans) return false;
    const plan = this.selectedPlan();
    if (!plan || !this.membership?.endDate) return false;
    if (plan.price > 0 && !this.paymentConfirmed()) return false;
    return true;
  });

  ngOnInit(): void {
    this.initializeSelection();
    this.restorePendingIfAny();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['membership'] && this.membership) {
      if (this.lastKnownEndDate && this.lastKnownEndDate !== this.membership.endDate) {
        // Expiration changed after reload -> require fresh confirmation
        this.resetConfirmationAndQuote();
      }
      this.lastKnownEndDate = this.membership.endDate;
    }

    if (changes['plans'] && this.plans.length > 0) {
      const currentSelected = this.selectedPlan();
      if (!currentSelected && this.membership?.pricingSchemeId) {
        const match = this.plans.find((p) => p.id === this.membership.pricingSchemeId);
        if (match && !this.isFrozen()) {
          this.selectedPlanId.set(match.id);
        }
      } else if (currentSelected) {
        const nextQuoteKey = this.buildQuoteKey(currentSelected);
        if (this.lastQuoteKey && this.lastQuoteKey !== nextQuoteKey) {
          this.resetConfirmationAndQuote();
        }
        this.lastQuoteKey = nextQuoteKey;
      }
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.isSubmitting()) {
      this.onCancel();
    }
  }

  private initializeSelection(): void {
    this.lastKnownEndDate = this.membership?.endDate ?? null;
    if (this.membership?.pricingSchemeId) {
      const exists = this.plans.some((p) => p.id === this.membership.pricingSchemeId);
      if (exists) {
        this.selectedPlanId.set(this.membership.pricingSchemeId);
        const plan = this.plans.find((p) => p.id === this.membership.pricingSchemeId);
        this.lastQuoteKey = plan ? this.buildQuoteKey(plan) : null;
      }
    }
    this.paymentConfirmed.set(false);
    this.opState.set('Reviewing');
  }

  private restorePendingIfAny(): void {
    if (!this.membership?.id) return;
    const pendingList = this.recoverySvc.getPendingForCurrentActor('renew', this.membership.id);
    const pending = pendingList[pendingList.length - 1];
    if (pending && pending.canReplayFromStorage && pending.replayPayload) {
      const payload = pending.replayPayload as RenewMembershipRequest;
      this.activePayload.set(payload);
      this.selectedPlanId.set(payload.pricingSchemeId);
      this.paymentConfirmed.set(payload.paymentConfirmed);
      this.opState.set('OutcomeUnknown');
      this.errorMessage.set(this.unknownOutcomeMessage());
    }
  }

  onPlanChange(planId: string): void {
    if (this.isFrozen()) return;
    this.selectedPlanId.set(planId);
    const plan = this.selectedPlan();
    this.lastQuoteKey = plan ? this.buildQuoteKey(plan) : null;
    // Reset confirmation and discard any previous request ID on plan change
    this.paymentConfirmed.set(false);
    this.activePayload.set(null);
    this.errorMessage.set(null);
    this.conflictNeedsRefresh.set(false);
    this.opState.set(plan ? 'AwaitingConfirmation' : 'Reviewing');
  }

  onPaymentConfirmToggle(checked: boolean): void {
    if (this.isFrozen()) return;
    this.paymentConfirmed.set(checked);
    this.errorMessage.set(null);
  }

  submitRenewal(): void {
    if (!this.canSubmit()) return;
    const plan = this.selectedPlan();
    if (!plan) return;

    const isFree = Number(plan.price ?? 0) === 0;
    const payload: RenewMembershipRequest = {
      requestId: generateRequestId(),
      pricingSchemeId: plan.id,
      expectedAmount: isFree ? 0 : Number(plan.price),
      expectedDurationType: plan.durationType,
      expectedDurationValue: plan.durationValue,
      // CRITICAL: Copy raw endDate verbatim without timezone conversion (NEVER toISOString)
      expectedEndDate: this.membership.endDate,
      paymentConfirmed: isFree ? false : this.paymentConfirmed(),
    };

    this.activePayload.set(payload);
    this.recoverySvc.savePending({
      kind: 'renew',
      requestId: payload.requestId,
      targetId: this.membership.id,
      summaryLabel: `${this.membership.name} — ${plan.name}`,
      amount: payload.expectedAmount,
      replayPayload: payload,
      canReplayFromStorage: true,
    });

    this.dispatchRenewal(payload, false);
  }

  replayPendingRenewal(): void {
    const payload = this.activePayload();
    if (!payload || this.isSubmitting()) return;
    this.dispatchRenewal(payload, true);
  }

  dismissUnknownAndReload(): void {
    const payload = this.activePayload();
    if (payload) {
      this.recoverySvc.clearPending(payload.requestId);
    }
    this.activePayload.set(null);
    this.paymentConfirmed.set(false);
    this.errorMessage.set(null);
    this.opState.set('Reviewing');
    this.reloadRequested.emit({ plans: true, memberships: true });
  }

  onCancel(): void {
    if (this.isSubmitting()) return;
    this.closed.emit();
  }

  private dispatchRenewal(payload: RenewMembershipRequest, isReplay: boolean): void {
    this.opState.set('Submitting');
    this.errorMessage.set(null);
    this.conflictNeedsRefresh.set(false);

    this.financeSvc.renewMembership(this.membership.id, payload, true).subscribe({
      next: (receipt) => {
        this.recoverySvc.clearPending(payload.requestId);
        this.activePayload.set(null);
        this.opState.set('Succeeded');

        const planName =
          this.plans.find((p) => p.id === receipt.pricingSchemeId)?.name ??
          this.selectedPlan()?.name ??
          '';

        if (!isReplay) {
          this.toast.success(
            this.lang.isRTL()
              ? 'تم تجديد الاشتراك وتأكيد الدفع بنجاح'
              : 'Membership renewed and payment confirmed successfully',
          );
        }

        this.renewed.emit({ receipt, planName });
      },
      error: (err) => {
        this.handleRenewalError(err, payload);
      },
    });
  }

  private handleRenewalError(err: any, payload: RenewMembershipRequest): void {
    const status = err?.status ?? 0;
    const codes = this.errorExtractor.extractErrorCodes(err);

    // Uncertain transport / transient write / concurrency outcomes -> OutcomeUnknown (retain UUID!)
    const isUnknownOutcome =
      status === 0 ||
      status === 502 ||
      status === 503 ||
      status === 504 ||
      codes.includes('Membership.WriteFailed') ||
      codes.includes('Membership.ConcurrencyConflict') ||
      codes.includes('Membership.RequestIdConflict');

    if (isUnknownOutcome) {
      this.opState.set('OutcomeUnknown');
      const codeMsg = codes.length ? this.toast.getReasonMessage(codes[0], '') : '';
      this.errorMessage.set(codeMsg || this.unknownOutcomeMessage());
      return;
    }

    // Definitive business rejection -> clear pending recovery record and require fresh confirmation
    this.recoverySvc.clearPending(payload.requestId);
    this.activePayload.set(null);
    this.opState.set('DefinitivelyRejected');

    const stalePlanConflict =
      codes.includes('Membership.PriceMismatch') ||
      codes.includes('Membership.DurationMismatch') ||
      codes.includes('PricingScheme.NotFound');

    const staleExpiryConflict =
      codes.includes('Membership.RenewalConflict') ||
      codes.includes('Membership.ExpectedEndDateRequired') ||
      codes.includes('Membership.NotFound');

    if (stalePlanConflict || staleExpiryConflict) {
      this.paymentConfirmed.set(false);
      this.conflictNeedsRefresh.set(true);
      this.reloadRequested.emit({
        plans: stalePlanConflict,
        memberships: staleExpiryConflict,
      });
    }

    const localized =
      (codes.length ? this.toast.getReasonMessage(codes[0], '') : '') ||
      this.errorExtractor.extractErrorMessage(
        err,
        this.lang.isRTL() ? 'تعذر إتمام تجديد الاشتراك.' : 'Failed to renew membership.',
      );

    this.errorMessage.set(localized);
    this.toast.error(localized);
  }

  private resetConfirmationAndQuote(): void {
    if (this.isFrozen()) return;
    this.paymentConfirmed.set(false);
    this.activePayload.set(null);
  }

  private buildQuoteKey(plan: SubscriptionPlan): string {
    return `${plan.id}|${plan.price}|${plan.durationType}|${plan.durationValue}`;
  }

  currentPlanLabel(): string {
    if (this.membership?.pricingSchemeName) return this.membership.pricingSchemeName;
    const match = this.plans.find((p) => p.id === this.membership?.pricingSchemeId);
    return match?.name || this.membership?.pricingSchemeId || '—';
  }

  formatDate(raw: string | null | undefined): string {
    return formatCairoWallClock(raw, true);
  }

  formatAmount(amount: number | null | undefined): string {
    return formatEgp(amount, this.lang.current);
  }

  formatDuration(plan: SubscriptionPlan): string {
    return formatSubscriptionDuration(plan.durationType, plan.durationValue, this.lang.current);
  }

  unknownOutcomeMessage(): string {
    return this.lang.isRTL()
      ? 'تعذر التأكد من نتيجة العملية. لا تقم بتحصيل المبلغ مرة أخرى. يرجى استرجاع العملية الأصلية قبل بدء عملية جديدة.'
      : 'The operation outcome could not be confirmed. Do not collect payment again. Recover the original operation before starting another request.';
  }

  get activeRequestId(): string | null {
    return this.activePayload()?.requestId ?? null;
  }
}
