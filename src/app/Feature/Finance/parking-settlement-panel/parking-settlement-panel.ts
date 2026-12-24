import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { finalize } from 'rxjs/operators';
import {
  ConfirmGateSettlementRequest,
  FinanceOperationState,
  GateOutstandingBalance,
  GatePayment,
  GatePaymentMetadata,
  GateSettlementItem,
  GateSettlementPreview,
  GateSettlementReceipt,
  MAX_FINANCE_EXPLORER_SPAN_DAYS,
  ParkingSettlementReceipt,
  PendingGateSettlementRecovery,
  SettlementExplorerReceiptRow,
  formatMoney,
  isPositiveMoney,
  isUncertainFinanceHttpOutcome,
  moneyEquals,
  validateFinanceDateRange,
} from '../../../Domain/finance/finance.models';
import { FinanceRequestOptions, FinanceService } from '../../../Services/Finance/finance.service';
import { FinanceRecoveryService } from '../../../Services/Finance/finance-recovery.service';
import { AuthService } from '../../../Services/Auth/auth-service';
import { LanguageService } from '../../../Services/i18n/language-service';
import { I18N_DICT } from '../../../Services/i18n/i18n.tokens';
import { TranslatePipePipe } from '../../../Services/i18n/translate-pipe-pipe';
import { ErrorExtractorService } from '../../../Services/Shared/error-extractor.service';
import { ToastServices } from '../../../Services/Toster/toast-services';
import { TicketPrintService } from '../../../Services/Print/ticket-print.service';
import { DashboardHubService } from '../../../Services/OverView/dashboard-hub.service';
import { GateType } from '../../../Domain/Auth/auth.models';
import {
  formatBusinessDate,
  formatUtcInCairo,
  generateRequestId,
} from '../../../Services/Membership/membership-date.util';
import { FINANCE_V2_I18N } from '../finance.i18n';

export type SettlementPanelTab = 'drawer' | 'history';

@Component({
  selector: 'app-parking-settlement-panel',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslatePipePipe],
  templateUrl: './parking-settlement-panel.html',
  styleUrl: './parking-settlement-panel.css',
  providers: [
    {
      provide: I18N_DICT,
      useValue: FINANCE_V2_I18N,
    },
  ],
})
export class ParkingSettlementPanelComponent implements OnInit, OnChanges, OnDestroy {
  readonly lang = inject(LanguageService);
  private readonly financeSvc = inject(FinanceService);
  private readonly recoverySvc = inject(FinanceRecoveryService);
  private readonly auth = inject(AuthService);
  private readonly errorExtractor = inject(ErrorExtractorService);
  private readonly toast = inject(ToastServices);
  private readonly ticketPrint = inject(TicketPrintService);
  private readonly dashboardHub = inject(DashboardHubService);

  /** Optional temporary supervisor JWT (when launched from Entry/Exit gate modal without touching cashier auth). */
  @Input() supervisorToken: string | null = null;
  @Input() supervisorUserId: string | null = null;
  @Input() supervisorName: string | null = null;
  @Input() gateId: string | null = null;
  @Input() gateNumber: string | number | null = null;
  @Input() gateType: number | string | null = null;
  @Input() compact = false;
  @Input() gateQuickMode = false;
  @Input() preferredEmployeeUserId: string | null = null;
  @Input() canSettleParking = true;
  @Input() canReadMemberships = false;
  @Input() userDirectory: ReadonlyMap<string, string> = new Map();
  @Input() gateDirectory: ReadonlyMap<string, string> = new Map();
  @Input() paymentMetaDirectory: ReadonlyMap<string, GatePaymentMetadata> = new Map();
  @Input() gateOverview: GateOutstandingBalance | null = null;
  @Input() receiptPrinterName: string | null = null;
  @Input() printReceiptEnabled = true;
  @Input() autoPrintReceipt = false;

  @Output() receiptConfirmed = new EventEmitter<GateSettlementReceipt>();
  @Output() reauthRequired = new EventEmitter<void>();
  @Output() closeRequested = new EventEmitter<void>();
  @Output() stepChanged = new EventEmitter<'review' | 'receipt'>();
  @Output() submittingChange = new EventEmitter<boolean>();

  readonly dir = computed(() => this.lang.dir());
  readonly isRTL = computed(() => this.lang.isRTL());

  // ==================== OPERATION STATE MACHINE (WP H4, J) ====================
  operationState = signal<FinanceOperationState>('Idle');
  activeTab = signal<SettlementPanelTab>('drawer');

  // ==================== WHOLE-DRAWER PREVIEW (WP H) ====================
  previewLoading = signal(false);
  previewError = signal<string | null>(null);
  previewResult = signal<GateSettlementPreview | null>(null);
  snapshotRefreshNotice = signal<string | null>(null);
  physicalHandoverConfirmed = signal(false);
  submittingSettlement = signal(false);
  confirmationError = signal<string | null>(null);

  // ==================== DRAWER PAYMENT DETAILS (WP F, G1) ====================
  detailsLoading = signal(false);
  detailsError = signal<string | null>(null);
  drawerBalance = signal<GateOutstandingBalance | null>(null);
  filterEmployeeUserId = signal<string>('');
  detailsPage = signal(1);
  detailsTotalPages = computed(() => {
    const tx = this.drawerBalance()?.transactions;
    if (!tx) return 1;
    return Math.max(1, Math.ceil(tx.totalItems / Math.max(1, tx.pageSize)));
  });

  // ==================== RECOVERY & UNIFIED RECEIPT (WP I, J) ====================
  pendingRecovery = signal<PendingGateSettlementRecovery | null>(null);
  checkingPendingRequest = signal(false);
  recoveryInfoMessage = signal<string | null>(null);
  confirmedReceipt = signal<GateSettlementReceipt | null>(null);
  showReceiptModal = signal(false);
  receiptPrintState = signal<
    'idle' | 'printing' | 'printed' | 'failed' | 'unknown' | 'missing_printer'
  >('idle');
  receiptPrintMessage = signal<string | null>(null);

  // ==================== HISTORY TAB (WP I3 — Unified + Legacy Component Access) ====================
  historyMode = signal<'unified' | 'legacyReceipts'>('unified');
  historyLoading = signal(false);
  historyError = signal<string | null>(null);
  historyRows = signal<GateSettlementReceipt[]>([]);
  historyTotalAmount = signal<number | null>(null);
  historyTransactionCount = signal<number | null>(null);
  historyPage = signal(1);
  historyPageSize = signal(25);
  historyTotalItems = signal<number | null>(null);
  historyTotalPages = computed(() =>
    Math.max(1, Math.ceil((this.historyTotalItems() ?? 0) / this.historyPageSize())),
  );
  historyFrom = signal<string>('');
  historyTo = signal<string>('');

  legacyLoading = signal(false);
  legacyError = signal<string | null>(null);
  legacyReceipts = signal<SettlementExplorerReceiptRow[]>([]);
  legacyPage = signal(1);
  legacyTotalItems = signal<number | null>(null);
  legacyTotalPages = computed(() =>
    Math.max(1, Math.ceil((this.legacyTotalItems() ?? 0) / this.historyPageSize())),
  );

  detailReceipt = signal<GateSettlementReceipt | null>(null);
  legacyDetailReceipt = signal<ParkingSettlementReceipt | null>(null);
  detailLoading = signal(false);

  // ==================== QUICK MODE UI STATE ====================
  quickShowItems = signal(false);
  quickCopiedKey = signal<string | null>(null);
  private quickCopyTimer: ReturnType<typeof setTimeout> | null = null;

  isQuickReceiptView = computed(
    () => this.gateQuickMode && this.showReceiptModal() && !!this.confirmedReceipt(),
  );

  private activeContextVersion = 0;
  private previewSub?: Subscription;
  private detailsSub?: Subscription;
  private confirmationSub?: Subscription;
  private recoverySub?: Subscription;
  private historySub?: Subscription;
  private legacySub?: Subscription;
  private detailSub?: Subscription;
  private printSub?: Subscription;
  private autoPrintedSettlementIds = new Set<string>();

  // ==================== AUTHORIZATION & BLOCKING COMPUTEDS (WP G3, H5) ====================

  effectiveSupervisorUserId(): string {
    if (this.supervisorToken) {
      return String(this.supervisorUserId ?? '').trim();
    }
    return String(this.auth.userId || this.auth.userName || '').trim();
  }

  effectiveGateId(): string {
    if (this.supervisorToken) {
      return String(this.gateId ?? '').trim();
    }
    return String(this.auth.getGateId() ?? '').trim();
  }

  get canSubmitWholeDrawerSettlement(): boolean {
    if (!this.canSettleParking) return false;
    if (this.supervisorToken) {
      return !!this.effectiveSupervisorUserId() && !!this.effectiveGateId();
    }
    return this.auth.canAccessUnifiedGateSettlement && !!this.effectiveGateId();
  }

  get isSelectionFrozen(): boolean {
    return (
      !!this.pendingRecovery() ||
      this.submittingSettlement() ||
      this.operationState() === 'OutcomeUnknown' ||
      this.operationState() === 'Submitting'
    );
  }

  get hasSanctionsInDrawer(): boolean {
    const p = this.previewResult();
    const b = this.drawerBalance();
    return (
      (p?.sanctionAmount ?? 0) > 0 ||
      (p?.sanctionCount ?? 0) > 0 ||
      (b?.sanctionAmount ?? 0) > 0 ||
      (b?.sanctionCount ?? 0) > 0 ||
      Number(this.gateType) === GateType.Exit
    );
  }

  get previewScopeMismatch(): boolean {
    const p = this.previewResult();
    const gid = this.effectiveGateId();
    if (!p || !gid) return false;
    return p.gateId.trim().toLowerCase() !== gid.toLowerCase();
  }

  get isDrawerEmpty(): boolean {
    const p = this.previewResult();
    if (!p) return false;
    return (
      p.transactionCount === 0 ||
      p.totalPaymentCount === 0 ||
      !isPositiveMoney(p.totalOutstandingAmount)
    );
  }

  get isDrawerBlockedByReview(): boolean {
    const p = this.previewResult();
    if (!p) return false;
    return p.reviewCount > 0 || p.reviewAmount > 0;
  }

  get canConfirmPreview(): boolean {
    const preview = this.previewResult();
    if (!this.canSubmitWholeDrawerSettlement) return false;
    if (!preview) return false;
    if (!preview.canSettle) return false;
    if (this.isDrawerBlockedByReview) return false;
    if (this.isDrawerEmpty) return false;
    if (this.previewScopeMismatch) return false;
    if (!preview.snapshotToken?.trim()) return false;
    if (!this.physicalHandoverConfirmed()) return false;
    if (this.submittingSettlement()) return false;
    if (this.pendingRecovery()) return false;
    return true;
  }

  get activeScopeOptions(): FinanceRequestOptions {
    return {
      token: this.supervisorToken || undefined,
      skipErrorToast: true,
    };
  }

  t(key: string): string {
    return this.lang.translate(FINANCE_V2_I18N, key);
  }

  ngOnInit(): void {
    this.onScopeChanged();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (
      ['supervisorToken', 'supervisorUserId', 'gateId'].some(
        (key) => changes[key] && !changes[key].firstChange,
      )
    ) {
      this.onScopeChanged();
    }
  }

  ngOnDestroy(): void {
    this.activeContextVersion++;
    this.confirmationSub?.unsubscribe();
    this.recoverySub?.unsubscribe();
    this.printSub?.unsubscribe();
    this.supervisorToken = null;
    this.cancelInFlightReads();
    if (this.quickCopyTimer) {
      clearTimeout(this.quickCopyTimer);
      this.quickCopyTimer = null;
    }
  }

  // ==================== SCOPE LIFECYCLE ====================

  private onScopeChanged(): void {
    this.activeContextVersion += 1;
    this.cancelInFlightReads();
    this.previewResult.set(null);
    this.previewError.set(null);
    this.snapshotRefreshNotice.set(null);
    this.drawerBalance.set(null);
    this.detailsError.set(null);
    this.filterEmployeeUserId.set('');
    this.detailsPage.set(1);
    this.physicalHandoverConfirmed.set(false);
    this.confirmationError.set(null);
    this.confirmedReceipt.set(null);
    this.showReceiptModal.set(false);
    this.detailReceipt.set(null);
    this.legacyDetailReceipt.set(null);
    this.historyRows.set([]);
    this.legacyReceipts.set([]);
    this.recoveryInfoMessage.set(null);
    this.quickShowItems.set(false);
    this.resetReceiptPrintState();
    this.stepChanged.emit('review');

    this.restorePendingRecovery();
    this.loadPreview();
    this.loadDrawerBalance();
    if (!this.gateQuickMode) {
      this.loadHistory();
    }
  }

  private cancelInFlightReads(): void {
    this.previewSub?.unsubscribe();
    this.detailsSub?.unsubscribe();
    this.historySub?.unsubscribe();
    this.legacySub?.unsubscribe();
    this.detailSub?.unsubscribe();
    this.previewLoading.set(false);
    this.detailsLoading.set(false);
    this.historyLoading.set(false);
    this.legacyLoading.set(false);
    this.detailLoading.set(false);
  }

  private restorePendingRecovery(): void {
    const scope = this.currentActorScope();
    if (!scope) {
      this.pendingRecovery.set(null);
      this.operationState.set('Idle');
      return;
    }

    const latest = this.recoverySvc.getLatestPendingGateSettlement(scope);
    if (latest) {
      this.pendingRecovery.set(latest);
      this.operationState.set('OutcomeUnknown');
    } else {
      this.pendingRecovery.set(null);
      this.operationState.set('Reviewing');
    }
  }

  private currentActorScope(): { actorId: string; gateId: string } | null {
    const actorId = this.effectiveSupervisorUserId();
    const gateId = this.effectiveGateId();
    if (!actorId || !gateId) return null;
    return { actorId, gateId };
  }

  // ==================== TAB & REFRESH CONTROLS ====================

  switchTab(tab: SettlementPanelTab): void {
    this.activeTab.set(tab);
    if (tab === 'drawer') {
      this.loadPreview();
      this.loadDrawerBalance();
    } else if (tab === 'history') {
      if (this.historyMode() === 'unified') {
        this.loadHistory();
      } else {
        this.loadLegacyReceipts();
      }
    }
  }

  refreshAll(): void {
    if (this.isSelectionFrozen) return;
    this.snapshotRefreshNotice.set(null);
    this.loadPreview();
    this.loadDrawerBalance();
    if (this.activeTab() === 'history') {
      if (this.historyMode() === 'unified') {
        this.loadHistory();
      } else {
        this.loadLegacyReceipts();
      }
    }
  }

  // ==================== PREVIEW & DRAWER DETAILS (WP F, H) ====================

  loadPreview(): void {
    const gid = this.effectiveGateId();
    if (!gid) return;

    this.previewSub?.unsubscribe();
    this.previewLoading.set(true);
    this.previewError.set(null);
    this.physicalHandoverConfirmed.set(false);
    if (!this.pendingRecovery()) {
      this.operationState.set('Previewing');
    }

    const ver = this.activeContextVersion;
    this.previewSub = this.financeSvc
      .previewGateSettlement(this.activeScopeOptions)
      .pipe(
        finalize(() => {
          if (ver === this.activeContextVersion) {
            this.previewLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (preview) => {
          if (ver !== this.activeContextVersion) return;
          this.previewResult.set(preview);
          if (!this.pendingRecovery()) {
            this.operationState.set(
              preview.canSettle && preview.reviewCount === 0 && preview.transactionCount > 0
                ? 'AwaitingConfirmation'
                : 'Reviewing',
            );
          }
        },
        error: (err) => {
          if (ver !== this.activeContextVersion) return;
          if (this.handleAuthScopeError(err)) return;
          const codes = this.errorExtractor.extractErrorCodes(err);
          const msg = this.resolveLocalizedError(err, codes, this.t('loadError'));
          this.previewError.set(msg);
          this.previewResult.set(null);
          if (!this.pendingRecovery()) {
            this.operationState.set('Reviewing');
          }
        },
      });
  }

  loadDrawerBalance(): void {
    const gid = this.effectiveGateId();
    if (!gid) return;

    this.detailsSub?.unsubscribe();
    this.detailsLoading.set(true);
    this.detailsError.set(null);

    const ver = this.activeContextVersion;
    const empFilter = this.filterEmployeeUserId().trim() || undefined;
    this.detailsSub = this.financeSvc
      .getGateOutstandingBalance(gid, this.detailsPage(), empFilter, this.activeScopeOptions)
      .pipe(
        finalize(() => {
          if (ver === this.activeContextVersion) {
            this.detailsLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (balance) => {
          if (ver !== this.activeContextVersion) return;
          this.drawerBalance.set(balance);
        },
        error: (err) => {
          if (ver !== this.activeContextVersion) return;
          if (this.handleAuthScopeError(err)) return;
          const codes = this.errorExtractor.extractErrorCodes(err);
          this.detailsError.set(this.resolveLocalizedError(err, codes, this.t('loadError')));
          this.drawerBalance.set(null);
        },
      });
  }

  onEmployeeDetailFilterChange(employeeId: string): void {
    this.filterEmployeeUserId.set(employeeId || '');
    this.detailsPage.set(1);
    this.loadDrawerBalance();
  }

  changeDetailsPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.detailsTotalPages()) return;
    this.detailsPage.set(nextPage);
    this.loadDrawerBalance();
  }

  // ==================== WHOLE-DRAWER CONFIRMATION & RECOVERY (WP H3, J, K) ====================

  confirmWholeDrawerSettlement(): void {
    if (!this.canConfirmPreview) return;
    const preview = this.previewResult();
    const scope = this.currentActorScope();
    if (!preview || !scope) return;

    const requestId = generateRequestId();
    const payload: ConfirmGateSettlementRequest = {
      requestId,
      expectedTotalAmount: Number(preview.totalOutstandingAmount.toFixed(2)),
      snapshotToken: preview.snapshotToken,
    };

    const persisted = this.recoverySvc.savePendingGateSettlement({
      requestId: payload.requestId,
      supervisorUserId: scope.actorId,
      gateId: scope.gateId,
      expectedTotalAmount: payload.expectedTotalAmount,
      snapshotToken: payload.snapshotToken,
      status: 'Submitting',
    });

    if (!persisted) {
      this.confirmationError.set(this.t('storageFailedError'));
      this.toast.error(this.t('storageFailedError'));
      return;
    }

    const saved = this.recoverySvc.getLatestPendingGateSettlement(scope);
    this.pendingRecovery.set(saved);
    this.dispatchGateSettlement(payload, false);
  }

  replayPendingSettlement(): void {
    const pending = this.pendingRecovery();
    if (!pending || this.submittingSettlement()) return;
    if (pending.status === 'RequestConflict') return;

    const payload: ConfirmGateSettlementRequest = {
      requestId: pending.requestId,
      expectedTotalAmount: pending.expectedTotalAmount,
      snapshotToken: pending.snapshotToken,
    };

    this.dispatchGateSettlement(payload, true);
  }

  checkPendingSettlementByRequestId(): void {
    const pending = this.pendingRecovery();
    const scope = this.currentActorScope();
    if (!pending || !scope || this.checkingPendingRequest() || this.submittingSettlement()) return;

    this.recoverySub?.unsubscribe();
    this.checkingPendingRequest.set(true);
    this.recoveryInfoMessage.set(null);

    const ver = this.activeContextVersion;
    this.recoverySub = this.financeSvc
      .getGateSettlementByRequestId(pending.requestId, this.activeScopeOptions)
      .pipe(
        finalize(() => {
          if (ver === this.activeContextVersion) {
            this.checkingPendingRequest.set(false);
          }
        }),
      )
      .subscribe({
        next: (receipt) => {
          if (ver !== this.activeContextVersion) return;
          if (!this.isMatchingUnifiedReceipt(receipt, pending.requestId, pending.gateId)) {
            this.recoveryInfoMessage.set(this.t('outcomeUnknownDesc'));
            return;
          }
          this.completeSettlementWithReceipt(receipt, true);
        },
        error: (err) => {
          if (ver !== this.activeContextVersion) return;
          if (this.handleAuthScopeError(err)) return;
          const status = Number(err?.status ?? 0);
          if (status === 404) {
            // 404 does NOT prove failure; keep recovery active and allow identical replay
            this.recoveryInfoMessage.set(this.t('byRequestNotFoundHint'));
            return;
          }
          const codes = this.errorExtractor.extractErrorCodes(err);
          this.recoveryInfoMessage.set(
            this.resolveLocalizedError(err, codes, this.t('outcomeUnknownDesc')),
          );
        },
      });
  }

  dismissConflictAfterInvestigation(): void {
    const pending = this.pendingRecovery();
    const scope = this.currentActorScope();
    if (!pending || pending.status !== 'RequestConflict' || !scope) return;
    this.recoverySvc.clearPendingGateSettlement(scope, pending.requestId);
    this.pendingRecovery.set(null);
    this.recoveryInfoMessage.set(null);
    this.operationState.set('Reviewing');
    this.loadPreview();
    this.loadDrawerBalance();
  }

  private dispatchGateSettlement(
    payload: ConfirmGateSettlementRequest,
    isReplay: boolean,
  ): void {
    const scope = this.currentActorScope();
    if (!scope) return;

    this.confirmationSub?.unsubscribe();
    this.submittingSettlement.set(true);
    this.submittingChange.emit(true);
    this.operationState.set('Submitting');
    this.confirmationError.set(null);
    this.recoveryInfoMessage.set(null);
    this.snapshotRefreshNotice.set(null);

    const ver = this.activeContextVersion;
    this.confirmationSub = this.financeSvc
      .confirmGateSettlement(payload, this.activeScopeOptions)
      .pipe(
        finalize(() => {
          if (ver === this.activeContextVersion) {
            this.submittingSettlement.set(false);
            this.submittingChange.emit(false);
          }
        }),
      )
      .subscribe({
        next: (receipt) => {
          if (ver !== this.activeContextVersion) return;
          if (
            !this.isMatchingUnifiedReceipt(receipt, payload.requestId, scope.gateId) ||
            !moneyEquals(receipt.totalAmount, payload.expectedTotalAmount)
          ) {
            this.markPendingOutcomeUnknown(
              payload,
              null,
              this.t('outcomeUnknownDesc'),
            );
            return;
          }
          this.completeSettlementWithReceipt(receipt, isReplay);
        },
        error: (err) => {
          if (ver !== this.activeContextVersion) return;
          this.handleSettlementConfirmationError(err, payload);
        },
      });
  }

  private handleSettlementConfirmationError(
    err: any,
    payload: ConfirmGateSettlementRequest,
  ): void {
    const scope = this.currentActorScope();
    const status = Number(err?.status ?? 0);
    const codes = this.errorExtractor.extractErrorCodes(err);
    const localized = this.resolveLocalizedError(err, codes, this.t('outcomeUnknownDesc'));

    // 401/403 or Finance.Forbidden -> preserve recovery, ask for Supervisor re-authentication
    if (status === 401 || status === 403 || codes.includes('Finance.Forbidden')) {
      this.markPendingOutcomeUnknown(payload, codes[0] ?? 'Finance.Forbidden', localized);
      this.reauthRequired.emit();
      return;
    }

    // RequestConflict -> freeze and investigate original request (no automatic replay)
    if (codes.includes('Finance.RequestConflict')) {
      if (scope) {
        this.recoverySvc.savePendingGateSettlement({
          requestId: payload.requestId,
          supervisorUserId: scope.actorId,
          gateId: scope.gateId,
          expectedTotalAmount: payload.expectedTotalAmount,
          snapshotToken: payload.snapshotToken,
          status: 'RequestConflict',
          lastErrorCode: 'Finance.RequestConflict',
          lastErrorMessage: localized,
        });
        this.pendingRecovery.set(this.recoverySvc.getLatestPendingGateSettlement(scope));
      }
      this.operationState.set('OutcomeUnknown');
      this.confirmationError.set(localized);
      this.toast.warn(localized);
      return;
    }

    // Uncertain transport, 5xx, timeout, concurrency conflict, or SettlementFailed -> preserve recovery
    if (
      isUncertainFinanceHttpOutcome(err) ||
      codes.includes('Finance.SettlementConcurrencyConflict') ||
      codes.includes('Finance.SettlementFailed')
    ) {
      this.markPendingOutcomeUnknown(payload, codes[0] ?? null, localized);
      this.toast.warn(localized);
      return;
    }

    // Definitive 4xx rejection -> clear pending recovery and reload authoritative preview
    if (scope) {
      this.recoverySvc.clearPendingGateSettlement(scope, payload.requestId);
    }
    this.pendingRecovery.set(null);
    this.physicalHandoverConfirmed.set(false);
    this.operationState.set('DefinitivelyRejected');
    this.confirmationError.set(localized);

    const isSnapshotDrift =
      codes.includes('Finance.DrawerSnapshotChanged') ||
      codes.includes('Finance.DrawerAmountChanged') ||
      codes.includes('Finance.TotalChanged') ||
      codes.includes('Finance.SelectionChanged');

    if (isSnapshotDrift) {
      this.snapshotRefreshNotice.set(this.t('snapshotChangedNotice'));
    }

    this.toast.error(localized);
    // Always load fresh authoritative preview & balance after rejection — NEVER silently confirm!
    this.loadPreview();
    this.loadDrawerBalance();
  }

  private markPendingOutcomeUnknown(
    payload: ConfirmGateSettlementRequest,
    code: string | null,
    message: string,
  ): void {
    const scope = this.currentActorScope();
    if (scope) {
      this.recoverySvc.savePendingGateSettlement({
        requestId: payload.requestId,
        supervisorUserId: scope.actorId,
        gateId: scope.gateId,
        expectedTotalAmount: payload.expectedTotalAmount,
        snapshotToken: payload.snapshotToken,
        status: 'OutcomeUnknown',
        lastErrorCode: code,
        lastErrorMessage: message,
      });
      this.pendingRecovery.set(this.recoverySvc.getLatestPendingGateSettlement(scope));
    }
    this.operationState.set('OutcomeUnknown');
    this.confirmationError.set(message);
  }

  private isMatchingUnifiedReceipt(
    receipt: GateSettlementReceipt | null | undefined,
    expectedRequestId: string,
    expectedGateId: string,
  ): boolean {
    if (!receipt || !receipt.gateSettlementId?.trim()) return false;
    if (receipt.requestId?.trim().toLowerCase() !== expectedRequestId.trim().toLowerCase()) {
      return false;
    }
    if (receipt.gateId?.trim().toLowerCase() !== expectedGateId.trim().toLowerCase()) {
      return false;
    }
    return isPositiveMoney(receipt.totalAmount);
  }

  private completeSettlementWithReceipt(
    receipt: GateSettlementReceipt,
    isRecovery: boolean,
  ): void {
    const scope = this.currentActorScope();
    if (scope) {
      this.recoverySvc.clearPendingGateSettlement(scope, receipt.requestId);
    }
    this.pendingRecovery.set(null);
    this.physicalHandoverConfirmed.set(false);
    this.confirmationError.set(null);
    this.recoveryInfoMessage.set(null);
    this.snapshotRefreshNotice.set(null);
    this.operationState.set('Confirmed');
    this.confirmedReceipt.set(receipt);
    this.showReceiptModal.set(true);
    this.resetReceiptPrintState();
    this.stepChanged.emit('receipt');

    if (!isRecovery) {
      this.toast.success(this.t('unifiedReceiptTitle'));
    }

    this.dashboardHub.notifyGateBalanceChanged();
    this.receiptConfirmed.emit(receipt);

    // Refresh drawer state & history so post-settlement balance reflects authoritative server state
    this.loadPreview();
    this.loadDrawerBalance();
    if (!this.gateQuickMode) {
      this.loadHistory();
    }

    if (
      this.autoPrintReceipt &&
      this.printReceiptEnabled &&
      this.receiptPrinterName?.trim() &&
      receipt.gateSettlementId &&
      !this.autoPrintedSettlementIds.has(receipt.gateSettlementId)
    ) {
      this.autoPrintedSettlementIds.add(receipt.gateSettlementId);
      this.printSettlementReceipt(receipt);
    }
  }

  // ==================== RECEIPT MODAL & THERMAL PRINTING ====================

  closeReceiptModal(): void {
    this.showReceiptModal.set(false);
    this.stepChanged.emit('review');
    if (this.gateQuickMode) {
      this.closeRequested.emit();
    }
  }

  printSettlementReceipt(receipt: GateSettlementReceipt | null): void {
    if (!receipt || this.receiptPrintState() === 'printing') return;
    if (!this.printReceiptEnabled || !this.receiptPrinterName?.trim()) {
      this.receiptPrintState.set('missing_printer');
      this.receiptPrintMessage.set(this.t('receiptPrinterMissing'));
      return;
    }

    const job = this.ticketPrint.buildGateSettlementReceiptJob({
      receipt,
      receiptPrinterName: this.receiptPrinterName,
      printReceiptEnabled: this.printReceiptEnabled,
      gateNumber: this.gateNumber ?? this.resolveGateName(receipt.gateId),
      gateTypeLabel: this.gateTypeLabel(),
      supervisorName: receipt.supervisorName || this.supervisorName,
    });

    if (!job) {
      this.receiptPrintState.set('missing_printer');
      this.receiptPrintMessage.set(this.t('receiptPrinterMissing'));
      return;
    }

    this.printSub?.unsubscribe();
    this.receiptPrintState.set('printing');
    this.receiptPrintMessage.set(null);

    this.printSub = this.ticketPrint.printHtmlJobsDetailed([job]).subscribe({
      next: (results) => {
        const first = results?.[0];
        if (first?.success) {
          this.receiptPrintState.set('printed');
          this.receiptPrintMessage.set(this.t('receiptPrintSent'));
        } else if (first?.outcome === 'unknown') {
          this.receiptPrintState.set('unknown');
          this.receiptPrintMessage.set(this.t('receiptPrintUnknown'));
        } else {
          this.receiptPrintState.set('failed');
          this.receiptPrintMessage.set(this.t('receiptPrintFailed'));
        }
      },
      error: () => {
        this.receiptPrintState.set('failed');
        this.receiptPrintMessage.set(this.t('receiptPrintFailed'));
      },
    });
  }

  private resetReceiptPrintState(): void {
    this.printSub?.unsubscribe();
    this.receiptPrintState.set('idle');
    this.receiptPrintMessage.set(null);
  }

  // ==================== HISTORY TAB (WP I3) ====================

  switchHistoryMode(mode: 'unified' | 'legacyReceipts'): void {
    this.historyMode.set(mode);
    if (mode === 'unified') {
      this.loadHistory();
    } else {
      this.loadLegacyReceipts();
    }
  }

  applyHistoryFilters(): void {
    const check = validateFinanceDateRange(
      this.historyFrom(),
      this.historyTo(),
      this.historyMode() === 'legacyReceipts' ? MAX_FINANCE_EXPLORER_SPAN_DAYS : undefined,
    );
    if (!check.valid) {
      const msg =
        check.reason === 'rangeTooWide'
          ? this.t('dateRangeMaxSpan')
          : this.t('invalidDateRange');
      this.historyError.set(msg);
      this.legacyError.set(msg);
      return;
    }
    this.historyPage.set(1);
    this.legacyPage.set(1);
    if (this.historyMode() === 'unified') {
      this.loadHistory();
    } else {
      this.loadLegacyReceipts();
    }
  }

  clearHistoryFilters(): void {
    this.historyFrom.set('');
    this.historyTo.set('');
    this.historyPage.set(1);
    this.legacyPage.set(1);
    if (this.historyMode() === 'unified') {
      this.loadHistory();
    } else {
      this.loadLegacyReceipts();
    }
  }

  loadHistory(): void {
    this.historySub?.unsubscribe();
    this.historyLoading.set(true);
    this.historyError.set(null);

    const ver = this.activeContextVersion;
    this.historySub = this.financeSvc
      .getGateSettlements(
        {
          pageNumber: this.historyPage(),
          pageSize: this.historyPageSize(),
          from: this.historyFrom().trim() || undefined,
          to: this.historyTo().trim() || undefined,
        },
        this.activeScopeOptions,
      )
      .pipe(
        finalize(() => {
          if (ver === this.activeContextVersion) {
            this.historyLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (res) => {
          if (ver !== this.activeContextVersion) return;
          this.historyRows.set(res.data);
          this.historyTotalItems.set(res.totalItems);
          this.historyTotalAmount.set(res.totalAmount);
          this.historyTransactionCount.set(res.transactionCount);
        },
        error: (err) => {
          if (ver !== this.activeContextVersion) return;
          if (this.handleAuthScopeError(err)) return;
          const codes = this.errorExtractor.extractErrorCodes(err);
          this.historyError.set(this.resolveLocalizedError(err, codes, this.t('loadError')));
          this.historyRows.set([]);
        },
      });
  }

  changeHistoryPage(page: number): void {
    if (page < 1 || page > this.historyTotalPages()) return;
    this.historyPage.set(page);
    this.loadHistory();
  }

  openHistoryDetail(receipt: GateSettlementReceipt): void {
    if (!receipt?.gateSettlementId) return;
    this.detailSub?.unsubscribe();
    this.detailLoading.set(true);
    this.detailReceipt.set(receipt);

    const ver = this.activeContextVersion;
    this.detailSub = this.financeSvc
      .getGateSettlementById(receipt.gateSettlementId, this.activeScopeOptions)
      .pipe(
        finalize(() => {
          if (ver === this.activeContextVersion) {
            this.detailLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (full) => {
          if (ver !== this.activeContextVersion) return;
          this.detailReceipt.set(full);
        },
        error: () => {
          // Keep summary receipt open if detail fetch fails
        },
      });
  }

  closeDetailModal(): void {
    this.detailSub?.unsubscribe();
    this.detailReceipt.set(null);
    this.legacyDetailReceipt.set(null);
  }

  loadLegacyReceipts(): void {
    const gid = this.effectiveGateId();
    this.legacySub?.unsubscribe();
    this.legacyLoading.set(true);
    this.legacyError.set(null);

    const ver = this.activeContextVersion;
    this.legacySub = this.financeSvc
      .getSettlementExplorer<SettlementExplorerReceiptRow>(
        {
          view: 'Receipts',
          paymentGateId: gid || undefined,
          from: this.historyFrom().trim() || undefined,
          to: this.historyTo().trim() || undefined,
          pageNumber: this.legacyPage(),
          pageSize: this.historyPageSize(),
        },
        this.activeScopeOptions,
      )
      .pipe(
        finalize(() => {
          if (ver === this.activeContextVersion) {
            this.legacyLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (page) => {
          if (ver !== this.activeContextVersion) return;
          this.legacyReceipts.set(page.data);
          this.legacyTotalItems.set(page.pagination.totalItems);
        },
        error: (err) => {
          if (ver !== this.activeContextVersion) return;
          if (this.handleAuthScopeError(err)) return;
          const codes = this.errorExtractor.extractErrorCodes(err);
          this.legacyError.set(this.resolveLocalizedError(err, codes, this.t('loadError')));
          this.legacyReceipts.set([]);
        },
      });
  }

  changeLegacyPage(page: number): void {
    if (page < 1 || page > this.legacyTotalPages()) return;
    this.legacyPage.set(page);
    this.loadLegacyReceipts();
  }

  openLegacyReceiptDetail(row: SettlementExplorerReceiptRow): void {
    const parentId = row.gateSettlementId?.trim();
    if (parentId) {
      this.detailSub?.unsubscribe();
      this.detailLoading.set(true);
      const ver = this.activeContextVersion;
      this.detailSub = this.financeSvc
        .getGateSettlementById(parentId, this.activeScopeOptions)
        .pipe(finalize(() => ver === this.activeContextVersion && this.detailLoading.set(false)))
        .subscribe({
          next: (full) => ver === this.activeContextVersion && this.detailReceipt.set(full),
          error: (err) => this.toast.fromProblem(err),
        });
      return;
    }

    const legacyId = row.componentSettlementId?.trim() || row.settlementId?.trim();
    if (!legacyId) return;
    this.detailSub?.unsubscribe();
    this.detailLoading.set(true);
    const ver = this.activeContextVersion;
    this.detailSub = this.financeSvc
      .getSettlementById(legacyId, this.activeScopeOptions)
      .pipe(finalize(() => ver === this.activeContextVersion && this.detailLoading.set(false)))
      .subscribe({
        next: (full) => ver === this.activeContextVersion && this.legacyDetailReceipt.set(full),
        error: (err) => this.toast.fromProblem(err),
      });
  }

  // ==================== ERROR & PRESENTATION HELPERS ====================

  private handleAuthScopeError(err: any): boolean {
    const status = Number(err?.status ?? 0);
    const codes = this.errorExtractor.extractErrorCodes(err);
    if (status === 401 || status === 403 || codes.includes('Finance.Forbidden')) {
      this.reauthRequired.emit();
      return true;
    }
    return false;
  }

  private resolveLocalizedError(err: any, codes: string[], fallback: string): string {
    for (const code of codes) {
      const mapped = this.toast.getReasonMessage(code, '');
      if (mapped && mapped !== code) return mapped;
    }
    return this.errorExtractor.extractErrorMessage(err, fallback);
  }

  formatAmount(val: number | null | undefined): string {
    return formatMoney(val);
  }

  formatUtc(utcIso: string | null | undefined): string {
    return formatUtcInCairo(utcIso, true);
  }

  formatDateOnly(date: string | null | undefined): string {
    return formatBusinessDate(date);
  }

  resolveGateName(gateId: string | null | undefined): string {
    const id = String(gateId ?? '').trim();
    if (!id) return this.t('unknownGate');
    const fromDir = this.gateDirectory.get(id.toLowerCase());
    if (fromDir) return fromDir;
    if (this.gateNumber != null && id.toLowerCase() === this.effectiveGateId().toLowerCase()) {
      return this.isRTL() ? `البوابة #${this.gateNumber}` : `Gate #${this.gateNumber}`;
    }
    return id;
  }

  gateTypeLabel(): string {
    if (Number(this.gateType) === GateType.Entrance) return this.t('gateTypeEntry');
    if (Number(this.gateType) === GateType.Exit) return this.t('gateTypeExit');
    return '';
  }

  paymentTypeLabel(p: Pick<GatePayment, 'category' | 'membershipAction'>): string {
    if (p.category === 'Membership') {
      if (p.membershipAction === 'Renewal') return this.t('catMembershipRenewal');
      if (p.membershipAction === 'Creation') return this.t('catNewMembership');
      return this.t('catMembership');
    }
    if (p.category === 'Sanction') return this.t('catSanction');
    return this.t('catBase');
  }

  paymentReferenceLabel(p: GatePayment): string {
    if (p.category === 'Membership') {
      return p.memberName || p.vehicleNumber || p.membershipId || '—';
    }
    if (p.ticketNumber) {
      return this.isRTL() ? `تذكرة #${p.ticketNumber}` : `Ticket #${p.ticketNumber}`;
    }
    return p.vehicleNumber || p.ticketId || '—';
  }

  receiptItemReferenceLabel(item: GateSettlementItem): string {
    const p = item.payment;
    if (p.category === 'Membership') {
      return p.memberName || p.vehicleNumber || p.membershipId || '—';
    }
    if (p.ticketNumber) {
      return this.isRTL() ? `تذكرة #${p.ticketNumber}` : `Ticket #${p.ticketNumber}`;
    }
    return p.vehicleNumber || p.ticketId || p.sourceRecordId || '—';
  }

  receiptItemTypeLabel(item: GateSettlementItem): string {
    return this.paymentTypeLabel({
      category: item.payment.category,
      membershipAction: item.membershipAction,
    });
  }

  copyRef(key: string, value: string | null | undefined): void {
    const trimmed = String(value ?? '').trim();
    if (!trimmed) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(trimmed).then(() => {
        this.quickCopiedKey.set(key);
        if (this.quickCopyTimer) clearTimeout(this.quickCopyTimer);
        this.quickCopyTimer = setTimeout(() => this.quickCopiedKey.set(null), 1800);
      });
    }
  }
}
