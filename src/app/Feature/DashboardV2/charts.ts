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
import { ChartBox, ChartDatasetSpec, ChartKind, ChartValueFormat } from './chart-box';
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
  imports: [RouterLink, DestinationPipe, ChartBox],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (section() === 'Heatmap') {
      @if (hourlyChart(); as hc) {
        <div class="dv2-heat-charts">
          <div class="dv2-heat-chart-cell">
            <np-chart-box
              [title]="l.t('hourlyTrafficProfile')"
              kind="line"
              [labels]="hc.labels"
              [datasets]="hc.datasets"
              [parent]="parent()"
              [height]="176"
              [allowTypeToggle]="true"
              [chronological]="true"
            />
          </div>
          @if (weekdayChart(); as wc) {
            <div class="dv2-heat-chart-cell">
              <np-chart-box
                [title]="l.t('weekdayTrafficProfile')"
                kind="bar"
                [labels]="wc.labels"
                [datasets]="wc.datasets"
                [parent]="parent()"
                [height]="176"
              />
            </div>
          }
        </div>
      }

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
      <div class="dv2-trend-frame" [class.dv2-trend-frame--embedded]="embedded()">
        <np-chart-box
          [title]="embedded() ? '' : l.t(section())"
          [kind]="trendKind()"
          [labels]="trendLabels()"
          [datasets]="trendDatasets()"
          [parent]="parent()"
          [format]="trendFormat()"
          [height]="222"
          [allowTypeToggle]="true"
          [chronological]="true"
          [emptyText]="points().length ? l.t('allZeroSeries') : l.t('empty')"
        />
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      font-size: 0.76rem;
      margin-block: 0.3rem;
      color: #142238;
    }
    .dv2-trend-frame {
      border: 1px solid #e6ecf3;
      border-radius: 8px;
      background: #ffffff;
      padding: 0.6rem 0.75rem;
    }
    .dv2-trend-frame--embedded {
      border: 0;
      border-radius: 0;
      background: transparent;
      padding: 0;
    }
    .dv2-heat-charts {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      border: 1px solid #e6ecf3;
      border-radius: 8px;
      background: #ffffff;
      overflow: hidden;
      margin-bottom: 0.6rem;
    }
    .dv2-heat-chart-cell {
      padding: 0.55rem 0.75rem;
      border-inline-end: 1px solid #eef2f7;
      min-width: 0;
    }
    .dv2-heat-chart-cell:last-child {
      border-inline-end: 0;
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
    @media (max-width: 900px) {
      .dv2-heat-charts {
        grid-template-columns: minmax(0, 1fr);
      }
      .dv2-heat-chart-cell {
        border-inline-end: 0;
        border-bottom: 1px solid #eef2f7;
      }
      .dv2-heat-chart-cell:last-child {
        border-bottom: 0;
      }
    }
  `,
})
export class Charts {
  readonly parent = input.required<{ parent: string; parentLabel: string }>();
  readonly section = input.required<Section>();
  readonly data = input.required<object>();
  readonly embedded = input<boolean>(false);
  readonly l = inject(Labels);
  readonly colors = ['#10243b', '#0d9488', '#2563eb', '#d97706', '#d20a24'];
  readonly hours = Array.from({ length: 24 }, (_, i) => i);
  readonly days = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');
  readonly heatKind = signal<'entries' | 'exits'>('entries');
  readonly showAllDays = signal(false);

  readonly cells = computed(
    () =>
      new Map(
        ((this.data() as HeatmapData).cells ?? []).map((c) => [String(c.weekday) + c.hourOfDay, c]),
      ),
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

  readonly hourlyChart = computed(() => {
    if (this.section() !== 'Heatmap') return null;
    const hourly = (this.data() as HeatmapData).hourly ?? [];
    if (!hourly.length) return null;
    const byHour = new Map(hourly.map((c) => [c.hourOfDay ?? -1, c]));
    const labels = this.hours.map((h) => `${String(h).padStart(2, '0')}:00`);
    const datasets: ChartDatasetSpec[] = [
      {
        key: 'entries',
        label: this.l.t('entries'),
        values: this.hours.map((h) => byHour.get(h)?.entries ?? 0),
        color: '#10243b',
        fill: true,
        targets: this.hours.map((h) => byHour.get(h)?.entryDrillDown),
      },
      {
        key: 'exits',
        label: this.l.t('exits'),
        values: this.hours.map((h) => byHour.get(h)?.exits ?? 0),
        color: '#0d9488',
        fill: true,
        targets: this.hours.map((h) => byHour.get(h)?.exitDrillDown),
      },
    ];
    return { labels, datasets };
  });

  readonly weekdayChart = computed(() => {
    if (this.section() !== 'Heatmap') return null;
    const weekdays = (this.data() as HeatmapData).weekdays ?? [];
    if (!weekdays.length) return null;
    const byDay = new Map(weekdays.map((c) => [String(c.weekday ?? ''), c]));
    const labels = this.days.map((d) => this.l.t(d));
    const datasets: ChartDatasetSpec[] = [
      {
        key: 'entries',
        label: this.l.t('entries'),
        values: this.days.map((d) => byDay.get(d)?.entries ?? 0),
        color: '#10243b',
        targets: this.days.map((d) => byDay.get(d)?.entryDrillDown),
      },
      {
        key: 'exits',
        label: this.l.t('exits'),
        values: this.days.map((d) => byDay.get(d)?.exits ?? 0),
        color: '#0d9488',
        targets: this.days.map((d) => byDay.get(d)?.exitDrillDown),
      },
    ];
    return { labels, datasets };
  });

  readonly points = computed(() => buckets(this.section(), this.data()));
  readonly sameDay = computed(() => {
    const pts = this.points();
    if (pts.length < 2) return false;
    const first = this.l.cairoDateKey(pts[0].label);
    return !!first && pts.every((p) => this.l.cairoDateKey(p.label) === first);
  });

  readonly trendKind = computed<ChartKind>(() =>
    this.section() === 'Occupancy' ? 'line' : 'bar',
  );

  readonly trendFormat = computed<ChartValueFormat>(() =>
    this.section() === 'FinanceTrends' ? 'money' : 'number',
  );

  readonly trendLabels = computed(() => {
    const pts = this.points();
    const singleDay = this.sameDay();
    return pts.map((p) => (singleDay ? this.l.shortHour(p.label) : this.l.shortDate(p.label)));
  });

  readonly trendDatasets = computed<ChartDatasetSpec[]>(() => {
    const pts = this.points();
    const first = pts[0]?.bars ?? [];
    if (!first.length) return [];
    const s = this.section();
    return first.map((bar, idx) => ({
      key: bar.label,
      label: this.l.t(bar.label),
      values: pts.map((p) => p.bars[idx]?.value ?? null),
      color: this.seriesColor(s, bar.label, idx),
      fill: s === 'Occupancy' ? idx >= 2 : true,
      targets: pts.map((p) => p.bars[idx]?.target ?? null),
    }));
  });

  private seriesColor(section: Section, key: string, index: number): string {
    if (section === 'Occupancy') {
      if (key === 'peak') return '#d20a24';
      if (key === 'average') return '#0d9488';
      if (key === 'opening') return '#2563eb';
      if (key === 'closing') return '#10243b';
    }
    if (section === 'MemberTrends') {
      if (key === 'Creation') return '#059669';
      if (key === 'Renewal') return '#2563eb';
    }
    if (section === 'FinanceTrends') {
      if (key === 'totalConfirmedRevenue') return '#10243b';
      if (key === 'BaseRevenue') return '#2563eb';
      if (key === 'SanctionRevenue') return '#d20a24';
      if (key === 'MembershipRevenue') return '#0d9488';
      if (key === 'settlements') return '#d97706';
    }
    return this.colors[index % this.colors.length];
  }
}
