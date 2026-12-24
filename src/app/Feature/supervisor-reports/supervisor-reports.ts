import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Subscription, catchError, finalize, forkJoin, of } from 'rxjs';
import {
  EntranceCashierTicketsReportResponse,
  SupervisorCollectionsReportResponse,
  SupervisorTicketCollectorSummary,
} from '../../Domain/Reports/reports.model';
import {
  formatMoney,
  getCairoTodayDateOnly,
  validateFinanceDateRange,
} from '../../Domain/finance/finance.models';
import { AuthService } from '../../Services/Auth/auth-service';
import { ReportsService } from '../../Services/Reports/reports.service';
import { LanguageService } from '../../Services/i18n/language-service';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { ToastServices } from '../../Services/Toster/toast-services';
import { ErrorExtractorService } from '../../Services/Shared/error-extractor.service';
import { formatUtcInCairo } from '../../Services/Membership/membership-date.util';

export type SupervisorReportTab =
  | 'overview'
  | 'transactions'
  | 'cashiers'
  | 'activeTickets'
  | 'archivedTickets'
  | 'collectedSanctions'
  | 'pendingSanctions'
  | 'pendingEntryPayments'
  | 'settledPendingEntryPayments';

function shiftDateOnly(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

const SUPERVISOR_REPORTS_I18N: I18nDict = {
  ar: {
    pageTitle: 'التقارير المالية للمشرف',
    pageSubtitle: 'مراجعة الأموال المستلمة من الموظفين والمبالغ المعلقة ضمن نطاق البوابة الحالية',
    activeGateLink: 'شاشة البوابة',
    settlementCenter: 'مركز التسوية',
    gateMemberships: 'اشتراكات البوابة',
    workspaces: 'مساحات العمل',
    switchGate: 'تبديل البوابة',
    fromDate: 'من تاريخ',
    toDate: 'إلى تاريخ',
    presetToday: 'اليوم',
    presetYesterday: 'أمس',
    presetLast7: 'آخر 7 أيام',
    presetMonth: 'هذا الشهر',
    loadReport: 'عرض التقرير',
    loading: 'جاري تحميل التقارير...',
    retry: 'إعادة المحاولة',
    invalidDateRange: 'يرجى اختيار نطاق تاريخ صحيح (تاريخ النهاية أكبر من أو يساوي تاريخ البداية).',
    requiredDates: 'يرجى تحديد تاريخ البداية وتاريخ النهاية.',
    selfScopeError: 'تعذر التحقق من هوية المشرف الحالي.',
    failedLoad: 'تعذر تحميل تقارير المشرف.',
    egp: 'ج.م',
    unknown: 'غير معروف',
    unavailable: '—',
    yes: 'نعم',
    no: 'لا',
    close: 'إغلاق',
    // Tabs (9 Section 19 tabs)
    tabOverview: 'نظرة عامة على التحصيل',
    tabTransactions: 'معاملات التحصيل',
    tabCashiers: 'ملخص الكاشير',
    tabActiveTickets: 'تحصيلات التذاكر النشطة',
    tabArchivedTickets: 'تحصيلات التذاكر المؤرشفة',
    tabCollectedSanctions: 'الغرامات المحصلة',
    tabPendingSanctions: 'الغرامات المعلقة',
    tabPendingEntryPayments: 'مدفوعات دخول معلقة',
    tabSettledPendingEntry: 'مدفوعات دخول معلقة مسوّاة',
    // Overview KPIs
    receivedSectionTitle: 'الأموال المستلمة فعليًا (ضمن الإجمالي المستلم)',
    pendingSectionTitle: 'الأموال المعلقة غير المستلمة (مستبعدة من الإجمالي المستلم)',
    grandTotalReceived: 'إجمالي الأموال المستلمة فعليًا',
    ticketCollectionsTotal: 'إجمالي تحصيلات التذاكر',
    activeTicketCollections: 'تذاكر نشطة مستلمة',
    archivedTicketCollections: 'تذاكر مؤرشفة مستلمة',
    collectedSanctionsTotal: 'غرامات مستلمة من المشرف',
    settledPendingEntryTotal: 'مدفوعات دخول معلقة مسوّاة',
    pendingSanctionsTotal: 'غرامات معلقة (غير مستلمة)',
    pendingEntryTotal: 'مدفوعات دخول معلقة (غير مستلمة)',
    txCount: 'عدد المعاملات',
    itemsCount: 'عدد البنود',
    // Columns
    colType: 'النوع',
    colGate: 'البوابة',
    colCollectedBy: 'المشرف المستلم',
    colCollectedAt: 'وقت التحصيل',
    colItems: 'العناصر',
    colAmount: 'المبلغ',
    colDetails: 'التفاصيل',
    colCashier: 'الموظف / الكاشير',
    colEnterTickets: 'تذاكر الدخول',
    colExitTickets: 'تذاكر الخروج',
    colExceeds: 'الغرامات',
    colTotal: 'الإجمالي',
    colTicketCode: 'رقم التذكرة',
    colVehicle: 'المركبة',
    colCard: 'الكارت',
    colSubscriber: 'مشترك',
    colStartDate: 'الدخول',
    colEndDate: 'الخروج',
    colEntryRequest: 'مرجع طلب الدخول',
    colConfirmedAt: 'وقت التأكيد',
    colStatus: 'الحالة',
    colCategory: 'نوع البند المالي',
    colSource: 'المصدر',
    viewCashierReport: 'تقرير تذاكر الكاشير',
    entranceCashierOnlyError: 'تقرير تذاكر الكاشير متاح لكاشير الدخول فقط.',
    noData: 'لا توجد سجلات مطابقة للفترة المحددة.',
    // Cashier Tickets Report Drawer (API 27)
    cashierReportTitle: 'تقرير تذاكر كاشير الدخول',
    confirmedPaidToCashier: 'المدفوع الأساسي المؤكد للكاشير (الفعلي)',
    theoreticalTotalsNote: 'القيم النظرية للتذاكر (منفصلة عن المدفوع المؤكد للكاشير)',
    totalEntered: 'إجمالي التذاكر المدخلة',
    pendingEntryTickets: 'تذاكر بانتظار تأكيد الدخول',
    ackExitPendingArchive: 'خروج مؤكد بانتظار الأرشفة',
    insidePark: 'داخل الموقف',
    outsidePark: 'خرجت من الموقف',
    theoreticalBase: 'إجمالي السعر الأساسي النظري',
    theoreticalExceed: 'إجمالي الغرامات النظري',
    theoreticalTotal: 'الإجمالي النظري',
    cashierInsideTab: 'تذاكر داخل الموقف',
    cashierOutsideTab: 'تذاكر خرجت',
  },
  en: {
    pageTitle: 'Supervisor Financial Reports',
    pageSubtitle: 'Review collected handover amounts and pending balances within your current gate scope',
    activeGateLink: 'Gate Screen',
    settlementCenter: 'Settlement Center',
    gateMemberships: 'Gate Memberships',
    workspaces: 'Workspaces',
    switchGate: 'Switch Gate',
    fromDate: 'From Date',
    toDate: 'To Date',
    presetToday: 'Today',
    presetYesterday: 'Yesterday',
    presetLast7: 'Last 7 Days',
    presetMonth: 'This Month',
    loadReport: 'Load Report',
    loading: 'Loading reports...',
    retry: 'Retry',
    invalidDateRange: 'Please choose a valid date range (To Date must be greater than or equal to From Date).',
    requiredDates: 'From Date and To Date are required.',
    selfScopeError: 'Could not verify the current Supervisor identity.',
    failedLoad: 'Failed to load supervisor financial reports.',
    egp: 'EGP',
    unknown: 'Unknown',
    unavailable: '—',
    yes: 'Yes',
    no: 'No',
    close: 'Close',
    tabOverview: 'Collections Overview',
    tabTransactions: 'Collection Transactions',
    tabCashiers: 'Cashier Summary',
    tabActiveTickets: 'Active Ticket Collections',
    tabArchivedTickets: 'Archived Ticket Collections',
    tabCollectedSanctions: 'Collected Sanctions',
    tabPendingSanctions: 'Pending Sanctions',
    tabPendingEntryPayments: 'Pending Entry Payments',
    tabSettledPendingEntry: 'Settled Pending Entry',
    receivedSectionTitle: 'Received Handover Funds (Included in Grand Total)',
    pendingSectionTitle: 'Pending / Unreceived Funds (Excluded from Grand Total)',
    grandTotalReceived: 'Grand Total Received',
    ticketCollectionsTotal: 'Ticket Collections',
    activeTicketCollections: 'Active Ticket Collections',
    archivedTicketCollections: 'Archived Ticket Collections',
    collectedSanctionsTotal: 'Collected Sanctions',
    settledPendingEntryTotal: 'Settled Pending Entry Payments',
    pendingSanctionsTotal: 'Pending Sanctions (Unreceived)',
    pendingEntryTotal: 'Pending Entry Payments (Unreceived)',
    txCount: 'Transactions',
    itemsCount: 'Items',
    colType: 'Type',
    colGate: 'Gate',
    colCollectedBy: 'Supervisor',
    colCollectedAt: 'Collected At',
    colItems: 'Items',
    colAmount: 'Amount',
    colDetails: 'Details',
    colCashier: 'Employee / Cashier',
    colEnterTickets: 'Enter Tickets',
    colExitTickets: 'Exit Tickets',
    colExceeds: 'Sanctions',
    colTotal: 'Total',
    colTicketCode: 'Ticket Code',
    colVehicle: 'Vehicle',
    colCard: 'Card',
    colSubscriber: 'Subscriber',
    colStartDate: 'Entry',
    colEndDate: 'Exit',
    colEntryRequest: 'Entry Request Ref',
    colConfirmedAt: 'Confirmed At',
    colStatus: 'Status',
    colCategory: 'Financial Item Type',
    colSource: 'Source',
    viewCashierReport: 'Cashier Tickets Report',
    entranceCashierOnlyError: 'Cashier tickets report is only available for Entrance Cashiers.',
    noData: 'No records found for the selected date range.',
    cashierReportTitle: 'Entrance Cashier Tickets Report',
    confirmedPaidToCashier: 'Confirmed Base Paid to Cashier (Actual)',
    theoreticalTotalsNote: 'Theoretical ticket values (strictly separated from confirmed cashier payments)',
    totalEntered: 'Total Entered Tickets',
    pendingEntryTickets: 'Pending Entry Confirmation',
    ackExitPendingArchive: 'Acknowledged Exit Pending Archive',
    insidePark: 'Inside Park',
    outsidePark: 'Outside Park',
    theoreticalBase: 'Theoretical Base Price',
    theoreticalExceed: 'Theoretical Exceed Price',
    theoreticalTotal: 'Theoretical Grand Total',
    cashierInsideTab: 'Inside Park Tickets',
    cashierOutsideTab: 'Outside Park Tickets',
  },
};

@Component({
  selector: 'app-supervisor-reports-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslatePipePipe],
  templateUrl: './supervisor-reports.html',
  styleUrl: './supervisor-reports.css',
  providers: [{ provide: I18N_DICT, useValue: SUPERVISOR_REPORTS_I18N }],
})
export class SupervisorReportsPageComponent implements OnInit, OnDestroy {
  readonly lang = inject(LanguageService);
  private readonly auth = inject(AuthService);
  private readonly reportsSvc = inject(ReportsService);
  private readonly toast = inject(ToastServices);
  private readonly errorExtractor = inject(ErrorExtractorService);

  readonly dir = computed(() => this.lang.dir());
  readonly isRTL = computed(() => this.lang.isRTL());

  fromDate = getCairoTodayDateOnly();
  toDate = getCairoTodayDateOnly();

  activeTab = signal<SupervisorReportTab>('overview');
  loading = signal(false);
  errorMessage = signal<string | null>(null);

  /** API 25 (/collections?from=&to=) authoritative summary + pending/received collections */
  collectionsSummary = signal<SupervisorCollectionsReportResponse | null>(null);
  /** API 26 (/collection-report?fromDate=&toDate=) transaction details report */
  collectionTransactionsReport = signal<SupervisorCollectionsReportResponse | null>(null);

  // API 27 Cashier Tickets Report modal state
  cashierReportLoading = signal(false);
  cashierReportError = signal<string | null>(null);
  cashierReport = signal<EntranceCashierTicketsReportResponse | null>(null);
  cashierReportName = signal<string>('');
  cashierReportOpen = signal(false);
  cashierReportTab = signal<'inside' | 'outside'>('inside');

  private reportSub?: Subscription;
  private cashierSub?: Subscription;
  private authSub?: Subscription;
  private reqSeq = 0;

  /** Strictly self-scoped Supervisor ID from JWT (AC-56 / TC-29: cannot query another supervisor). */
  get selfSupervisorId(): string | null {
    const id = String(this.auth.userId ?? '').trim();
    return id || null;
  }

  get supervisorName(): string {
    return this.auth.userName || (this.lang.isRTL() ? 'المشرف' : 'Supervisor');
  }

  get gateNumber(): number | null {
    return this.auth.getGateData()?.gateNumber ?? null;
  }

  get gateType(): number | null {
    const type = this.auth.getGateData()?.gateType;
    return type !== undefined && type !== null ? Number(type) : null;
  }

  get activeGateRoute(): string | null {
    if (!this.auth.canAccessGateMonitoring) return null;
    const type = this.gateType ?? 0;
    if (type === 1) return '/tickets/entry';
    if (type === 2) return '/tickets/exit';
    return null;
  }

  get canAccessUnifiedSettlement(): boolean {
    return this.auth.canAccessUnifiedGateSettlement;
  }

  get canAccessGateMemberships(): boolean {
    return false;
  }

  /** Authoritative per-cashier summary from API 26 (/collection-report); API 25 is supervisor-grouped. */
  readonly cashierSummaryRows = computed(() => {
    const fromTxReport = this.collectionTransactionsReport()?.ticketCollectorsSummary ?? [];
    if (fromTxReport.length > 0) return fromTxReport;
    return this.collectionsSummary()?.ticketCollectorsSummary ?? [];
  });

  /** Lookup map from responsibleCashierId -> display name built from API 26 and pending entry summaries. */
  readonly cashierNamesMap = computed<ReadonlyMap<string, string>>(() => {
    const map = new Map<string, string>();
    const add = (id: string | null | undefined, name: string | null | undefined) => {
      const k = String(id ?? '').trim().toLowerCase();
      const v = String(name ?? '').trim();
      if (k && v && k !== 'unknown') map.set(k, v);
    };

    for (const row of this.cashierSummaryRows()) {
      add(row.responsibleUserId, row.responsibleUserName);
    }
    for (const tx of this.collectionTransactionsReport()?.collectionTransactions ?? []) {
      for (const line of tx.lines ?? []) {
        add(line.responsibleUserId, line.responsibleUserName);
      }
      for (const tk of tx.tickets ?? []) {
        add(tk.responsibleUserId, tk.responsibleUserName);
      }
    }
    for (const p of this.collectionsSummary()?.pendingEntryPayments ?? []) {
      add(p.cashierId, p.cashierName);
    }
    for (const p of this.collectionsSummary()?.settledPendingEntryPayments ?? []) {
      add(p.cashierId, p.cashierName);
    }
    return map;
  });

  readonly transactionsList = computed(
    () => this.collectionTransactionsReport()?.collectionTransactions ?? [],
  );

  resolveCashierName(cashierId: string | null | undefined): string {
    const key = String(cashierId ?? '').trim().toLowerCase();
    if (!key) return this.t('unknown');
    return this.cashierNamesMap().get(key) ?? this.t('unknown');
  }

  /** API 27 strictly accepts EntranceCashier users and rejects ExitCashier accounts. */
  canOpenEntranceCashierReport(row: SupervisorTicketCollectorSummary): boolean {
    const id = String(row?.responsibleUserId ?? '').trim();
    if (!id || id.toLowerCase() === 'unknown') return false;
    return this.gateType === 1 || (row.enterTicketsCount ?? 0) > 0;
  }

  t(key: string): string {
    return this.lang.translate(SUPERVISOR_REPORTS_I18N, key);
  }

  ngOnInit(): void {
    this.authSub = this.auth.sessionChanged$?.subscribe(() => {
      this.reqSeq++;
      this.reportSub?.unsubscribe();
      this.cashierSub?.unsubscribe();
      this.collectionsSummary.set(null);
      this.collectionTransactionsReport.set(null);
      this.cashierReport.set(null);
      this.cashierReportOpen.set(false);
    });
    this.loadReports();
  }

  ngOnDestroy(): void {
    this.reqSeq++;
    this.reportSub?.unsubscribe();
    this.cashierSub?.unsubscribe();
    this.authSub?.unsubscribe();
  }

  applyPreset(preset: 'today' | 'yesterday' | 'last7' | 'month'): void {
    const today = getCairoTodayDateOnly();
    if (preset === 'today') {
      this.fromDate = today;
      this.toDate = today;
    } else if (preset === 'yesterday') {
      const y = shiftDateOnly(today, -1);
      this.fromDate = y;
      this.toDate = y;
    } else if (preset === 'last7') {
      this.fromDate = shiftDateOnly(today, -6);
      this.toDate = today;
    } else {
      this.fromDate = `${today.slice(0, 7)}-01`;
      this.toDate = today;
    }
    this.loadReports();
  }

  validateDateFilter(): boolean {
    if (!this.fromDate?.trim() || !this.toDate?.trim()) {
      const msg = this.t('requiredDates');
      this.errorMessage.set(msg);
      this.toast.warn(msg);
      return false;
    }
    const range = validateFinanceDateRange(this.fromDate, this.toDate);
    if (!range.valid) {
      const msg = this.t('invalidDateRange');
      this.errorMessage.set(msg);
      this.toast.warn(msg);
      return false;
    }
    return true;
  }

  loadReports(): void {
    const supervisorId = this.selfSupervisorId;
    if (!supervisorId) {
      this.errorMessage.set(this.t('selfScopeError'));
      return;
    }
    if (!this.validateDateFilter()) return;

    this.reportSub?.unsubscribe();
    const seq = ++this.reqSeq;
    this.loading.set(true);
    this.errorMessage.set(null);

    let collectionsErr: any = null;
    let txReportErr: any = null;

    this.reportSub = forkJoin({
      collections: this.reportsSvc
        .getSupervisorCurrentCollections(supervisorId, this.fromDate, this.toDate)
        .pipe(
          catchError((err) => {
            collectionsErr = err;
            return of(null);
          }),
        ),
      txReport: this.reportsSvc
        .getSupervisorCollectionsReport(supervisorId, this.fromDate, this.toDate)
        .pipe(
          catchError((err) => {
            txReportErr = err;
            return of(null);
          }),
        ),
    })
      .pipe(
        finalize(() => {
          if (seq === this.reqSeq) this.loading.set(false);
        }),
      )
      .subscribe(({ collections, txReport }) => {
        if (seq !== this.reqSeq) return;
        this.collectionsSummary.set(collections);
        this.collectionTransactionsReport.set(txReport);

        if (!collections && !txReport) {
          const err = collectionsErr ?? txReportErr;
          const msg = this.errorExtractor.extractErrorMessage(err, this.t('failedLoad'));
          this.errorMessage.set(msg);
        }
      });
  }

  setTab(tab: SupervisorReportTab): void {
    this.activeTab.set(tab);
  }

  openCashierTicketsReport(userId: string | null | undefined, displayName: string | null | undefined): void {
    const trimmed = String(userId ?? '').trim();
    if (!trimmed || trimmed.toLowerCase() === 'unknown') return;
    if (!this.validateDateFilter()) return;

    this.cashierSub?.unsubscribe();
    const seq = this.reqSeq;
    this.cashierReportName.set(displayName?.trim() || trimmed);
    this.cashierReport.set(null);
    this.cashierReportError.set(null);
    this.cashierReportTab.set('inside');
    this.cashierReportOpen.set(true);
    this.cashierReportLoading.set(true);

    this.cashierSub = this.reportsSvc
      .getEntranceCashierTicketsReport(trimmed, this.fromDate, this.toDate)
      .pipe(
        finalize(() => {
          if (seq === this.reqSeq) this.cashierReportLoading.set(false);
        }),
      )
      .subscribe({
        next: (rep) => {
          if (seq !== this.reqSeq) return;
          this.cashierReport.set(rep);
        },
        error: (err) => {
          if (seq !== this.reqSeq) return;
          const codes = this.errorExtractor.extractErrorCodes(err);
          const fallback = codes.includes('EntranceCashierReport.UserMustBeEntranceCashier')
            ? this.t('entranceCashierOnlyError')
            : this.t('failedLoad');
          this.cashierReportError.set(
            codes.includes('EntranceCashierReport.UserMustBeEntranceCashier')
              ? fallback
              : this.errorExtractor.extractErrorMessage(err, fallback),
          );
        },
      });
  }

  closeCashierReport(): void {
    this.cashierSub?.unsubscribe();
    this.cashierReportOpen.set(false);
    this.cashierReport.set(null);
    this.cashierReportError.set(null);
  }

  money(amount: number | null | undefined): string {
    return `${formatMoney(amount ?? 0)} ${this.t('egp')}`;
  }

  formatDateTime(iso: string | null | undefined): string {
    return formatUtcInCairo(iso, true);
  }

  labelOrUnknown(value: string | null | undefined): string {
    const text = String(value ?? '').trim();
    return text || this.t('unknown');
  }

  labelOrDash(value: string | number | null | undefined): string {
    const text = String(value ?? '').trim();
    return text || this.t('unavailable');
  }
}
