import type { FinancialTotals } from '../../../Domain/DashboardV2/contracts';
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
  EmployeeBalance,
  FinanceOperationState,
  FinancePaymentKey,
  FinancePaymentLine,
  GateOutstandingBalance,
  GatePaymentMetadata,
  MAX_FINANCE_EXPLORER_SPAN_DAYS,
  MAX_PARKING_SETTLEMENT_ITEMS,
  ParkingSettlementConfirmation,
  ParkingSettlementPreview,
  ParkingSettlementReceipt,
  PaymentCategory,
  PendingSettlementRecoveryRecord,
  SettlementExplorerLineRow,
  SettlementExplorerReceiptRow,
  SettlementExplorerView,
  deriveReceiptBreakdown,
  formatMoney,
  isPaymentSelectableForParkingSettlement,
  isPositiveMoney,
  isUncertainFinanceHttpOutcome,
  makePaymentItemKey,
  sumMoneyAmounts,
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
import { GateType } from '../../../Domain/Auth/auth.models';
import {
  formatBusinessDate,
  formatUtcInCairo,
  generateRequestId,
} from '../../../Services/Membership/membership-date.util';
import { FINANCE_V2_I18N } from '../finance.i18n';

export type SettlementPanelTab = 'employees' | 'unsettled' | 'history';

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

  @Output() receiptConfirmed = new EventEmitter<ParkingSettlementReceipt>();
  @Output() reauthRequired = new EventEmitter<void>();
  @Output() closeRequested = new EventEmitter<void>();
  @Output() stepChanged = new EventEmitter<'review' | 'receipt'>();
  @Output() submittingChange = new EventEmitter<boolean>();

  readonly maxSelectionItems = MAX_PARKING_SETTLEMENT_ITEMS;
  readonly dir = computed(() => this.lang.dir());
  readonly isRTL = computed(() => this.lang.isRTL());

  // ==================== OPERATION STATE MACHINE (WP I) ====================
  operationState = signal<FinanceOperationState>('Idle');
  activeTab = signal<SettlementPanelTab>('employees');

  // ==================== EMPLOYEES TAB ====================
  employeesLoading = signal(false);
  employeesError = signal<string | null>(null);
  employees = signal<EmployeeBalance[]>([]);
  employeesTotals = signal<FinancialTotals | null>(null);
  employeesPage = signal(1);
  employeesPageSize = signal(25);
  employeesTotalItems = signal<number | null>(null);
  employeesTotalPages = computed(() =>
    Math.max(1, Math.ceil((this.employeesTotalItems() ?? 0) / this.employeesPageSize())),
  );
  // ==================== UNSETTLED PAYMENTS TAB ====================
  unsettledLoading = signal(false);
  unsettledError = signal<string | null>(null);
  unsettledRows = signal<FinancePaymentLine[]>([]);
  unsettledTotals = signal<FinancialTotals | null>(null);
  unsettledPage = signal(1);
  unsettledPageSize = signal(25);
  unsettledTotalItems = signal<number | null>(null);
  unsettledTotalPages = computed(() =>
    Math.max(1, Math.ceil((this.unsettledTotalItems() ?? 0) / this.unsettledPageSize())),
  );

  // Filters (default to ALL outstanding dates per WP G)
  filterEmployeeUserId = signal<string>('');
  filterCategory = signal<PaymentCategory | ''>('');
  filterFrom = signal<string>('');
  filterTo = signal<string>('');
  undatedExcludedWarning = signal(false);
  private readonly discoveredEmployeeNames = signal<Map<string, string>>(new Map());

  // ==================== CROSS-PAGE SELECTION (WP H) ====================
  selectedEmployeeId = signal<string | null>(null);
  selectedEmployeeGateId = signal<string | null>(null);
  selectedKeysMap = signal<Map<string, FinancePaymentKey>>(new Map());
  selectedCount = computed(() => this.selectedKeysMap().size);
  selectedKeysList = computed(() => Array.from(this.selectedKeysMap().values()));
  hasSelection = computed(() => this.selectedCount() > 0);

  // ==================== PREVIEW & CONFIRMATION (WP H) ====================
  previewLoading = signal(false);
  previewError = signal<string | null>(null);
  previewResult = signal<ParkingSettlementPreview | null>(null);
  showPreviewModal = signal(false);
  physicalHandoverConfirmed = signal(false);
  submittingSettlement = signal(false);
  confirmationError = signal<string | null>(null);
  private activeConfirmationRequestId: string | null = null;
  private previewRequestSeq = 0;

  // ==================== RECOVERY & RECEIPT (WP I) ====================
  pendingRecovery = signal<PendingSettlementRecoveryRecord | null>(null);
  checkingPendingRequest = signal(false);
  recoveryInfoMessage = signal<string | null>(null);
  confirmedReceipt = signal<ParkingSettlementReceipt | null>(null);
  showReceiptModal = signal(false);
  receiptPrintState = signal<
    'idle' | 'printing' | 'printed' | 'failed' | 'unknown' | 'missing_printer'
  >('idle');
  receiptPrintMessage = signal<string | null>(null);

  // ==================== HISTORY TAB (WP I) ====================
  historyLoading = signal(false);
  historyError = signal<string | null>(null);
  historyRows = signal<ParkingSettlementReceipt[]>([]);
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
  historyEmployeeUserId = signal<string>('');
  historyMode = signal<'batches' | 'explorerReceipts' | 'explorerLines'>('batches');
  explorerLoading = signal(false);
  explorerError = signal<string | null>(null);
  explorerReceiptRows = signal<SettlementExplorerReceiptRow[]>([]);
  explorerLineRows = signal<SettlementExplorerLineRow[]>([]);
  explorerTotalAmount = signal<number | null>(null);
  explorerTotalItems = signal<number | null>(null);
  explorerPage = signal(1);
  explorerTotalPages = computed(() =>
    Math.max(1, Math.ceil((this.explorerTotalItems() ?? 0) / this.historyPageSize())),
  );
  detailReceipt = signal<ParkingSettlementReceipt | null>(null);
  detailLoading = signal(false);

  // ==================== GATE QUICK MODE UI STATE (Presentation Only) ====================
  quickShowItems = signal(false);
  quickShowFilters = signal(false);
  quickShowTechRefs = signal(false);
  quickCopiedKey = signal<string | null>(null);
  private quickAutoSelectPending = false;
  private quickCopyTimer: ReturnType<typeof setTimeout> | null = null;

  inspectableEmployees = computed(() =>
    this.employees().filter((e) => this.canInspectEmployeeForParking(e)),
  );
  activeQuickEmployee = computed(() => {
    const activeId = (this.filterEmployeeUserId() || this.selectedEmployeeId() || '')
      .trim()
      .toLowerCase();
    if (!activeId) return null;
    return (
      this.inspectableEmployees().find(
        (e) => (e.employeeUserId ?? '').trim().toLowerCase() === activeId,
      ) ?? null
    );
  });
  isQuickReceiptView = computed(
    () => this.gateQuickMode && this.showReceiptModal() && !!this.confirmedReceipt(),
  );
  quickSelectedPreviewStale = computed(
    () =>
      this.gateQuickMode &&
      this.hasSelection() &&
      !this.previewLoading() &&
      !this.previewResult() &&
      !this.pendingRecovery(),
  );

  private activeContextVersion = 0;
  private confirmationSub?: Subscription;
  private statusSub?: Subscription;
  private employeesSub?: Subscription;
  private unsettledSub?: Subscription;
  private previewSub?: Subscription;
  private historySub?: Subscription;
  private explorerSub?: Subscription;
  private detailSub?: Subscription;
  private printSub?: Subscription;
  private autoPrintedSettlementIds = new Set<string>();

  // ==================== COMPUTED HELPERS ====================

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

  get canSubmitParkingSettlement(): boolean {
    if (!this.canSettleParking) return false;
    if (this.supervisorToken) {
      return !!this.effectiveSupervisorUserId() && !!this.effectiveGateId();
    }
    return (
      this.auth.isSupervisor &&
      this.auth.hasPermission('CollectTickets') &&
      !!this.effectiveGateId()
    );
  }

  get isSelectionFrozen(): boolean {
    return (
      !!this.pendingRecovery() ||
      this.submittingSettlement() ||
      this.operationState() === 'OutcomeUnknown' ||
      this.operationState() === 'Submitting'
    );
  }

  private matchesSelection(
    record: ParkingSettlementPreview | ParkingSettlementReceipt,
    employeeId: string | null,
    items: FinancePaymentKey[],
  ): boolean {
    const keys = new Set(
      items.map((item) => makePaymentItemKey(item.category, item.sourceRecordId)),
    );
    return (
      !!employeeId &&
      Array.isArray(record.items) &&
      record.employeeUserId?.toLowerCase() === employeeId.toLowerCase() &&
      record.gateId?.toLowerCase() === this.effectiveGateId().toLowerCase() &&
      items.length > 0 &&
      items.length <= MAX_PARKING_SETTLEMENT_ITEMS &&
      record.transactionCount === items.length &&
      record.items.length === items.length &&
      record.items.every((item) =>
        keys.delete(makePaymentItemKey(item.category, item.sourceRecordId)),
      ) &&
      isPositiveMoney(record.totalAmount) &&
      sumMoneyAmounts(record.items.map((item) => item.amount)) === record.totalAmount
    );
  }

  get canConfirmPreview(): boolean {
    const preview = this.previewResult();
    return (
      !!preview &&
      preview.eligible &&
      !preview.unavailable.length &&
      !preview.alreadySettled.length &&
      this.matchesSelection(preview, this.selectedEmployeeId(), this.selectedKeysList()) &&
      preview.items.every(
        (item) =>
          !item.ambiguous &&
          !item.settled &&
          item.gateId === preview.gateId &&
          item.employeeUserId === preview.employeeUserId,
      ) &&
      this.physicalHandoverConfirmed() &&
      !this.submittingSettlement() &&
      !this.pendingRecovery()
    );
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
    this.statusSub?.unsubscribe();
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
    this.employees.set([]);
    this.employeesTotals.set(null);
    this.employeesTotalItems.set(null);
    this.unsettledRows.set([]);
    this.unsettledTotals.set(null);
    this.unsettledTotalItems.set(null);
    this.historyRows.set([]);
    this.historyTotalAmount.set(null);
    this.historyTotalItems.set(null);
    this.clearSelectionAndPreview();
    this.confirmedReceipt.set(null);
    this.showReceiptModal.set(false);
    this.detailReceipt.set(null);
    this.resetReceiptPrintState();
    this.recoveryInfoMessage.set(null);
    this.quickAutoSelectPending = false;
    this.quickShowItems.set(false);
    this.quickShowFilters.set(false);
    this.quickShowTechRefs.set(false);
    this.filterEmployeeUserId.set('');
    this.undatedExcludedWarning.set(false);
    this.discoveredEmployeeNames.set(new Map());
    if (this.gateQuickMode) {
      this.unsettledPageSize.set(this.maxSelectionItems);
      this.stepChanged.emit('review');
    }
    this.restorePendingSettlementForCurrentScope();
    this.loadEmployees();
  }

  private cancelInFlightReads(): void {
    this.employeesSub?.unsubscribe();
    this.unsettledSub?.unsubscribe();
    this.previewSub?.unsubscribe();
    this.historySub?.unsubscribe();
    this.explorerSub?.unsubscribe();
    this.detailSub?.unsubscribe();
  }

  private restorePendingSettlementForCurrentScope(): void {
    const actorId = this.effectiveSupervisorUserId();
    const gateId = this.effectiveGateId();
    if (!actorId || !gateId) {
      this.pendingRecovery.set(null);
      this.operationState.set('Idle');
      return;
    }

    const pendingList = this.recoverySvc.getPendingSettlementsForScope({ actorId, gateId });
    const latest = pendingList[pendingList.length - 1] ?? null;
    this.pendingRecovery.set(latest);

    if (latest) {
      this.operationState.set('OutcomeUnknown');
      // Freeze the original selection visually for transparency
      this.selectedEmployeeId.set(latest.employeeUserId);
      this.selectedEmployeeGateId.set(latest.gateId);
      const frozenMap = new Map<string, FinancePaymentKey>();
      for (const item of latest.items) {
        frozenMap.set(makePaymentItemKey(item.category, item.sourceRecordId), item);
      }
      this.selectedKeysMap.set(frozenMap);
    } else {
      this.operationState.set('Idle');
    }
  }

  // ==================== TAB NAVIGATION ====================

  switchTab(tab: SettlementPanelTab): void {
    if (tab === 'history' && !this.canSubmitParkingSettlement) return;
    this.activeTab.set(tab);
    if (tab === 'employees') {
      this.loadEmployees();
    } else if (tab === 'unsettled') {
      this.loadUnsettled();
    } else if (tab === 'history') {
      this.loadHistory();
    }
  }

  // ==================== EMPLOYEES TAB ====================

  loadEmployees(): void {
    const range = validateFinanceDateRange(
      this.filterFrom(),
      this.filterTo(),
      MAX_FINANCE_EXPLORER_SPAN_DAYS,
    );
    if (!range.valid) {
      this.toast.warn(
        range.reason === 'rangeTooWide' ? this.t('dateRangeMaxSpan') : this.t('invalidDateRange'),
      );
      return;
    }

    this.employeesSub?.unsubscribe();
    const ctxVer = this.activeContextVersion;
    this.employeesLoading.set(true);
    this.employeesError.set(null);

    this.employeesSub = this.financeSvc
      .getEmployeeBalances(
        {
          employeeUserId: this.filterEmployeeUserId().trim() || undefined,
          gateId: this.effectiveGateId() || undefined,
          category: this.filterCategory() || undefined,
          from: this.filterFrom().trim() || undefined,
          to: this.filterTo().trim() || undefined,
          pageNumber: this.employeesPage(),
          pageSize: this.employeesPageSize(),
        },
        this.activeScopeOptions,
      )
      .pipe(
        finalize(() => {
          if (ctxVer === this.activeContextVersion) {
            this.employeesLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (page) => {
          if (ctxVer !== this.activeContextVersion) return;
          this.employees.set(page.data);
          this.employeesTotals.set(page.totals);
          this.employeesTotalItems.set(page.pagination.totalItems);
          this.undatedExcludedWarning.set(
            Array.isArray(page.metadata?.warnings) &&
              page.metadata.warnings.includes('UndatedPaymentsExcluded'),
          );
          const nextNames = new Map(this.discoveredEmployeeNames());
          let namesUpdated = false;
          for (const emp of page.data) {
            if (emp.employeeUserId && emp.cashierName?.trim()) {
              const key = emp.employeeUserId.trim().toLowerCase();
              const val = emp.cashierName.trim();
              if (nextNames.get(key) !== val) {
                nextNames.set(key, val);
                namesUpdated = true;
              }
            }
          }
          if (namesUpdated) this.discoveredEmployeeNames.set(nextNames);
          if (this.gateQuickMode) {
            this.syncQuickModeEmployeeSelection(page.data);
          }
        },
        error: (err) => {
          if (ctxVer !== this.activeContextVersion) return;
          this.employees.set([]);
          this.employeesTotals.set(null);
          this.employeesTotalItems.set(null);
          this.employeesError.set(this.extractReadableError(err));
          this.checkReauthNeeded(err);
        },
      });
  }

  inspectEmployee(row: EmployeeBalance): void {
    if (this.isSelectionFrozen) return;
    if (!row.employeeUserId || !row.gateId) return;

    this.filterEmployeeUserId.set(row.employeeUserId);
    this.unsettledPage.set(1);

    if (
      this.selectedEmployeeId() &&
      this.selectedEmployeeId()!.toLowerCase() !== row.employeeUserId.toLowerCase()
    ) {
      this.clearSelectionAndPreview();
    }

    this.selectedEmployeeId.set(row.employeeUserId);
    this.selectedEmployeeGateId.set(row.gateId);
    this.activeTab.set('unsettled');
    this.operationState.set('Reviewing');
    this.loadUnsettled();
  }

  canInspectEmployeeForParking(row: EmployeeBalance): boolean {
    if (!row.employeeUserId || !row.gateId) return false;
    return row.baseCount > 0 || row.sanctionCount > 0;
  }

  onEmployeesPageChange(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.employeesTotalPages()) return;
    this.employeesPage.set(nextPage);
    this.loadEmployees();
  }

  // ==================== UNSETTLED PAYMENTS TAB ====================

  loadUnsettled(): void {
    const range = validateFinanceDateRange(
      this.filterFrom(),
      this.filterTo(),
      MAX_FINANCE_EXPLORER_SPAN_DAYS,
    );
    if (!range.valid) {
      this.toast.warn(
        range.reason === 'rangeTooWide' ? this.t('dateRangeMaxSpan') : this.t('invalidDateRange'),
      );
      return;
    }

    this.unsettledSub?.unsubscribe();
    const ctxVer = this.activeContextVersion;
    this.unsettledLoading.set(true);
    this.unsettledError.set(null);

    this.unsettledSub = this.financeSvc
      .getUnsettledPayments(
        {
          employeeUserId: this.filterEmployeeUserId().trim() || undefined,
          gateId: this.effectiveGateId() || undefined,
          category: this.filterCategory() || undefined,
          from: this.filterFrom().trim() || undefined,
          to: this.filterTo().trim() || undefined,
          pageNumber: this.unsettledPage(),
          pageSize: this.unsettledPageSize(),
        },
        this.activeScopeOptions,
      )
      .pipe(
        finalize(() => {
          if (ctxVer === this.activeContextVersion) {
            this.unsettledLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (page) => {
          if (ctxVer !== this.activeContextVersion) return;
          this.unsettledRows.set(page.data);
          this.unsettledTotals.set(page.totals);
          this.unsettledTotalItems.set(page.pagination.totalItems);
          this.undatedExcludedWarning.set(
            Array.isArray(page.metadata?.warnings) &&
              page.metadata.warnings.includes('UndatedPaymentsExcluded'),
          );
          if (this.gateQuickMode && this.quickAutoSelectPending) {
            this.quickAutoSelectPending = false;
            if (!this.isSelectionFrozen && !this.pendingRecovery() && page.data.length > 0) {
              this.selectEligibleOnCurrentPage();
              if (this.selectedCount() > 0 && !this.confirmationError()) {
                this.requestPreview();
              }
            }
          }
        },
        error: (err) => {
          if (ctxVer !== this.activeContextVersion) return;
          this.unsettledRows.set([]);
          this.unsettledTotals.set(null);
          this.unsettledTotalItems.set(null);
          this.unsettledError.set(this.extractReadableError(err));
          this.checkReauthNeeded(err);
        },
      });
  }

  applyUnsettledFilters(): void {
    this.employeesPage.set(1);
    this.unsettledPage.set(1);
    if (this.activeTab() === 'employees') {
      this.loadEmployees();
    } else {
      this.loadUnsettled();
    }
  }

  clearUnsettledFilters(): void {
    this.filterEmployeeUserId.set('');
    this.filterCategory.set('');
    this.filterFrom.set('');
    this.filterTo.set('');
    this.employeesPage.set(1);
    this.unsettledPage.set(1);
    if (this.activeTab() === 'employees') {
      this.loadEmployees();
    } else {
      this.loadUnsettled();
    }
  }

  onUnsettledPageChange(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.unsettledTotalPages()) return;
    this.unsettledPage.set(nextPage);
    this.loadUnsettled();
  }

  onPageSizeChange(size: number): void {
    const clamped = Math.min(100, Math.max(1, Number(size) || 25));
    this.employeesPageSize.set(clamped);
    this.unsettledPageSize.set(clamped);
    this.historyPageSize.set(clamped);
    this.employeesPage.set(1);
    this.unsettledPage.set(1);
    this.historyPage.set(1);
    if (this.activeTab() === 'employees') this.loadEmployees();
    else if (this.activeTab() === 'unsettled') this.loadUnsettled();
    else this.loadHistory();
  }

  // ==================== CROSS-PAGE SELECTION (WP H) ====================

  isRowSelectable(row: FinancePaymentLine): boolean {
    if (!this.canSubmitParkingSettlement || this.isSelectionFrozen) return false;
    const activeGate = this.effectiveGateId() || this.selectedEmployeeGateId();
    return isPaymentSelectableForParkingSettlement(
      row,
      this.selectedCount() > 0 ? this.selectedEmployeeId() : null,
      activeGate || null,
    );
  }

  isRowSelected(row: FinancePaymentLine): boolean {
    const key = makePaymentItemKey(row.category, row.sourceRecordId);
    return this.selectedKeysMap().has(key);
  }

  toggleRowSelection(row: FinancePaymentLine): void {
    if (this.isSelectionFrozen || !this.canSubmitParkingSettlement) return;
    if (row.category === 'Membership') return;

    const mapKey = makePaymentItemKey(row.category, row.sourceRecordId);
    const next = new Map(this.selectedKeysMap());

    if (next.has(mapKey)) {
      next.delete(mapKey);
      this.selectedKeysMap.set(next);
      if (next.size === 0) {
        this.selectedEmployeeId.set(null);
        this.selectedEmployeeGateId.set(null);
        this.operationState.set('Idle');
      } else {
        this.operationState.set('Reviewing');
      }
      this.invalidatePreview();
      return;
    }

    if (!this.isRowSelectable(row)) {
      if (
        this.selectedCount() > 0 &&
        row.employeeUserId &&
        this.selectedEmployeeId() &&
        row.employeeUserId.toLowerCase() !== this.selectedEmployeeId()!.toLowerCase()
      ) {
        this.toast.warn(this.t('singleEmployeeGateHint'));
      }
      return;
    }

    if (next.size >= this.maxSelectionItems) {
      this.toast.warn(this.t('maxSelectionWarning'));
      return;
    }

    if (next.size === 0) {
      this.selectedEmployeeId.set(row.employeeUserId);
      this.selectedEmployeeGateId.set(row.gateId);
    }

    next.set(mapKey, {
      category: row.category,
      sourceRecordId: row.sourceRecordId,
    });
    this.selectedKeysMap.set(next);
    this.operationState.set('Reviewing');
    this.invalidatePreview();
  }

  selectEligibleOnCurrentPage(): void {
    if (this.isSelectionFrozen || !this.canSubmitParkingSettlement) return;
    const rows = this.unsettledRows();
    const next = new Map(this.selectedKeysMap());
    let targetEmployee = this.selectedEmployeeId();
    let targetGate = this.selectedEmployeeGateId() || this.effectiveGateId();

    for (const row of rows) {
      if (next.size >= this.maxSelectionItems) {
        this.toast.warn(this.t('maxSelectionWarning'));
        break;
      }
      if (!isPaymentSelectableForParkingSettlement(row, targetEmployee, targetGate || null)) {
        continue;
      }
      if (!targetEmployee) {
        targetEmployee = row.employeeUserId;
        targetGate = row.gateId ?? targetGate;
      }
      const key = makePaymentItemKey(row.category, row.sourceRecordId);
      if (!next.has(key) && (row.category === 'Base' || row.category === 'Sanction')) {
        next.set(key, { category: row.category, sourceRecordId: row.sourceRecordId });
      }
    }

    if (next.size > 0) {
      this.selectedEmployeeId.set(targetEmployee);
      this.selectedEmployeeGateId.set(targetGate || null);
      this.selectedKeysMap.set(next);
      this.operationState.set('Reviewing');
      this.invalidatePreview();
    }
  }

  clearSelectionAndPreview(): void {
    if (this.isSelectionFrozen) return;
    this.selectedKeysMap.set(new Map());
    this.selectedEmployeeId.set(null);
    this.selectedEmployeeGateId.set(null);
    this.invalidatePreview();
    this.operationState.set('Idle');
  }

  private invalidatePreview(): void {
    this.previewRequestSeq += 1;
    this.previewSub?.unsubscribe();
    this.previewLoading.set(false);
    this.previewResult.set(null);
    this.previewError.set(null);
    this.showPreviewModal.set(false);
    this.physicalHandoverConfirmed.set(false);
    this.confirmationError.set(null);
    this.activeConfirmationRequestId = null;
  }

  // ==================== PREVIEW SETTLEMENT (WP H) ====================

  requestPreview(): void {
    if (this.isSelectionFrozen || !this.canSubmitParkingSettlement) return;

    const employeeUserId = this.selectedEmployeeId()?.trim();
    const items = this.selectedKeysList();
    if (!employeeUserId || items.length === 0) return;

    if (items.length > this.maxSelectionItems) {
      this.toast.warn(this.t('maxSelectionWarning'));
      return;
    }

    // Never allow Membership in parking settlement payload
    if (items.some((i) => i.category !== 'Base' && i.category !== 'Sanction')) {
      this.toast.error(this.t('membershipSeparateNote'));
      return;
    }

    this.previewSub?.unsubscribe();
    const reqSeq = ++this.previewRequestSeq;
    const ctxVer = this.activeContextVersion;

    this.previewLoading.set(true);
    this.previewError.set(null);
    this.previewResult.set(null);
    this.physicalHandoverConfirmed.set(false);
    this.confirmationError.set(null);
    this.activeConfirmationRequestId = null;
    this.operationState.set('Previewing');
    this.showPreviewModal.set(true);

    this.previewSub = this.financeSvc
      .previewSettlement({ employeeUserId, items }, this.activeScopeOptions)
      .pipe(
        finalize(() => {
          if (reqSeq === this.previewRequestSeq && ctxVer === this.activeContextVersion) {
            this.previewLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (preview) => {
          // Discard outdated preview responses!
          if (reqSeq !== this.previewRequestSeq || ctxVer !== this.activeContextVersion) {
            return;
          }
          this.previewResult.set(preview);
          this.operationState.set(
            preview.eligible ? 'AwaitingConfirmation' : 'DefinitivelyRejected',
          );
        },
        error: (err) => {
          if (reqSeq !== this.previewRequestSeq || ctxVer !== this.activeContextVersion) {
            return;
          }
          this.previewError.set(this.extractReadableError(err));
          this.operationState.set('DefinitivelyRejected');
          this.checkReauthNeeded(err);
        },
      });
  }

  closePreviewModal(): void {
    if (this.submittingSettlement()) return;
    this.showPreviewModal.set(false);
    this.physicalHandoverConfirmed.set(false);
    this.confirmationError.set(null);
    if (!this.pendingRecovery()) {
      this.operationState.set(this.hasSelection() ? 'Reviewing' : 'Idle');
    }
  }

  // ==================== CONFIRM SETTLEMENT (WP H & I) ====================

  confirmSettlement(): void {
    const preview = this.previewResult();
    if (!this.canConfirmPreview || !preview) return;

    const supervisorUserId = this.effectiveSupervisorUserId();
    const gateId = this.effectiveGateId();
    const items = this.selectedKeysList();

    if (!supervisorUserId || !gateId || !items.length) {
      this.confirmationError.set(this.t('unauthorizedError'));
      return;
    }

    // Generate requestId ONCE per confirmation attempt and persist BEFORE HTTP dispatch
    const requestId = this.activeConfirmationRequestId ?? generateRequestId();
    this.activeConfirmationRequestId = requestId;

    const payload: ParkingSettlementConfirmation = {
      requestId,
      employeeUserId: preview.employeeUserId,
      items,
      expectedTotalAmount: Number(preview.totalAmount.toFixed(2)),
    };

    this.dispatchSettlementConfirmation(payload, supervisorUserId, gateId);
  }

  private dispatchSettlementConfirmation(
    payload: ParkingSettlementConfirmation,
    supervisorUserId: string,
    gateId: string,
  ): void {
    if (!this.canSubmitParkingSettlement || this.submittingSettlement()) return;

    const persisted = this.recoverySvc.savePendingSettlement({
      requestId: payload.requestId,
      employeeUserId: payload.employeeUserId,
      gateId,
      supervisorUserId,
      items: payload.items,
      expectedTotalAmount: payload.expectedTotalAmount,
      status: 'Submitting',
    });

    if (!persisted) {
      this.confirmationError.set(this.t('storageFailedError'));
      this.toast.error(this.t('storageFailedError'));
      return;
    }

    const ctxVer = this.activeContextVersion;
    this.submittingSettlement.set(true);
    this.submittingChange.emit(true);
    this.confirmationError.set(null);
    this.recoveryInfoMessage.set(null);
    this.operationState.set('Submitting');

    this.confirmationSub = this.financeSvc
      .confirmSettlement(payload, this.activeScopeOptions)
      .pipe(
        finalize(() => {
          this.submittingSettlement.set(false);
          this.submittingChange.emit(false);
        }),
      )
      .subscribe({
        next: (receipt) => this.acceptReceipt(receipt, payload, supervisorUserId, gateId, ctxVer),
        error: (err) => {
          this.handleSettlementConfirmationError(err, payload, supervisorUserId, gateId, ctxVer);
        },
      });
  }

  private acceptReceipt(
    receipt: ParkingSettlementReceipt,
    request: ParkingSettlementConfirmation,
    supervisorUserId: string,
    gateId: string,
    ctxVer: number,
  ): void {
    if (ctxVer !== this.activeContextVersion) return;
    if (
      !receipt?.settlementId ||
      !receipt.supervisorUserId ||
      receipt.requestId !== request.requestId ||
      receipt.supervisorUserId.toLowerCase() !== supervisorUserId.toLowerCase() ||
      receipt.totalAmount !== request.expectedTotalAmount ||
      !this.matchesSelection(receipt, request.employeeUserId, request.items)
    ) {
      this.handleSettlementConfirmationError(
        { status: 200 },
        request,
        supervisorUserId,
        gateId,
        ctxVer,
      );
      return;
    }
    this.recoverySvc.clearPendingSettlement(
      { actorId: supervisorUserId, gateId },
      request.requestId,
    );
    this.pendingRecovery.set(null);
    this.activeConfirmationRequestId = null;
    this.showPreviewModal.set(false);
    this.physicalHandoverConfirmed.set(false);
    this.previewResult.set(null);
    this.selectedKeysMap.set(new Map());
    this.selectedEmployeeId.set(null);
    this.selectedEmployeeGateId.set(null);
    this.confirmedReceipt.set(receipt);
    this.showReceiptModal.set(true);
    this.operationState.set('Confirmed');
    if (this.gateQuickMode) {
      this.stepChanged.emit('receipt');
    }

    this.toast.success(this.t('receiptTitle'));
    this.receiptConfirmed.emit(receipt);
    this.autoPrintConfirmedReceipt(receipt);

    // Refresh authoritative balances and history
    this.loadEmployees();
    if (!this.gateQuickMode) {
      this.loadUnsettled();
      if (this.canSubmitParkingSettlement) {
        this.loadHistory();
      }
    }
  }

  private handleSettlementConfirmationError(
    err: any,
    payload: ParkingSettlementConfirmation,
    supervisorUserId: string,
    gateId: string,
    ctxVer: number,
  ): void {
    const status = Number(err?.status ?? 0);
    const codes = this.errorExtractor.extractErrorCodes(err);
    const primaryCode = codes[0] ?? null;

    // 1. Finance.RequestConflict -> STOP, investigate original request, NEVER auto-submit new UUID
    if (codes.includes('Finance.RequestConflict')) {
      const msg = this.errorExtractor.extractErrorMessage(err, this.t('requestConflictDesc'));
      this.recoverySvc.savePendingSettlement({
        requestId: payload.requestId,
        employeeUserId: payload.employeeUserId,
        gateId,
        supervisorUserId,
        items: payload.items,
        expectedTotalAmount: payload.expectedTotalAmount,
        status: 'RequestConflict',
        lastErrorCode: 'Finance.RequestConflict',
        lastErrorMessage: msg,
      });
      if (ctxVer === this.activeContextVersion) {
        this.pendingRecovery.set(
          this.recoverySvc
            .getPendingSettlementsForScope({ actorId: supervisorUserId, gateId })
            .find((r) => r.requestId === payload.requestId) ?? null,
        );
        this.showPreviewModal.set(false);
        this.operationState.set('OutcomeUnknown');
        this.confirmationError.set(msg);
        this.toast.error(this.t('requestConflictTitle'));
      }
      return;
    }

    // 2. Uncertain HTTP / 429 / 5xx / timeout / 401 / 403 -> OutcomeUnknown, freeze original request
    if (isUncertainFinanceHttpOutcome(err) || status === 401 || status === 403) {
      const msg = this.errorExtractor.extractErrorMessage(err, this.t('outcomeUnknownDesc'));
      this.recoverySvc.savePendingSettlement({
        requestId: payload.requestId,
        employeeUserId: payload.employeeUserId,
        gateId,
        supervisorUserId,
        items: payload.items,
        expectedTotalAmount: payload.expectedTotalAmount,
        status: 'OutcomeUnknown',
        lastErrorCode: primaryCode,
        lastErrorMessage: msg,
      });
      if (ctxVer === this.activeContextVersion) {
        this.pendingRecovery.set(
          this.recoverySvc
            .getPendingSettlementsForScope({ actorId: supervisorUserId, gateId })
            .find((r) => r.requestId === payload.requestId) ?? null,
        );
        this.showPreviewModal.set(false);
        this.operationState.set('OutcomeUnknown');
        this.confirmationError.set(msg);
        this.toast.warn(this.t('outcomeUnknownTitle'));
        this.checkReauthNeeded(err);
      }
      return;
    }

    // 3. Definitive atomic 4xx rejection (Unavailable / AlreadySettled / TotalChanged / SelectionChanged / 422 / 400)
    // Batch failed as a whole — NEVER show partial success; clear pending record, invalidate preview, refresh balances
    this.recoverySvc.clearPendingSettlement(
      { actorId: supervisorUserId, gateId },
      payload.requestId,
    );
    if (ctxVer !== this.activeContextVersion) return;

    this.pendingRecovery.set(null);
    this.activeConfirmationRequestId = null;
    this.physicalHandoverConfirmed.set(false);
    this.operationState.set('DefinitivelyRejected');

    const msg = this.errorExtractor.extractErrorMessage(err, this.t('batchRejectedAtomicNote'));
    this.confirmationError.set(msg);
    this.toast.error(msg);

    if (
      codes.includes('Finance.Unavailable') ||
      codes.includes('Finance.AlreadySettled') ||
      codes.includes('Finance.TotalChanged') ||
      codes.includes('Finance.SelectionChanged')
    ) {
      this.previewResult.set(null);
      this.loadEmployees();
      this.loadUnsettled();
    }
  }

  // ==================== SETTLEMENT RECOVERY ACTIONS (WP I) ====================

  checkPendingSettlementByRequestId(): void {
    const pending = this.pendingRecovery();
    if (!pending || this.checkingPendingRequest() || this.submittingSettlement()) return;

    const supervisorUserId = this.effectiveSupervisorUserId();
    const gateId = this.effectiveGateId();
    if (
      !supervisorUserId ||
      !gateId ||
      supervisorUserId.toLowerCase() !== pending.supervisorUserId.toLowerCase() ||
      gateId.toLowerCase() !== pending.gateId.toLowerCase()
    ) {
      this.reauthRequired.emit();
      return;
    }

    const ctxVer = this.activeContextVersion;
    this.checkingPendingRequest.set(true);
    this.recoveryInfoMessage.set(null);

    this.statusSub = this.financeSvc
      .getSettlementByRequestId(pending.requestId, this.activeScopeOptions)
      .pipe(
        finalize(() => {
          if (ctxVer === this.activeContextVersion) {
            this.checkingPendingRequest.set(false);
          }
        }),
      )
      .subscribe({
        next: (receipt) => this.acceptReceipt(receipt, pending, supervisorUserId, gateId, ctxVer),
        error: (err) => {
          if (ctxVer !== this.activeContextVersion) return;
          const status = Number(err?.status ?? 0);
          if (status === 404) {
            // A 404 is NOT proof of failure; keep frozen and guide supervisor to exact replay
            this.recoveryInfoMessage.set(this.t('byRequestNotFoundHint'));
            this.toast.warn(this.t('byRequestNotFoundHint'));
            return;
          }
          const msg = this.extractReadableError(err);
          this.recoveryInfoMessage.set(msg);
          this.toast.error(msg);
          this.checkReauthNeeded(err);
        },
      });
  }

  replayPendingSettlement(): void {
    const pending = this.pendingRecovery();
    if (!pending || this.submittingSettlement() || pending.status === 'RequestConflict') return;

    const supervisorUserId = this.effectiveSupervisorUserId();
    const gateId = this.effectiveGateId();
    if (
      !supervisorUserId ||
      !gateId ||
      supervisorUserId.toLowerCase() !== pending.supervisorUserId.toLowerCase() ||
      gateId.toLowerCase() !== pending.gateId.toLowerCase()
    ) {
      this.toast.error(this.t('unauthorizedError'));
      this.reauthRequired.emit();
      return;
    }

    // Exact replay ONLY with original requestId, original employeeUserId, original items, original expectedTotalAmount
    const replayPayload: ParkingSettlementConfirmation = {
      requestId: pending.requestId,
      employeeUserId: pending.employeeUserId,
      items: pending.items.map((i) => ({ category: i.category, sourceRecordId: i.sourceRecordId })),
      expectedTotalAmount: pending.expectedTotalAmount,
    };

    this.dispatchSettlementConfirmation(replayPayload, supervisorUserId, pending.gateId);
  }

  dismissConflictAfterInvestigation(): void {
    const pending = this.pendingRecovery();
    if (!pending || pending.status !== 'RequestConflict' || this.submittingSettlement()) return;

    this.recoverySvc.clearPendingSettlement(
      { actorId: this.effectiveSupervisorUserId(), gateId: this.effectiveGateId() },
      pending.requestId,
    );
    this.pendingRecovery.set(null);
    this.clearSelectionAndPreview();
    this.loadEmployees();
    this.loadUnsettled();
  }

  closeReceiptModal(): void {
    this.showReceiptModal.set(false);
    this.resetReceiptPrintState();
  }

  // ==================== THERMAL RECEIPT PRINTING ====================

  private resetReceiptPrintState(): void {
    this.printSub?.unsubscribe();
    this.receiptPrintState.set('idle');
    this.receiptPrintMessage.set(null);
  }

  private autoPrintConfirmedReceipt(receipt: ParkingSettlementReceipt): void {
    if (!this.autoPrintReceipt) return;
    const key = String(receipt.settlementId ?? '')
      .trim()
      .toLowerCase();
    if (key && this.autoPrintedSettlementIds.has(key)) return;
    if (key) {
      this.autoPrintedSettlementIds.add(key);
    }
    this.printSettlementReceipt(receipt);
  }

  printSettlementReceipt(receipt: ParkingSettlementReceipt | null): void {
    if (!receipt || this.receiptPrintState() === 'printing') return;

    const job = this.ticketPrint.buildParkingSettlementReceiptJob({
      receipt,
      receiptPrinterName: this.receiptPrinterName,
      printReceiptEnabled: this.printReceiptEnabled,
      gateNumber: this.gateNumber,
      gateTypeLabel: this.resolvedGateTypeLabel(),
      employeeName: this.employeeDisplayName(receipt.employeeUserId),
      supervisorName: this.employeeDisplayName(receipt.supervisorUserId, 'supervisor'),
    });

    if (!job) {
      const msg = this.t('receiptPrinterMissing');
      this.receiptPrintState.set('missing_printer');
      this.receiptPrintMessage.set(msg);
      this.toast.warn(msg);
      return;
    }

    this.printSub?.unsubscribe();
    const ctxVer = this.activeContextVersion;
    this.receiptPrintState.set('printing');
    this.receiptPrintMessage.set(this.t('printingReceipt'));

    this.printSub = this.ticketPrint.printHtmlJobsDetailed([job]).subscribe({
      next: (results) => {
        if (ctxVer !== this.activeContextVersion) return;
        const result = results[0];
        if (result?.success) {
          const msg = this.t('receiptPrintSent');
          this.receiptPrintState.set('printed');
          this.receiptPrintMessage.set(msg);
          this.toast.success(msg);
          return;
        }
        if (result?.outcome === 'unknown' || result?.outcomeUncertain) {
          const msg = this.t('receiptPrintUnknown');
          this.receiptPrintState.set('unknown');
          this.receiptPrintMessage.set(msg);
          this.toast.warn(msg);
          return;
        }
        const msg = this.t('receiptPrintFailed');
        this.receiptPrintState.set('failed');
        this.receiptPrintMessage.set(msg);
        this.toast.error(msg);
      },
      error: () => {
        if (ctxVer !== this.activeContextVersion) return;
        const msg = this.t('receiptPrintFailed');
        this.receiptPrintState.set('failed');
        this.receiptPrintMessage.set(msg);
        this.toast.error(msg);
      },
    });
  }

  private resolvedGateTypeLabel(): string | null {
    const raw = this.gateType;
    if (raw === null || raw === undefined || raw === '') return null;
    const numeric = Number(raw);
    if (
      numeric === GateType.Entrance ||
      String(raw).toLowerCase() === 'entrance' ||
      String(raw).toLowerCase() === 'enter'
    ) {
      return this.t('gateTypeEntry');
    }
    if (numeric === GateType.Exit || String(raw).toLowerCase() === 'exit') {
      return this.t('gateTypeExit');
    }
    return String(raw);
  }

  // ==================== GATE QUICK MODE UX HELPERS ====================

  private syncQuickModeEmployeeSelection(rows: EmployeeBalance[]): void {
    if (this.isSelectionFrozen || this.pendingRecovery() || this.isQuickReceiptView()) {
      return;
    }

    const inspectable = rows.filter((e) => this.canInspectEmployeeForParking(e));
    if (inspectable.length === 0) {
      this.filterEmployeeUserId.set('');
      this.unsettledRows.set([]);
      this.unsettledTotals.set(null);
      this.unsettledTotalItems.set(0);
      this.clearSelectionAndPreview();
      return;
    }

    const currentId = (this.filterEmployeeUserId() || '').trim().toLowerCase();
    const stillExists = currentId
      ? inspectable.find((e) => (e.employeeUserId ?? '').trim().toLowerCase() === currentId)
      : undefined;

    if (stillExists && this.activeTab() === 'unsettled') {
      return;
    }

    const preferredId = (this.preferredEmployeeUserId ?? '').trim().toLowerCase();
    const preferred = preferredId
      ? inspectable.find((e) => (e.employeeUserId ?? '').trim().toLowerCase() === preferredId)
      : undefined;

    this.selectQuickEmployee(preferred ?? inspectable[0], true);
  }

  selectQuickEmployee(row: EmployeeBalance, autoPreview = true): void {
    if (this.isSelectionFrozen) return;
    if (!row.employeeUserId || !row.gateId) return;

    this.clearSelectionAndPreview();
    this.quickAutoSelectPending = autoPreview;
    this.inspectEmployee(row);
  }

  applyQuickFilters(): void {
    if (this.isSelectionFrozen) return;
    this.clearSelectionAndPreview();
    this.unsettledPage.set(1);
    this.quickAutoSelectPending = true;
    this.loadUnsettled();
  }

  clearQuickFilters(): void {
    if (this.isSelectionFrozen) return;
    this.filterCategory.set('');
    this.filterFrom.set('');
    this.filterTo.set('');
    this.clearSelectionAndPreview();
    this.unsettledPage.set(1);
    this.quickAutoSelectPending = true;
    this.loadUnsettled();
  }

  refreshQuickMode(): void {
    if (this.isSelectionFrozen) return;
    this.confirmationError.set(null);
    const active = this.activeQuickEmployee();
    if (active) {
      this.selectQuickEmployee(active, true);
    } else {
      this.loadEmployees();
    }
  }

  continueQuickSettlement(): void {
    this.closeReceiptModal();
    this.quickShowTechRefs.set(false);
    this.quickShowItems.set(false);
    this.stepChanged.emit('review');
    const remaining = this.inspectableEmployees();
    if (remaining.length > 0) {
      this.selectQuickEmployee(remaining[0], true);
    } else {
      this.loadEmployees();
    }
  }

  requestClosePanel(): void {
    this.closeReceiptModal();
    this.closeRequested.emit();
  }

  isPreferredEmployee(userId: string | null | undefined): boolean {
    const pref = (this.preferredEmployeeUserId ?? '').trim().toLowerCase();
    const target = (userId ?? '').trim().toLowerCase();
    return !!pref && !!target && pref === target;
  }

  employeeDisplayName(
    userId: string | null | undefined,
    roleHint: 'employee' | 'supervisor' = 'employee',
  ): string {
    if (!userId) return this.t('unknownAttribution');
    const normalized = userId.trim().toLowerCase();
    const lookup =
      this.userDirectory.get(normalized) ?? this.discoveredEmployeeNames().get(normalized);
    if (lookup) return lookup;
    if (
      roleHint === 'supervisor' &&
      this.supervisorName?.trim() &&
      normalized === this.effectiveSupervisorUserId().trim().toLowerCase()
    ) {
      return this.supervisorName.trim();
    }
    const prefix =
      roleHint === 'supervisor' ? this.t('supervisor') : this.t('quickEmployeeCodePrefix');
    return `${prefix} ${this.shortReference(userId)}`;
  }

  copyReferenceText(value: string | null | undefined, key: string): void {
    const text = String(value ?? '').trim();
    if (!text) return;
    try {
      navigator.clipboard?.writeText(text);
      this.quickCopiedKey.set(key);
      if (this.quickCopyTimer) clearTimeout(this.quickCopyTimer);
      this.quickCopyTimer = setTimeout(() => this.quickCopiedKey.set(null), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  // ==================== SETTLEMENT HISTORY TAB (WP I) ====================

  loadHistory(): void {
    if (!this.canSubmitParkingSettlement) return;
    const range = validateFinanceDateRange(this.historyFrom(), this.historyTo());
    if (!range.valid) {
      this.toast.warn(this.t('invalidDateRange'));
      return;
    }

    this.historySub?.unsubscribe();
    const ctxVer = this.activeContextVersion;
    this.historyLoading.set(true);
    this.historyError.set(null);

    this.historySub = this.financeSvc
      .getSettlements(
        {
          employeeUserId: this.historyEmployeeUserId().trim() || undefined,
          from: this.historyFrom().trim() || undefined,
          to: this.historyTo().trim() || undefined,
          pageNumber: this.historyPage(),
          pageSize: this.historyPageSize(),
        },
        this.activeScopeOptions,
      )
      .pipe(
        finalize(() => {
          if (ctxVer === this.activeContextVersion) {
            this.historyLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (res) => {
          if (ctxVer !== this.activeContextVersion) return;
          this.historyRows.set(res.data);
          this.historyTotalAmount.set(res.totalAmount);
          this.historyTransactionCount.set(res.transactionCount);
          this.historyTotalItems.set(res.totalItems);
        },
        error: (err) => {
          if (ctxVer !== this.activeContextVersion) return;
          this.historyRows.set([]);
          this.historyTotalAmount.set(null);
          this.historyTransactionCount.set(null);
          this.historyTotalItems.set(null);
          this.historyError.set(this.extractReadableError(err));
          this.checkReauthNeeded(err);
        },
      });
  }

  openHistoryDetails(settlementId: string): void {
    if (!settlementId || !this.canSubmitParkingSettlement) return;
    this.detailSub?.unsubscribe();
    this.resetReceiptPrintState();
    const ctxVer = this.activeContextVersion;
    this.detailLoading.set(true);
    this.detailReceipt.set(null);

    this.detailSub = this.financeSvc
      .getSettlementById(settlementId, this.activeScopeOptions)
      .pipe(
        finalize(() => {
          if (ctxVer === this.activeContextVersion) {
            this.detailLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (receipt) => {
          if (ctxVer !== this.activeContextVersion) return;
          this.detailReceipt.set(receipt);
        },
        error: (err) => {
          if (ctxVer !== this.activeContextVersion) return;
          this.toast.error(this.extractReadableError(err));
        },
      });
  }

  closeHistoryDetails(): void {
    this.detailReceipt.set(null);
    this.resetReceiptPrintState();
  }

  onHistoryPageChange(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.historyTotalPages()) return;
    this.historyPage.set(nextPage);
    this.loadHistory();
  }

  switchHistoryMode(mode: 'batches' | 'explorerReceipts' | 'explorerLines'): void {
    this.historyMode.set(mode);
    if (mode === 'batches') {
      this.loadHistory();
      return;
    }
    this.explorerPage.set(1);
    this.loadSettlementExplorer();
  }

  applyHistoryFilters(): void {
    if (this.historyMode() === 'batches') {
      this.historyPage.set(1);
      this.loadHistory();
    } else {
      this.explorerPage.set(1);
      this.loadSettlementExplorer();
    }
  }

  clearHistoryFilters(): void {
    this.historyFrom.set('');
    this.historyTo.set('');
    this.applyHistoryFilters();
  }

  loadSettlementExplorer(): void {
    if (!this.canSubmitParkingSettlement) return;
    const range = validateFinanceDateRange(
      this.historyFrom(),
      this.historyTo(),
      MAX_FINANCE_EXPLORER_SPAN_DAYS,
    );
    if (!range.valid) {
      this.toast.warn(
        range.reason === 'rangeTooWide' ? this.t('dateRangeMaxSpan') : this.t('invalidDateRange'),
      );
      return;
    }
    const mode = this.historyMode();
    if (mode === 'batches') {
      this.loadHistory();
      return;
    }

    const view: SettlementExplorerView = mode === 'explorerLines' ? 'Lines' : 'Receipts';
    this.explorerSub?.unsubscribe();
    const ctxVer = this.activeContextVersion;
    this.explorerLoading.set(true);
    this.explorerError.set(null);

    this.explorerSub = this.financeSvc
      .getSettlementExplorer(
        {
          view,
          parkingOnly: true,
          paymentGateId: this.effectiveGateId() || undefined,
          cashierId: this.historyEmployeeUserId().trim() || undefined,
          from: this.historyFrom().trim() || undefined,
          to: this.historyTo().trim() || undefined,
          pageNumber: this.explorerPage(),
          pageSize: this.historyPageSize(),
        },
        this.activeScopeOptions,
      )
      .pipe(
        finalize(() => {
          if (ctxVer === this.activeContextVersion) {
            this.explorerLoading.set(false);
          }
        }),
      )
      .subscribe({
        next: (page) => {
          if (ctxVer !== this.activeContextVersion) return;
          if (view === 'Lines') {
            this.explorerLineRows.set(page.data as SettlementExplorerLineRow[]);
            this.explorerReceiptRows.set([]);
          } else {
            this.explorerReceiptRows.set(page.data as SettlementExplorerReceiptRow[]);
            this.explorerLineRows.set([]);
          }
          this.explorerTotalAmount.set(page.totalAmount);
          this.explorerTotalItems.set(page.pagination?.totalItems ?? page.data.length);
        },
        error: (err) => {
          if (ctxVer !== this.activeContextVersion) return;
          this.explorerReceiptRows.set([]);
          this.explorerLineRows.set([]);
          this.explorerTotalAmount.set(null);
          this.explorerTotalItems.set(null);
          this.explorerError.set(this.extractReadableError(err));
          this.checkReauthNeeded(err);
        },
      });
  }

  onExplorerPageChange(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.explorerTotalPages()) return;
    this.explorerPage.set(nextPage);
    this.loadSettlementExplorer();
  }

  printHistoryReceipt(settlementId: string): void {
    if (!settlementId || !this.canSubmitParkingSettlement) return;
    const cached = this.historyRows().find((r) => r.settlementId === settlementId);
    if (cached && cached.items?.length) {
      this.printSettlementReceipt(cached);
      return;
    }
    this.financeSvc.getSettlementById(settlementId, this.activeScopeOptions).subscribe({
      next: (receipt) => this.printSettlementReceipt(receipt),
      error: (err) => this.toast.error(this.extractReadableError(err)),
    });
  }

  paymentMeta(sourceRecordId: string | null | undefined): GatePaymentMetadata | null {
    const key = String(sourceRecordId ?? '')
      .trim()
      .toLowerCase();
    if (!key) return null;
    return this.paymentMetaDirectory.get(key) ?? null;
  }

  get membershipCollectionRoute(): string {
    return this.effectiveGateId()
      ? '/supervisor/gate-membership-collection'
      : '/supervisor/membership-collection';
  }

  previewBreakdown(preview: ParkingSettlementPreview | null): {
    baseCount: number;
    baseAmount: number;
    sanctionCount: number;
    sanctionAmount: number;
  } {
    if (!preview?.items?.length) {
      return { baseCount: 0, baseAmount: 0, sanctionCount: 0, sanctionAmount: 0 };
    }
    const baseItems = preview.items.filter((i) => i.category === 'Base');
    const sanctionItems = preview.items.filter((i) => i.category === 'Sanction');
    return {
      baseCount: baseItems.length,
      baseAmount: sumMoneyAmounts(baseItems.map((i) => i.amount)),
      sanctionCount: sanctionItems.length,
      sanctionAmount: sumMoneyAmounts(sanctionItems.map((i) => i.amount)),
    };
  }

  // ==================== DISPLAY FORMATTERS ====================

  formatMoneyValue(amount: number | null | undefined): string {
    if (amount === null || amount === undefined) return this.t('unavailableValue');
    return `${formatMoney(amount)} ${this.t('egp')}`;
  }

  formatDate(dateOnly: string | null | undefined): string {
    return formatBusinessDate(dateOnly);
  }

  formatUtc(utcIso: string | null | undefined): string {
    return formatUtcInCairo(utcIso, true);
  }

  employeeLabel(userId: string | null | undefined): string {
    if (!userId) return this.t('unknownAttribution');
    const normalized = userId.trim().toLowerCase();
    const lookup =
      this.userDirectory.get(normalized) ?? this.discoveredEmployeeNames().get(normalized);
    return lookup || userId;
  }

  gateLabel(gateId: string | null | undefined, category?: PaymentCategory): string {
    if (!gateId) {
      return category === 'Membership' ? this.t('officeScope') : this.t('unknownGate');
    }
    const lookup = this.gateDirectory.get(gateId.toLowerCase());
    return lookup || gateId;
  }

  categoryLabel(category: PaymentCategory): string {
    if (category === 'Base') return this.t('catBase');
    if (category === 'Sanction') return this.t('catSanction');
    return this.t('catMembership');
  }

  sourceLabel(source: string | null): string {
    switch (source) {
      case 'PendingEntry':
      case 'PendingEntryPayment':
        return this.t('srcPendingEntry');
      case 'Ticket':
        return this.t('srcTicket');
      case 'Archive':
      case 'TicketArchive':
        return this.t('srcArchive');
      case 'Sanction':
      case 'TicketExceedTransaction':
        return this.t('srcSanction');
      case 'Membership':
        return this.t('srcMembership');
      default:
        return source ?? this.t('unavailableValue');
    }
  }

  pricingModeLabel(mode: string | null | undefined): string {
    if (mode === 'Enter') return this.t('modeEnter');
    if (mode === 'Exit') return this.t('modeExit');
    return '—';
  }

  shortReference(id: string | null | undefined): string {
    const raw = String(id ?? '').trim();
    if (!raw) return '—';
    return raw.length > 13 ? `${raw.slice(0, 8)}…${raw.slice(-4)}` : raw;
  }

  receiptBreakdown(receipt: ParkingSettlementReceipt | null) {
    return deriveReceiptBreakdown(receipt);
  }

  operationStateLabel(): string {
    switch (this.operationState()) {
      case 'Idle':
        return this.t('stateIdle');
      case 'Reviewing':
        return this.t('stateReviewing');
      case 'Previewing':
        return this.t('statePreviewing');
      case 'AwaitingConfirmation':
        return this.t('stateAwaitingConfirmation');
      case 'Submitting':
        return this.t('stateSubmitting');
      case 'Confirmed':
        return this.t('stateConfirmed');
      case 'DefinitivelyRejected':
        return this.t('stateDefinitivelyRejected');
      case 'OutcomeUnknown':
        return this.t('stateOutcomeUnknown');
    }
  }

  private extractReadableError(err: any): string {
    const status = Number(err?.status ?? 0);
    if (status === 401 || status === 403) {
      return this.t('unauthorizedError');
    }
    return this.errorExtractor.extractErrorMessage(err, this.t('loadError'));
  }

  private checkReauthNeeded(err: any): void {
    const status = Number(err?.status ?? 0);
    if (status === 401 || status === 403) {
      this.reauthRequired.emit();
    }
  }
}
