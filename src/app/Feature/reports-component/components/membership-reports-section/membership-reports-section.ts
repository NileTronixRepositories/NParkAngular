import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import {
  MembershipActionType,
  MembershipHistoryItem,
  MembershipPaymentLine,
  MembershipPaymentReport,
  MembershipReportPage,
  MembershipSettlementReport,
  MembershipSettlementResult,
} from '../../../../Domain/Membership/membership-finance.models';
import { UserDto } from '../../../../Domain/Users/user.model';
import { MembershipFinanceService } from '../../../../Services/Membership/membership-finance.service';
import { UsersServices } from '../../../../Services/Users/users-services';
import { AuthService } from '../../../../Services/Auth/auth-service';
import { LanguageService } from '../../../../Services/i18n/language-service';
import {
  formatBusinessDate,
  formatCairoWallClock,
  formatEgp,
  formatSubscriptionDuration,
  formatUtcInCairo,
} from '../../../../Services/Membership/membership-date.util';
import { ErrorExtractorService } from '../../../../Services/Shared/error-extractor.service';
import { ToastServices } from '../../../../Services/Toster/toast-services';
import { getCairoTodayDateOnly } from '../../../../Domain/finance/finance.models';

export type MembershipReportType = 'revenue' | 'history' | 'employee' | 'supervisor';
export type MembershipDatePreset = 'today' | 'yesterday' | 'last7' | 'month' | 'all' | 'custom';

function shiftCairoIso(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

@Component({
  selector: 'app-membership-reports-section',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './membership-reports-section.html',
  styleUrl: './membership-reports-section.css',
})
export class MembershipReportsSectionComponent implements OnInit, OnDestroy {
  public readonly lang = inject(LanguageService);
  private readonly financeSvc = inject(MembershipFinanceService);
  private readonly usersSvc = inject(UsersServices);
  private readonly auth = inject(AuthService);
  private readonly errorExtractor = inject(ErrorExtractorService);
  private readonly toast = inject(ToastServices);

  get hasFinancePermission(): boolean {
    return this.auth.hasPermission('ViewMembershipFinance');
  }

  activeReport = signal<MembershipReportType>('revenue');
  loading = signal(false);
  errorMessage = signal<string | null>(null);
  showDateNote = signal(false);

  // Filters
  fromDate = '';
  toDate = '';
  employeeUserId = '';
  supervisorUserId = '';
  membershipId = '';
  transactionType: '' | 1 | 2 = '';
  pageNumber = signal(1);
  pageSize = signal(25);

  // Actors for Admin dropdowns
  allUsers = signal<UserDto[]>([]);
  supervisors = computed(() =>
    this.allUsers().filter((u) => (u.roleName ?? '').toLowerCase() === 'supervisor'),
  );

  // Report results
  revenueReport = signal<MembershipPaymentReport | null>(null);
  historyReport = signal<MembershipReportPage<MembershipHistoryItem> | null>(null);
  employeeReport = signal<MembershipPaymentReport | null>(null);
  supervisorReport = signal<MembershipSettlementReport | null>(null);

  // Settlement detail drawer/modal
  selectedSettlement = signal<MembershipSettlementResult | null>(null);

  totalItems = computed(() => {
    switch (this.activeReport()) {
      case 'revenue':
        return this.revenueReport()?.totalItems ?? 0;
      case 'history':
        return this.historyReport()?.totalItems ?? 0;
      case 'employee':
        return this.employeeReport()?.totalItems ?? 0;
      case 'supervisor':
        return this.supervisorReport()?.totalItems ?? 0;
    }
  });

  totalPages = computed(() => Math.max(1, Math.ceil(this.totalItems() / this.pageSize())));
  hasPrev = computed(() => this.pageNumber() > 1);
  hasNext = computed(() => this.pageNumber() < this.totalPages());

  get activeDatePreset(): MembershipDatePreset {
    const from = this.fromDate.trim();
    const to = this.toDate.trim();
    if (!from && !to) return 'all';
    const today = getCairoTodayDateOnly();
    if (from === today && to === today) return 'today';
    const yesterday = shiftCairoIso(today, -1);
    if (from === yesterday && to === yesterday) return 'yesterday';
    if (from === shiftCairoIso(today, -6) && to === today) return 'last7';
    if (from === `${today.slice(0, 7)}-01` && to === today) return 'month';
    return 'custom';
  }

  toggleDateNote(): void {
    this.showDateNote.update((v) => !v);
  }

  applyDatePreset(preset: Exclude<MembershipDatePreset, 'custom'>): void {
    const today = getCairoTodayDateOnly();
    switch (preset) {
      case 'today':
        this.fromDate = today;
        this.toDate = today;
        break;
      case 'yesterday': {
        const yesterday = shiftCairoIso(today, -1);
        this.fromDate = yesterday;
        this.toDate = yesterday;
        break;
      }
      case 'last7':
        this.fromDate = shiftCairoIso(today, -6);
        this.toDate = today;
        break;
      case 'month':
        this.fromDate = `${today.slice(0, 7)}-01`;
        this.toDate = today;
        break;
      case 'all':
        this.fromDate = '';
        this.toDate = '';
        break;
    }

    const report = this.activeReport();
    if (report === 'employee' && !this.employeeUserId.trim()) return;
    if (report === 'supervisor' && !this.supervisorUserId.trim()) return;
    this.applyFilters();
  }

  settledSharePct(settled: number | null | undefined, total: number | null | undefined): number {
    const t = Number(total ?? 0);
    if (t <= 0) return 0;
    const s = Math.max(0, Number(settled ?? 0));
    return Math.min(100, Math.round((s / t) * 100));
  }

  private activeSub?: Subscription;

  ngOnInit(): void {
    if (!this.hasFinancePermission) return;

    this.usersSvc.getAll().subscribe({
      next: (users) => this.allUsers.set(users ?? []),
      error: () => this.allUsers.set([]),
    });

    this.loadActiveReport();
  }

  ngOnDestroy(): void {
    this.activeSub?.unsubscribe();
  }

  selectReport(report: MembershipReportType): void {
    if (this.activeReport() === report) return;
    this.activeReport.set(report);
    this.pageNumber.set(1);
    this.errorMessage.set(null);
    this.selectedSettlement.set(null);

    if (report === 'revenue' || report === 'history') {
      this.loadActiveReport();
    } else if (report === 'employee' && this.employeeUserId.trim()) {
      this.loadActiveReport();
    } else if (report === 'supervisor' && this.supervisorUserId.trim()) {
      this.loadActiveReport();
    }
  }

  applyFilters(): void {
    this.pageNumber.set(1);
    this.loadActiveReport();
  }

  clearFilters(): void {
    this.fromDate = '';
    this.toDate = '';
    this.employeeUserId = '';
    this.supervisorUserId = '';
    this.membershipId = '';
    this.transactionType = '';
    this.pageNumber.set(1);
    this.errorMessage.set(null);

    if (this.activeReport() === 'revenue' || this.activeReport() === 'history') {
      this.loadActiveReport();
    } else if (this.activeReport() === 'employee') {
      this.employeeReport.set(null);
    } else if (this.activeReport() === 'supervisor') {
      this.supervisorReport.set(null);
    }
  }

  changePageSize(size: number): void {
    this.pageSize.set(Math.min(100, Math.max(1, Number(size) || 25)));
    this.pageNumber.set(1);
    this.loadActiveReport();
  }

  prevPage(): void {
    if (!this.hasPrev()) return;
    this.pageNumber.update((p) => p - 1);
    this.loadActiveReport();
  }

  nextPage(): void {
    if (!this.hasNext()) return;
    this.pageNumber.update((p) => p + 1);
    this.loadActiveReport();
  }

  loadActiveReport(): void {
    if (!this.hasFinancePermission) return;

    this.activeSub?.unsubscribe();
    this.errorMessage.set(null);

    const report = this.activeReport();

    if (report === 'employee' && !this.employeeUserId.trim()) {
      this.toast.warn(
        this.lang.isRTL()
          ? 'يرجى اختيار الموظف لعرض تقرير تحصيل الموظف.'
          : 'Please select an employee to run the Employee Membership Collection Report.',
      );
      return;
    }

    if (report === 'supervisor' && !this.supervisorUserId.trim()) {
      this.toast.warn(
        this.lang.isRTL()
          ? 'يرجى اختيار المشرف لعرض تقرير تحصيلات المشرف.'
          : 'Please select a supervisor to run the Supervisor Membership Settlement Report.',
      );
      return;
    }

    this.loading.set(true);

    if (report === 'revenue') {
      this.activeSub = this.financeSvc
        .getMembershipRevenueReport({
          from: this.fromDate || undefined,
          to: this.toDate || undefined,
          employeeUserId: this.employeeUserId.trim() || undefined,
          membershipId: this.membershipId.trim() || undefined,
          transactionType: this.transactionType || undefined,
          pageNumber: this.pageNumber(),
          pageSize: this.pageSize(),
        })
        .subscribe({
          next: (res) => {
            this.revenueReport.set(res);
            this.loading.set(false);
          },
          error: (err) => this.handleError(err),
        });
      return;
    }

    if (report === 'history') {
      this.activeSub = this.financeSvc
        .getMembershipHistoryReport({
          from: this.fromDate || undefined,
          to: this.toDate || undefined,
          employeeUserId: this.employeeUserId.trim() || undefined,
          pageNumber: this.pageNumber(),
          pageSize: this.pageSize(),
        })
        .subscribe({
          next: (res) => {
            this.historyReport.set(res);
            this.loading.set(false);
          },
          error: (err) => this.handleError(err),
        });
      return;
    }

    if (report === 'employee') {
      this.activeSub = this.financeSvc
        .getEmployeeCollectionReport(this.employeeUserId.trim(), {
          from: this.fromDate || undefined,
          to: this.toDate || undefined,
          membershipId: this.membershipId.trim() || undefined,
          transactionType: this.transactionType || undefined,
          pageNumber: this.pageNumber(),
          pageSize: this.pageSize(),
        })
        .subscribe({
          next: (res) => {
            this.employeeReport.set(res);
            this.loading.set(false);
          },
          error: (err) => this.handleError(err),
        });
      return;
    }

    this.activeSub = this.financeSvc
      .getSupervisorSettlementReport(this.supervisorUserId.trim(), {
        from: this.fromDate || undefined,
        to: this.toDate || undefined,
        employeeUserId: this.employeeUserId.trim() || undefined,
        pageNumber: this.pageNumber(),
        pageSize: this.pageSize(),
      })
      .subscribe({
        next: (res) => {
          this.supervisorReport.set(res);
          this.loading.set(false);
        },
        error: (err) => this.handleError(err),
      });
  }

  private handleError(err: any): void {
    this.loading.set(false);
    this.errorMessage.set(
      this.errorExtractor.extractErrorMessage(
        err,
        this.lang.isRTL() ? 'تعذر تحميل التقرير المالي.' : 'Failed to load financial report.',
      ),
    );
  }

  openSettlementDetails(item: MembershipSettlementResult): void {
    this.selectedSettlement.set(item);
  }

  closeSettlementDetails(): void {
    this.selectedSettlement.set(null);
  }

  // ==================== FORMATTERS ====================

  formatAmount(amount: number | null | undefined): string {
    return formatEgp(amount, this.lang.current);
  }

  formatDuration(type: 1 | 2 | 3, value: number): string {
    return formatSubscriptionDuration(type, value, this.lang.current);
  }

  formatBizDate(raw: string | null | undefined): string {
    return formatBusinessDate(raw);
  }

  formatWallClock(raw: string | null | undefined): string {
    return formatCairoWallClock(raw, true);
  }

  formatUtc(raw: string | null | undefined): string {
    return formatUtcInCairo(raw, true);
  }

  actionLabel(action: MembershipActionType): string {
    if (action === 2) {
      return this.lang.isRTL() ? 'تجديد اشتراك' : 'Renewal';
    }
    return this.lang.isRTL() ? 'إنشاء اشتراك' : 'Creation';
  }

  paymentStatusLabel(line: MembershipPaymentLine): string {
    if (line.settlementStatus === 'Settled') {
      return this.lang.isRTL() ? 'تم التسليم' : 'Settled';
    }
    return this.lang.isRTL() ? 'غير مسلّم' : 'Unsettled';
  }
}
