import { Component, EventEmitter, Input, OnDestroy, OnInit, Output, inject } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Subscription, finalize, merge, auditTime, EMPTY } from 'rxjs';
import { GateOutstandingBalance, GatePayment } from '../../../Domain/finance/finance.models';
import { AuthService } from '../../../Services/Auth/auth-service';
import { FinanceService } from '../../../Services/Finance/finance.service';
import { DashboardHubService } from '../../../Services/OverView/dashboard-hub.service';
import { LanguageService } from '../../../Services/i18n/language-service';
import { cairoTime } from '../../../Shared/cairo-time';

const statuses: Record<string, [string, string]> = {
  Active: ['Active', 'نشطة'],
  Archived: ['Archived', 'مؤرشفة'],
  Exited: ['Exited', 'تم الخروج'],
  Inside: ['Inside', 'بالداخل'],
  AttemptFailed: ['Attempt failed', 'فشلت المحاولة'],
  Prepared: ['Prepared', 'جاهز'],
  Acknowledged: ['Acknowledged', 'تم الاستلام'],
  Pending: ['Pending', 'قيد الانتظار'],
  InProgress: ['In progress', 'قيد التنفيذ'],
  Issued: ['Issued', 'تم الإصدار'],
  Completed: ['Completed', 'مكتمل'],
};

@Component({
  selector: 'app-gate-balance',
  imports: [DecimalPipe, RouterLink],
  templateUrl: './gate-balance.html',
  styleUrl: './gate-balance.css',
})
export class GateBalance implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly api = inject(FinanceService);
  private readonly hub = inject(DashboardHubService);
  private readonly subscriptions = new Subscription();
  private request?: Subscription;
  private pending = false;
  private page = 1;
  private readonly gate = String(this.auth.getGateId() ?? '');
  private readonly user = this.auth.userId;
  readonly gateLabel = this.auth.getGateData()?.gateNumber ?? this.gate;
  readonly ar = inject(LanguageService).isRTL;
  readonly time = cairoTime;
  @Output() settle = new EventEmitter<void>();

  private userToggled = false;
  expanded = false;

  @Input()
  set defaultExpanded(value: boolean) {
    if (!this.userToggled) {
      this.expanded = value;
    }
  }

  toggleExpanded(): void {
    this.userToggled = true;
    this.expanded = !this.expanded;
  }
  loading = false;
  error: 'forbidden' | 'unavailable' | null = null;
  balance?: GateOutstandingBalance;
  updated: Date | null = null;
  employee?: string;

  ngOnInit(): void {
    this.subscriptions.add(this.auth.sessionChanged$?.subscribe(() => this.ngOnDestroy()));
    this.subscriptions.add(
      merge(
        this.hub.gateBalanceChanged$ ?? EMPTY,
        this.hub.ticketExited$ ?? EMPTY,
        this.hub.reconnected$,
        this.hub.ticketAdded$,
      )
        .pipe(auditTime(200))
        .subscribe(() => this.refresh()),
    );
    this.refresh();
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.request?.unsubscribe();
    this.balance = undefined;
    this.updated = null;
  }

  changePage(page: number, employee = this.employee): void {
    this.pending = false;
    this.request?.unsubscribe();
    this.page = page;
    this.employee = employee || undefined;
    this.refresh();
  }

  refresh(): void {
    if (!this.current()) return;
    if (this.loading) {
      this.pending = true;
      return;
    }
    this.loading = true;
    this.error = null;
    this.request = this.api
      .getGateOutstandingBalance(this.gate, this.page, this.employee)
      .pipe(
        finalize(() => {
          this.loading = false;
          if (this.pending && this.current()) {
            this.pending = false;
            this.refresh();
          }
        }),
      )
      .subscribe({
        next: (result) => {
          if (!this.current()) return;
          if (
            (this.page > 1 && !result.transactions.data.length) ||
            (this.employee && !result.employees.some((e) => e.employeeUserId === this.employee))
          ) {
            if (!result.employees.some((e) => e.employeeUserId === this.employee))
              this.employee = undefined;
            this.page = 1;
            this.pending = true;
            return;
          }
          this.balance = result;
          this.updated = new Date();
        },
        error: (err) => {
          if (!this.current()) return;
          this.balance = undefined;
          this.updated = null;
          if (err.status === 422 && (this.employee || this.page > 1)) {
            this.employee = undefined;
            this.page = 1;
            this.pending = true;
            return;
          }
          this.error = err.status === 403 ? 'forbidden' : 'unavailable';
        },
      });
  }

  paymentTypeLabel(p: GatePayment): string {
    const ar = this.ar();
    if (p.category === 'Membership' || p.source === 'Membership') {
      if (p.membershipAction === 'Renewal') return ar ? 'تجديد اشتراك' : 'Renewal';
      if (p.membershipAction === 'Creation') return ar ? 'اشتراك جديد' : 'New Membership';
      return ar ? 'اشتراك' : 'Membership';
    }
    if (p.category === 'Sanction' || p.source === 'Sanction') {
      return ar ? 'غرامة' : 'Sanction';
    }
    return ar ? 'تذكرة' : 'Ticket';
  }

  paymentReferenceLabel(p: GatePayment): string {
    if (p.category === 'Membership' || p.source === 'Membership') {
      return p.memberName || p.vehicleNumber || p.membershipId || '—';
    }
    if (p.ticketNumber) {
      return this.ar() ? `تذكرة #${p.ticketNumber}` : `Ticket #${p.ticketNumber}`;
    }
    return p.vehicleNumber || p.ticketId || '—';
  }

  sourceLabel(p: GatePayment): string {
    if (this.ar()) {
      const map: Record<GatePayment['source'], string> = {
        PendingEntry: 'طلب دخول',
        Ticket: 'تذكرة',
        Archive: 'أرشيف',
        Sanction: 'غرامة',
        Membership: 'اشتراك',
      };
      return map[p.source] ?? p.source;
    }
    return p.source === 'PendingEntry' ? 'Pending entry' : p.source;
  }

  statusLabel(status: string | null): string {
    if (!status) return '—';
    return statuses[status]?.[this.ar() ? 1 : 0] ?? status;
  }

  private current(): boolean {
    return (
      !this.subscriptions.closed &&
      !!this.gate &&
      !!this.user &&
      this.gate === String(this.auth.getGateId()) &&
      this.user === this.auth.userId
    );
  }
}
