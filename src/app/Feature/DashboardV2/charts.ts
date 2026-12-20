import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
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
      @for (kind of ['entries', 'exits']; track kind) {
        <h3>{{ l.t(kind) }}</h3>
        <div class="table-responsive">
          <table>
            <thead>
              <tr>
                <th>{{ l.t('weekday') }}</th>
                @for (hour of hours; track hour) {
                  <th>{{ hour }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (day of days; track day) {
                <tr>
                  <th>{{ l.t(day) }}</th>
                  @for (hour of hours; track hour) {
                    <td>
                      @if (cells().get(day + hour); as cell) {
                        @let amount = kind === 'entries' ? cell.entries : cell.exits;
                        @let target = kind === 'entries' ? cell.entryDrillDown : cell.exitDrillDown;
                        <a
                          [state]="parent()"
                          [routerLink]="target | destination"
                          [attr.aria-label]="l.t(day) + ' ' + hour + ' ' + l.t(kind) + ' ' + amount"
                          [style.background-color]="
                            'rgba(13,148,136,' + (0.06 + (0.62 * amount) / heatMax()) + ')'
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
      }
    } @else {
      <div class="dv2-legend">
        @for (bar of points()[0]?.bars; track bar.label) {
          <span class="dv2-legend-item"
            ><i [style.background]="colors[$index]"></i>{{ l.t(bar.label) }}</span
          >
        }
      </div>
      <div class="plot">
        @for (p of points(); track p.label) {
          <div class="bucket">
            <div class="bars">
              @for (bar of p.bars; track bar.label) {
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
            </div>
            <small>{{ l.format('fromUtc', p.label) }}</small>
          </div>
        } @empty {
          {{ l.t('empty') }}
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      font-size: 0.79rem;
      margin-block: 0.85rem;
      color: #142238;
    }
    h3 {
      font-size: 0.88rem;
      font-weight: 800;
      color: #10243b;
      padding-inline-start: 0.55rem;
      border-inline-start: 3px solid #10243b;
      margin-block: 1rem 0.6rem;
    }
    .dv2-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
      margin-bottom: 0.75rem;
    }
    .dv2-legend-item {
      display: inline-flex;
      align-items: center;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
      background: #f8fafc;
      border: 1px solid #e3e9f1;
      font-size: 0.74rem;
      font-weight: 700;
      color: #334155;
    }
    table {
      width: 100%;
      text-align: center;
      border-spacing: 3px;
      border-collapse: separate;
    }
    th {
      color: #475569;
      font-weight: 800;
      font-size: 0.73rem;
      padding: 0.25rem;
    }
    td a {
      display: block;
      min-width: 1.75rem;
      padding-block: 0.35rem;
      border-radius: 6px;
      font-weight: 700;
      color: #10243b;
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
      gap: 1rem;
      overflow: auto;
      background:
        repeating-linear-gradient(0deg, transparent 0 47px, #eef2f7 47px 48px), #fafbfd;
      border: 1px solid #e3e9f1;
      border-radius: 10px;
      padding: 1.15rem 1rem 0.85rem;
    }
    .bucket {
      flex: 1;
      text-align: center;
      min-width: max-content;
    }
    .bucket small {
      color: #64748b;
      font-weight: 700;
    }
    .bars {
      display: flex;
      align-items: end;
      justify-content: center;
      height: 12rem;
      gap: 0.42rem;
      margin-block: 1.15rem 0.55rem;
    }
    .bars a {
      position: relative;
      width: clamp(2.85rem, 3.8vw, 4.75rem);
      min-height: 5px;
      border-radius: 6px 6px 0 0;
      transition: opacity 140ms ease;
    }
    .bars a[href]:hover {
      opacity: 0.88;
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
      font-size: 0.72rem;
      color: #10243b;
    }
    i {
      display: inline-block;
      width: 0.68rem;
      height: 0.68rem;
      border-radius: 3px;
      margin-inline-end: 0.4rem;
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
  readonly cells = computed(
    () =>
      new Map((this.data() as HeatmapData).cells.map((c) => [String(c.weekday) + c.hourOfDay, c])),
  );
  readonly heatMax = computed(() =>
    Math.max(1, ...Array.from(this.cells().values(), (c) => c.total)),
  );
  readonly points = computed(() => buckets(this.section(), this.data()));
  readonly maximum = computed(() =>
    Math.max(1, ...this.points().flatMap((p) => p.bars.map((b) => b.value ?? 0))),
  );
}
