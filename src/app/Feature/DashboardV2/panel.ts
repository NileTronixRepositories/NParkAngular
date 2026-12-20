import { Component, ChangeDetectionStrategy, computed, inject, input, output } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, distinctUntilChanged, map, of, scan, startWith, switchMap } from 'rxjs';
import { OverviewData, Section } from '../../Domain/DashboardV2/contracts';
import {
  DashboardService,
  queryFor,
  Query,
  reconciliationQuery,
} from '../../Services/DashboardV2/dashboard.service';
import { Refresh } from '../../Services/DashboardV2/refresh';
import { AuthService } from '../../Services/Auth/auth-service';
import { Metric, groups, explorer, Snapshot } from './presentation';
import { Ledger } from './ledger';
import { Charts } from './charts';
import { DestinationPipe } from './destination.pipe';
import { Labels } from './labels';

interface Result {
  snapshot?: Snapshot;
  error?: string;
  loading?: boolean;
}
@Component({
  selector: 'np-panel',
  imports: [RouterLink, Charts, Ledger, DestinationPipe],
  templateUrl: './panel.html',
  styleUrl: './panel.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Panel {
  readonly section = input.required<Section>();
  readonly state = input.required<{ id?: string; q: Query; today: string }>();
  readonly secondary = input(false);
  readonly page = output<Query>();
  readonly l = inject(Labels);
  readonly api = inject(DashboardService);
  readonly refresh = inject(Refresh);
  readonly router = inject(Router);
  readonly auth = inject(AuthService);
  readonly request = computed(() => {
    const s = this.section();
    const { id, q, today } = this.state();
    const params = queryFor(s, q);
    if (this.secondary() && s === 'Alerts') params['pageSize'] = '5';
    return { s, id, params, today };
  });
  private readonly requests = toObservable(this.request);
  readonly result = toSignal(
    this.requests.pipe(
      distinctUntilChanged(sameRequest),
      switchMap(({ s, id, params }) =>
        this.refresh.updates(s).pipe(
          startWith(null),
          switchMap(() =>
            this.api.read(s, params, id).pipe(
              map((snapshot): Result => ({ snapshot })),
              startWith<Result>({ loading: true }),
              catchError((err: unknown) =>
                of<Result>({
                  error:
                    err && typeof err === 'object' && 'status' in err
                      ? String(err.status)
                      : 'error',
                }),
              ),
            ),
          ),
          scan<Result, Result>(
            (prev, next) =>
              next.loading
                ? { snapshot: prev.snapshot, loading: true }
                : next.error
                  ? {
                      snapshot: ['401', '403', '404'].includes(next.error)
                        ? undefined
                        : prev.snapshot,
                      error: next.error,
                    }
                  : next,
            { loading: true },
          ),
        ),
      ),
    ),
    { initialValue: { loading: true } as Result },
  );
  private readonly summary = toSignal(
    this.requests.pipe(
      map(({ s, params }) => (this.api.allowed('Finance') ? reconciliationQuery(s, params) : null)),
      distinctUntilChanged(sameRequest),
      switchMap((params) =>
        params
          ? this.refresh.updates('Finance').pipe(
              startWith(null),
              switchMap(() =>
                this.api.read('Finance', params).pipe(
                  catchError(() => of(null)),
                  startWith(undefined),
                ),
              ),
            )
          : of(undefined),
      ),
    ),
  );
  readonly comparison = computed(() => {
    const page = this.result().snapshot;
    const summary = this.summary();
    if (!page?.totals || summary === undefined) return;
    if (!summary || summary.metadata.dataStatus === 'Unavailable') return { status: 'Unavailable' };
    const current = this.request().params['view'] === 'Current';
    const amount = current ? summary.data.outstandingAmount : summary.data.totalConfirmedRevenue;
    const count = current ? summary.data.outstandingCount : summary.data.transactionCount;
    const totals = page.totals;
    const match = amount === totals.totalAmount && count === totals.transactionCount;
    return {
      status: match ? 'totalsMatch' : 'totalsDiffer',
      summary: { amount, count, metadata: summary.metadata },
    };
  });
  readonly view = computed(() => {
    const r = this.result().snapshot;
    if (!r || r.metadata.dataStatus === 'Unavailable') return null;
    const s = this.section();
    const { expected, expectedAmount } = this.state().q;
    return {
      r,
      ...groups(s, r),
      table: r.pagination ? explorer(s, r) : null,
      capacity: s === 'Overview' ? (r.data as OverviewData).capacity : null,
      changed:
        (expected != null &&
          r.pagination != null &&
          Number(expected) !== r.pagination.totalItems) ||
        (expectedAmount != null &&
          r.totalAmount != null &&
          Number(expectedAmount) !== r.totalAmount),
      chart: ['TrafficTrends', 'Heatmap', 'Occupancy', 'MemberTrends', 'FinanceTrends'].includes(s),
    };
  });
  readonly back = computed(() => {
    // Re-evaluate after a filter or page change, keeping the original URL intact.
    this.state();
    return { parent: this.router.url, parentLabel: this.section() };
  });
  planName(metrics: Metric[]) {
    return metrics.find((m) => ['plan', 'name'].includes(m.key))?.value;
  }
  change(n: number) {
    this.page.emit({ ...this.state().q, pageNumber: String(n) });
  }
}

function sameRequest<T>(a: T, b: T) {
  return JSON.stringify(a) === JSON.stringify(b);
}
