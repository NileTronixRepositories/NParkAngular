import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  ChartConfiguration,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  Plugin,
  PointElement,
  Tooltip,
} from 'chart.js';
import { DrillDown } from '../../Domain/DashboardV2/contracts';
import { DashboardService } from '../../Services/DashboardV2/dashboard.service';
import { Labels } from './labels';
import type { Action } from './presentation';

Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
);

export type ChartKind = 'doughnut' | 'gauge' | 'bar' | 'horizontalBar' | 'line';
export type ChartValueFormat = 'number' | 'money' | 'percent' | 'ms';
export type ChartTarget = Action | DrillDown | null | undefined;

export interface ChartDatasetSpec {
  key: string;
  label: string;
  values: (number | null)[];
  color: string | string[];
  fill?: boolean;
  targets?: ChartTarget[];
}

export interface ChartCardSpec {
  id: string;
  title: string;
  subtitle?: string;
  kind: ChartKind;
  labels: string[];
  datasets: ChartDatasetSpec[];
  format?: ChartValueFormat;
  centerValue?: string;
  centerLabel?: string;
  centerTone?: 'ok' | 'warning' | 'danger' | 'neutral';
  height?: number;
  stacked?: boolean;
  allowTypeToggle?: boolean;
}

const FONT_FAMILY = "'Cairo', 'Helvetica Neue', Arial, sans-serif";

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

@Component({
  selector: 'np-chart-box',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="dv2-cb">
      @if (
        title() ||
        subtitle() ||
        (allowTypeToggle() && (kind() === 'bar' || kind() === 'line')) ||
        (effectiveKind() !== 'doughnut' && effectiveKind() !== 'gauge' && datasets().length > 1)
      ) {
        <div class="dv2-cb-head">
          <div class="dv2-cb-titles">
            @if (title()) {
              <h4 class="dv2-cb-title">{{ title() }}</h4>
            }
            @if (subtitle()) {
              <span class="dv2-cb-sub">{{ subtitle() }}</span>
            }
            @if (
              !title() &&
              effectiveKind() !== 'doughnut' &&
              effectiveKind() !== 'gauge' &&
              datasets().length > 1
            ) {
              <div class="dv2-cb-legend">
                @for (ds of datasets(); track ds.key) {
                  <button
                    type="button"
                    class="dv2-cb-pill"
                    [class.is-hidden]="hiddenKeys().has(ds.key)"
                    [attr.aria-pressed]="!hiddenKeys().has(ds.key)"
                    (click)="toggleSeries(ds.key)"
                  >
                    <span
                      class="dv2-cb-dot"
                      [style.background]="colorOf(ds.color, 0)"
                      aria-hidden="true"
                    ></span>
                    <span>{{ ds.label }}</span>
                  </button>
                }
              </div>
            }
          </div>
          <div class="dv2-cb-controls">
            @if (allowTypeToggle() && (kind() === 'bar' || kind() === 'line')) {
              <div class="dv2-cb-seg" role="group" [attr.aria-label]="title() || l.t('chartBar')">
                <button
                  type="button"
                  class="dv2-cb-seg-btn"
                  [class.is-active]="effectiveKind() === 'bar'"
                  [attr.aria-pressed]="effectiveKind() === 'bar'"
                  (click)="typeOverride.set('bar')"
                  [title]="l.t('chartBar')"
                >
                  <i class="bi bi-bar-chart-fill" aria-hidden="true"></i>
                </button>
                <button
                  type="button"
                  class="dv2-cb-seg-btn"
                  [class.is-active]="effectiveKind() === 'line'"
                  [attr.aria-pressed]="effectiveKind() === 'line'"
                  (click)="typeOverride.set('line')"
                  [title]="l.t('chartLine')"
                >
                  <i class="bi bi-graph-up" aria-hidden="true"></i>
                </button>
              </div>
            }
            <ng-content select="[chartActions]" />
          </div>
        </div>
      }

      @if (
        title() &&
        effectiveKind() !== 'doughnut' &&
        effectiveKind() !== 'gauge' &&
        datasets().length > 1
      ) {
        <div class="dv2-cb-legend">
          @for (ds of datasets(); track ds.key) {
            <button
              type="button"
              class="dv2-cb-pill"
              [class.is-hidden]="hiddenKeys().has(ds.key)"
              [attr.aria-pressed]="!hiddenKeys().has(ds.key)"
              (click)="toggleSeries(ds.key)"
            >
              <span
                class="dv2-cb-dot"
                [style.background]="colorOf(ds.color, 0)"
                aria-hidden="true"
              ></span>
              <span>{{ ds.label }}</span>
            </button>
          }
        </div>
      }

      @if (!hasData()) {
        <div class="dv2-cb-empty">
          <i class="bi bi-bar-chart" aria-hidden="true"></i>
          <span>{{ emptyText() || l.t('allZeroSeries') }}</span>
        </div>
      } @else if (effectiveKind() === 'gauge') {
        <div class="dv2-cb-gauge-layout">
          <div
            class="dv2-cb-gauge-stage"
            [style.width.px]="gaugeWidth()"
            [style.height.px]="gaugeHeight()"
            (mouseleave)="hoveredDonutIndex.set(null)"
          >
            @if (centerValue()) {
              <div class="dv2-cb-gauge-center" aria-hidden="true">
                <strong class="dv2-cb-gauge-val" [attr.data-tone]="centerTone()"
                  ><bdi>{{ centerValue() }}</bdi></strong
                >
                @if (centerLabel()) {
                  <span class="dv2-cb-gauge-lbl"
                    ><bdi>{{ centerLabel() }}</bdi></span
                  >
                }
              </div>
            }
            <canvas #canvasEl [attr.aria-label]="title()"></canvas>
          </div>
          <div class="dv2-cb-gauge-legend">
            @for (row of doughnutRows(); track row.index) {
              @if (row.clickable) {
                <button
                  type="button"
                  class="dv2-cb-gauge-item is-clickable"
                  [class.is-hovered]="hoveredDonutIndex() === row.index"
                  (click)="openTarget(row.target)"
                >
                  <span class="dv2-cb-dot" [style.background]="row.color" aria-hidden="true"></span>
                  <span class="dv2-cb-gauge-name">{{ row.label }}</span>
                  <strong class="dv2-cb-gauge-num"
                    ><bdi>{{ row.formatted }}</bdi></strong
                  >
                </button>
              } @else {
                <span
                  class="dv2-cb-gauge-item"
                  [class.is-hovered]="hoveredDonutIndex() === row.index"
                >
                  <span class="dv2-cb-dot" [style.background]="row.color" aria-hidden="true"></span>
                  <span class="dv2-cb-gauge-name">{{ row.label }}</span>
                  <strong class="dv2-cb-gauge-num"
                    ><bdi>{{ row.formatted }}</bdi></strong
                  >
                </span>
              }
            }
          </div>
        </div>
      } @else if (effectiveKind() === 'doughnut') {
        <div class="dv2-cb-donut-layout">
          <div
            class="dv2-cb-donut-stage"
            [style.width.px]="donutSize()"
            [style.height.px]="donutSize()"
            (mouseleave)="hoveredDonutIndex.set(null)"
          >
            @if (centerValue()) {
              <div
                class="dv2-cb-donut-center"
                [class.is-hidden]="hoveredDonutIndex() !== null"
                aria-hidden="true"
              >
                <strong class="dv2-cb-donut-val"
                  ><bdi>{{ centerValue() }}</bdi></strong
                >
                @if (centerLabel()) {
                  <span class="dv2-cb-donut-lbl"
                    ><bdi>{{ centerLabel() }}</bdi></span
                  >
                }
              </div>
            }
            <canvas #canvasEl [attr.aria-label]="title()"></canvas>
          </div>
          <ul class="dv2-cb-donut-list">
            @for (row of doughnutRows(); track row.index) {
              <li>
                @if (row.clickable) {
                  <button
                    type="button"
                    class="dv2-cb-donut-row is-clickable"
                    [class.is-hovered]="hoveredDonutIndex() === row.index"
                    (click)="openTarget(row.target)"
                  >
                    <span class="dv2-cb-donut-row-main">
                      <span
                        class="dv2-cb-dot"
                        [style.background]="row.color"
                        aria-hidden="true"
                      ></span>
                      <span class="dv2-cb-donut-name">{{ row.label }}</span>
                    </span>
                    <span class="dv2-cb-donut-row-end">
                      <strong
                        ><bdi>{{ row.formatted }}</bdi></strong
                      >
                      <span class="dv2-cb-donut-pct"
                        >(<bdi>{{ row.pct }}%</bdi>)</span
                      >
                    </span>
                  </button>
                } @else {
                  <div
                    class="dv2-cb-donut-row"
                    [class.is-hovered]="hoveredDonutIndex() === row.index"
                  >
                    <span class="dv2-cb-donut-row-main">
                      <span
                        class="dv2-cb-dot"
                        [style.background]="row.color"
                        aria-hidden="true"
                      ></span>
                      <span class="dv2-cb-donut-name">{{ row.label }}</span>
                    </span>
                    <span class="dv2-cb-donut-row-end">
                      <strong
                        ><bdi>{{ row.formatted }}</bdi></strong
                      >
                      <span class="dv2-cb-donut-pct"
                        >(<bdi>{{ row.pct }}%</bdi>)</span
                      >
                    </span>
                  </div>
                }
              </li>
            }
          </ul>
        </div>
      } @else {
        <div class="dv2-cb-stage" [style.height.px]="computedHeight()">
          <canvas #canvasEl [attr.aria-label]="title()"></canvas>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .dv2-cb {
      display: flex;
      flex-direction: column;
      gap: 0.42rem;
      min-width: 0;
    }
    .dv2-cb-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.3rem 0.5rem;
    }
    .dv2-cb-titles {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 0.25rem 0.45rem;
      min-width: 0;
    }
    .dv2-cb-title {
      margin: 0;
      font-size: 0.78rem;
      font-weight: 800;
      color: #10243b;
      line-height: 1.3;
    }
    .dv2-cb-sub {
      font-size: 0.69rem;
      font-weight: 600;
      color: #64748b;
    }
    .dv2-cb-controls {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
    }
    .dv2-cb-seg {
      display: inline-flex;
      gap: 2px;
      padding: 2px;
      border-radius: 6px;
      background: #f1f5f9;
      border: 1px solid #e6ecf3;
    }
    .dv2-cb-seg-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 22px;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: #64748b;
      font-size: 0.72rem;
      cursor: pointer;
    }
    .dv2-cb-seg-btn.is-active {
      background: #ffffff;
      color: #10243b;
      box-shadow: 0 1px 2px rgba(16, 36, 59, 0.1);
    }
    .dv2-cb-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 0.28rem;
    }
    .dv2-cb-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.32rem;
      padding: 0.12rem 0.5rem;
      border: 0;
      border-radius: 999px;
      background: #f1f5f9;
      color: #334155;
      font-size: 0.7rem;
      font-weight: 700;
      cursor: pointer;
      transition: opacity 140ms ease;
    }
    .dv2-cb-pill.is-hidden {
      opacity: 0.42;
      text-decoration: line-through;
    }
    .dv2-cb-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .dv2-cb-stage {
      position: relative;
      width: 100%;
      min-width: 0;
    }
    .dv2-cb-empty {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.4rem;
      min-height: 118px;
      border-radius: 7px;
      background: #fafbfd;
      color: #64748b;
      font-size: 0.74rem;
      font-weight: 700;
    }
    .dv2-cb-empty i {
      color: #94a3b8;
      font-size: 0.95rem;
    }
    .dv2-cb-donut-layout {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      min-width: 0;
    }
    .dv2-cb-donut-stage {
      position: relative;
      flex-shrink: 0;
    }
    .dv2-cb-donut-stage canvas {
      position: relative;
      z-index: 2;
    }
    .dv2-cb-donut-center {
      position: absolute;
      inset: 0;
      z-index: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 0.5rem;
      pointer-events: none;
      transition: opacity 130ms ease;
    }
    .dv2-cb-donut-center.is-hidden {
      opacity: 0;
    }
    .dv2-cb-donut-val {
      font-size: 0.96rem;
      font-weight: 900;
      color: #10243b;
      line-height: 1.15;
    }
    .dv2-cb-donut-lbl {
      font-size: 0.65rem;
      font-weight: 700;
      color: #64748b;
      line-height: 1.2;
      margin-top: 0.1rem;
      max-width: 92px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dv2-cb-donut-list {
      list-style: none;
      margin: 0;
      padding: 0;
      flex: 1 1 0;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 0.22rem;
    }
    .dv2-cb-donut-row {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.4rem;
      padding: 0.22rem 0.4rem;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: #142238;
      font-size: 0.73rem;
      text-align: start;
    }
    .dv2-cb-donut-row.is-clickable {
      cursor: pointer;
    }
    .dv2-cb-donut-row.is-clickable:hover,
    .dv2-cb-donut-row.is-hovered {
      background: #f1f5f9;
    }
    .dv2-cb-donut-row-main {
      display: inline-flex;
      align-items: center;
      gap: 0.38rem;
      min-width: 0;
    }
    .dv2-cb-donut-name {
      color: #334155;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dv2-cb-donut-row-end {
      display: inline-flex;
      align-items: baseline;
      gap: 0.25rem;
      flex-shrink: 0;
      font-variant-numeric: tabular-nums;
    }
    .dv2-cb-donut-row-end strong {
      color: #10243b;
      font-weight: 800;
    }
    .dv2-cb-donut-pct {
      font-size: 0.67rem;
      font-weight: 600;
      color: #64748b;
    }
    .dv2-cb-gauge-layout {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.45rem;
      min-width: 0;
    }
    .dv2-cb-gauge-stage {
      position: relative;
      flex-shrink: 0;
    }
    .dv2-cb-gauge-stage canvas {
      position: relative;
      z-index: 2;
    }
    .dv2-cb-gauge-center {
      position: absolute;
      inset-inline: 0;
      bottom: 4px;
      z-index: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-end;
      text-align: center;
      pointer-events: none;
    }
    .dv2-cb-gauge-val {
      font-size: 1.4rem;
      font-weight: 900;
      color: #10243b;
      line-height: 1.05;
      font-variant-numeric: tabular-nums;
    }
    .dv2-cb-gauge-val[data-tone='ok'] {
      color: #059669;
    }
    .dv2-cb-gauge-val[data-tone='warning'] {
      color: #d97706;
    }
    .dv2-cb-gauge-val[data-tone='danger'] {
      color: #d20a24;
    }
    .dv2-cb-gauge-lbl {
      font-size: 0.71rem;
      font-weight: 700;
      color: #64748b;
      margin-top: 0.14rem;
      font-variant-numeric: tabular-nums;
    }
    .dv2-cb-gauge-legend {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 0.3rem 0.65rem;
      width: 100%;
    }
    .dv2-cb-gauge-item {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      padding: 0.14rem 0.42rem;
      border: 0;
      border-radius: 6px;
      background: transparent;
      color: #334155;
      font-size: 0.72rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .dv2-cb-gauge-item.is-clickable {
      cursor: pointer;
    }
    .dv2-cb-gauge-item.is-clickable:hover,
    .dv2-cb-gauge-item.is-hovered {
      background: #f1f5f9;
      color: #10243b;
    }
    .dv2-cb-gauge-name {
      color: #475569;
    }
    .dv2-cb-gauge-num {
      color: #10243b;
      font-weight: 800;
    }
    @media (max-width: 575.98px) {
      .dv2-cb-donut-layout {
        flex-direction: column;
        align-items: stretch;
      }
      .dv2-cb-donut-stage {
        margin-inline: auto;
      }
    }
  `,
})
export class ChartBox {
  readonly title = input<string>('');
  readonly subtitle = input<string | undefined>(undefined);
  readonly kind = input.required<ChartKind>();
  readonly labels = input.required<string[]>();
  readonly datasets = input.required<ChartDatasetSpec[]>();
  readonly parent = input.required<{ parent: string; parentLabel: string }>();
  readonly format = input<ChartValueFormat>('number');
  readonly centerValue = input<string | undefined>(undefined);
  readonly centerLabel = input<string | undefined>(undefined);
  readonly centerTone = input<'ok' | 'warning' | 'danger' | 'neutral'>('neutral');
  readonly height = input<number>(182);
  readonly stacked = input<boolean>(false);
  readonly allowTypeToggle = input<boolean>(false);
  readonly chronological = input<boolean>(false);
  readonly emptyText = input<string | undefined>(undefined);

  readonly l = inject(Labels);
  private readonly api = inject(DashboardService);
  private readonly router = inject(Router);
  private readonly canvasEl = viewChild<ElementRef<HTMLCanvasElement>>('canvasEl');

  readonly hiddenKeys = signal<ReadonlySet<string>>(new Set());
  readonly typeOverride = signal<'bar' | 'line' | null>(null);
  readonly hoveredDonutIndex = signal<number | null>(null);

  readonly effectiveKind = computed<ChartKind>(() => {
    const base = this.kind();
    const override = this.typeOverride();
    if (this.allowTypeToggle() && (base === 'bar' || base === 'line') && override) {
      return override;
    }
    return base;
  });

  readonly hasData = computed(() => {
    const lbls = this.labels();
    const dss = this.datasets();
    if (!lbls.length || !dss.length) return false;
    return dss.some((ds) => ds.values.some((v) => typeof v === 'number' && v > 0));
  });

  readonly donutSize = computed(() => Math.min(168, Math.max(132, this.height() - 18)));
  readonly gaugeWidth = computed(() =>
    Math.min(220, Math.max(176, Math.round(this.height() * 1.28))),
  );
  readonly gaugeHeight = computed(() => Math.round(this.gaugeWidth() * 0.56));

  readonly computedHeight = computed(() => {
    const base = this.height();
    if (this.effectiveKind() === 'horizontalBar') {
      return Math.min(270, Math.max(base, this.labels().length * 32 + 28));
    }
    return base;
  });

  readonly doughnutRows = computed(() => {
    if (this.effectiveKind() !== 'doughnut' && this.effectiveKind() !== 'gauge') return [];
    const ds = this.datasets()[0];
    if (!ds) return [];
    const lbls = this.labels();
    const total = ds.values.reduce<number>(
      (sum, v) => sum + (typeof v === 'number' && v > 0 ? v : 0),
      0,
    );
    return lbls.map((label, index) => {
      const value = ds.values[index] ?? 0;
      const target = ds.targets?.[index];
      return {
        index,
        label,
        value,
        formatted: this.formatValue(value),
        pct: total > 0 ? Math.round((value / total) * 100) : 0,
        color: this.colorOf(ds.color, index),
        target,
        clickable: !!this.resolveTarget(target),
      };
    });
  });

  constructor() {
    effect((onCleanup) => {
      const canvas = this.canvasEl()?.nativeElement;
      const kind = this.effectiveKind();
      const lbls = this.labels();
      const allDatasets = this.datasets();
      const hidden = this.hiddenKeys();
      const rtl = this.l.rtl();
      const fmt = this.format();
      const stacked = this.stacked();
      const chrono = this.chronological();
      const hasAny = this.hasData();

      if (!canvas || !hasAny) return;
      if (typeof canvas.getContext !== 'function') return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const visibleDatasets =
        kind === 'doughnut' || kind === 'gauge'
          ? allDatasets.slice(0, 1)
          : allDatasets.filter((ds) => !hidden.has(ds.key));

      if (!visibleDatasets.length) return;

      const config = this.buildConfig(
        kind,
        lbls,
        visibleDatasets,
        rtl,
        fmt,
        stacked,
        chrono,
        canvas,
      );
      const chart = new Chart(ctx, config);
      onCleanup(() => {
        this.hoveredDonutIndex.set(null);
        chart.destroy();
      });
    });
  }

  colorOf(color: string | string[], index: number): string {
    return Array.isArray(color) ? (color[index % color.length] ?? '#10243b') : color;
  }

  toggleSeries(key: string) {
    this.hiddenKeys.update((cur) => {
      const next = new Set(cur);
      const total = this.datasets().length;
      if (next.has(key)) next.delete(key);
      else if (next.size < total - 1) next.add(key);
      return next;
    });
  }

  openTarget(target: ChartTarget) {
    const tree = this.resolveTarget(target);
    if (tree) void this.router.navigateByUrl(tree, { state: this.parent() });
  }

  private resolveTarget(target: ChartTarget) {
    if (!target) return null;
    return 'target' in target
      ? this.api.destination(target.target, target.expected, target.expectedAmount)
      : this.api.destination(target);
  }

  private formatValue(value: number | null | undefined): string {
    if (value == null || !Number.isFinite(value)) return '—';
    switch (this.format()) {
      case 'money':
        return this.l.format('totalAmount', value);
      case 'percent':
        return `${this.l.number(value)}%`;
      case 'ms':
        return `${this.l.number(value)} ms`;
      default:
        return this.l.number(value);
    }
  }

  private formatAxisTick(value: number): string {
    const fmt = this.format();
    if (fmt === 'percent') return `${this.l.number(value)}%`;
    if (fmt === 'ms') return `${this.l.number(value)}`;
    if (Math.abs(value) >= 1_000_000) return `${this.l.number(+(value / 1_000_000).toFixed(1))}M`;
    if (Math.abs(value) >= 10_000) return `${this.l.number(+(value / 1_000).toFixed(1))}K`;
    return this.l.number(value);
  }

  private buildConfig(
    kind: ChartKind,
    labels: string[],
    datasets: ChartDatasetSpec[],
    rtl: boolean,
    fmt: ChartValueFormat,
    stacked: boolean,
    chronological: boolean,
    canvas: HTMLCanvasElement,
  ): ChartConfiguration {
    const isHorizontal = kind === 'horizontalBar';
    const isGauge = kind === 'gauge';
    const chartType = isHorizontal ? 'bar' : isGauge ? 'doughnut' : kind;

    const chartDatasets = datasets.map((ds) => {
      if (chartType === 'doughnut') {
        const bg = Array.isArray(ds.color) ? ds.color : labels.map(() => ds.color as string);
        return {
          label: ds.label,
          data: ds.values.map((v) => v ?? 0),
          backgroundColor: bg,
          borderColor: '#ffffff',
          borderWidth: 2,
          borderRadius: isGauge ? 4 : 0,
          hoverOffset: isGauge ? 3 : 4,
        };
      }
      if (chartType === 'line') {
        const primary = this.colorOf(ds.color, 0);
        return {
          label: ds.label,
          data: ds.values,
          borderColor: primary,
          backgroundColor: ds.fill !== false ? hexToRgba(primary, 0.12) : 'transparent',
          fill: ds.fill !== false,
          tension: 0.32,
          borderWidth: 2.2,
          pointRadius: labels.length > 24 ? 1.5 : 3,
          pointHoverRadius: 5,
          pointBackgroundColor: '#ffffff',
          pointBorderColor: primary,
          pointBorderWidth: 2,
          spanGaps: true,
        };
      }
      return {
        label: ds.label,
        data: ds.values.map((v) => v ?? 0),
        backgroundColor: ds.color,
        borderRadius: 5,
        borderSkipped: false as const,
        maxBarThickness: isHorizontal ? 22 : datasets.length > 2 ? 18 : 28,
        barPercentage: 0.78,
        categoryPercentage: 0.72,
      };
    });

    const targetAt = (datasetIndex: number, index: number) =>
      datasets[datasetIndex]?.targets?.[index];
    const donutTotal =
      chartType === 'doughnut'
        ? (datasets[0]?.values ?? []).reduce<number>(
            (sum, v) => sum + (typeof v === 'number' && v > 0 ? v : 0),
            0,
          )
        : 0;

    const showHorizontalLabels = isHorizontal && !stacked && datasets.length === 1;
    const showVerticalLabels =
      !isHorizontal &&
      chartType === 'bar' &&
      !stacked &&
      datasets.length === 1 &&
      labels.length <= 10;

    const valueLabelsPlugin: Plugin | null =
      showHorizontalLabels || showVerticalLabels
        ? {
            id: 'dv2BarValueLabels',
            afterDatasetsDraw: (chart) => {
              const meta = chart.getDatasetMeta(0);
              if (!meta || meta.hidden) return;
              const ds = datasets[0];
              if (!ds) return;
              const c = chart.ctx;
              c.save();
              c.font = `800 11.5px ${FONT_FAMILY}`;
              c.textBaseline = 'middle';

              meta.data.forEach((el, index) => {
                const raw = ds.values[index];
                if (raw == null || !Number.isFinite(raw)) return;
                if (showVerticalLabels && raw <= 0) return;

                const text = this.formatValue(raw);
                const props = el.getProps(['x', 'y', 'base'], true) as {
                  x: number;
                  y: number;
                  base: number;
                };

                if (showHorizontalLabels) {
                  const gap = 7;
                  const textWidth = c.measureText(text).width;
                  if (rtl) {
                    const outX = props.x - gap;
                    if (outX - textWidth >= 4) {
                      c.fillStyle = '#10243b';
                      c.textAlign = 'right';
                      c.fillText(text, outX, props.y);
                    } else {
                      c.fillStyle = '#ffffff';
                      c.textAlign = 'left';
                      c.fillText(text, props.x + 8, props.y);
                    }
                  } else {
                    const outX = props.x + gap;
                    if (outX + textWidth <= chart.width - 4) {
                      c.fillStyle = '#10243b';
                      c.textAlign = 'left';
                      c.fillText(text, outX, props.y);
                    } else {
                      c.fillStyle = '#ffffff';
                      c.textAlign = 'right';
                      c.fillText(text, props.x - 8, props.y);
                    }
                  }
                } else {
                  c.fillStyle = '#10243b';
                  c.textAlign = 'center';
                  c.textBaseline = 'bottom';
                  c.fillText(text, props.x, Math.max(12, props.y - 5));
                }
              });

              c.restore();
            },
          }
        : null;

    return {
      type: chartType,
      data: { labels, datasets: chartDatasets },
      plugins: valueLabelsPlugin ? [valueLabelsPlugin] : [],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: isHorizontal ? 'y' : 'x',
        animation: { duration: 280 },
        layout: showHorizontalLabels
          ? { padding: rtl ? { left: 32, right: 2 } : { right: 32, left: 2 } }
          : showVerticalLabels
            ? { padding: { top: 16 } }
            : undefined,
        interaction: {
          mode: chartType === 'doughnut' ? 'nearest' : 'index',
          intersect: chartType === 'doughnut' || isHorizontal,
        },
        onClick: (_event, elements) => {
          if (!elements.length) return;
          const first = elements[0];
          this.openTarget(targetAt(first.datasetIndex, first.index));
        },
        onHover: (_event, elements) => {
          if (chartType === 'doughnut') {
            this.hoveredDonutIndex.set(elements.length ? elements[0].index : null);
          }
          if (!elements.length) {
            canvas.style.cursor = 'default';
            return;
          }
          const first = elements[0];
          canvas.style.cursor = this.resolveTarget(targetAt(first.datasetIndex, first.index))
            ? 'pointer'
            : 'default';
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            enabled: true,
            rtl,
            textDirection: rtl ? 'rtl' : 'ltr',
            backgroundColor: '#10243b',
            titleColor: '#f8fafc',
            bodyColor: '#e2e8f0',
            borderColor: 'rgba(255,255,255,0.1)',
            borderWidth: 1,
            padding: chartType === 'doughnut' ? 7 : 9,
            cornerRadius: 8,
            displayColors: true,
            boxPadding: 4,
            titleFont: {
              family: FONT_FAMILY,
              size: chartType === 'doughnut' ? 11 : 12,
              weight: 'bold',
            },
            bodyFont: {
              family: FONT_FAMILY,
              size: chartType === 'doughnut' ? 11 : 11.5,
              weight: 600,
            },
            callbacks: {
              label: (ctx) => {
                const parsed = ctx.parsed as
                  | number
                  | { x?: number | null; y?: number | null }
                  | null;
                const raw =
                  typeof parsed === 'number'
                    ? parsed
                    : isHorizontal
                      ? (parsed?.x ?? null)
                      : (parsed?.y ?? null);
                const val = this.formatValue(raw);
                if (chartType === 'doughnut') {
                  const pct =
                    donutTotal > 0 && typeof raw === 'number'
                      ? Math.round((raw / donutTotal) * 100)
                      : 0;
                  return ` ${val} (${pct}%)`;
                }
                const name = ctx.dataset.label;
                return name ? ` ${name}: ${val}` : ` ${val}`;
              },
            },
          },
        },
        ...(chartType === 'doughnut'
          ? isGauge
            ? { cutout: '76%', rotation: -90, circumference: 180 }
            : { cutout: '68%' }
          : {
              scales: isHorizontal
                ? {
                    x: {
                      beginAtZero: true,
                      reverse: rtl,
                      stacked,
                      grace: fmt === 'percent' ? '10%' : '14%',
                      border: { display: false },
                      grid: { color: '#eef2f7' },
                      ticks: {
                        color: '#64748b',
                        font: { family: FONT_FAMILY, size: 10.5, weight: 600 },
                        maxTicksLimit: 5,
                        precision: fmt === 'number' || fmt === 'ms' ? 0 : undefined,
                        callback: (v) => this.formatAxisTick(Number(v)),
                      },
                    },
                    y: {
                      position: rtl ? 'right' : 'left',
                      stacked,
                      border: { display: false },
                      grid: { display: false },
                      ticks: {
                        color: '#334155',
                        font: { family: FONT_FAMILY, size: 11, weight: 700 },
                        autoSkip: false,
                      },
                    },
                  }
                : {
                    x: {
                      reverse: rtl && !chronological,
                      stacked,
                      border: { display: false },
                      grid: { display: false },
                      ticks: {
                        color: '#64748b',
                        font: { family: FONT_FAMILY, size: 10.5, weight: 600 },
                        maxRotation: 0,
                        autoSkipPadding: 12,
                      },
                    },
                    y: {
                      position: rtl ? 'right' : 'left',
                      beginAtZero: true,
                      stacked,
                      grace: fmt === 'percent' ? undefined : '12%',
                      suggestedMax: fmt === 'percent' ? 100 : undefined,
                      border: { display: false },
                      grid: { color: '#eef2f7' },
                      ticks: {
                        color: '#64748b',
                        font: { family: FONT_FAMILY, size: 10.5, weight: 600 },
                        maxTicksLimit: 5,
                        precision: fmt === 'number' || fmt === 'ms' ? 0 : undefined,
                        callback: (v) => this.formatAxisTick(Number(v)),
                      },
                    },
                  },
            }),
      },
    };
  }
}
