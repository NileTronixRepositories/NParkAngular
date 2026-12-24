import { PricingCatalog, currentPlanLabel, pricingLabel } from '../../../Domain/Pricing/pricing-tree';
import { PricingTree } from '../../../Shared/pricing-tree/pricing-tree';
import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  HostListener,
  OnInit,
  Output,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import {
  FinancialOperationState,
  MembershipReceipt,
  RenewMembershipRequest,
  SubscriptionPlan,
} from '../../../Domain/Membership/membership-finance.models';
import { ParkingMembershipDto, normalizeOptionalCardNumber } from '../../../Domain/registration/registration-model';
import { LanguageService } from '../../../Services/i18n/language-service';
import { AuthService } from '../../../Services/Auth/auth-service';
import { createMembershipPurchase } from '../../../Services/Membership/membership-purchase';
import { MembershipFinanceService } from '../../../Services/Membership/membership-finance.service';
import {
  MembershipRecoveryService,
  isUncertainFinancialOutcome,
} from '../../../Services/Membership/membership-recovery.service';
import {
  computeIndicativeRenewalPreview,
  formatCairoWallClock,
  formatEgp,
  formatSubscriptionDuration,
  isCairoDateExpired,
} from '../../../Services/Membership/membership-date.util';
import { ErrorExtractorService } from '../../../Services/Shared/error-extractor.service';
import { ToastServices } from '../../../Services/Toster/toast-services';

@Component({
  selector: 'app-membership-renew-modal',
  standalone: true,
  imports: [CommonModule, PricingTree],
  templateUrl: './membership-renew-modal.component.html',
  styleUrl: './membership-renew-modal.component.css',
})
export class MembershipRenewModalComponent implements OnInit {
  public readonly lang = inject(LanguageService);
  private readonly auth = inject(AuthService);
  private readonly financeSvc = inject(MembershipFinanceService);
  private readonly recoverySvc = inject(MembershipRecoveryService);
  private readonly errorExtractor = inject(ErrorExtractorService);
  private readonly toast = inject(ToastServices);

  // Signal Inputs (FE-04) so all derived pricing, duration & expiry computeds stay reactive
  readonly membership = input.required<ParkingMembershipDto>();
  readonly catalog = input<PricingCatalog<SubscriptionPlan> | null>(null);
  readonly plansError = input<string | null>(null);
  readonly loadingPlans = input<boolean>(false);

  @Output() closed = new EventEmitter<void>();
  @Output() renewed = new EventEmitter<{ receipt: MembershipReceipt; planName: string }>();
  @Output() reloadRequested = new EventEmitter<{ plans?: boolean; memberships?: boolean }>();

  selectedPlanId = signal<string>('');
  paymentConfirmed = signal<boolean>(false);
  opState = signal<FinancialOperationState>('Reviewing');
  errorMessage = signal<string | null>(null);
  conflictNeedsRefresh = signal<boolean>(false);
  membershipNotFound = signal<boolean>(false);
  verifyingHistory = signal<boolean>(false);
  verificationNote = signal<string | null>(null);

  // Frozen confirmed payload & UUID for idempotent replay (NEVER overwritten while frozen)
  private activePayload = signal<RenewMembershipRequest | null>(null);
  private lastQuoteSignature: string | null = null;
  private initializedDefaultPlan = false;

  selectedPlan = computed<SubscriptionPlan | null>(() => {
    const id = this.selectedPlanId();
    if (!id) return null;
    return this.catalog()?.byId.get(id) ?? null;
  });

  selectedPlanLabel = computed<string>(() => {
    const plan = this.selectedPlan();
    if (!plan) return '';
    return pricingLabel(plan.name, this.catalog()?.parentById.get(plan.id)?.name);
  });

  selectedPlanRemoved = computed<boolean>(() => {
    const id = this.selectedPlanId();
    return !!id && !this.plansError() && !this.loadingPlans() && !this.selectedPlan() && !this.isFrozen();
  });

  currentPlanLabel = computed(() => currentPlanLabel(this.membership(), this.catalog()));

  isExpired = computed(() => isCairoDateExpired(this.membership()?.endDate));

  isFreePlan = computed(() => {
    const plan = this.selectedPlan();
    return !!plan && Number(plan.price ?? 0) === 0;
  });

  indicativePreview = computed(() => {
    const plan = this.selectedPlan();
    const member = this.membership();
    if (!plan || !member?.endDate) return null;
    return computeIndicativeRenewalPreview(
      member.endDate,
      plan.durationType,
      plan.durationValue,
    );
  });

  isSubmitting = computed(() => this.opState() === 'Submitting');
  isOutcomeUnknown = computed(() => this.opState() === 'OutcomeUnknown');
  isFrozen = computed(() => this.isSubmitting() || this.isOutcomeUnknown());

  canSubmit = computed(() => {
    if (this.isFrozen() || this.loadingPlans() || this.membershipNotFound()) return false;
    const plan = this.selectedPlan();
    const member = this.membership();
    if (!plan || !member?.endDate) return false;
    if (plan.price > 0 && !this.paymentConfirmed()) return false;
    return true;
  });

  constructor() {
    // Reactive quote-change detection (FE-04):
    // Detects changes to pricingSchemeId, price, durationType, durationValue, plan removal, or endDate.
    effect(() => {
      const member = this.membership();
      const plansList = this.catalog()?.byId;
      const plan = this.selectedPlan();
      const frozen = this.isFrozen();

      untracked(() => {
        // Never overwrite or reset a frozen pending operation during background refresh (FIX-035)
        if (frozen) return;

        // Initial default plan selection if plans arrive asynchronously
        if (!this.initializedDefaultPlan && !this.selectedPlanId() && plansList?.size) {
          this.initializedDefaultPlan = true;
          if (member?.pricingSchemeId) {
            const match = plansList.get(member.pricingSchemeId);
            if (match) {
              this.selectedPlanId.set(match.id);
              this.lastQuoteSignature = this.buildQuoteSignature(member, match);
              return;
            }
          }
        }

        const nextSignature = this.buildQuoteSignature(member, plan);
        if (this.lastQuoteSignature !== null && this.lastQuoteSignature !== nextSignature) {
          // Material quote change (price, duration, plan removal, or membership expiry) -> reset confirmation
          this.paymentConfirmed.set(false);
          this.activePayload.set(null);
        }
        this.lastQuoteSignature = nextSignature;
      });
    });
  }

  ngOnInit(): void {
    this.initializeSelection();
    this.restorePendingIfAny();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.isSubmitting()) {
      this.onCancel();
    }
  }

  private initializeSelection(): void {
    const member = this.membership();
    const plansList = this.catalog()?.byId;
    if (member?.pricingSchemeId && plansList?.size) {
      const match = plansList.get(member.pricingSchemeId) ?? null;
      if (match) {
        this.initializedDefaultPlan = true;
        this.selectedPlanId.set(match.id);
        this.lastQuoteSignature = this.buildQuoteSignature(member, match);
      }
    }
    this.paymentConfirmed.set(false);
    this.opState.set('Reviewing');
  }

  private restorePendingIfAny(): void {
    const memberId = this.membership()?.id;
    if (!memberId) return;
    const pendingList = this.recoverySvc.getPendingForCurrentActor('renew', memberId);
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
    if (this.isFrozen() || this.loadingPlans() || this.selectedPlanId() === planId ||
        !this.catalog()?.byId.has(planId)) return;
    this.selectedPlanId.set(planId);
    const plan = this.selectedPlan();
    this.lastQuoteSignature = this.buildQuoteSignature(this.membership(), plan);
    // Reset confirmation and discard any previous non-frozen payload on plan change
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
    const member = this.membership();
    if (!plan || !member) return;

    const payload: RenewMembershipRequest = {
      ...createMembershipPurchase(plan, this.paymentConfirmed()),
      // Preserve the server's Cairo wall time and fractional seconds for concurrency checks.
      expectedEndDate: member.endDate,
    };

    this.activePayload.set(payload);
    this.recoverySvc.savePending({
      kind: 'renew',
      requestId: payload.requestId,
      targetId: member.id,
      summaryLabel: `${member.name} — ${plan.name}`,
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

  /**
   * Authoritatively searches individual membership history for the exact unresolved requestId.
   * Only clears recovery state if the backend confirms that exact requestId persisted.
   */
  verifyPendingRenewalInHistory(): void {
    const payload = this.activePayload();
    const member = this.membership();
    if (!payload || !member?.id || this.verifyingHistory() || this.isSubmitting()) return;

    this.verifyingHistory.set(true);
    this.verificationNote.set(null);

    this.financeSvc
      .getMembershipHistory(member.id, { pageNumber: 1, pageSize: 100 })
      .subscribe({
        next: (page) => {
          this.verifyingHistory.set(false);
          const matched = page.data.find((item) => item.requestId === payload.requestId);

          if (matched) {
            this.recoverySvc.clearPending(payload.requestId);
            this.activePayload.set(null);
            this.opState.set('Succeeded');
            this.verificationNote.set(null);

            const receipt: MembershipReceipt = {
              membershipId: matched.membershipId,
              historyId: matched.historyId,
              transactionId: matched.transactionId,
              requestId: matched.requestId,
              pricingSchemeId: matched.pricingSchemeId,
              previousEndDate: matched.previousEndDate,
              periodStartDate: matched.periodStartDate,
              newEndDate: matched.newEndDate,
              amount: matched.pricingSchemePrice,
              paymentConfirmed: matched.pricingSchemePrice > 0,
              settlementStatus: matched.transactionId ? 'Unsettled' : 'NotApplicable',
            };

            this.renewed.emit({ receipt, planName: matched.pricingSchemeName });
            return;
          }

          // Absence does NOT prove failure — keep recovery lock active!
          this.verificationNote.set(
            this.lang.isRTL()
              ? 'لم يتم العثور على معرّف الطلب في سجل الاشتراك بعد. يرجى استخدام استرجاع العملية الأصلية بدلاً من بدء تجديد جديد.'
              : 'Request ID was not matched in membership history. Do not start a new renewal; replay the original request to confirm its authoritative outcome.',
          );
        },
        error: () => {
          this.verifyingHistory.set(false);
          this.verificationNote.set(
            this.lang.isRTL()
              ? 'تعذر التحقق من سجل الاشتراك حالياً. تبقى العملية الأصلية محفوظة للاسترجاع الآمن.'
              : 'Could not query membership history right now. The original operation remains safely locked for replay.',
          );
        },
      });
  }

  /**
   * Closing the modal NEVER clears an unresolved recovery record (FE-02).
   * Re-opening the modal for this membership restores the exact pending operation.
   */
  onCancel(): void {
    if (this.isSubmitting()) return;
    this.closed.emit();
  }

  private dispatchRenewal(payload: RenewMembershipRequest, isReplay: boolean): void {
    this.opState.set('Submitting');
    this.errorMessage.set(null);
    this.verificationNote.set(null);
    this.conflictNeedsRefresh.set(false);

    this.financeSvc.renewMembership(this.membership().id, payload, true).subscribe({
      next: (receipt) => {
        this.recoverySvc.clearPending(payload.requestId);
        this.activePayload.set(null);
        this.opState.set('Succeeded');

        const planName =
          this.catalog()?.byId.get(receipt.pricingSchemeId)?.name ??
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
    const codes = this.errorExtractor.extractErrorCodes(err);

    // Uncertain transport, 5xx, auth/scope error, or retryable conflict -> keep recovery record intact!
    if (isUncertainFinancialOutcome(err, codes)) {
      this.opState.set('OutcomeUnknown');
      const codeMsg = codes.length ? this.toast.getReasonMessage(codes[0], '') : '';
      this.errorMessage.set(codeMsg || this.unknownOutcomeMessage());
      return;
    }

    // Definitive business rejection -> clear pending recovery record and allow fresh confirmation
    this.recoverySvc.clearPending(payload.requestId);
    this.activePayload.set(null);
    this.opState.set('DefinitivelyRejected');

    if (codes.includes('Membership.NotFound')) {
      this.membershipNotFound.set(true);
    }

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

  private buildQuoteSignature(
    member: ParkingMembershipDto | undefined,
    plan: SubscriptionPlan | null,
  ): string {
    const memberPart = `${member?.id ?? ''}|${member?.endDate ?? ''}`;
    const planPart = plan
      ? `${plan.id}|${plan.price}|${plan.durationType}|${plan.durationValue}`
      : 'NONE';
    return `${memberPart}::${planPart}`;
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
      ? 'تعذر التأكد من نتيجة العملية. لا تقم بتحصيل المبلغ مرة أخرى. يرجى استرجاع العملية الأصلية قبل بدء عملية مالية جديدة.'
      : 'The operation outcome could not be confirmed. Do not collect payment again. Recover the original operation before starting another financial request.';
  }

  get canViewHistory(): boolean {
    return this.auth.hasPermission('ReadMembershipHistory');
  }

  get memberCardDisplay(): string {
    return (
      normalizeOptionalCardNumber(this.membership()?.cardNumber) ??
      (this.lang.isRTL() ? 'غير مرتبط بكارت' : 'Not assigned')
    );
  }

  get hasAssignedCard(): boolean {
    return normalizeOptionalCardNumber(this.membership()?.cardNumber) !== null;
  }

  get activeRequestId(): string | null {
    return this.activePayload()?.requestId ?? null;
  }

  get frozenPayload(): RenewMembershipRequest | null {
    return this.activePayload();
  }
}
