import { Component, Input, Output, EventEmitter, inject } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { map } from 'rxjs';
import { GateOutstandingBalance, GatePayment } from '../../Domain/finance/finance.models';
import { FinanceService } from '../../Services/Finance/finance.service';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { LanguageService } from '../../Services/i18n/language-service';
import { cairoTime } from '../../Shared/cairo-time';
import { ExitPageRead } from './exit-page-read';

@Component({
  selector: 'app-exit-gate-balance',
  imports: [DecimalPipe, TranslatePipePipe],
  templateUrl: './exit-gate-balance.html',
  styleUrl: './exit-gate-balance.css',
})
export class ExitGateBalanceComponent extends ExitPageRead<GateOutstandingBalance> {
  @Input({ required: true }) gateId!: string;
  @Output() settle = new EventEmitter<void>();
  private readonly finance = inject(FinanceService);
  private readonly lang = inject(LanguageService);
  private userToggled = false;
  expanded = false;
  employee = '';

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

  confirmedAt(utc: string | null): string {
    return cairoTime(utc, this.lang.isRTL()) || '—';
  }

  categoryI18nKey(item: GatePayment): string {
    if (item.category === 'Membership') {
      if (item.membershipAction === 'Renewal') return 'v2MembershipRenewal';
      if (item.membershipAction === 'Creation') return 'v2MembershipCreation';
      return 'v2Membership';
    }
    return 'v2' + item.category;
  }

  referenceLabel(item: GatePayment): string {
    if (item.category === 'Membership') {
      return item.memberName || item.vehicleNumber || item.membershipId || '—';
    }
    return item.ticketNumber || item.ticketId || item.vehicleNumber || '—';
  }

  filter(id: string): void {
    this.employee = id;
    this.go(1);
  }

  protected empty(value: GateOutstandingBalance) {
    return !value.transactions.data.length;
  }

  protected read() {
    return this.finance
      .getGateOutstandingBalance(this.gateId, this.page, this.employee || undefined)
      .pipe(
        map((value) => {
          const page = value.transactions;
          const totals = [value, ...value.employees];
          if (
            !value.currency?.trim() ||
            page.pageNumber !== this.page ||
            page.pageSize !== 25 ||
            (page.employeeUserId ?? '').toLowerCase() !== this.employee.toLowerCase() ||
            totals.some(
              (row) =>
                ![
                  row.baseAmount,
                  row.sanctionAmount,
                  row.membershipAmount,
                  row.baseCount,
                  row.sanctionCount,
                  row.membershipCount,
                  row.reviewAmount,
                  row.settlementEligibleAmount,
                ].every(Number.isFinite),
            ) ||
            page.data.some(
              (row) =>
                !row.sourceRecordId ||
                !row.category ||
                !['Base', 'Sanction', 'Membership'].includes(row.category) ||
                row.paymentGateId?.toLowerCase() !== this.gateId.toLowerCase() ||
                !Number.isFinite(row.amount),
            )
          ) {
            throw new Error('Invalid exit gate balance');
          }
          return value;
        }),
      );
  }
}
