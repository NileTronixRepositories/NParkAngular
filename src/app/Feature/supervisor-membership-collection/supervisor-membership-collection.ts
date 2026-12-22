import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { EMPTY, Subject, Subscription, expand, of, switchMap, takeUntil } from 'rxjs';
import { AuthService } from '../../Services/Auth/auth-service';
import {
  isPositiveMoney,
  moneyEquals,
  validateFinanceDateRange,
} from '../../Domain/finance/finance.models';
import {
  ConfirmMembershipSettlementRequest,
  FinancialOperationState,
  MembershipActionType,
  MembershipPaymentLine,
  MembershipPaymentReport,
  MembershipSettlementPreview,
  MembershipSettlementResult,
} from '../../Domain/Membership/membership-finance.models';
import { MembershipFinanceService } from '../../Services/Membership/membership-finance.service';
import {
  MembershipRecoveryService,
  isUncertainFinancialOutcome,
} from '../../Services/Membership/membership-recovery.service';
import {
  formatBusinessDate,
  formatEgp,
  formatSubscriptionDuration,
  formatUtcInCairo,
  generateRequestId,
} from '../../Services/Membership/membership-date.util';
import { LanguageService } from '../../Services/i18n/language-service';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { ErrorExtractorService } from '../../Services/Shared/error-extractor.service';
import { ToastServices } from '../../Services/Toster/toast-services';

export const MAX_SETTLEMENT_BATCH_SIZE = 100;

interface EmployeeOption {
  id: string;
  name: string;
}

@Component({
  selector: 'app-supervisor-membership-collection',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslatePipePipe],
  templateUrl: './supervisor-membership-collection.html',
  styleUrl: './supervisor-membership-collection.css',
  providers: [
    {
      provide: I18N_DICT,
      useValue: <I18nDict>{
        ar: {
          pageTitle: 'تحصيل إيرادات الاشتراكات',
          pageSubtitle: 'مراجعة وتحصيل دفعات الاشتراكات المؤكدة من موظفي الاشتراكات',
          scopeOfficeBadge: 'نطاق المكتب (بدون بوابة)',
          scopeGateBadge: 'نطاق البوابة',
          backToWorkspaces: 'تبديل مساحة العمل',
          tabUnsettled: 'إيرادات اشتراكات غير مسلمة',
          tabHistory: 'سجل التحصيلات',
          terminologyNote:
            'الإيرادات غير المسلمة تعني دفعات مؤكدة من العميل استلمها الموظف ولم يتم تسليمها للمشرف بعد.',
          newMembershipRevenue: 'إيرادات إنشاء الاشتراكات',
          renewalRevenue: 'إيرادات تجديد الاشتراكات',
          totalMembershipRevenue: 'إجمالي إيرادات الاشتراكات',
          settledMembershipRevenue: 'إيرادات الاشتراكات المسوّاة',
          totalUnsettledRevenue: 'إيرادات الاشتراكات غير المسوّاة',
          visibleUnsettledRevenue: 'مجموع الصفحة الحالية فقط',
          totalUnsettledCount: 'إجمالي الدفعات غير المسلمة',
          selectedBatchTitle: 'الدفعة المحددة (معاينة محلية)',
          selectedBatchCount: 'المعاملات المحددة',
          membershipIdFilter: 'معرّف الاشتراك',
          membershipIdPlaceholder: 'GUID الاشتراك (اختياري)',
          mySettlementsOnly: 'تسوياتي فقط',
          invalidDateRange: 'تاريخ النهاية يجب أن يكون أكبر من أو يساوي تاريخ البداية.',
          colRequestId: 'معرّف الطلب',
          loadUnsettledError: 'تعذر تحميل الإيرادات غير المسلمة. يرجى المحاولة مرة أخرى.',
          loadHistoryError: 'تعذر تحميل سجل التحصيلات. يرجى المحاولة مرة أخرى.',
          retry: 'إعادة المحاولة',
          unavailableTotal: 'غير متاح',
          historyTotalSettled: 'إجمالي المبالغ المحصلة (حسب التصفية)',
          receivingEmployee: 'الموظف المستلم للمبلغ',
          filtersTitle: 'التصفية والبحث',
          unsettledListTitle: 'المعاملات غير المسلمة',
          historyListTitle: 'سجل التحصيلات السابقة',
          rowsPerPage: 'الصفوف',
          allEmployees: 'جميع الموظفين',
          fromDate: 'من تاريخ الدفع',
          toDate: 'إلى تاريخ الدفع',
          settlementFromDate: 'من تاريخ التحصيل',
          settlementToDate: 'إلى تاريخ التحصيل',
          transactionType: 'نوع العملية',
          allTypes: 'الكل',
          creation: 'إنشاء اشتراك',
          renewal: 'تجديد اشتراك',
          applyFilters: 'تطبيق',
          clearFilters: 'مسح',
          selectVisiblePage: 'تحديد الصفحة الظاهرة',
          clearSelection: 'إلغاء التحديد',
          previewSettlement: 'معاينة التحصيل',
          confirmSettlement: 'تأكيد التحصيل',
          colMember: 'المشترك',
          colOperation: 'العملية',
          colPlan: 'الباقة',
          colAmount: 'المبلغ',
          colEmployee: 'الموظف المستلم',
          colPaymentDate: 'تاريخ الدفع',
          colStatus: 'حالة التسليم',
          statusUnsettled: 'غير مسلّم',
          statusSettled: 'تم التسليم',
          noUnsettled: 'لا توجد دفعات اشتراكات غير مسلمة مطابقة لمعايير البحث.',
          noHistory: 'لا توجد سجلات تحصيل مطابقة لمعايير البحث.',
          colSettlementId: 'معرّف التحصيل',
          colSupervisor: 'المشرف',
          colSettlementDate: 'تاريخ التحصيل',
          colTxCount: 'عدد المعاملات',
          colTotalAmount: 'إجمالي المبلغ',
          colActions: 'التفاصيل',
          viewDetails: 'عرض التفاصيل',
          previewTitle: 'معاينة تسليم إيرادات الاشتراكات',
          previewSubtitle: 'المبلغ الإجمالي محسوب ومعتمد من الخادم — المعاينة لا تحجز المعاملات',
          serverCalculatedTotal: 'الإجمالي المعتمد من الخادم',
          eligibleYes: 'مؤهل للتحصيل',
          eligibleNo: 'غير مؤهل للتحصيل',
          ineligibleWarning:
            'بعض المعاملات المحددة غير متاحة أو تم تسليمها مسبقاً. تم تحديث القائمة؛ يرجى إعادة التحديد وطلب معاينة جديدة.',
          unavailableIdsLabel: 'معاملات غير متاحة',
          alreadySettledIdsLabel: 'معاملات تم تسليمها مسبقاً',
          supervisorConfirmLabel: 'أؤكد استلام كامل المبلغ المحدد من الموظف.',
          confirming: 'جاري تأكيد التحصيل...',
          receiptTitle: 'إيصال تأكيد التحصيل',
          receiptSubtitle: 'تم تسجيل تسليم المبلغ بنجاح في سجل التحصيلات',
          detailsTitle: 'تفاصيل التحصيل',
          close: 'إغلاق',
          cancel: 'إلغاء',
          prev: 'السابق',
          next: 'التالي',
          total: 'الإجمالي',
          page: 'صفحة',
          of: 'من',
          unknownOutcomeTitle: 'نتيجة التحصيل غير مؤكدة',
          unknownOutcomeMessage:
            'تعذر التأكد من نتيجة العملية. لا تقم بتحصيل المبلغ مرة أخرى. يرجى استرجاع العملية الأصلية قبل بدء عملية مالية جديدة.',
          conflictOutcomeTitle: 'تعارض في معرّف طلب التحصيل (Membership.RequestIdConflict)',
          conflictOutcomeMessage:
            'تم استخدام معرّف الطلب هذا مسبقاً لعملية أو بيانات مختلفة. تحقق من سجل التحصيلات أولاً، ثم أنهِ التنبيه للبدء بطلب جديد.',
          dismissConflictBtn: 'إنهاء التحقق وإغلاق التنبيه',
          replaySettlementBtn: 'استرجاع / إعادة إرسال التحصيل الأصلي',
          verifySettlementHistoryBtn: 'التحقق في سجل التحصيلات',
          verifyingSettlement: 'جاري التحقق...',
          settlementNotFoundInHistory:
            'لم يتم العثور على معرّف طلب التحصيل في سجل التحصيلات بعد. عدم وجوده لا يثبت فشله؛ يرجى استخدام استرجاع التحصيل الأصلي.',
        },
        en: {
          pageTitle: 'Membership Revenue Collection',
          pageSubtitle:
            'Review and settle confirmed customer membership payments received by employees',
          scopeOfficeBadge: 'Office Scope (No Gate)',
          scopeGateBadge: 'Gate Scope',
          backToWorkspaces: 'Switch Workspace',
          tabUnsettled: 'Unsettled Membership Revenue',
          tabHistory: 'Settlement History',
          terminologyNote:
            'Unsettled revenue represents confirmed customer payments received by employees that have not yet been handed over to a Supervisor.',
          newMembershipRevenue: 'New Membership Revenue',
          renewalRevenue: 'Renewal Revenue',
          totalMembershipRevenue: 'Total Membership Revenue',
          settledMembershipRevenue: 'Settled Revenue',
          totalUnsettledRevenue: 'Unsettled Revenue',
          visibleUnsettledRevenue: 'Visible Page Subtotal',
          totalUnsettledCount: 'Total Unsettled Transactions',
          selectedBatchTitle: 'Selected Batch (Client Preview)',
          selectedBatchCount: 'Selected Transactions',
          membershipIdFilter: 'Membership ID',
          membershipIdPlaceholder: 'Membership GUID (optional)',
          mySettlementsOnly: 'My Settlements Only',
          invalidDateRange: 'To date must be greater than or equal to From date.',
          colRequestId: 'Request ID',
          loadUnsettledError: 'Failed to load unsettled membership revenue. Please retry.',
          loadHistoryError: 'Failed to load settlement history. Please retry.',
          retry: 'Retry',
          unavailableTotal: 'Unavailable',
          historyTotalSettled: 'Total Settled Amount (Filtered)',
          receivingEmployee: 'Receiving Employee',
          filtersTitle: 'Filters',
          unsettledListTitle: 'Unsettled Transactions',
          historyListTitle: 'Settlement History',
          rowsPerPage: 'Rows',
          allEmployees: 'All Employees',
          fromDate: 'Payment From',
          toDate: 'Payment To',
          settlementFromDate: 'Settlement From',
          settlementToDate: 'Settlement To',
          transactionType: 'Operation Type',
          allTypes: 'All Types',
          creation: 'Creation',
          renewal: 'Renewal',
          applyFilters: 'Apply',
          clearFilters: 'Clear',
          selectVisiblePage: 'Select Visible Page',
          clearSelection: 'Clear Selection',
          previewSettlement: 'Preview Settlement',
          confirmSettlement: 'Confirm Settlement',
          colMember: 'Member',
          colOperation: 'Operation',
          colPlan: 'Subscription Plan',
          colAmount: 'Amount',
          colEmployee: 'Receiving Employee',
          colPaymentDate: 'Payment Date',
          colStatus: 'Settlement Status',
          statusUnsettled: 'Unsettled',
          statusSettled: 'Settled',
          noUnsettled: 'No unsettled membership payments match the current filters.',
          noHistory: 'No settlement history records match the current filters.',
          colSettlementId: 'Settlement ID',
          colSupervisor: 'Supervisor',
          colSettlementDate: 'Settlement Date',
          colTxCount: 'Transactions',
          colTotalAmount: 'Total Amount',
          colActions: 'Details',
          viewDetails: 'Details',
          previewTitle: 'Membership Settlement Preview',
          previewSubtitle:
            'Server-calculated authoritative total — preview does not reserve transactions',
          serverCalculatedTotal: 'Server-Calculated Total',
          eligibleYes: 'Eligible for Settlement',
          eligibleNo: 'Ineligible for Settlement',
          ineligibleWarning:
            'One or more selected transactions are unavailable or already settled. The unsettled list has been refreshed; please re-select and preview again.',
          unavailableIdsLabel: 'Unavailable Transactions',
          alreadySettledIdsLabel: 'Already Settled Transactions',
          supervisorConfirmLabel:
            'I confirm that I have received the full selected amount from this employee.',
          confirming: 'Confirming Settlement...',
          receiptTitle: 'Settlement Confirmation Receipt',
          receiptSubtitle: 'Membership revenue handover recorded successfully',
          detailsTitle: 'Settlement Details',
          close: 'Close',
          cancel: 'Cancel',
          prev: 'Prev',
          next: 'Next',
          total: 'Total',
          page: 'Page',
          of: 'of',
          unknownOutcomeTitle: 'Settlement Outcome Unconfirmed',
          unknownOutcomeMessage:
            'The operation outcome could not be confirmed. Do not collect payment again. Recover the original operation before starting another financial request.',
          conflictOutcomeTitle: 'Settlement Request Conflict (Membership.RequestIdConflict)',
          conflictOutcomeMessage:
            'This request ID was already used for another operation or payload. Check settlement history first, then dismiss this alert to start fresh.',
          dismissConflictBtn: 'Clear Conflict Alert',
          replaySettlementBtn: 'Recover / Replay Original Settlement',
          verifySettlementHistoryBtn: 'Check Settlement History',
          verifyingSettlement: 'Checking...',
          settlementNotFoundInHistory:
            'Settlement Request ID was not matched in settlement history. Absence does not prove failure; replay the original settlement request to confirm.',
        },
      },
    },
  ],
})
export class SupervisorMembershipCollectionComponent implements OnInit, OnDestroy {
  public readonly lang = inject(LanguageService);
  private readonly auth = inject(AuthService);
  private readonly financeSvc = inject(MembershipFinanceService);
  private readonly recoverySvc = inject(MembershipRecoveryService);
  private readonly errorExtractor = inject(ErrorExtractorService);
  private readonly toast = inject(ToastServices);

  readonly maxBatchSize = MAX_SETTLEMENT_BATCH_SIZE;

  get hasGateScope(): boolean {
    return this.auth.hasGateScope();
  }

  get activeGateNumber(): number | null {
    return this.auth.getGateData()?.gateNumber ?? null;
  }

  get activeGateRoute(): string | null {
    if (!this.hasGateScope || !this.auth.canAccessGateMonitoring) return null;
    const type = Number(this.auth.getGateData()?.gateType ?? 0);
    if (type === 1) return '/tickets/entry';
    if (type === 2) return '/tickets/exit';
    return null;
  }

  get canAccessParkingSettlement(): boolean {
    return this.hasGateScope && !!this.auth.canAccessParkingSettlement;
  }

  get canAccessSupervisorReports(): boolean {
    return this.hasGateScope && !!this.auth.canAccessSupervisorReports;
  }

  // ===== Active Tab =====
  activeTab = signal<'unsettled' | 'history'>('unsettled');

  // ===== Unsettled Tab State =====
  unsettledLoading = signal(false);
  unsettledLoadError = signal<string | null>(null);
  unsettledRows = signal<MembershipPaymentLine[]>([]);
  unsettledTotals = signal<MembershipPaymentReport['totals'] | null>(null);
  unsettledPage = signal(1);
  unsettledPageSize = signal(25);
  unsettledTotalItems = signal<number | null>(null);
  unsettledTotalPages = computed(() =>
    Math.max(1, Math.ceil((this.unsettledTotalItems() ?? 0) / this.unsettledPageSize())),
  );
  authoritativeUnsettledRevenue = computed<number | null>(
    () => this.unsettledTotals()?.unsettledMembershipRevenue ?? null,
  );

  // Filters (DO NOT default to today — prior-day unsettled funds must remain discoverable)
  filterFrom = '';
  filterTo = '';
  filterEmployeeId = '';
  filterMembershipId = '';
  filterTransactionType: '' | 1 | 2 = '';

  // Known receiving employees discovered dynamically from backend payment lines
  discoveredEmployees = signal<EmployeeOption[]>([]);

  // ===== Selection State (Single employee, max 100 distinct transactions) =====
  selectedMap = signal<Map<string, MembershipPaymentLine>>(new Map());
  selectedTransactions = computed(() => Array.from(this.selectedMap().values()));
  selectedCount = computed(() => this.selectedMap().size);
  selectedEmployeeId = computed<string | null>(() => {
    const first = this.selectedTransactions()[0];
    return first ? first.receivedByUserId : null;
  });
  selectedEmployeeName = computed<string>(() => {
    const first = this.selectedTransactions()[0];
    return first ? first.receivedByName : '';
  });
  selectedClientSubtotal = computed(() =>
    this.selectedTransactions().reduce((sum, item) => sum + Number(item.amount ?? 0), 0),
  );
  visiblePageUnsettledTotal = computed(() =>
    this.unsettledRows().reduce((sum, item) => sum + Number(item.amount ?? 0), 0),
  );

  // ===== Settlement Preview & Confirmation State =====
  previewLoading = signal(false);
  activePreview = signal<MembershipSettlementPreview | null>(null);
  supervisorConfirmed = signal(false);
  settlementOpState = signal<FinancialOperationState>('Idle');
  settlementError = signal<string | null>(null);
  settlementRequestConflict = signal(false);
  pendingSettlementRequest = signal<ConfirmMembershipSettlementRequest | null>(null);
  settlementReceipt = signal<MembershipSettlementResult | null>(null);
  verifyingSettlementHistory = signal(false);
  settlementVerificationNote = signal<string | null>(null);

  isSubmittingSettlement = computed(() => this.settlementOpState() === 'Submitting');
  isSettlementUnknown = computed(() => this.settlementOpState() === 'OutcomeUnknown');
  isPreviewEffectivelyEligible = computed(() => {
    const preview = this.activePreview();
    if (!preview || !preview.eligible) return false;
    if (preview.unavailableIds.length > 0 || preview.alreadySettledIds.length > 0) return false;
    if (preview.transactionCount <= 0 || !isPositiveMoney(preview.totalAmount)) return false;
    if (
      preview.transactions.length > 0 &&
      preview.transactions.some((tx) => tx.settlementStatus === 'Settled')
    ) {
      return false;
    }
    const selEmp = this.selectedEmployeeId();
    if (selEmp && preview.employeeUserId.toLowerCase() !== selEmp.toLowerCase()) return false;
    return true;
  });
  canConfirmSettlement = computed(() => {
    if (!this.isPreviewEffectivelyEligible()) return false;
    if (this.isSubmittingSettlement() || this.isSettlementUnknown()) return false;
    return this.supervisorConfirmed();
  });

  // ===== History Tab State =====
  historyLoading = signal(false);
  historyLoadError = signal<string | null>(null);
  historyRows = signal<MembershipSettlementResult[]>([]);
  historyReportTotalAmount = signal<number | null>(null);
  historyReportTransactionCount = signal<number | null>(null);
  historyPage = signal(1);
  historyPageSize = signal(25);
  historyTotalItems = signal(0);
  historyTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.historyTotalItems() / this.historyPageSize())),
  );
  historyFrom = '';
  historyTo = '';
  historyEmployeeId = '';
  historyOnlyMine = false;

  // Settlement Details Modal
  detailsLoading = signal(false);
  detailsRecord = signal<MembershipSettlementResult | null>(null);

  private unsettledSub?: Subscription;
  private historySub?: Subscription;
  private destroy$ = new Subject<void>();

  ngOnInit(): void {
    this.restorePendingSettlementIfAny();
    this.loadUnsettled();
  }

  ngOnDestroy(): void {
    this.unsettledSub?.unsubscribe();
    this.historySub?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }

  private restorePendingSettlementIfAny(): void {
    const pendingList = this.recoverySvc.getPendingForCurrentActor('settlement');
    const pending = pendingList[pendingList.length - 1];
    if (pending && pending.canReplayFromStorage && pending.replayPayload) {
      this.pendingSettlementRequest.set(
        pending.replayPayload as ConfirmMembershipSettlementRequest,
      );
      this.settlementRequestConflict.set(!!pending.conflictDetected);
      this.settlementOpState.set('OutcomeUnknown');
      this.settlementError.set(
        pending.conflictDetected ? this.conflictOutcomeMessage() : this.unknownOutcomeMessage(),
      );
    }
  }

  switchTab(tab: 'unsettled' | 'history'): void {
    this.activeTab.set(tab);
    if (tab === 'history' && this.historyRows().length === 0 && !this.historyLoading()) {
      this.loadHistory();
    }
  }

  // ==================== UNSETTLED TRANSACTIONS ====================

  loadUnsettled(): void {
    const range = validateFinanceDateRange(this.filterFrom, this.filterTo);
    if (!range.valid) {
      this.toast.warn(
        this.lang.isRTL()
          ? 'تاريخ النهاية يجب أن يكون أكبر من أو يساوي تاريخ البداية.'
          : 'To date must be greater than or equal to From date.',
      );
      return;
    }

    this.unsettledSub?.unsubscribe();
    this.unsettledLoading.set(true);
    this.unsettledLoadError.set(null);

    this.unsettledSub = this.financeSvc
      .getUnsettledTransactions({
        from: this.filterFrom || undefined,
        to: this.filterTo || undefined,
        employeeUserId: this.filterEmployeeId || undefined,
        membershipId: this.filterMembershipId.trim() || undefined,
        transactionType: this.filterTransactionType || undefined,
        pageNumber: this.unsettledPage(),
        pageSize: this.unsettledPageSize(),
      })
      .subscribe({
        next: (report) => {
          this.unsettledRows.set(report.data);
          this.unsettledTotalItems.set(report.totalItems);
          this.unsettledTotals.set(report.totals);
          this.unsettledPage.set(report.pageNumber);
          this.unsettledLoadError.set(null);
          this.mergeDiscoveredEmployees(report.data);
          this.unsettledLoading.set(false);
        },
        error: (err) => {
          // Never present stale or missing totals as confirmed zero revenue (FIX-028)
          this.unsettledRows.set([]);
          this.unsettledTotals.set(null);
          this.unsettledTotalItems.set(null);
          this.unsettledLoadError.set(
            this.errorExtractor.extractErrorMessage(
              err,
              this.lang.isRTL()
                ? 'تعذر تحميل الإيرادات غير المسلمة. يرجى المحاولة مرة أخرى.'
                : 'Failed to load unsettled membership revenue. Please retry.',
            ),
          );
          this.unsettledLoading.set(false);
        },
      });
  }

  applyUnsettledFilters(): void {
    this.unsettledPage.set(1);
    this.loadUnsettled();
  }

  clearUnsettledFilters(): void {
    this.filterFrom = '';
    this.filterTo = '';
    this.filterEmployeeId = '';
    this.filterMembershipId = '';
    this.filterTransactionType = '';
    this.unsettledPage.set(1);
    this.loadUnsettled();
  }

  changeUnsettledPageSize(size: number): void {
    this.unsettledPageSize.set(Math.min(100, Math.max(1, Number(size) || 25)));
    this.unsettledPage.set(1);
    this.loadUnsettled();
  }

  prevUnsettledPage(): void {
    if (this.unsettledPage() <= 1) return;
    this.unsettledPage.update((p) => p - 1);
    this.loadUnsettled();
  }

  nextUnsettledPage(): void {
    if (this.unsettledPage() >= this.unsettledTotalPages()) return;
    this.unsettledPage.update((p) => p + 1);
    this.loadUnsettled();
  }

  private mergeDiscoveredEmployees(lines: MembershipPaymentLine[]): void {
    const map = new Map<string, EmployeeOption>();
    for (const existing of this.discoveredEmployees()) {
      map.set(existing.id, existing);
    }
    for (const line of lines) {
      if (line.receivedByUserId) {
        map.set(line.receivedByUserId, {
          id: line.receivedByUserId,
          name: line.receivedByName || line.receivedByUserId,
        });
      }
    }
    this.discoveredEmployees.set(
      Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name)),
    );
  }

  // ==================== SELECTION RULES ====================

  isSelected(transactionId: string): boolean {
    return this.selectedMap().has(transactionId);
  }

  isRowBlockedByDifferentEmployee(row: MembershipPaymentLine): boolean {
    const activeEmployee = this.selectedEmployeeId();
    return !!activeEmployee && activeEmployee !== row.receivedByUserId;
  }

  toggleRowSelection(row: MembershipPaymentLine): void {
    if (this.isSettlementUnknown() || this.isSubmittingSettlement()) return;

    const current = new Map(this.selectedMap());

    if (current.has(row.transactionId)) {
      current.delete(row.transactionId);
      this.updateSelection(current);
      return;
    }

    // Rule 1: Single receiving employee per settlement batch
    const lockedEmployee = this.selectedEmployeeId();
    if (lockedEmployee && lockedEmployee !== row.receivedByUserId) {
      this.toast.warn(
        this.lang.isRTL()
          ? 'لا يمكن دمج معاملات لأكثر من موظف في دفعة تحصيل واحدة. اختر معاملات موظف واحد فقط.'
          : 'Cannot mix transactions from different employees in one settlement batch. Select transactions for a single employee.',
      );
      return;
    }

    // Rule 2: Maximum 100 distinct transactions per batch
    if (current.size >= MAX_SETTLEMENT_BATCH_SIZE) {
      this.toast.warn(
        this.lang.isRTL()
          ? `الحد الأقصى للدفعة الواحدة هو ${MAX_SETTLEMENT_BATCH_SIZE} معاملة.`
          : `A maximum of ${MAX_SETTLEMENT_BATCH_SIZE} distinct transactions can be settled per batch.`,
      );
      return;
    }

    current.set(row.transactionId, row);
    this.updateSelection(current);
  }

  selectVisiblePage(): void {
    if (this.isSettlementUnknown() || this.isSubmittingSettlement()) return;

    const visible = this.unsettledRows();
    if (!visible.length) return;

    // Determine target employee: existing selected employee, filtered employee, or check if visible page has single employee
    let targetEmployeeId = this.selectedEmployeeId() || this.filterEmployeeId || null;

    if (!targetEmployeeId) {
      const uniqueEmployees = new Set(visible.map((r) => r.receivedByUserId).filter(Boolean));
      if (uniqueEmployees.size > 1) {
        this.toast.warn(
          this.lang.isRTL()
            ? 'تحتوي الصفحة الحالية على أكثر من موظف. يرجى التصفية حسب موظف محدد أولاً قبل تحديد الصفحة.'
            : 'The visible page contains multiple employees. Filter by a single receiving employee first before selecting the visible page.',
        );
        return;
      }
      targetEmployeeId = Array.from(uniqueEmployees)[0] ?? null;
    }

    if (!targetEmployeeId) return;

    const current = new Map(this.selectedMap());
    let limitReached = false;

    for (const row of visible) {
      if (row.receivedByUserId !== targetEmployeeId) continue;
      if (current.has(row.transactionId)) continue;
      if (current.size >= MAX_SETTLEMENT_BATCH_SIZE) {
        limitReached = true;
        break;
      }
      current.set(row.transactionId, row);
    }

    if (limitReached) {
      this.toast.warn(
        this.lang.isRTL()
          ? `تم الوصول إلى الحد الأقصى (${MAX_SETTLEMENT_BATCH_SIZE} معاملة) في الدفعة الواحدة.`
          : `Reached the maximum batch limit of ${MAX_SETTLEMENT_BATCH_SIZE} transactions.`,
      );
    }

    this.updateSelection(current);
  }

  clearSelection(): void {
    if (this.isSubmittingSettlement()) return;
    this.updateSelection(new Map());
  }

  private updateSelection(next: Map<string, MembershipPaymentLine>): void {
    this.selectedMap.set(next);
    // Invalidate any previous preview whenever selection changes
    this.activePreview.set(null);
    this.supervisorConfirmed.set(false);
    this.settlementError.set(null);
    if (this.settlementOpState() !== 'OutcomeUnknown') {
      this.settlementOpState.set(next.size > 0 ? 'Reviewing' : 'Idle');
    }
  }

  // ==================== PREVIEW & CONFIRM SETTLEMENT ====================

  requestPreview(): void {
    if (this.previewLoading() || this.isSettlementUnknown()) return;
    const employeeUserId = this.selectedEmployeeId();
    const transactionIds = Array.from(this.selectedMap().keys());

    if (!employeeUserId || transactionIds.length === 0) {
      this.toast.warn(
        this.lang.isRTL()
          ? 'يرجى تحديد معاملة واحدة على الأقل لموظف واحد.'
          : 'Please select at least one transaction for a single employee.',
      );
      return;
    }

    if (transactionIds.length > MAX_SETTLEMENT_BATCH_SIZE) {
      this.toast.warn(
        this.lang.isRTL()
          ? `الحد الأقصى للدفعة هو ${MAX_SETTLEMENT_BATCH_SIZE} معاملة.`
          : `Maximum batch size is ${MAX_SETTLEMENT_BATCH_SIZE} transactions.`,
      );
      return;
    }

    this.previewLoading.set(true);
    this.settlementError.set(null);
    this.supervisorConfirmed.set(false);

    this.financeSvc
      .previewSettlement({ employeeUserId, transactionIds }, true)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (preview) => {
          this.previewLoading.set(false);
          this.activePreview.set(preview);
          const eligible =
            preview.eligible &&
            preview.unavailableIds.length === 0 &&
            preview.alreadySettledIds.length === 0;
          this.settlementOpState.set(eligible ? 'AwaitingConfirmation' : 'DefinitivelyRejected');

          if (!eligible) {
            // Refresh outstanding list when preview reports unavailable or already-settled IDs
            this.loadUnsettled();
          }
        },
        error: (err) => {
          this.previewLoading.set(false);
          const codes = this.errorExtractor.extractErrorCodes(err);
          if (
            codes.includes('Membership.TransactionAlreadySettled') ||
            codes.includes('Membership.SettlementConflict') ||
            codes.includes('Membership.EmployeeNotFound')
          ) {
            this.loadUnsettled();
          }
          this.toast.fromProblem(err);
        },
      });
  }

  closePreview(): void {
    if (this.isSubmittingSettlement()) return;
    this.activePreview.set(null);
    this.supervisorConfirmed.set(false);
    this.settlementError.set(null);
    if (this.settlementOpState() !== 'OutcomeUnknown') {
      this.settlementOpState.set(this.selectedCount() > 0 ? 'Reviewing' : 'Idle');
    }
  }

  confirmSettlement(): void {
    if (!this.canConfirmSettlement()) return;
    const preview = this.activePreview();
    if (!preview || !preview.eligible) return;

    // Use the exact authoritative total and transaction IDs returned by preview
    const transactionIds = preview.transactions.map((tx) => tx.transactionId);
    const request: ConfirmMembershipSettlementRequest = {
      requestId: generateRequestId(),
      employeeUserId: preview.employeeUserId,
      transactionIds,
      expectedTotalAmount: Number(preview.totalAmount),
    };

    this.pendingSettlementRequest.set(request);
    this.recoverySvc.savePending({
      kind: 'settlement',
      requestId: request.requestId,
      targetId: request.employeeUserId,
      summaryLabel: `${preview.employeeName} (${preview.transactionCount})`,
      amount: request.expectedTotalAmount,
      replayPayload: request,
      canReplayFromStorage: true,
    });

    this.dispatchSettlement(request, false);
  }

  replayPendingSettlement(): void {
    const request = this.pendingSettlementRequest();
    if (!request || this.isSubmittingSettlement()) return;
    this.dispatchSettlement(request, true);
  }

  /**
   * Authoritatively searches Supervisor settlement history across ALL pages for the exact
   * unresolved requestId (never assuming absence on page 1 means failure).
   * Verifies requestId, employeeUserId, totalAmount, transactionCount, and transactionIds
   * before clearing recovery state.
   */
  verifyPendingSettlementInHistory(): void {
    const request = this.pendingSettlementRequest();
    if (!request || this.verifyingSettlementHistory() || this.isSubmittingSettlement()) return;

    this.verifyingSettlementHistory.set(true);
    this.settlementVerificationNote.set(null);

    const pageSize = 100;
    const supervisorUserId = this.auth.userId || undefined;
    let foundCandidate: MembershipSettlementResult | null = null;

    const fetchPage = (pageNumber: number) =>
      this.financeSvc.getSettlements({
        employeeUserId: request.employeeUserId,
        supervisorUserId,
        pageNumber,
        pageSize,
      });

    fetchPage(1)
      .pipe(
        expand((report) => {
          const matched = report.data.find((item) => item.requestId === request.requestId) ?? null;
          if (matched) {
            foundCandidate = matched;
            return EMPTY;
          }
          const loadedSoFar = report.pageNumber * report.pageSize;
          const hasMore =
            report.data.length > 0 &&
            (loadedSoFar < report.totalItems ||
              (report.totalItems === 0 && report.data.length === pageSize));
          if (!hasMore || report.pageNumber >= 50) {
            return EMPTY;
          }
          return fetchPage(report.pageNumber + 1);
        }),
        takeUntil(this.destroy$),
      )
      .subscribe({
        next: (report) => {
          if (!foundCandidate) {
            foundCandidate =
              report.data.find((item) => item.requestId === request.requestId) ?? null;
          }
        },
        complete: () => {
          if (!foundCandidate) {
            this.verifyingSettlementHistory.set(false);
            // Absence does NOT prove failure — preserve recovery lock!
            this.settlementVerificationNote.set(
              this.lang.isRTL()
                ? 'لم يتم العثور على معرّف طلب التحصيل في سجل التحصيلات بعد. عدم وجوده لا يثبت فشله؛ يرجى استخدام استرجاع التحصيل الأصلي.'
                : 'Settlement Request ID was not matched in settlement history. Absence does not prove failure; replay the original settlement request to confirm.',
            );
            return;
          }

          const candidate = foundCandidate;
          const verifyAndAccept = (full: MembershipSettlementResult) => {
            this.verifyingSettlementHistory.set(false);
            if (!this.matchesPendingSettlement(full, request)) {
              this.settlementVerificationNote.set(
                this.lang.isRTL()
                  ? 'تم العثور على معرّف الطلب لكن بيانات الإيصال لا تطابق الطلب الأصلي. يرجى مراجعة السجل.'
                  : 'Request ID was found, but receipt details do not match the original request. Please inspect settlement history.',
              );
              return;
            }

            this.recoverySvc.clearPending(request.requestId);
            this.pendingSettlementRequest.set(null);
            this.settlementRequestConflict.set(false);
            this.activePreview.set(null);
            this.supervisorConfirmed.set(false);
            this.settlementOpState.set('Succeeded');
            this.settlementError.set(null);
            this.settlementVerificationNote.set(null);
            this.selectedMap.set(new Map());
            this.settlementReceipt.set(full);
            this.loadUnsettled();
            this.loadHistory();
          };

          if (candidate.transactions && candidate.transactions.length > 0) {
            verifyAndAccept(candidate);
            return;
          }

          this.financeSvc
            .getSettlementById(candidate.settlementId)
            .pipe(
              switchMap((detail) => of(detail)),
              takeUntil(this.destroy$),
            )
            .subscribe({
              next: (detail) => verifyAndAccept(detail),
              error: () => {
                // Fall back to summary verification if details endpoint fails
                verifyAndAccept(candidate);
              },
            });
        },
        error: () => {
          this.verifyingSettlementHistory.set(false);
          this.settlementVerificationNote.set(
            this.lang.isRTL()
              ? 'تعذر التحقق من سجل التحصيلات حالياً. تبقى عملية التحصيل الأصلية محفوظة للاسترجاع.'
              : 'Could not query settlement history right now. The original settlement remains safely preserved for recovery.',
          );
        },
      });
  }

  private matchesPendingSettlement(
    receipt: MembershipSettlementResult,
    request: ConfirmMembershipSettlementRequest,
  ): boolean {
    if (receipt.requestId !== request.requestId) return false;
    if (receipt.employeeUserId.toLowerCase() !== request.employeeUserId.toLowerCase()) return false;
    if (!moneyEquals(receipt.totalAmount, request.expectedTotalAmount)) return false;
    if (receipt.transactionCount !== request.transactionIds.length) return false;

    if (receipt.transactions && receipt.transactions.length > 0) {
      const expected = new Set(request.transactionIds.map((id) => id.toLowerCase()));
      if (receipt.transactions.length !== expected.size) return false;
      for (const tx of receipt.transactions) {
        if (!expected.has(tx.transactionId.toLowerCase())) return false;
      }
    }
    return true;
  }

  private dispatchSettlement(request: ConfirmMembershipSettlementRequest, isReplay: boolean): void {
    this.settlementOpState.set('Submitting');
    this.settlementError.set(null);
    this.settlementVerificationNote.set(null);

    this.financeSvc
      .confirmSettlement(request, true)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (result) => {
          this.recoverySvc.clearPending(request.requestId);
          this.pendingSettlementRequest.set(null);
          this.settlementRequestConflict.set(false);
          this.activePreview.set(null);
          this.supervisorConfirmed.set(false);
          this.settlementOpState.set('Succeeded');
          this.selectedMap.set(new Map());
          this.settlementReceipt.set(result);

          if (!isReplay) {
            this.toast.success(
              this.lang.isRTL()
                ? 'تم تأكيد تحصيل إيرادات الاشتراكات بنجاح'
                : 'Membership revenue settlement confirmed successfully',
            );
          }

          this.loadUnsettled();
          this.loadHistory();
        },
        error: (err) => {
          const codes = this.errorExtractor.extractErrorCodes(err);

          if (codes.includes('Membership.RequestIdConflict')) {
            this.settlementRequestConflict.set(true);
            this.settlementOpState.set('OutcomeUnknown');
            this.recoverySvc.savePending({
              kind: 'settlement',
              requestId: request.requestId,
              targetId: request.employeeUserId,
              summaryLabel: `${this.selectedEmployeeName() || request.employeeUserId} (${request.transactionIds.length})`,
              amount: request.expectedTotalAmount,
              replayPayload: request,
              canReplayFromStorage: true,
              conflictDetected: true,
            });
            const msg =
              this.toast.getReasonMessage('Membership.RequestIdConflict', '') ||
              this.conflictOutcomeMessage();
            this.settlementError.set(msg);
            this.toast.error(msg);
            return;
          }

          if (isUncertainFinancialOutcome(err, codes)) {
            this.settlementRequestConflict.set(false);
            this.settlementOpState.set('OutcomeUnknown');
            const mapped = codes.length ? this.toast.getReasonMessage(codes[0], '') : '';
            this.settlementError.set(mapped || this.unknownOutcomeMessage());
            this.toast.warn(this.unknownOutcomeMessage());
            return;
          }

          // Definitive rejection -> clear pending UUID, do NOT mark locally settled, refresh & require new preview
          this.recoverySvc.clearPending(request.requestId);
          this.pendingSettlementRequest.set(null);
          this.settlementRequestConflict.set(false);
          this.settlementOpState.set('DefinitivelyRejected');
          this.supervisorConfirmed.set(false);

          const staleConflict =
            codes.includes('Membership.TransactionAlreadySettled') ||
            codes.includes('Membership.SettlementConflict') ||
            codes.includes('Membership.SettlementAmountMismatch') ||
            codes.includes('Membership.InvalidSelection');

          if (staleConflict) {
            this.activePreview.set(null);
            this.loadUnsettled();
          }

          const localized =
            (codes.length ? this.toast.getReasonMessage(codes[0], '') : '') ||
            this.errorExtractor.extractErrorMessage(
              err,
              this.lang.isRTL() ? 'تعذر تأكيد التحصيل.' : 'Failed to confirm settlement.',
            );

          this.settlementError.set(localized);
          this.toast.error(localized);
        },
      });
  }

  dismissConflictAfterInvestigation(): void {
    const request = this.pendingSettlementRequest();
    if (
      !request ||
      !this.settlementRequestConflict() ||
      this.isSubmittingSettlement() ||
      this.verifyingSettlementHistory()
    ) {
      return;
    }

    this.recoverySvc.clearPending(request.requestId);
    this.pendingSettlementRequest.set(null);
    this.settlementRequestConflict.set(false);
    this.activePreview.set(null);
    this.supervisorConfirmed.set(false);
    this.settlementError.set(null);
    this.settlementVerificationNote.set(null);
    this.settlementOpState.set(this.selectedCount() > 0 ? 'Reviewing' : 'Idle');
    this.loadUnsettled();
    this.loadHistory();
  }

  closeReceipt(): void {
    this.settlementReceipt.set(null);
    this.settlementOpState.set('Idle');
  }

  // ==================== SETTLEMENT HISTORY ====================

  loadHistory(): void {
    const range = validateFinanceDateRange(this.historyFrom, this.historyTo);
    if (!range.valid) {
      this.toast.warn(
        this.lang.isRTL()
          ? 'تاريخ النهاية يجب أن يكون أكبر من أو يساوي تاريخ البداية.'
          : 'To date must be greater than or equal to From date.',
      );
      return;
    }

    this.historySub?.unsubscribe();
    this.historyLoading.set(true);
    this.historyLoadError.set(null);

    this.historySub = this.financeSvc
      .getSettlements({
        from: this.historyFrom || undefined,
        to: this.historyTo || undefined,
        employeeUserId: this.historyEmployeeId || undefined,
        supervisorUserId: this.historyOnlyMine ? this.auth.userId || undefined : undefined,
        pageNumber: this.historyPage(),
        pageSize: this.historyPageSize(),
      })
      .subscribe({
        next: (report) => {
          this.historyRows.set(report.data);
          this.historyTotalItems.set(report.totalItems);
          this.historyReportTotalAmount.set(report.totalAmount);
          this.historyReportTransactionCount.set(report.transactionCount);
          this.historyPage.set(report.pageNumber);
          this.historyLoadError.set(null);
          this.historyLoading.set(false);
        },
        error: (err) => {
          this.historyRows.set([]);
          this.historyReportTotalAmount.set(null);
          this.historyReportTransactionCount.set(null);
          this.historyLoadError.set(
            this.errorExtractor.extractErrorMessage(
              err,
              this.lang.isRTL()
                ? 'تعذر تحميل سجل التحصيلات. يرجى المحاولة مرة أخرى.'
                : 'Failed to load settlement history. Please retry.',
            ),
          );
          this.historyLoading.set(false);
        },
      });
  }

  applyHistoryFilters(): void {
    this.historyPage.set(1);
    this.loadHistory();
  }

  clearHistoryFilters(): void {
    this.historyFrom = '';
    this.historyTo = '';
    this.historyEmployeeId = '';
    this.historyOnlyMine = false;
    this.historyPage.set(1);
    this.loadHistory();
  }

  prevHistoryPage(): void {
    if (this.historyPage() <= 1) return;
    this.historyPage.update((p) => p - 1);
    this.loadHistory();
  }

  nextHistoryPage(): void {
    if (this.historyPage() >= this.historyTotalPages()) return;
    this.historyPage.update((p) => p + 1);
    this.loadHistory();
  }

  openSettlementDetails(settlement: MembershipSettlementResult): void {
    this.detailsLoading.set(true);
    this.detailsRecord.set(settlement);

    this.financeSvc.getSettlementById(settlement.settlementId).subscribe({
      next: (full) => {
        this.detailsRecord.set(full);
        this.detailsLoading.set(false);
      },
      error: (err) => {
        this.detailsLoading.set(false);
        const codes = this.errorExtractor.extractErrorCodes(err);
        if (codes.includes('Membership.SettlementNotFound')) {
          this.detailsRecord.set(null);
          this.loadHistory();
        }
      },
    });
  }

  closeDetails(): void {
    this.detailsRecord.set(null);
  }

  // ==================== FORMATTERS ====================

  formatAmount(amount: number | null | undefined): string {
    return formatEgp(amount, this.lang.current);
  }

  formatDuration(type: 1 | 2 | 3, value: number): string {
    return formatSubscriptionDuration(type, value, this.lang.current);
  }

  formatDate(businessDate: string | null | undefined): string {
    return formatBusinessDate(businessDate);
  }

  formatUtc(utcIso: string | null | undefined): string {
    return formatUtcInCairo(utcIso, true);
  }

  operationLabel(type: MembershipActionType): string {
    if (type === 2) {
      return this.lang.isRTL() ? 'تجديد اشتراك' : 'Renewal';
    }
    return this.lang.isRTL() ? 'إنشاء اشتراك' : 'Creation';
  }

  unknownOutcomeMessage(): string {
    return this.lang.isRTL()
      ? 'تعذر التأكد من نتيجة العملية. لا تقم بتحصيل المبلغ مرة أخرى. يرجى استرجاع العملية الأصلية قبل بدء عملية مالية جديدة.'
      : 'The operation outcome could not be confirmed. Do not collect payment again. Recover the original operation before starting another financial request.';
  }

  conflictOutcomeMessage(): string {
    return this.lang.isRTL()
      ? 'تم استخدام معرّف الطلب هذا مسبقاً لعملية أو بيانات مختلفة. تحقق من سجل التحصيلات أولاً، ثم أنهِ التنبيه للبدء بطلب جديد.'
      : 'This request ID was already used for another operation or payload. Check settlement history first, then dismiss this alert to start fresh.';
  }
}
