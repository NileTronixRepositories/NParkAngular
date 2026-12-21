import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  DrillDown,
  FinanceSeries,
  HeatmapData,
  MembershipAnalyticsData,
  OccupancyHistory,
  Section,
  TrafficSeries,
} from '../../Domain/DashboardV2/contracts';
import { DestinationPipe } from './destination.pipe';
import { Labels } from './labels';

interface Series {
  label: string;
  value: number | null;
  target?: DrillDown | null;
}
interface Bucket {
  label: string;
  bars: Series[];
}
export function buckets(s: Section, data: object): Bucket[] {
  switch (s) {
    case 'TrafficTrends':
      return (data as TrafficSeries).points.map((p) => ({
        label: p.fromUtc,
        bars: [
          { label: 'confirmedEntries', value: p.confirmedEntries, target: p.entryDrillDown },
          { label: 'completedExits', value: p.completedExits, target: p.exitDrillDown },
        ],
      }));
    case 'Occupancy':
      return (data as OccupancyHistory).points.map((p) => ({
        label: p.fromUtc,
        bars: [
          { label: 'opening', value: p.opening, target: p.openingDrillDown },
          { label: 'closing', value: p.closing, target: p.closingDrillDown },
          { label: 'peak', value: p.peak, target: p.peakDrillDown },
          { label: 'average', value: p.average },
        ],
      }));
    case 'FinanceTrends':
      return (data as FinanceSeries).points.map((p) => ({
        label: p.fromUtc,
        bars: [
          {
            label: 'totalConfirmedRevenue',
            value: p.values.totalConfirmedRevenue,
            target: p.payments,
          },
          ...p.categories.map((c) => ({
            label: c.category + 'Revenue',
            value:
              c.category === 'Base'
                ? p.values.baseRevenue
                : c.category === 'Sanction'
                  ? p.values.sanctionRevenue
                  : p.values.membershipRevenue,
            target: c.drillDown,
          })),
          { label: 'settlements', value: p.values.settlements, target: p.settlements },
        ],
      }));
    case 'MemberTrends':
      return (data as MembershipAnalyticsData).points.map((p) => ({
        label: p.fromUtc,
        bars: p.lifecycle.map((x) => ({ label: x.action, value: x.count, target: x.drillDown })),
      }));
    default:
      return [];
  }
}
@Component({
  selector: 'np-charts',
  imports: [RouterLink, DestinationPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (section() === 'Heatmap') {
      <div class="dv2-heat-toolbar">
        <div class="dv2-heat-seg" role="tablist">
          @for (kind of ['entries', 'exits']; track kind) {
            <button
              type="button"
              role="tab"
              class="dv2-heat-seg-btn"
              [class.is-active]="heatKind() === kind"
              [attr.aria-selected]="heatKind() === kind"
              (click)="heatKind.set(kind === 'entries' ? 'entries' : 'exits')"
            >
              {{ l.t(kind) }}
            </button>
          }
        </div>
        @if (hasInactiveDays()) {
          <button
            type="button"
            class="dv2-heat-toggle"
            (click)="showAllDays.set(!showAllDays())"
          >
            {{ l.t(showAllDays() ? 'activeDaysOnly' : 'allDays') }}
          </button>
        }
        <div class="dv2-heat-scale" aria-hidden="true">
          <span>{{ l.t('less') }}</span>
          <span class="dv2-heat-swatches">
            <i style="background: rgba(13,148,136,0.08)"></i>
            <i style="background: rgba(13,148,136,0.24)"></i>
            <i style="background: rgba(13,148,136,0.44)"></i>
            <i style="background: rgba(13,148,136,0.68)"></i>
          </span>
          <span>{{ l.t('more') }}</span>
        </div>
      </div>

      @let kind = heatKind();
      <div class="dv2-heat-wrap table-responsive">
        <table>
          <thead>
            <tr>
              <th class="dv2-sticky-col">{{ l.t('weekday') }}</th>
              @for (hour of hours; track hour) {
                <th>{{ hour }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (day of visibleDays(); track day) {
              <tr>
                <th class="dv2-sticky-col">{{ l.t(day) }}</th>
                @for (hour of hours; track hour) {
                  <td>
                    @if (cells().get(day + hour); as cell) {
                      @let amount = kind === 'entries' ? cell.entries : cell.exits;
                      @let target = kind === 'entries' ? cell.entryDrillDown : cell.exitDrillDown;
                      <a
                        [state]="parent()"
                        [routerLink]="target | destination"
                        [class.is-zero]="amount === 0"
                        [attr.aria-label]="l.t(day) + ' ' + hour + ' ' + l.t(kind) + ' ' + amount"
                        [style.background-color]="
                          amount === 0
                            ? '#f8fafc'
                            : 'rgba(13,148,136,' + (0.14 + (0.58 * amount) / heatMax()) + ')'
                        "
                        >{{ amount }}</a
                      >
                    } @else {
                      —
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </div>
    } @else {
      <div class="dv2-chart-head">
        <div class="dv2-legend">
          @for (bar of points()[0]?.bars; track bar.label) {
            <button
              type="button"
              class="dv2-legend-item"
              [class.is-hidden]="hiddenSeries().has(bar.label)"
              [attr.aria-pressed]="!hiddenSeries().has(bar.label)"
              (click)="toggleSeries(bar.label)"
            >
              <i [style.background]="colors[$index]"></i>{{ l.t(bar.label) }}
            </button>
          }
        </div>
        @if (points().length && allZero()) {
          <span class="dv2-zero-note">{{ l.t('allZeroSeries') }}</span>
        }
      </div>
      <div
        class="plot"
        [class.is-all-zero]="allZero()"
        [class.is-dense]="visibleBarCount() >= 3"
      >
        @for (p of points(); track p.label) {
          <div class="bucket">
            <div class="bars">
              @for (bar of p.bars; track bar.label) {
                @if (!hiddenSeries().has(bar.label)) {
                  @let caption =
                    l.format('fromUtc', p.label) +
                    ' · ' +
                    l.t(bar.label) +
                    ' ' +
                    l.format(bar.label, bar.value);
                  <a
                    [state]="parent()"
                    [routerLink]="bar.target | destination"
                    [title]="caption"
                    [attr.aria-label]="caption"
                    [style.background]="colors[$index]"
                    [style.height.%]="bar.value === null ? 0 : (100 * bar.value) / maximum()"
                  >
                    <span>{{ bar.value === null ? '—' : l.number(bar.value) }}</span></a
                  >
                }
              }
            </div>
            <small [title]="l.format('fromUtc', p.label)">{{
              sameDay() ? l.shortHour(p.label) : l.shortDate(p.label)
            }}</small>
          </div>
        } @empty {
          <div class="dv2-plot-empty">{{ l.t('empty') }}</div>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      font-size: 0.76rem;
      margin-block: 0.35rem;
      color: #142238;
    }
    .dv2-heat-toolbar {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.45rem 0.65rem;
      margin-bottom: 0.45rem;
    }
    .dv2-heat-seg {
      display: inline-flex;
      gap: 2px;
      padding: 3px;
      border-radius: 7px;
      background: #f1f5f9;
      border: 1px solid #e6ecf3;
    }
    .dv2-heat-seg-btn {
      height: 26px;
      padding: 0 0.65rem;
      border: 0;
      border-radius: 5px;
      background: transparent;
      color: #475569;
      font-size: 0.74rem;
      font-weight: 700;
      cursor: pointer;
    }
    .dv2-heat-seg-btn.is-active {
      background: #ffffff;
      color: #10243b;
      box-shadow: 0 1px 2px rgba(16, 36, 59, 0.1);
    }
    .dv2-heat-toggle {
      height: 28px;
      padding: 0 0.6rem;
      border-radius: 6px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #334155;
      font-size: 0.72rem;
      font-weight: 700;
      cursor: pointer;
    }
    .dv2-heat-toggle:hover {
      background: #f8fafc;
      color: #10243b;
    }
    .dv2-heat-scale {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      margin-inline-start: auto;
      font-size: 0.71rem;
      font-weight: 700;
      color: #64748b;
    }
    .dv2-heat-swatches {
      display: inline-flex;
      gap: 2px;
    }
    .dv2-heat-swatches i {
      width: 0.85rem;
      height: 0.55rem;
      border-radius: 2px;
      margin: 0;
    }
    .dv2-heat-wrap {
      border: 1px solid #e6ecf3;
      border-radius: 8px;
      background: #ffffff;
      padding: 0.3rem;
    }
    .dv2-chart-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.35rem 0.65rem;
      margin-bottom: 0.4rem;
    }
    .dv2-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 0.3rem;
    }
    .dv2-zero-note {
      font-size: 0.72rem;
      font-weight: 700;
      color: #64748b;
    }
    .dv2-legend-item {
      display: inline-flex;
      align-items: center;
      padding: 0.14rem 0.52rem;
      border: 0;
      border-radius: 999px;
      background: #f1f5f9;
      font-size: 0.72rem;
      font-weight: 700;
      color: #334155;
      cursor: pointer;
      transition: opacity 140ms ease;
    }
    .dv2-legend-item.is-hidden {
      opacity: 0.42;
      text-decoration: line-through;
    }
    table {
      width: 100%;
      text-align: center;
      border-spacing: 2px;
      border-collapse: separate;
    }
    th {
      color: #475569;
      font-weight: 800;
      font-size: 0.7rem;
      padding: 0.2rem 0.25rem;
      white-space: nowrap;
    }
    .dv2-sticky-col {
      position: sticky;
      inset-inline-start: 0;
      background: #ffffff;
      z-index: 1;
      text-align: start;
      padding-inline: 0.45rem;
    }
    td a {
      display: block;
      min-width: 1.5rem;
      padding-block: 0.26rem;
      border-radius: 5px;
      font-weight: 800;
      font-size: 0.72rem;
      color: #10243b;
    }
    td a.is-zero {
      color: #94a3b8;
      font-weight: 600;
    }
    a {
      color: inherit;
      text-decoration: none;
    }
    a[href]:hover,
    a:focus-visible {
      outline: 2px solid #10243b;
      outline-offset: 1px;
    }
    .plot {
      display: flex;
      gap: 0.45rem;
      overflow-x: auto;
      background:
        repeating-linear-gradient(0deg, transparent 0 35px, #eef2f7 35px 36px), #fafbfd;
      border: 1px solid #e6ecf3;
      border-radius: 8px;
      padding: 0.7rem 0.6rem 0.45rem;
      scrollbar-width: thin;
    }
    .plot.is-all-zero {
      background: #fafbfd;
      padding: 0.5rem 0.65rem 0.4rem;
    }
    .plot.is-all-zero .bars {
      height: 1.6rem;
      margin-block: 0.75rem 0.25rem;
    }
    .dv2-plot-empty {
      width: 100%;
      text-align: center;
      padding: 1.1rem;
      color: #64748b;
      font-weight: 700;
    }
    .bucket {
      flex: 1 0 auto;
      text-align: center;
      min-width: max-content;
    }
    .bucket small {
      display: block;
      color: #64748b;
      font-weight: 700;
      font-size: 0.69rem;
      white-space: nowrap;
    }
    .bars {
      display: flex;
      align-items: end;
      justify-content: center;
      height: 8.75rem;
      gap: 0.2rem;
      margin-block: 0.85rem 0.35rem;
    }
    .bars a {
      position: relative;
      width: clamp(1.35rem, 2.2vw, 2.4rem);
      min-height: 4px;
      border-radius: 4px 4px 0 0;
      transition: opacity 140ms ease;
    }
    .plot.is-dense .bars a {
      width: clamp(1.1rem, 1.7vw, 1.85rem);
    }
    .bars a[href]:hover {
      opacity: 0.85;
    }
    .bars a::before {
      content: '';
      position: absolute;
      inset: auto 0 0;
      min-height: 1.5rem;
    }
    .bars span {
      position: absolute;
      inset-inline: 0;
      bottom: calc(100% + 2px);
      font-weight: 800;
      font-size: 0.66rem;
      color: #10243b;
      white-space: nowrap;
    }
    i {
      display: inline-block;
      width: 0.58rem;
      height: 0.58rem;
      border-radius: 3px;
      margin-inline-end: 0.3rem;
    }
    @media (max-width: 767.98px) {
      .bars {
        height: 7.5rem;
      }
      .bars a {
        width: 1.25rem;
      }
      .plot.is-dense .bars a {
        width: 1rem;
      }
    }
  `,
})
export class Charts {
  readonly parent = input.required<{ parent: string; parentLabel: string }>();
  readonly section = input.required<Section>();
  readonly data = input.required<object>();
  readonly l = inject(Labels);
  readonly colors = ['#10243b', '#0d9488', '#2b4c7e', '#d97706', '#d20a24'];
  readonly hours = Array.from({ length: 24 }, (_, i) => i);
  readonly days = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
  readonly heatKind = signal<'entries' | 'exits'>('entries');
  readonly showAllDays = signal(false);
  readonly hiddenSeries = signal<ReadonlySet<string>>(new Set());

  readonly cells = computed(
    () =>
      new Map((this.data() as HeatmapData).cells.map((c) => [String(c.weekday) + c.hourOfDay, c])),
  );
  readonly activeDays = computed(() => {
    const map = this.cells();
    const kind = this.heatKind();
    return this.days.filter((day) =>
      this.hours.some((h) => {
        const c = map.get(day + h);
        return c ? (kind === 'entries' ? c.entries : c.exits) > 0 : false;
      }),
    );
  });
  readonly hasInactiveDays = computed(() => {
    const active = this.activeDays();
    return active.length > 0 && active.length < this.days.length;
  });
  readonly visibleDays = computed(() => {
    const active = this.activeDays();
    if (this.showAllDays() || active.length === 0) return this.days;
    return active;
  });
  readonly heatMax = computed(() => {
    const kind = this.heatKind();
    return Math.max(
      1,
      ...Array.from(this.cells().values(), (c) => (kind === 'entries' ? c.entries : c.exits)),
    );
  });
  readonly points = computed(() => buckets(this.section(), this.data()));
  readonly sameDay = computed(() => {
    const pts = this.points();
    if (pts.length < 2) return false;
    const first = this.l.cairoDateKey(pts[0].label);
    return !!first && pts.every((p) => this.l.cairoDateKey(p.label) === first);
  });
  readonly visibleBarCount = computed(() => {
    const first = this.points()[0]?.bars ?? [];
    const hidden = this.hiddenSeries();
    return first.filter((b) => !hidden.has(b.label)).length;
  });
  readonly allZero = computed(() => {
    const hidden = this.hiddenSeries();
    return this.points().every((p) =>
      p.bars.every((b) => hidden.has(b.label) || !b.value),
    );
  });
  readonly maximum = computed(() => {
    const hidden = this.hiddenSeries();
    return Math.max(
      1,
      ...this.points().flatMap((p) =>
        p.bars.filter((b) => !hidden.has(b.label)).map((b) => b.value ?? 0),
      ),
    );
  });

  toggleSeries(label: string) {
    this.hiddenSeries.update((cur) => {
      const next = new Set(cur);
      const total = this.points()[0]?.bars.length ?? 0;
      if (next.has(label)) {
        next.delete(label);
      } else if (next.size < total - 1) {
        next.add(label);
      }
      return next;
    });
  }
}
