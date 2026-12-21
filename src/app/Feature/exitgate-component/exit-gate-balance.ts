import { Component, Input, Output, EventEmitter, inject } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { map } from 'rxjs';
import { GateOutstandingBalance } from '../../Domain/finance/finance.models';
import { FinanceService } from '../../Services/Finance/finance.service';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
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
  private readonly cairo = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'short',
    timeStyle: 'short',
  });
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
    const parsed = Date.parse(utc ?? '');
    return Number.isFinite(parsed) ? this.cairo.format(parsed) : '—';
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
                  row.baseCount,
                  row.sanctionCount,
                  row.reviewAmount,
                  row.settlementEligibleAmount,
                ].every(Number.isFinite),
            ) ||
            page.data.some(
              (row) =>
                !row.sourceRecordId ||
                !row.category ||
                !['Base', 'Sanction'].includes(row.category) ||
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
