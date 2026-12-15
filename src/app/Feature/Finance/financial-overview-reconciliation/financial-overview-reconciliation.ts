import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Subscription, catchError, of } from 'rxjs';
import { finalize } from 'rxjs/operators';
import {
  EmployeeBalance,
  FinancePaymentLine,
  FinanceRevenue,
  PaymentCategory,
  formatMoney,
  fromMinorUnits,
  getCairoTodayDateOnly,
  moneyEquals,
  sumMoneyAmounts,
  toMinorUnits,
  validateFinanceDateRange,
} from '../../../Domain/finance/finance.models';
import { DashboardDto } from '../../../Domain/OverView/overview.model';
import { FinanceService } from '../../../Services/Finance/finance.service';
import { OverviewServices } from '../../../Services/OverView/overview-services';
import { UsersServices } from '../../../Services/Users/users-services';
import { GateServices } from '../../../Services/Gate/gate-services';
import { AuthService } from '../../../Services/Auth/auth-service';
import { LanguageService } from '../../../Services/i18n/language-service';
import { I18N_DICT } from '../../../Services/i18n/i18n.tokens';
import { TranslatePipePipe } from '../../../Services/i18n/translate-pipe-pipe';
import { ErrorExtractorService } from '../../../Services/Shared/error-extractor.service';
import { ToastServices } from '../../../Services/Toster/toast-services';
import {
  formatBusinessDate,
  formatUtcInCairo,
} from '../../../Services/Membership/membership-date.util';
import { FINANCE_V2_I18N } from '../finance.i18n';

export type ReconciliationTab = 'payments' | 'employees' | 'unsettled';
export type DatePreset = 'today' | 'yesterday' | 'last7' | 'month' | 'all' | 'custom';

function shiftDateOnly(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function startOfMonthDateOnly(dateOnly: string): string {
  return `${dateOnly.slice(0, 7)}-01`;
}

@Component({
  selector: 'app-financial-overview-reconciliation',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslatePipePipe],
  templateUrl: './financial-overview-reconciliation.html',
  styleUrl: './financial-overview-reconciliation.css',
  providers: [
    {
      provide: I18N_DICT,
      useValue: FINANCE_V2_I18N,
    },
  ],
})
export class FinancialOverviewReconciliationComponent implements OnInit, OnDestroy {
  readonly lang = inject(LanguageService);
  private readonly financeSvc = inject(FinanceService);
  private readonly overviewSvc = inject(OverviewServices);
  private readonly usersSvc = inject(UsersServices);
  private readonly gateSvc = inject(GateServices);
  private readonly auth = inject(AuthService);
  private readonly errorExtractor = inject(ErrorExtractorService);
  private readonly toast = inject(ToastServices);

  readonly dir = computed(() => this.lang.dir());
  readonly isRTL = computed(() => this.lang.isRTL());

  activeTab = signal<ReconciliationTab>('payments');
  mobileFiltersOpen = signal(false);
  showAccountingNote = signal(false);
  copiedRefId = signal<string | null>(null);

  // Explicit Cairo business-date filters (default to today in Cairo for Payments; optional/open for all-date queries)
  filterFrom = signal<string>(getCairoTodayDateOnly());
  filterTo = signal<string>(getCairoTodayDateOnly());
  filterGateId = signal<string>('');
  filterEmployeeUserId = signal<string>('');
  filterCategory = signal<PaymentCategory | ''>('');
  pageSize = signal<number>(25);

  // Confirmed Payments Population (GET /api/Finance/payments)
  paymentsLoading = signal(false);
  paymentsError = signal<string | null>(null);
  payments = signal<FinancePaymentLine[]>([]);
  paymentsTotals = signal<FinanceRevenue | null>(null);
  paymentsPage = signal(1);
  paymentsTotalItems = signal<number | null>(null);
  paymentsTotalPages = computed(() =>
    Math.max(1, Math.ceil((this.paymentsTotalItems() ?? 0) / this.pageSize())),
  );
  paymentsVisibleSubtotal = computed(() =>
    sumMoneyAmounts(this.payments().map((p) => p.amount)),
  );
  employeesVisibleSubtotal = computed(() =>
    sumMoneyAmounts(this.employees().map((e) => e.totalAmount)),
  );
  unsettledVisibleSubtotal = computed(() =>
    sumMoneyAmounts(this.unsettledRows().map((u) => u.amount)),
  );
  isAnyLoading = computed(
    () => this.paymentsLoading() || this.employeesLoading() || this.unsettledLoading(),
  );
  activeDatePreset = computed<DatePreset>(() => {
    const from = this.filterFrom().trim();
    const to = this.filterTo().trim();
    if (!from && !to) return 'all';
    const today = getCairoTodayDateOnly();
    if (from === today && to === today) return 'today';
    const yesterday = shiftDateOnly(today, -1);
    if (from === yesterday && to === yesterday) return 'yesterday';
    if (from === shiftDateOnly(today, -6) && to === today) return 'last7';
    if (from === startOfMonthDateOnly(today) && to === today) return 'month';
    return 'custom';
  });
  activeFiltersCount = computed<number>(() => {
    let count = 0;
    if (this.filterFrom().trim() || this.filterTo().trim()) count++;
    if (this.filterGateId().trim()) count++;
    if (this.filterEmployeeUserId().trim()) count++;
    if (this.filterCategory()) count++;
    return count;
  });
  settlementProgress = computed<{
    hasVolume: boolean;
    settledPct: number;
    unsettledPct: number;
  }>(() => {
    const totals = this.paymentsTotals();
    if (!totals) {
      return { hasVolume: false, settledPct: 0, unsettledPct: 0 };
    }
    const confirmedMinor = toMinorUnits(totals.confirmedRevenue);
    if (confirmedMinor <= 0) {
      return { hasVolume: false, settledPct: 0, unsettledPct: 0 };
    }
    const settledMinor = Math.max(0, toMinorUnits(totals.settledRevenue));
    const settledPct = Math.min(100, Math.round((settledMinor / confirmedMinor) * 100));
    const unsettledPct = Math.max(0, 100 - settledPct);
    return { hasVolume: true, settledPct, unsettledPct };
  });

  // Reconciliation equation verification on the exact same filtered payment population:
  // Confirmed Revenue = Settled Revenue + Unsettled Revenue
  reconciliationCheck = computed<{
    available: boolean;
    balanced: boolean;
    confirmed: number;
    settled: number;
    unsettled: number;
    sumSettledAndUnsettled: number;
    discrepancy: number;
  }>(() => {
    const totals = this.paymentsTotals();
    if (!totals || this.paymentsError()) {
      return {
        available: false,
        balanced: false,
        confirmed: 0,
        settled: 0,
        unsettled: 0,
        sumSettledAndUnsettled: 0,
        discrepancy: 0,
      };
    }
    const confirmedMinor = toMinorUnits(totals.confirmedRevenue);
    const settledMinor = toMinorUnits(totals.settledRevenue);
    const unsettledMinor = toMinorUnits(totals.unsettledRevenue);
    const sumMinor = settledMinor + unsettledMinor;
    const diffMinor = confirmedMinor - sumMinor;
    return {
      available: true,
      balanced: moneyEquals(totals.confirmedRevenue, fromMinorUnits(sumMinor)),
      confirmed: fromMinorUnits(confirmedMinor),
      settled: fromMinorUnits(settledMinor),
      unsettled: fromMinorUnits(unsettledMinor),
      sumSettledAndUnsettled: fromMinorUnits(sumMinor),
      discrepancy: fromMinorUnits(diffMinor),
    };
  });

  // Unsettled Employee Balances (GET /api/Finance/employees — defaults to all outstanding dates unless filtered)
  employeesLoading = signal(false);
  employeesError = signal<string | null>(null);
  employees = signal<EmployeeBalance[]>([]);
  employeesTotals = signal<FinanceRevenue | null>(null);
  employeesPage = signal(1);
  employeesTotalItems = signal<number | null>(null);
  employeesTotalPages = computed(() =>
    Math.max(1, Math.ceil((this.employeesTotalItems() ?? 0) / this.pageSize())),
  );

  // Unsettled Payment Details (GET /api/Finance/unsettled)
  unsettledLoading = signal(false);
  unsettledError = signal<string | null>(null);
  unsettledRows = signal<FinancePaymentLine[]>([]);
  unsettledTotals = signal<FinanceRevenue | null>(null);
  unsettledPage = signal(1);
  unsettledTotalItems = signal<number | null>(null);
  unsettledTotalPages = computed(() =>
    Math.max(1, Math.ceil((this.unsettledTotalItems() ?? 0) / this.pageSize())),
  );

  // Complementary Dashboard Summary (GET /api/Dashboard — operational & membership metrics)
  dashboardSummary = signal<DashboardDto | null>(null);
  dashboardError = signal<string | null>(null);

  // Authorized Lookups (Admin only; gracefully degrade to raw verified IDs without fabricating names)
  userOptions = signal<{ id: string; name: string }[]>([]);
  gateOptions = signal<{ id: string; label: string }[]>([]);
  userDirectory = signal<ReadonlyMap<string, string>>(new Map());
  gateDirectory = signal<ReadonlyMap<string, string>>(new Map());

  private readonly subs = new Subscription();
  private paymentsSub?: Subscription;
  private employeesSub?: Subscription;
  private unsettledSub?: Subscription;
  private dashboardSub?: Subscription;
  private copyResetTimer?: ReturnType<typeof setTimeout>;

  get isAdmin(): boolean {
    return this.auth.role === 'Admin';
  }

  t(key: string): string {
    return this.lang.translate(FINANCE_V2_I18N, key);
  }

  ngOnInit(): void {
    this.loadAuthorizedLookups();
    this.reloadAll();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    this.paymentsSub?.unsubscribe();
    this.employeesSub?.unsubscribe();
    this.unsettledSub?.unsubscribe();
    this.dashboardSub?.unsubscribe();
    if (this.copyResetTimer) {
      clearTimeout(this.copyResetTimer);
    }
  }

  private loadAuthorizedLookups(): void {
    this.subs.add(
      this.usersSvc
        .getAll()
        .pipe(catchError(() => of([])))
        .subscribe((users) => {
          const map = new Map<string, string>();
          const opts: { id: string; name: string }[] = [];
          for (const u of users ?? []) {
            if (u?.id) {
              const name = String(u.name ?? '').trim() || u.id;
              map.set(u.id.toLowerCase(), name);
              opts.push({ id: u.id, name });
            }
          }
          this.userDirectory.set(map);
          this.userOptions.set(opts);
        }),
    );

    this.subs.add(
      this.gateSvc
        .getAll()
        .pipe(catchError(() => of([])))
        .subscribe((gates) => {
          const map = new Map<string, string>();
          const opts: { id: string; label: string }[] = [];
          for (const g of gates ?? []) {
            if (g?.gateId) {
              const label = String(g.gateName ?? '').trim() || String(g.gateId);
              map.set(String(g.gateId).toLowerCase(), label);
              opts.push({ id: String(g.gateId), label });
            }
          }
          this.gateDirectory.set(map);
          this.gateOptions.set(opts);
        }),
    );
  }

  reloadAll(): void {
    const range = validateFinanceDateRange(this.filterFrom(), this.filterTo());
    if (!range.valid) {
      this.toast.warn(this.t('invalidDateRange'));
      return;
    }

    this.paymentsPage.set(1);
    this.employeesPage.set(1);
    this.unsettledPage.set(1);
    this.loadPayments();
    this.loadEmployeeBalances();
    this.loadUnsettledPayments();
    this.loadDashboardMetrics();
  }

  clearFilters(): void {
    this.filterFrom.set('');
    this.filterTo.set('');
    this.filterGateId.set('');
    this.filterEmployeeUserId.set('');
    this.filterCategory.set('');
    this.reloadAll();
  }

  switchTab(tab: ReconciliationTab): void {
    this.activeTab.set(tab);
  }

  applyDatePreset(preset: Exclude<DatePreset, 'custom'>): void {
    const today = getCairoTodayDateOnly();
    switch (preset) {
      case 'today':
        this.filterFrom.set(today);
        this.filterTo.set(today);
        break;
      case 'yesterday': {
        const yesterday = shiftDateOnly(today, -1);
        this.filterFrom.set(yesterday);
        this.filterTo.set(yesterday);
        break;
      }
      case 'last7':
        this.filterFrom.set(shiftDateOnly(today, -6));
        this.filterTo.set(today);
        break;
      case 'month':
        this.filterFrom.set(startOfMonthDateOnly(today));
        this.filterTo.set(today);
        break;
      case 'all':
        this.filterFrom.set('');
        this.filterTo.set('');
        break;
    }
    this.reloadAll();
  }

  toggleMobileFilters(): void {
    this.mobileFiltersOpen.update((v) => !v);
  }

  toggleAccountingNote(): void {
    this.showAccountingNote.update((v) => !v);
  }

  openUnsettledFromKpi(): void {
    this.switchTab('unsettled');
  }

  copyReference(ref: string | null | undefined, event?: Event): void {
    event?.stopPropagation();
    const value = String(ref ?? '').trim();
    if (!value) return;

    const markCopied = () => {
      this.copiedRefId.set(value);
      if (this.copyResetTimer) clearTimeout(this.copyResetTimer);
      this.copyResetTimer = setTimeout(() => this.copiedRefId.set(null), 1600);
      this.toast.info(this.t('copiedReference'));
    };

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(value).then(markCopied).catch(() => {});
    }
  }

  loadPayments(): void {
    const range = validateFinanceDateRange(this.filterFrom(), this.filterTo());
    if (!range.valid) return;

    this.paymentsSub?.unsubscribe();
    this.paymentsLoading.set(true);
    this.paymentsError.set(null);

    this.paymentsSub = this.financeSvc
      .getPayments(
        {
          from: this.filterFrom().trim() || undefined,
          to: this.filterTo().trim() || undefined,
          gateId: this.filterGateId().trim() || undefined,
          employeeUserId: this.filterEmployeeUserId().trim() || undefined,
          category: this.filterCategory() || undefined,
          pageNumber: this.paymentsPage(),
          pageSize: this.pageSize(),
        },
        { skipErrorToast: true },
      )
      .pipe(finalize(() => this.paymentsLoading.set(false)))
      .subscribe({
        next: (page) => {
          this.payments.set(page.data);
          this.paymentsTotals.set(page.totals);
          this.paymentsTotalItems.set(page.totalItems);
        },
        error: (err) => {
          // Never display failed API reads as confirmed zero revenue!
          this.payments.set([]);
          this.paymentsTotals.set(null);
          this.paymentsTotalItems.set(null);
          this.paymentsError.set(this.errorExtractor.extractErrorMessage(err, this.t('loadError')));
        },
      });
  }

  loadEmployeeBalances(): void {
    const range = validateFinanceDateRange(this.filterFrom(), this.filterTo());
    if (!range.valid) return;

    this.employeesSub?.unsubscribe();
    this.employeesLoading.set(true);
    this.employeesError.set(null);

    this.employeesSub = this.financeSvc
      .getEmployeeBalances(
        {
          from: this.filterFrom().trim() || undefined,
          to: this.filterTo().trim() || undefined,
          gateId: this.filterGateId().trim() || undefined,
          employeeUserId: this.filterEmployeeUserId().trim() || undefined,
          category: this.filterCategory() || undefined,
          pageNumber: this.employeesPage(),
          pageSize: this.pageSize(),
        },
        { skipErrorToast: true },
      )
      .pipe(finalize(() => this.employeesLoading.set(false)))
      .subscribe({
        next: (page) => {
          this.employees.set(page.data);
          this.employeesTotals.set(page.totals);
          this.employeesTotalItems.set(page.totalItems);
        },
        error: (err) => {
          this.employees.set([]);
          this.employeesTotals.set(null);
          this.employeesTotalItems.set(null);
          this.employeesError.set(
            this.errorExtractor.extractErrorMessage(err, this.t('loadError')),
          );
        },
      });
  }

  loadUnsettledPayments(): void {
    const range = validateFinanceDateRange(this.filterFrom(), this.filterTo());
    if (!range.valid) return;

    this.unsettledSub?.unsubscribe();
    this.unsettledLoading.set(true);
    this.unsettledError.set(null);

    this.unsettledSub = this.financeSvc
      .getUnsettledPayments(
        {
          from: this.filterFrom().trim() || undefined,
          to: this.filterTo().trim() || undefined,
          gateId: this.filterGateId().trim() || undefined,
          employeeUserId: this.filterEmployeeUserId().trim() || undefined,
          category: this.filterCategory() || undefined,
          pageNumber: this.unsettledPage(),
          pageSize: this.pageSize(),
        },
        { skipErrorToast: true },
      )
      .pipe(finalize(() => this.unsettledLoading.set(false)))
      .subscribe({
        next: (page) => {
          this.unsettledRows.set(page.data);
          this.unsettledTotals.set(page.totals);
          this.unsettledTotalItems.set(page.totalItems);
        },
        error: (err) => {
          this.unsettledRows.set([]);
          this.unsettledTotals.set(null);
          this.unsettledTotalItems.set(null);
          this.unsettledError.set(
            this.errorExtractor.extractErrorMessage(err, this.t('loadError')),
          );
        },
      });
  }

  private loadDashboardMetrics(): void {
    this.dashboardSub?.unsubscribe();
    this.dashboardError.set(null);

    const from = this.filterFrom().trim() || undefined;
    const to = this.filterTo().trim() || undefined;

    this.dashboardSub = this.overviewSvc.getDashboard(from, to).subscribe({
      next: (dto) => {
        this.dashboardSummary.set(dto);
      },
      error: (err) => {
        this.dashboardSummary.set(null);
        this.dashboardError.set(this.errorExtractor.extractErrorMessage(err, this.t('loadError')));
      },
    });
  }

  onPaymentsPageChange(next: number): void {
    if (next < 1 || next > this.paymentsTotalPages()) return;
    this.paymentsPage.set(next);
    this.loadPayments();
  }

  onEmployeesPageChange(next: number): void {
    if (next < 1 || next > this.employeesTotalPages()) return;
    this.employeesPage.set(next);
    this.loadEmployeeBalances();
  }

  onUnsettledPageChange(next: number): void {
    if (next < 1 || next > this.unsettledTotalPages()) return;
    this.unsettledPage.set(next);
    this.loadUnsettledPayments();
  }

  formatMoneyValue(value: number | null | undefined): string {
    if (value === null || value === undefined) return this.t('unavailableValue');
    return `${formatMoney(value)} ${this.t('egp')}`;
  }

  formatDate(dateOnly: string | null | undefined): string {
    return formatBusinessDate(dateOnly);
  }

  formatUtc(utcIso: string | null | undefined): string {
    return formatUtcInCairo(utcIso, true);
  }

  employeeLabel(id: string | null | undefined): string {
    if (!id) return this.t('unknownAttribution');
    return this.userDirectory().get(id.toLowerCase()) || id;
  }

  gateLabel(id: string | null | undefined, category?: PaymentCategory): string {
    if (!id) {
      return category === 'Membership' ? this.t('officeScope') : this.t('unknownGate');
    }
    return this.gateDirectory().get(id.toLowerCase()) || id;
  }

  categoryLabel(category: PaymentCategory): string {
    if (category === 'Base') return this.t('catBase');
    if (category === 'Sanction') return this.t('catSanction');
    return this.t('catMembership');
  }

  sourceLabel(source: string | null | undefined): string {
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
        return source || '—';
    }
  }

  shortReference(id: string | null | undefined): string {
    const raw = String(id ?? '').trim();
    if (!raw) return '—';
    return raw.length > 13 ? `${raw.slice(0, 8)}…${raw.slice(-4)}` : raw;
  }
}
