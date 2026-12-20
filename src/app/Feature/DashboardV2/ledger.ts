import { Component, ChangeDetectionStrategy, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of, startWith, switchMap, Observable } from 'rxjs';
import { MembershipFinanceService } from '../../Services/Membership/membership-finance.service';
import {
  MembershipHistoryItem,
  MembershipPaymentLine,
  MembershipReportPage,
} from '../../Domain/Membership/membership-finance.models';
import { Refresh } from '../../Services/DashboardV2/refresh';
import { Labels } from './labels';
import { Value } from './presentation';

type Entry = MembershipHistoryItem | MembershipPaymentLine;
@Component({
  selector: 'np-ledger',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dv2-ledger">
      <div class="dv2-ledger-tabs">
        @for (mode of ['posting', 'transactions']; track mode) {
          <button
            class="dv2-ledger-tab"
            type="button"
            [class.active]="mode === selection().mode"
            (click)="selection.set({ mode, page: 1 })"
          >
            {{ l.t(mode) }}
          </button>
        }
      </div>
      @if (result(); as detail) {
        @if (detail.error) {
          <p class="dv2-ledger-error" role="alert">{{ l.error(detail.error) }}</p>
        } @else {
          <div class="dv2-ledger-table-wrap">
            <div class="table-responsive">
              <table class="table table-sm dv2-ledger-table mb-0">
                <thead>
                  <tr>
                    @for (field of fields(); track field) {
                      <th>{{ l.t(field) }}</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (row of detail.rows; track $index) {
                    <tr>
                      @for (field of fields(); track field) {
                        <td>
                          <bdi>{{ l.format(field, row[field]) }}</bdi>
                        </td>
                      }
                    </tr>
                  } @empty {
                    <tr>
                      <td class="text-center py-3 text-secondary" [attr.colspan]="fields().length">
                        {{ l.t('empty') }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
          <div class="dv2-ledger-footer">
            <button
              class="dv2-ledger-page"
              type="button"
              [disabled]="selection().page <= 1"
              (click)="move(-1)"
            >
              {{ l.t('previous') }}
            </button>
            <span class="dv2-ledger-total">{{ detail.total }} {{ l.t('records') }}</span>
            <button
              class="dv2-ledger-page"
              type="button"
              [disabled]="selection().page * 10 >= detail.total"
              (click)="move(1)"
            >
              {{ l.t('next') }}
            </button>
          </div>
        }
      } @else {
        <p class="dv2-ledger-loading" role="status">{{ l.t('loading') }}</p>
      }
    </div>
  `,
  styles: `
    .dv2-ledger {
      margin-bottom: 1rem;
      padding: 0.85rem;
      border-radius: 10px;
      background: #f8fafc;
      border: 1px solid #e3e9f1;
    }
    .dv2-ledger-tabs {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 4px;
      padding: 4px;
      margin-bottom: 0.75rem;
      border-radius: 10px;
      background: #eef2f7;
      border: 1px solid #dce3ec;
    }
    .dv2-ledger-tab {
      height: 30px;
      padding: 0 0.8rem;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: #475569;
      font-size: 0.77rem;
      font-weight: 700;
      cursor: pointer;
    }
    .dv2-ledger-tab.active {
      background: #10243b;
      color: #ffffff;
      box-shadow: 0 2px 6px rgba(16, 36, 59, 0.2);
    }
    .dv2-ledger-table-wrap {
      border: 1px solid #e3e9f1;
      border-radius: 9px;
      overflow: hidden;
      background: #ffffff;
    }
    .dv2-ledger-table th {
      background: #f8fafc;
      color: #475569;
      font-size: 0.73rem;
      font-weight: 800;
      white-space: nowrap;
      padding: 0.55rem 0.65rem;
      border-bottom: 1px solid #dce3ec;
    }
    .dv2-ledger-table td {
      font-size: 0.78rem;
      color: #142238;
      padding: 0.5rem 0.65rem;
      border-bottom: 1px solid #eef2f7;
    }
    .dv2-ledger-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.55rem;
      margin-top: 0.65rem;
    }
    .dv2-ledger-page {
      height: 30px;
      padding: 0 0.75rem;
      border-radius: 7px;
      border: 1px solid #dce3ec;
      background: #ffffff;
      color: #10243b;
      font-size: 0.75rem;
      font-weight: 700;
      cursor: pointer;
    }
    .dv2-ledger-page:hover:not(:disabled) {
      background: #10243b;
      border-color: #10243b;
      color: #ffffff;
    }
    .dv2-ledger-page:disabled {
      opacity: 0.48;
      cursor: not-allowed;
    }
    .dv2-ledger-total {
      padding: 0.16rem 0.6rem;
      border-radius: 999px;
      background: #eef2f7;
      color: #10243b;
      font-size: 0.74rem;
      font-weight: 800;
    }
    .dv2-ledger-error {
      margin: 0;
      padding: 0.55rem 0.75rem;
      border-radius: 8px;
      background: #fef2f2;
      border: 1px solid #f1d5d5;
      color: #991b1b;
      font-size: 0.78rem;
      font-weight: 700;
    }
    .dv2-ledger-loading {
      margin: 0;
      font-size: 0.8rem;
      font-weight: 700;
      color: #475569;
    }
  `,
})
export class Ledger {
  readonly id = input.required<string>();
  readonly l = inject(Labels);
  readonly selection = signal({ mode: 'posting', page: 1 });
  private readonly service = inject(MembershipFinanceService);
  private readonly updates = inject(Refresh).updates('Membership');
  readonly fields = computed(() =>
    (this.selection().mode === 'posting'
      ? 'action performedAtUtc pricingSchemeName periodStartDate newEndDate performedByName transactionId'
      : 'transactionType amount paymentConfirmedAtUtc receivedByName settlementStatus settledAtUtc transactionId'
    ).split(' '),
  );
  readonly result = toSignal(
    toObservable(computed(() => ({ id: this.id(), ...this.selection() }))).pipe(
      switchMap(({ id, mode, page }) =>
        this.updates.pipe(
          startWith(null),
          switchMap(() => {
            const query = { pageNumber: page, pageSize: 10 };
            const read: Observable<MembershipReportPage<Entry>> =
              mode === 'posting'
                ? this.service.getMembershipHistory(id, query)
                : this.service.getMembershipTransactions({ ...query, membershipId: id });
            return read.pipe(
              map((report) => ({
                rows: report.data.map((row) => ({ ...row }) as Record<string, Value>),
                total: report.totalItems,
                error: '',
              })),
              startWith(null),
              catchError((e: unknown) =>
                of({
                  rows: [],
                  total: 0,
                  error: e && typeof e === 'object' && 'status' in e ? String(e.status) : 'error',
                }),
              ),
            );
          }),
        ),
      ),
    ),
  );
  move(step: number) {
    this.selection.update((s) => ({ ...s, page: s.page + step }));
  }
}
