import {
  Component,
  ChangeDetectionStrategy,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, distinctUntilChanged, map, of, scan, startWith, switchMap } from 'rxjs';
import {
  Capacity,
  DashboardAlert,
  DashboardEvent,
  FinanceSummary,
  MembershipAnalyticsData,
  OverviewData,
  Section,
} from '../../Domain/DashboardV2/contracts';
import {
  DashboardService,
  queryFor,
  Query,
  reconciliationQuery,
} from '../../Services/DashboardV2/dashboard.service';
import { Refresh } from '../../Services/DashboardV2/refresh';
import { AuthService } from '../../Services/Auth/auth-service';
import { Action, Group, Metric, Value, groups, explorer, isMoney, Snapshot } from './presentation';
import { Ledger } from './ledger';
import { Charts } from './charts';
import { ChartBox, ChartCardSpec, ChartTarget } from './chart-box';
import { DestinationPipe } from './destination.pipe';
import { Labels } from './labels';

interface Result {
  snapshot?: Snapshot;
  error?: string;
  loading?: boolean;
}
export interface OverviewException {
  metric: Metric;
  severity: 'critical' | 'warning';
  icon: string;
  hint?: string;
}
export interface DurationBandView {
  min: Value;
  max: Value;
  count: number;
  pct: number;
  link: Action | null;
}
export interface OverviewModel {
  vehiclesInside?: Metric;
  totalCapacity?: Metric;
  availableAdmission?: Metric;
  availablePhysical?: Metric;
  physicalDiffersFromAdmission: boolean;
  reservedSlots?: Metric;
  occupiedAndReserved?: Metric;
  activeTickets?: Metric;
  split: Metric[];
  splitTotal: number;
  attention: OverviewException[];
  durationHighlights: Metric[];
  durationBands: DurationBandView[];
  durationTotalCount: number;
  calmOperations: Metric[];
  capacityTechnical: Metric[];
  diagnostics: Metric[];
  hasAdvanced: boolean;
}
export interface ComparisonRow {
  title: string;
  current?: Metric;
  previous?: Metric;
  change?: Metric;
  changePct?: Metric;
}
export interface TrafficModel {
  kpis: { metric: Metric; delta?: Metric }[];
  byCustomer: { group: Group; rows: Group[] } | null;
  comparisonRows: ComparisonRow[];
  comparisonBounds: Metric[];
  durationHighlights: Metric[];
  durationBands: DurationBandView[];
  durationTotalCount: number;
  hasDurationData: boolean;
  diagnostics: Metric[];
  hasAdvanced: boolean;
}
export interface FinanceModel {
  primaryRevenue: Metric[];
  transactionCount?: Metric;
  secondaryMoney: { metric: Metric; label?: string; sub?: Metric; tone?: 'warning' | 'neutral' }[];
  qualityFlags: Metric[];
  paymentCohort: { group: Group; rows: Group[] } | null;
  topPerformers: { title: string; name?: Metric; count?: Metric; amount?: Metric }[];
  detailMetrics: Metric[];
  detailGroups: { group: Group; rows: Group[] }[];
  hasAdvanced: boolean;
}
export interface FinanceTrendsModel {
  granularity?: Metric;
  comparisonRows: ComparisonRow[];
  comparisonChart: ChartCardSpec | null;
  qualityMetrics: Metric[];
  hasQualityIssues: boolean;
}
export interface MemberSummaryModel {
  active?: Metric;
  all?: Metric;
  inside?: Metric;
  revenue?: Metric;
  expired?: Metric;
  expiringSoon: { metric: Metric; urgent: boolean }[];
  lifecycleGroups: { group: Group; rows: Group[] }[];
  extraMetrics: Metric[];
}
export interface MemberPlanRow {
  pricingSchemeId?: Metric;
  name?: Metric;
  active?: Metric;
  confirmedRevenue?: Metric;
  creation?: Metric;
  renewal?: Metric;
  otherActions: { action: string; count: Metric }[];
  rawMetrics: Metric[];
}
export interface MemberTrendsModel {
  granularity?: Metric;
  summaryMetrics: Metric[];
  plans: MemberPlanRow[];
  hasOtherActions: boolean;
  hasTrendActivity: boolean;
}
export interface GateRevenueEntry {
  category?: Metric;
  amount?: Metric;
  count?: Metric;
  settlements: Group[];
  supervisors: Group[];
}
export interface GateRowView {
  gateId?: Metric;
  gateNumber?: Metric;
  gateType?: Metric;
  controllerId?: Metric;
  controllerStatus?: Metric;
  isOccupied?: Metric;
  reservations?: Metric;
  confirmedEntries?: Metric;
  completedExits?: Metric;
  lastSuccessfulAck?: Metric;
  actions: Action[];
  gateLink: Action | null;
  hardware?: { successes?: Metric; denominator?: Metric; successRate?: Metric };
  latency?: { samples?: Metric; averageMs?: Metric; maximumMs?: Metric };
  outcomes: Group[];
  revenues: GateRevenueEntry[];
  totalRevenue: number;
  technicalMetrics: Metric[];
  currentOperation?: Group;
}
export interface PeakHighlight {
  title: string;
  when: string;
  primaryMetric?: Metric;
  links: Action[];
}
export interface HeatmapViewModel {
  peaks: PeakHighlight[];
}
export interface OccupancyViewModel {
  granularity?: Metric;
  metrics: Metric[];
}
export interface GatesModel {
  mqttReady?: Metric;
  busiestGate?: { gateNumber?: Metric; movementCount?: Metric; actions: Action[] };
  configMetrics: Metric[];
  gates: GateRowView[];
  occupiedCount: number;
  freeCount: number;
  totalRevenue: number;
  avgLatencyMs: number | null;
}

const CRITICAL_KEYS: Record<string, string> = {
  paidUnissuedEntries: 'bi-receipt-cutoff',
  failedEntries: 'bi-x-octagon-fill',
  overCapacityCount: 'bi-exclamation-diamond-fill',
  entriesAwaitingHardware: 'bi-cpu',
  awaitingPersistence: 'bi-database-exclamation',
};
const WARNING_KEYS: Record<string, string> = {
  expiredExitValidity: 'bi-hourglass-bottom',
  overnightVehicles: 'bi-moon-stars-fill',
  longStayVehicles: 'bi-clock-history',
  unconfirmedTickets: 'bi-question-circle-fill',
  pendingEntries: 'bi-box-arrow-in-right',
  entriesAwaitingCompletion: 'bi-ticket-perforated',
  pendingExits: 'bi-box-arrow-right',
  exitsAwaitingArchive: 'bi-archive',
};

function buildOverview(items: { group: Group; rows: Group[] }[], l: Labels): OverviewModel {
  const byGroup = new Map<string, Metric[]>();
  let distributionRows: Group[] = [];
  for (const item of items) {
    if (item.group.title === 'distribution') {
      distributionRows = item.rows;
      continue;
    }
    byGroup.set(item.group.title, item.group.metrics);
  }
  const pick = (group: string, key: string) => byGroup.get(group)?.find((m) => m.key === key);

  const vehiclesInside = pick('capacity', 'vehiclesInside');
  const totalCapacity = pick('capacity', 'totalCapacity');
  const availableAdmission = pick('capacity', 'availableAdmissionSlots');
  const availablePhysical = pick('capacity', 'availablePhysicalSpaces');
  const reservedSlots = pick('capacity', 'reservedEntrySlots');
  const occupiedAndReserved = pick('capacity', 'occupiedAndReservedSlots');
  const activeTickets = pick('tickets', 'activeTickets');
  const longStayMinutes = pick('tickets', 'longStayMinutes');

  const physicalDiffersFromAdmission =
    availablePhysical != null &&
    availableAdmission != null &&
    availablePhysical.value !== availableAdmission.value;

  const visitors = pick('occupancy', 'visitors');
  const subscribers = pick('occupancy', 'subscribers');
  const unknown = pick('occupancy', 'unknown');
  const split = [visitors, subscribers, unknown].filter(
    (m): m is Metric =>
      !!m && (m.key !== 'unknown' || (typeof m.value === 'number' && m.value > 0)),
  );
  const splitTotal = split.reduce((sum, m) => sum + (typeof m.value === 'number' ? m.value : 0), 0);

  const attention: OverviewException[] = [];
  const calmOperations: Metric[] = [];
  const candidates = [
    ...(byGroup.get('operations') ?? []),
    ...(byGroup.get('tickets') ?? []).filter(
      (m) => m.key !== 'activeTickets' && m.key !== 'longStayMinutes',
    ),
    ...(pick('capacity', 'overCapacityCount') ? [pick('capacity', 'overCapacityCount')!] : []),
  ];

  for (const metric of candidates) {
    const count = typeof metric.value === 'number' ? metric.value : 0;
    const critIcon = CRITICAL_KEYS[metric.key];
    const warnIcon = WARNING_KEYS[metric.key];
    if (count > 0 && (critIcon || warnIcon)) {
      const hint =
        metric.key === 'longStayVehicles' && typeof longStayMinutes?.value === 'number'
          ? l.rtl()
            ? `أكثر من ${l.formatDuration(longStayMinutes.value)}`
            : `Over ${l.formatDuration(longStayMinutes.value)}`
          : undefined;
      attention.push({
        metric,
        severity: critIcon ? 'critical' : 'warning',
        icon: critIcon ?? warnIcon,
        hint,
      });
    } else if (metric.key !== 'overCapacityCount') {
      calmOperations.push(metric);
    }
  }
  attention.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    return Number(b.metric.value ?? 0) - Number(a.metric.value ?? 0);
  });

  const durationMetrics = byGroup.get('duration') ?? [];
  const durationHighlightKeys = ['averageMinutes', 'medianMinutes', 'p90Minutes', 'maximumMinutes'];
  const durationHighlights = durationHighlightKeys
    .map((k) => durationMetrics.find((m) => m.key === k))
    .filter((m): m is Metric => !!m);
  const diagnostics = durationMetrics.filter((m) => !durationHighlightKeys.includes(m.key));

  const rawBands = distributionRows.map((row) => {
    const min = row.metrics.find((m) => m.key === 'minimumDurationMinutes')?.value ?? null;
    const max = row.metrics.find((m) => m.key === 'maximumDurationMinutes')?.value ?? null;
    const countMetric = row.metrics.find((m) => m.key === 'count');
    const count = typeof countMetric?.value === 'number' ? countMetric.value : 0;
    return { min, max, count, link: countMetric?.links[0] ?? row.metrics[0]?.links[0] ?? null };
  });
  const durationTotalCount = rawBands.reduce((s, b) => s + b.count, 0);
  const durationBands: DurationBandView[] = rawBands.map((b) => ({
    ...b,
    pct: durationTotalCount > 0 ? Math.round((b.count / durationTotalCount) * 100) : 0,
  }));

  const capacityTechnical = [
    pick('capacity', 'availablePhysicalSpaces'),
    pick('capacity', 'isCapacityConfigured'),
    pick('capacity', 'isFull'),
    pick('capacity', 'isOverCapacity'),
    pick('capacity', 'overCapacityCount'),
    ...(unknown && !(typeof unknown.value === 'number' && unknown.value > 0) ? [unknown] : []),
    longStayMinutes,
  ].filter((m): m is Metric => !!m);

  const hasAdvanced =
    durationHighlights.length > 0 ||
    durationBands.length > 0 ||
    calmOperations.length > 0 ||
    capacityTechnical.length > 0 ||
    diagnostics.length > 0;

  return {
    vehiclesInside,
    totalCapacity,
    availableAdmission,
    availablePhysical,
    physicalDiffersFromAdmission,
    reservedSlots,
    occupiedAndReserved,
    activeTickets,
    split,
    splitTotal,
    attention,
    durationHighlights,
    durationBands,
    durationTotalCount,
    calmOperations,
    capacityTechnical,
    diagnostics,
    hasAdvanced,
  };
}

function parseDurationBands(distributionRows: Group[]): {
  durationBands: DurationBandView[];
  durationTotalCount: number;
} {
  const rawBands = distributionRows.map((row) => {
    const min = row.metrics.find((m) => m.key === 'minimumDurationMinutes')?.value ?? null;
    const max = row.metrics.find((m) => m.key === 'maximumDurationMinutes')?.value ?? null;
    const countMetric = row.metrics.find((m) => m.key === 'count');
    const count = typeof countMetric?.value === 'number' ? countMetric.value : 0;
    return { min, max, count, link: countMetric?.links[0] ?? row.metrics[0]?.links[0] ?? null };
  });
  const durationTotalCount = rawBands.reduce((s, b) => s + b.count, 0);
  return {
    durationTotalCount,
    durationBands: rawBands.map((b) => ({
      ...b,
      pct: durationTotalCount > 0 ? Math.round((b.count / durationTotalCount) * 100) : 0,
    })),
  };
}

function buildTraffic(items: { group: Group; rows: Group[] }[]): TrafficModel {
  const root = items.find((i) => i.group.title === 'Traffic')?.group.metrics ?? [];
  const pickRoot = (k: string) => root.find((m) => m.key === k);
  const byCustomer = items.find((i) => i.group.title === 'byCustomer') ?? null;

  const comparisonRows: ComparisonRow[] = [];
  const compDelta = new Map<string, Metric>();
  let comparisonBounds: Metric[] = [];
  for (const item of items) {
    if (item.group.title === 'comparison' && !item.group.context) {
      comparisonBounds = item.group.metrics;
    } else if (item.group.context === 'comparison') {
      const m = item.group.metrics;
      const changePct = m.find((x) => x.key === 'changePercentage');
      if (changePct) compDelta.set(item.group.title, changePct);
      comparisonRows.push({
        title: item.group.title,
        current: m.find((x) => x.key === 'current'),
        previous: m.find((x) => x.key === 'previous'),
        change: m.find((x) => x.key === 'change'),
        changePct,
      });
    }
  }

  const kpiKeys = ['confirmedEntries', 'completedExits', 'totalMovements', 'issuedTickets'];
  const kpis = kpiKeys
    .map((k) => pickRoot(k))
    .filter((m): m is Metric => !!m)
    .map((metric) => ({ metric, delta: compDelta.get(metric.key) }));

  const durationMetrics = items.find((i) => i.group.title === 'duration')?.group.metrics ?? [];
  const durationHighlightKeys = ['averageMinutes', 'medianMinutes', 'p90Minutes', 'maximumMinutes'];
  const durationHighlights = durationHighlightKeys
    .map((k) => durationMetrics.find((m) => m.key === k))
    .filter((m): m is Metric => !!m);
  const distributionRows = items.find((i) => i.group.title === 'distribution')?.rows ?? [];
  const { durationBands, durationTotalCount } = parseDurationBands(distributionRows);

  const diagnostics = [
    ...root.filter((m) => !kpiKeys.includes(m.key)),
    ...durationMetrics.filter((m) => !durationHighlightKeys.includes(m.key)),
  ];

  const hasDurationData =
    durationTotalCount > 0 || durationHighlights.some((m) => m.value != null);

  const hasAdvanced =
    (byCustomer?.rows.length ?? 0) > 0 ||
    comparisonRows.length > 0 ||
    durationHighlights.length > 0 ||
    durationBands.length > 0 ||
    diagnostics.length > 0;

  return {
    kpis,
    byCustomer,
    comparisonRows,
    comparisonBounds,
    durationHighlights,
    durationBands,
    durationTotalCount,
    hasDurationData,
    diagnostics,
    hasAdvanced,
  };
}

function buildFinance(items: { group: Group; rows: Group[] }[]): FinanceModel {
  const root = items.find((i) => i.group.title === 'Finance')?.group.metrics ?? [];
  const pickRoot = (k: string) => root.find((m) => m.key === k);
  const settlementRoot =
    items.find((i) => i.group.title === 'settlementActivity' && !i.group.context)?.group.metrics ??
    [];

  const primaryKeys = [
    'totalConfirmedRevenue',
    'baseRevenue',
    'sanctionRevenue',
    'membershipRevenue',
  ];
  const primaryRevenue = primaryKeys
    .map((k) => pickRoot(k))
    .filter((m): m is Metric => !!m);
  const transactionCount = pickRoot('transactionCount');

  const outstandingAmount = pickRoot('outstandingAmount');
  const outstandingCount = pickRoot('outstandingCount');
  const settlementAmount = settlementRoot.find((m) => m.key === 'amount');
  const settlementCount = settlementRoot.find((m) => m.key === 'settlementCount');
  const visitorRevenue = pickRoot('visitorRevenue');
  const officePayments = pickRoot('officePayments');

  const secondaryMoney: FinanceModel['secondaryMoney'] = [];
  if (outstandingAmount) {
    secondaryMoney.push({
      metric: outstandingAmount,
      sub: outstandingCount,
      tone:
        typeof outstandingAmount.value === 'number' && outstandingAmount.value > 0
          ? 'warning'
          : 'neutral',
    });
  }
  if (settlementAmount) {
    secondaryMoney.push({
      metric: settlementAmount,
      label: 'Settlements',
      sub: settlementCount,
      tone: 'neutral',
    });
  }
  if (visitorRevenue) secondaryMoney.push({ metric: visitorRevenue, tone: 'neutral' });
  if (officePayments) secondaryMoney.push({ metric: officePayments, tone: 'neutral' });

  const qualityKeys = [
    'ambiguousCount',
    'excludedUndatedAllDates',
    'excludedUndatedAmount',
    'unattributedRevenue',
  ];
  const qualityFlags = qualityKeys
    .map((k) => pickRoot(k))
    .filter((m): m is Metric => !!m && typeof m.value === 'number' && m.value > 0);

  const paymentCohort =
    items.find((i) => i.group.title === 'paymentCohort' && !i.group.context) ?? null;

  const topKeys = ['topCashier', 'topSupervisor', 'topSanctionSupervisor'];
  const topPerformers = topKeys
    .map((k) => items.find((i) => i.group.title === k))
    .filter((i): i is { group: Group; rows: Group[] } => !!i)
    .map((i) => ({
      title: i.group.title,
      name:
        i.group.metrics.find((m) => m.key === 'name') ??
        i.group.metrics.find((m) => m.key === 'employeeId'),
      count: i.group.metrics.find((m) => m.key === 'transactionCount'),
      amount: i.group.metrics.find((m) => m.key === 'amount'),
    }));

  const usedRoot = new Set([
    ...primaryKeys,
    'transactionCount',
    'outstandingAmount',
    'outstandingCount',
    'visitorRevenue',
    'officePayments',
    ...qualityFlags.map((m) => m.key),
  ]);
  const detailMetrics = [
    ...root.filter((m) => !usedRoot.has(m.key)),
    ...settlementRoot.filter((m) => m.key === 'lineCount'),
  ];

  const skipTitles = new Set(['Finance', 'settlementActivity', ...topKeys]);
  const detailGroups = items.filter((i) => {
    if (i.group.title === 'paymentCohort' && !i.group.context) return false;
    if (skipTitles.has(i.group.title) && !i.group.context) return false;
    return true;
  });

  return {
    primaryRevenue,
    transactionCount,
    secondaryMoney,
    qualityFlags,
    paymentCohort,
    topPerformers,
    detailMetrics,
    detailGroups,
    hasAdvanced:
      (paymentCohort?.rows.length ?? 0) > 0 || detailMetrics.length > 0 || detailGroups.length > 0,
  };
}

function buildFinanceTrends(items: { group: Group; rows: Group[] }[], l: Labels): FinanceTrendsModel {
  const root = items.find((i) => i.group.title === 'FinanceTrends')?.group.metrics ?? [];
  const granularity = root.find((m) => m.key === 'granularity');
  const comparisonRows: ComparisonRow[] = [];
  for (const item of items) {
    if (item.group.context === 'comparison') {
      const m = item.group.metrics;
      comparisonRows.push({
        title: item.group.title,
        current: m.find((x) => x.key === 'current'),
        previous: m.find((x) => x.key === 'previous'),
        change: m.find((x) => x.key === 'change'),
        changePct: m.find((x) => x.key === 'changePercentage'),
      });
    }
  }
  const qualityMetrics = items.find((i) => i.group.title === 'quality')?.group.metrics ?? [];
  const hasQualityIssues = qualityMetrics.some(
    (m) => typeof m.value === 'number' && m.value > 0,
  );
  const comparisonChart: ChartCardSpec | null =
    comparisonRows.length &&
    comparisonRows.some((r) => asNum(r.current?.value) > 0 || asNum(r.previous?.value) > 0)
      ? {
          id: 'finance-trends-comparison',
          title: '',
          kind: 'bar',
          format: 'money',
          labels: comparisonRows.map((r) => l.t(r.title)),
          datasets: [
            {
              key: 'current',
              label: l.t('current'),
              values: comparisonRows.map((r) => asNum(r.current?.value)),
              color: '#10243b',
              targets: comparisonRows.map((r) =>
                r.current?.links.length === 1 ? r.current.links[0] : null,
              ),
            },
            {
              key: 'previous',
              label: l.t('previous'),
              values: comparisonRows.map((r) => asNum(r.previous?.value)),
              color: '#cbd5e1',
              targets: comparisonRows.map((r) =>
                r.previous?.links.length === 1 ? r.previous.links[0] : null,
              ),
            },
          ],
          height: 205,
        }
      : null;

  return { granularity, comparisonRows, comparisonChart, qualityMetrics, hasQualityIssues };
}

function buildMembers(items: { group: Group; rows: Group[] }[]): MemberSummaryModel {
  const memberships = items.find((i) => i.group.title === 'memberships')?.group.metrics ?? [];
  const live = items.find((i) => i.group.title === 'live')?.group.metrics ?? [];
  const periodGroup = items.find((i) => i.group.title === 'period')?.group.metrics ?? [];
  const pickM = (k: string) => memberships.find((m) => m.key === k);

  const active = pickM('Active');
  const all = pickM('All');
  const expired = pickM('Expired');
  const inside = live.find((m) => m.key === 'subscriberVehiclesInside');
  const revenue = periodGroup.find((m) => m.key === 'membershipRevenue');

  const statusOrder = [
    'ExpiringToday',
    'ExpiringTomorrow',
    'ExpiringWithin7Days',
    'ExpiringWithin30Days',
    'Upcoming',
  ];
  const expiringSoon = statusOrder
    .map((k) => pickM(k))
    .filter((m): m is Metric => !!m)
    .map((metric) => ({
      metric,
      urgent:
        ['ExpiringToday', 'ExpiringTomorrow', 'ExpiringWithin7Days'].includes(metric.key) &&
        typeof metric.value === 'number' &&
        metric.value > 0,
    }));

  const lifecycleGroups = items.filter((i) => i.group.title === 'lifecycle');
  const extraMetrics = [
    ...live.filter((m) => m.key !== 'subscriberVehiclesInside'),
    ...periodGroup.filter(
      (m) => m.key !== 'membershipRevenue' && !(m.key === 'expirationEvents' && m.value == null),
    ),
    ...memberships.filter((m) => !['Active', 'All', 'Expired', ...statusOrder].includes(m.key)),
  ];

  return {
    active,
    all,
    inside,
    revenue,
    expired,
    expiringSoon,
    lifecycleGroups,
    extraMetrics,
  };
}

function buildMemberTrends(
  items: { group: Group; rows: Group[] }[],
  raw: MembershipAnalyticsData,
): MemberTrendsModel {
  const root = items.find((i) => i.group.title === 'MemberTrends')?.group.metrics ?? [];
  const granularity = root.find((m) => m.key === 'granularity');
  const summaryMetrics = root.filter(
    (m) =>
      m.key !== 'granularity' &&
      m.key !== 'subscribersInside' &&
      !(m.key === 'expirationTrend' && m.value == null),
  );
  const plans: MemberPlanRow[] = [];
  let hasOtherActions = false;

  for (const item of items) {
    if (item.group.title === 'breakdown') {
      const m = item.group.metrics;
      plans.push({
        pricingSchemeId: m.find((x) => x.key === 'pricingSchemeId'),
        name: m.find((x) => x.key === 'name'),
        active: m.find((x) => x.key === 'active'),
        confirmedRevenue: m.find((x) => x.key === 'confirmedRevenue'),
        otherActions: [],
        rawMetrics: m,
      });
    } else if (item.group.title === 'lifecycle' && plans.length) {
      const target = plans[plans.length - 1];
      const actionVal = String(item.group.metrics.find((x) => x.key === 'action')?.value ?? '');
      const countMetric = item.group.metrics.find((x) => x.key === 'count');
      if (countMetric) {
        if (actionVal === 'Creation') target.creation = countMetric;
        else if (actionVal === 'Renewal') target.renewal = countMetric;
        else {
          target.otherActions.push({ action: actionVal, count: countMetric });
          hasOtherActions = true;
        }
      }
    }
  }

  const hasTrendActivity = (raw.points ?? []).some((p) =>
    (p.lifecycle ?? []).some((x) => x.count > 0),
  );

  return { granularity, summaryMetrics, plans, hasOtherActions, hasTrendActivity };
}

function buildHeatmap(items: { group: Group; rows: Group[] }[], l: Labels): HeatmapViewModel {
  const peakOrder = ['peakEntryHour', 'peakExitHour', 'peakTotalHour', 'peakTrafficDay'];
  const peaks: PeakHighlight[] = [];
  for (const title of peakOrder) {
    const item = items.find((i) => i.group.title === title);
    if (!item) continue;
    const m = item.group.metrics;
    const pick = (k: string) => m.find((x) => x.key === k);
    const weekday = pick('weekday')?.value ?? null;
    const hourOfDay = pick('hourOfDay')?.value ?? null;
    const dateVal = pick('date')?.value ?? null;
    const when =
      dateVal != null
        ? String(dateVal)
        : [
            weekday != null ? l.t(String(weekday)) : '',
            hourOfDay != null ? l.formatHourOfDay(hourOfDay) : '',
          ]
            .filter(Boolean)
            .join(' · ');

    const primaryMetric =
      title === 'peakEntryHour'
        ? pick('entries')
        : title === 'peakExitHour'
          ? pick('exits')
          : pick('total');

    const totalLinks = pick('total')?.links ?? [];
    const links: Action[] = totalLinks.length
      ? totalLinks
      : [
          ...(pick('entries')?.links ?? []),
          ...(pick('exits')?.links ?? []),
          ...item.group.actions,
        ];
    const dedupLinks = links.filter(
      (a, idx, arr) => arr.findIndex((b) => b.key === a.key) === idx,
    );

    peaks.push({ title, when: when || l.t('Unavailable'), primaryMetric, links: dedupLinks });
  }
  return { peaks };
}

function buildOccupancy(items: { group: Group; rows: Group[] }[]): OccupancyViewModel {
  const root = items.find((i) => i.group.title === 'Occupancy')?.group.metrics ?? [];
  const granularity = root.find((m) => m.key === 'granularity');
  const metrics = root.filter((m) => m.key !== 'granularity' && m.value != null);
  return { granularity, metrics };
}

function buildGates(items: { group: Group; rows: Group[] }[]): GatesModel {
  const root = items.find((i) => i.group.title === 'Gates')?.group.metrics ?? [];
  const mqttReady = root.find((m) => m.key === 'mqttAckSubscriptionReady');
  const configMetrics = root.filter((m) => m.key !== 'mqttAckSubscriptionReady');
  const busiestItem = items.find((i) => i.group.title === 'busiestGate');
  const busiestGate = busiestItem
    ? {
        gateNumber: busiestItem.group.metrics.find((m) => m.key === 'gateNumber'),
        movementCount: busiestItem.group.metrics.find((m) => m.key === 'movementCount'),
        actions: busiestItem.group.actions,
      }
    : undefined;

  const gates: GateRowView[] = [];
  const primaryGateKeys = new Set([
    'gateId',
    'gateNumber',
    'gateType',
    'controllerId',
    'controllerStatus',
    'isOccupied',
    'reservations',
    'confirmedEntries',
    'completedExits',
    'lastSuccessfulAckUtc',
  ]);

  for (const item of items) {
    const title = item.group.title;
    if (title === 'Gates' || title === 'busiestGate') continue;
    if (title === 'Gate') {
      const m = item.group.metrics;
      const pick = (k: string) => m.find((x) => x.key === k);
      const gateId = pick('gateId');
      const gateNumber = pick('gateNumber');
      gates.push({
        gateId,
        gateNumber,
        gateType: pick('gateType'),
        controllerId: pick('controllerId'),
        controllerStatus: pick('controllerStatus'),
        isOccupied: pick('isOccupied'),
        reservations: pick('reservations'),
        confirmedEntries: pick('confirmedEntries'),
        completedExits: pick('completedExits'),
        lastSuccessfulAck: pick('lastSuccessfulAckUtc'),
        actions: item.group.actions,
        gateLink: gateNumber?.links[0] ?? gateId?.links[0] ?? null,
        outcomes: [],
        revenues: [],
        totalRevenue: 0,
        technicalMetrics: m.filter((x) => !primaryGateKeys.has(x.key)),
      });
      continue;
    }
    const current = gates[gates.length - 1];
    if (!current) continue;
    if (title === 'currentOperation') {
      current.currentOperation = item.group;
    } else if (title === 'outcomes') {
      current.outcomes.push(...item.rows);
    } else if (title === 'hardware') {
      const m = item.group.metrics;
      current.hardware = {
        successes: m.find((x) => x.key === 'successes'),
        denominator: m.find((x) => x.key === 'denominator'),
        successRate: m.find((x) => x.key === 'successRate'),
      };
    } else if (title === 'latency') {
      const m = item.group.metrics;
      current.latency = {
        samples: m.find((x) => x.key === 'samples'),
        averageMs: m.find((x) => x.key === 'averageMs'),
        maximumMs: m.find((x) => x.key === 'maximumMs'),
      };
    } else if (title === 'revenue') {
      const m = item.group.metrics;
      const amount = m.find((x) => x.key === 'amount');
      if (typeof amount?.value === 'number') current.totalRevenue += amount.value;
      current.revenues.push({
        category: m.find((x) => x.key === 'paymentCategory'),
        amount,
        count: m.find((x) => x.key === 'count'),
        settlements: [],
        supervisors: [],
      });
    } else if (title === 'bySettlementState' && current.revenues.length) {
      current.revenues[current.revenues.length - 1].settlements.push(...item.rows);
    } else if (title === 'supervisors' && current.revenues.length) {
      current.revenues[current.revenues.length - 1].supervisors.push(...item.rows);
    }
  }

  const occupiedCount = gates.filter((g) => g.isOccupied?.value === true).length;
  const freeCount = gates.filter((g) => g.isOccupied?.value === false).length;
  const totalRevenue = gates.reduce((sum, g) => sum + g.totalRevenue, 0);
  const latencies = gates
    .map((g) => g.latency?.averageMs?.value)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const avgLatencyMs = latencies.length
    ? Math.round(latencies.reduce((s, v) => s + v, 0) / latencies.length)
    : null;

  return {
    mqttReady,
    busiestGate,
    configMetrics,
    gates,
    occupiedCount,
    freeCount,
    totalRevenue,
    avgLatencyMs,
  };
}

type GateChartMetric = 'latency' | 'successRate' | 'revenue';

const ENTITY_COLORS = ['#10243b', '#0d9488', '#2563eb', '#d97706', '#64748b', '#d20a24', '#059669'];

function asNum(value: Value | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function hasChartValues(chart: ChartCardSpec): boolean {
  return (
    chart.labels.length > 0 &&
    chart.datasets.some((ds) => ds.values.some((v) => typeof v === 'number' && v > 0))
  );
}

function pruneEmptyCharts(charts: ChartCardSpec[]): ChartCardSpec[] {
  const active = charts.filter(hasChartValues);
  return active.length ? active : [];
}

function buildDurationChart(
  bands: DurationBandView[],
  highlights: Metric[],
  l: Labels,
): ChartCardSpec | null {
  if (!bands.length || !bands.some((b) => b.count > 0)) return null;
  const avg = highlights.find((m) => m.key === 'averageMinutes');
  const subtitle =
    avg && typeof avg.value === 'number'
      ? `${l.t(avg.key)}: ${l.formatDuration(avg.value)}`
      : undefined;
  const bandColors = ['#0d9488', '#2563eb', '#10243b', '#d97706', '#d20a24'];
  return {
    id: 'duration',
    title: l.t('durationChart'),
    subtitle,
    kind: 'bar',
    labels: bands.map((b) => l.formatDurationBand(b.min, b.max)),
    datasets: [
      {
        key: 'count',
        label: l.t('count'),
        values: bands.map((b) => b.count),
        color: bands.map((_, i) => bandColors[i % bandColors.length]),
        targets: bands.map((b) => b.link),
      },
    ],
    height: 178,
  };
}

function buildOverviewHeroCharts(
  ov: OverviewModel,
  capacity: Capacity | null,
  l: Labels,
): { gauge: ChartCardSpec | null; kpis: ChartCardSpec | null } {
  if (!capacity) return { gauge: null, kpis: null };

  const isDanger = capacity.isFull || capacity.isOverCapacity || !capacity.isCapacityConfigured;
  const isWarning = !isDanger && capacity.capacityStatus === 'NearlyFull';
  const primaryColor = isDanger ? '#d20a24' : isWarning ? '#d97706' : '#0d9488';
  const centerTone: 'ok' | 'warning' | 'danger' = isDanger
    ? 'danger'
    : isWarning
      ? 'warning'
      : 'ok';

  const gLabels: string[] = [];
  const gValues: number[] = [];
  const gColors: string[] = [];
  const gTargets: ChartTarget[] = [];

  const insideVal = Math.max(0, asNum(ov.vehiclesInside?.value ?? capacity.vehiclesInside));
  const reservedVal = Math.max(0, asNum(ov.reservedSlots?.value ?? capacity.reservedEntrySlots));
  const availVal = Math.max(0, asNum(ov.availableAdmission?.value ?? capacity.availableAdmissionSlots));

  if (insideVal > 0 || capacity.isCapacityConfigured) {
    gLabels.push(l.t('vehiclesInside'));
    gValues.push(insideVal);
    gColors.push(primaryColor);
    gTargets.push(ov.vehiclesInside?.links[0] ?? null);
  }
  if (reservedVal > 0) {
    gLabels.push(l.t('reserved'));
    gValues.push(reservedVal);
    gColors.push('#f59e0b');
    gTargets.push(ov.reservedSlots?.links[0] ?? null);
  }
  if (capacity.isCapacityConfigured && availVal > 0) {
    gLabels.push(l.t('availableAdmissionSlots'));
    gValues.push(availVal);
    gColors.push('#e2e8f0');
    gTargets.push(ov.availableAdmission?.links[0] ?? null);
  }

  const gauge: ChartCardSpec | null =
    gLabels.length && gValues.some((v) => v > 0)
      ? {
          id: 'overview-hero-gauge',
          title: l.t('capacityGaugeChart'),
          kind: 'gauge',
          labels: gLabels,
          datasets: [
            {
              key: 'occupancyGauge',
              label: l.t('occupancyPercentage'),
              values: gValues,
              color: gColors,
              targets: gTargets,
            },
          ],
          centerValue:
            capacity.occupancyPercentage != null
              ? l.format('occupancyPercentage', capacity.occupancyPercentage)
              : l.number(insideVal),
          centerLabel:
            capacity.totalCapacity != null
              ? `${l.number(insideVal)} / ${l.number(capacity.totalCapacity)}`
              : l.t('vehiclesInside'),
          centerTone,
          height: 162,
        }
      : null;

  const kpiEntries: { metric?: Metric; color: string; target: ChartTarget }[] = [
    {
      metric: ov.vehiclesInside,
      color: primaryColor,
      target: ov.vehiclesInside?.links[0] ?? null,
    },
    {
      metric: ov.availableAdmission,
      color: isDanger ? '#d20a24' : '#059669',
      target: ov.availableAdmission?.links[0] ?? null,
    },
    {
      metric: ov.occupiedAndReserved ?? ov.reservedSlots,
      color: '#2b4c7e',
      target:
        (ov.occupiedAndReserved ?? ov.reservedSlots)?.links.length === 1
          ? (ov.occupiedAndReserved ?? ov.reservedSlots)!.links[0]
          : null,
    },
    {
      metric: ov.activeTickets,
      color: '#10243b',
      target: ov.activeTickets?.links[0] ?? null,
    },
  ];
  const validKpis = kpiEntries.filter(
    (x): x is { metric: Metric; color: string; target: ChartTarget } => !!x.metric,
  );

  const kpis: ChartCardSpec | null =
    validKpis.length && validKpis.some((x) => asNum(x.metric.value) > 0)
      ? {
          id: 'overview-hero-kpis',
          title: l.t('capacityMetricsChart'),
          subtitle:
            capacity.totalCapacity != null
              ? `${l.t('totalCapacity')}: ${l.number(capacity.totalCapacity)}`
              : undefined,
          kind: 'horizontalBar',
          labels: validKpis.map((x) => l.t(x.metric.key)),
          datasets: [
            {
              key: 'heroKpis',
              label: l.t('count'),
              values: validKpis.map((x) => asNum(x.metric.value)),
              color: validKpis.map((x) => x.color),
              targets: validKpis.map((x) => x.target),
            },
          ],
          height: 158,
        }
      : null;

  return { gauge, kpis };
}

function buildOverviewCharts(
  ov: OverviewModel,
  capacity: Capacity | null,
  l: Labels,
): ChartCardSpec[] {
  const charts: ChartCardSpec[] = [];

  if (capacity) {
    const labels: string[] = [];
    const values: number[] = [];
    const colors: string[] = [];
    const targets: ChartTarget[] = [];

    const splitColors: Record<string, string> = {
      visitors: '#0d9488',
      subscribers: '#2563eb',
      unknown: '#64748b',
    };
    for (const item of ov.split) {
      const val = asNum(item.value);
      if (val > 0 || item.key === 'visitors' || item.key === 'subscribers') {
        labels.push(l.t(item.key));
        values.push(val);
        colors.push(splitColors[item.key] ?? '#10243b');
        targets.push(item.links[0] ?? null);
      }
    }
    const reserved = capacity.reservedEntrySlots ?? 0;
    if (reserved > 0) {
      labels.push(l.t('reserved'));
      values.push(reserved);
      colors.push('#d97706');
      targets.push(ov.reservedSlots?.links[0] ?? null);
    }
    const available = capacity.availableAdmissionSlots ?? 0;
    if (capacity.isCapacityConfigured && available > 0) {
      labels.push(l.t('availableSpaces'));
      values.push(available);
      colors.push('#cbd5e1');
      targets.push(ov.availableAdmission?.links[0] ?? null);
    }

    const centerValue =
      capacity.occupancyPercentage != null
        ? l.format('occupancyPercentage', capacity.occupancyPercentage)
        : l.number(capacity.vehiclesInside ?? 0);
    const centerLabel =
      capacity.totalCapacity != null
        ? `${l.number(capacity.vehiclesInside ?? 0)} / ${l.number(capacity.totalCapacity)}`
        : l.t('vehiclesInside');

    if (labels.length && values.some((v) => v > 0)) {
      charts.push({
        id: 'overview-capacity',
        title: l.t('capacityMixChart'),
        kind: 'doughnut',
        labels,
        datasets: [{ key: 'capacity', label: l.t('occupancy'), values, color: colors, targets }],
        centerValue,
        centerLabel,
        height: 178,
      });
    }
  }

  if (ov.attention.length) {
    charts.push({
      id: 'overview-attention',
      title: l.t('attentionChart'),
      subtitle: `${ov.attention.length} ${l.t('attentionCount')}`,
      kind: 'horizontalBar',
      labels: ov.attention.map((a) => l.t(a.metric.key)),
      datasets: [
        {
          key: 'attention',
          label: l.t('count'),
          values: ov.attention.map((a) => asNum(a.metric.value)),
          color: ov.attention.map((a) => (a.severity === 'critical' ? '#d20a24' : '#d97706')),
          targets: ov.attention.map((a) => (a.metric.links.length === 1 ? a.metric.links[0] : null)),
        },
      ],
      height: 178,
    });
  }

  const dur = buildDurationChart(ov.durationBands, ov.durationHighlights, l);
  if (dur) charts.push(dur);

  return charts;
}

function buildTrafficCharts(tr: TrafficModel, l: Labels): ChartCardSpec[] {
  const charts: ChartCardSpec[] = [];

  if (tr.byCustomer?.rows.length) {
    const rows = tr.byCustomer.rows.filter((row) => {
      const ct = String(row.metrics.find((m) => m.key === 'customerType')?.value ?? '');
      if (ct !== 'Unknown') return true;
      const en = asNum(row.metrics.find((m) => m.key === 'entries')?.value);
      const ex = asNum(row.metrics.find((m) => m.key === 'exits')?.value);
      return en > 0 || ex > 0;
    });
    const labels = rows.map((row) => {
      const ct = row.metrics.find((m) => m.key === 'customerType');
      return ct ? l.format(ct.key, ct.value) : '—';
    });
    const entries = rows.map((row) => row.metrics.find((m) => m.key === 'entries'));
    const exits = rows.map((row) => row.metrics.find((m) => m.key === 'exits'));
    charts.push({
      id: 'traffic-customer',
      title: l.t('customerTrafficChart'),
      kind: 'bar',
      labels,
      datasets: [
        {
          key: 'entries',
          label: l.t('entries'),
          values: entries.map((m) => asNum(m?.value)),
          color: '#10243b',
          targets: entries.map((m) => m?.links[0] ?? null),
        },
        {
          key: 'exits',
          label: l.t('exits'),
          values: exits.map((m) => asNum(m?.value)),
          color: '#0d9488',
          targets: exits.map((m) => m?.links[0] ?? null),
        },
      ],
      height: 178,
    });
  }

  if (tr.comparisonRows.length) {
    charts.push({
      id: 'traffic-comparison',
      title: l.t('periodComparisonChart'),
      kind: 'bar',
      labels: tr.comparisonRows.map((row) => l.t(row.title)),
      datasets: [
        {
          key: 'current',
          label: l.t('current'),
          values: tr.comparisonRows.map((row) => asNum(row.current?.value)),
          color: '#10243b',
          targets: tr.comparisonRows.map((row) =>
            row.current?.links.length === 1 ? row.current.links[0] : null,
          ),
        },
        {
          key: 'previous',
          label: l.t('previous'),
          values: tr.comparisonRows.map((row) => asNum(row.previous?.value)),
          color: '#cbd5e1',
          targets: tr.comparisonRows.map((row) =>
            row.previous?.links.length === 1 ? row.previous.links[0] : null,
          ),
        },
      ],
      height: 178,
    });
  }

  const dur = buildDurationChart(tr.durationBands, tr.durationHighlights, l);
  if (dur) charts.push(dur);

  return charts;
}

function buildFinanceCharts(
  fin: FinanceModel,
  raw: FinanceSummary,
  nav: Snapshot['navigation'],
  l: Labels,
): ChartCardSpec[] {
  const charts: ChartCardSpec[] = [];

  const byKey = new Map(fin.primaryRevenue.map((m) => [m.key, m]));
  const mixKeys: { key: string; color: string }[] = [
    { key: 'baseRevenue', color: '#10243b' },
    { key: 'sanctionRevenue', color: '#d20a24' },
    { key: 'membershipRevenue', color: '#0d9488' },
  ];
  const mixMetrics = mixKeys
    .map((x) => ({ ...x, m: byKey.get(x.key) }))
    .filter((x): x is { key: string; color: string; m: Metric } => !!x.m);

  if (mixMetrics.length) {
    charts.push({
      id: 'finance-mix',
      title: l.t('revenueMixChart'),
      kind: 'doughnut',
      format: 'money',
      labels: mixMetrics.map((x) => l.t(x.key)),
      datasets: [
        {
          key: 'revenueMix',
          label: l.t('revenue'),
          values: mixMetrics.map((x) => asNum(x.m.value)),
          color: mixMetrics.map((x) => x.color),
          targets: mixMetrics.map((x) => x.m.links[0] ?? null),
        },
      ],
      centerValue: l.format('totalConfirmedRevenue', raw.totalConfirmedRevenue ?? 0),
      centerLabel: l.t('totalAmount'),
      height: 178,
    });
  }

  if (fin.paymentCohort?.rows.length) {
    const stateColors: Record<string, string> = {
      Settled: '#059669',
      Unsettled: '#d97706',
      Unresolved: '#d20a24',
    };
    const rows = fin.paymentCohort.rows;
    const states = rows.map((row) => String(row.metrics.find((m) => m.key === 'state')?.value ?? ''));
    const amounts = rows.map((row) => row.metrics.find((m) => m.key === 'amount'));
    charts.push({
      id: 'finance-cohort',
      title: l.t('settlementCohortChart'),
      kind: 'horizontalBar',
      format: 'money',
      labels: states.map((st) => l.t(st)),
      datasets: [
        {
          key: 'cohort',
          label: l.t('amount'),
          values: amounts.map((m) => asNum(m?.value)),
          color: states.map((st) => stateColors[st] ?? '#64748b'),
          targets: amounts.map((m) => m?.links[0] ?? null),
        },
      ],
      height: 178,
    });
  }

  const channelEntries: { key: keyof FinanceSummary; color: string }[] = [
    { key: 'visitorRevenue', color: '#0d9488' },
    { key: 'subscriberParkingRevenue', color: '#2563eb' },
    { key: 'officePayments', color: '#10243b' },
    { key: 'newMembershipPayments', color: '#059669' },
    { key: 'renewalPayments', color: '#d97706' },
  ];
  const activeChannels = channelEntries.filter(
    (c) => typeof raw[c.key] === 'number' && (raw[c.key] as number) > 0,
  );
  if (activeChannels.length >= 2) {
    charts.push({
      id: 'finance-channels',
      title: l.t('revenueChannelsChart'),
      kind: 'horizontalBar',
      format: 'money',
      labels: activeChannels.map((c) => l.t(String(c.key))),
      datasets: [
        {
          key: 'channels',
          label: l.t('amount'),
          values: activeChannels.map((c) => Number(raw[c.key] ?? 0)),
          color: activeChannels.map((c) => c.color),
          targets: activeChannels.map((c) => nav[String(c.key)] ?? null),
        },
      ],
      height: 178,
    });
  }

  return charts;
}

function buildMemberCharts(mem: MemberSummaryModel, l: Labels): ChartCardSpec[] {
  const charts: ChartCardSpec[] = [];

  const upcoming = mem.expiringSoon.find((e) => e.metric.key === 'Upcoming')?.metric;
  const statusItems: { m: Metric; color: string }[] = [];
  if (mem.active) statusItems.push({ m: mem.active, color: '#059669' });
  if (mem.expired) statusItems.push({ m: mem.expired, color: '#94a3b8' });
  if (upcoming) statusItems.push({ m: upcoming, color: '#2563eb' });

  if (statusItems.length) {
    charts.push({
      id: 'members-status',
      title: l.t('membershipStatusChart'),
      kind: 'doughnut',
      labels: statusItems.map((x) => l.t(x.m.key)),
      datasets: [
        {
          key: 'status',
          label: l.t('count'),
          values: statusItems.map((x) => asNum(x.m.value)),
          color: statusItems.map((x) => x.color),
          targets: statusItems.map((x) => x.m.links[0] ?? null),
        },
      ],
      centerValue: mem.active ? l.format(mem.active.key, mem.active.value) : undefined,
      centerLabel: l.t('Active'),
      height: 178,
    });
  }

  const expiringItems = mem.expiringSoon.filter((e) => e.metric.key !== 'Upcoming');
  if (expiringItems.length) {
    const expColors: Record<string, string> = {
      ExpiringToday: '#d20a24',
      ExpiringTomorrow: '#ea580c',
      ExpiringWithin7Days: '#d97706',
      ExpiringWithin30Days: '#2563eb',
    };
    charts.push({
      id: 'members-expiring',
      title: l.t('expiringPipelineChart'),
      kind: 'horizontalBar',
      labels: expiringItems.map((e) => l.t(e.metric.key)),
      datasets: [
        {
          key: 'expiring',
          label: l.t('count'),
          values: expiringItems.map((e) => asNum(e.metric.value)),
          color: expiringItems.map((e) => expColors[e.metric.key] ?? '#10243b'),
          targets: expiringItems.map((e) => e.metric.links[0] ?? null),
        },
      ],
      height: 178,
    });
  }

  if (mem.lifecycleGroups.length) {
    const rows = mem.lifecycleGroups.map((lg) => lg.group.metrics);
    const labels = rows.map((ms) => {
      const act = ms.find((m) => m.key === 'action');
      return act ? l.format(act.key, act.value) : '—';
    });
    const counts = rows.map((ms) => ms.find((m) => m.key === 'count'));
    if (counts.some((m) => asNum(m?.value) > 0)) {
      charts.push({
        id: 'members-lifecycle',
        title: l.t('membershipLifecycle'),
        kind: 'bar',
        labels,
        datasets: [
          {
            key: 'lifecycle',
            label: l.t('count'),
            values: counts.map((m) => asNum(m?.value)),
            color: ['#059669', '#2563eb', '#0d9488'],
            targets: counts.map((m) => m?.links[0] ?? null),
          },
        ],
        height: 178,
      });
    }
  }

  return charts;
}

function buildMemberTrendPlanCharts(mt: MemberTrendsModel, l: Labels): ChartCardSpec[] {
  if (!mt.plans.length) return [];
  const labels = mt.plans.map((p, i) =>
    p.name ? l.format(p.name.key, p.name.value) : `#${i + 1}`,
  );
  return [
    {
      id: 'member-plans-active',
      title: l.t('planActiveChart'),
      kind: 'horizontalBar',
      labels,
      datasets: [
        {
          key: 'active',
          label: l.t('Active'),
          values: mt.plans.map((p) => asNum(p.active?.value)),
          color: '#059669',
          targets: mt.plans.map((p) => p.active?.links[0] ?? null),
        },
      ],
      height: 176,
    },
    {
      id: 'member-plans-revenue',
      title: l.t('planRevenueChart'),
      kind: 'horizontalBar',
      format: 'money',
      labels,
      datasets: [
        {
          key: 'revenue',
          label: l.t('confirmedRevenue'),
          values: mt.plans.map((p) => asNum(p.confirmedRevenue?.value)),
          color: '#10243b',
          targets: mt.plans.map((p) => p.confirmedRevenue?.links[0] ?? null),
        },
      ],
      height: 176,
    },
  ];
}

function buildGateMovementsChart(gModel: GatesModel, l: Labels): ChartCardSpec | null {
  if (!gModel.gates.length) return null;
  const labels = gModel.gates.map(
    (g, idx) =>
      `${l.t('Gate')} #${g.gateNumber ? l.format(g.gateNumber.key, g.gateNumber.value) : idx + 1}`,
  );
  return {
    id: 'gates-movements',
    title: l.t('gateMovementsChart'),
    kind: 'bar',
    labels,
    datasets: [
      {
        key: 'entries',
        label: l.t('entries'),
        values: gModel.gates.map((g) => asNum(g.confirmedEntries?.value)),
        color: '#10243b',
        targets: gModel.gates.map((g) => g.confirmedEntries?.links[0] ?? null),
      },
      {
        key: 'exits',
        label: l.t('exits'),
        values: gModel.gates.map((g) => asNum(g.completedExits?.value)),
        color: '#0d9488',
        targets: gModel.gates.map((g) => g.completedExits?.links[0] ?? null),
      },
    ],
    height: 185,
  };
}

function buildGatePerfChart(
  gModel: GatesModel,
  metric: GateChartMetric,
  l: Labels,
): ChartCardSpec | null {
  if (!gModel.gates.length) return null;
  const labels = gModel.gates.map(
    (g, idx) =>
      `${l.t('Gate')} #${g.gateNumber ? l.format(g.gateNumber.key, g.gateNumber.value) : idx + 1}`,
  );
  if (metric === 'successRate') {
    return {
      id: 'gates-success',
      title: l.t('gatePerformanceChart'),
      kind: 'bar',
      format: 'percent',
      labels,
      datasets: [
        {
          key: 'successRate',
          label: l.t('successRate'),
          values: gModel.gates.map((g) =>
            typeof g.hardware?.successRate?.value === 'number'
              ? g.hardware.successRate.value
              : null,
          ),
          color: '#059669',
          targets: gModel.gates.map((g) => g.hardware?.successRate?.links[0] ?? null),
        },
      ],
      height: 185,
    };
  }
  if (metric === 'revenue') {
    return {
      id: 'gates-revenue',
      title: l.t('gatePerformanceChart'),
      kind: 'bar',
      format: 'money',
      labels,
      datasets: [
        {
          key: 'revenue',
          label: l.t('revenue'),
          values: gModel.gates.map((g) => g.totalRevenue),
          color: '#10243b',
          targets: gModel.gates.map((g) => g.gateLink),
        },
      ],
      height: 185,
    };
  }
  return {
    id: 'gates-latency',
    title: l.t('gatePerformanceChart'),
    kind: 'bar',
    format: 'ms',
    labels,
    datasets: [
      {
        key: 'averageMs',
        label: l.t('averageMs'),
        values: gModel.gates.map((g) =>
          typeof g.latency?.averageMs?.value === 'number' ? g.latency.averageMs.value : null,
        ),
        color: '#2563eb',
        targets: gModel.gates.map((g) => g.latency?.averageMs?.links[0] ?? null),
      },
      {
        key: 'maximumMs',
        label: l.t('maximumMs'),
        values: gModel.gates.map((g) =>
          typeof g.latency?.maximumMs?.value === 'number' ? g.latency.maximumMs.value : null,
        ),
        color: '#cbd5e1',
        targets: gModel.gates.map((g) => g.latency?.maximumMs?.links[0] ?? null),
      },
    ],
    height: 185,
  };
}

function buildAlertCharts(
  rows: DashboardAlert[],
  paginated: boolean,
  l: Labels,
): ChartCardSpec[] {
  if (!rows.length) return [];
  const subtitle = paginated ? l.t('currentPageOnly') : undefined;
  const sevCounts = new Map<string, number>();
  const reasonCounts = new Map<string, number>();
  for (const row of rows) {
    const sev = row.severity || 'Unknown';
    sevCounts.set(sev, (sevCounts.get(sev) ?? 0) + 1);
    const reason = row.reasonCode || 'Unknown';
    reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
  }
  const sevEntries = Array.from(sevCounts.entries()).sort((a, b) => b[1] - a[1]);
  const sevColors: Record<string, string> = {
    Critical: '#d20a24',
    Warning: '#d97706',
  };
  const reasonEntries = Array.from(reasonCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7);

  return [
    {
      id: 'alerts-severity',
      title: l.t('alertsBySeverity'),
      subtitle,
      kind: 'doughnut',
      labels: sevEntries.map(([k]) => l.t(k)),
      datasets: [
        {
          key: 'severity',
          label: l.t('count'),
          values: sevEntries.map(([, v]) => v),
          color: sevEntries.map(([k]) => sevColors[k] ?? '#64748b'),
        },
      ],
      centerValue: l.number(rows.length),
      centerLabel: l.t('Alerts'),
      height: 176,
    },
    {
      id: 'alerts-reason',
      title: l.t('alertsByReason'),
      subtitle,
      kind: 'horizontalBar',
      labels: reasonEntries.map(([k]) => l.t(k)),
      datasets: [
        {
          key: 'reason',
          label: l.t('count'),
          values: reasonEntries.map(([, v]) => v),
          color: '#10243b',
        },
      ],
      height: 176,
    },
  ];
}

function buildActivityCharts(
  rows: DashboardEvent[],
  paginated: boolean,
  l: Labels,
): ChartCardSpec[] {
  if (!rows.length) return [];
  const subtitle = paginated ? l.t('currentPageOnly') : undefined;
  const typeCounts = new Map<string, number>();
  const entityCounts = new Map<string, number>();
  for (const row of rows) {
    const ev = row.eventType || 'Unknown';
    typeCounts.set(ev, (typeCounts.get(ev) ?? 0) + 1);
    const ent = row.entityType || 'Unknown';
    entityCounts.set(ent, (entityCounts.get(ent) ?? 0) + 1);
  }
  const typeEntries = Array.from(typeCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const entityEntries = Array.from(entityCounts.entries()).sort((a, b) => b[1] - a[1]);

  return [
    {
      id: 'activity-type',
      title: l.t('activityByType'),
      subtitle,
      kind: 'horizontalBar',
      labels: typeEntries.map(([k]) => l.t(k)),
      datasets: [
        {
          key: 'eventType',
          label: l.t('count'),
          values: typeEntries.map(([, v]) => v),
          color: '#10243b',
        },
      ],
      height: 178,
    },
    {
      id: 'activity-entity',
      title: l.t('activityByEntity'),
      subtitle,
      kind: 'doughnut',
      labels: entityEntries.map(([k]) => l.t(k)),
      datasets: [
        {
          key: 'entityType',
          label: l.t('count'),
          values: entityEntries.map(([, v]) => v),
          color: entityEntries.map((_, i) => ENTITY_COLORS[i % ENTITY_COLORS.length]),
        },
      ],
      centerValue: l.number(rows.length),
      centerLabel: l.t('records'),
      height: 178,
    },
  ];
}

@Component({
  selector: 'np-panel',
  imports: [RouterLink, Charts, ChartBox, Ledger, DestinationPipe],
  templateUrl: './panel.html',
  styleUrl: './panel.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Panel {
  readonly section = input.required<Section>();
  readonly state = input.required<{ id?: string; q: Query; today: string }>();
  readonly secondary = input(false);
  readonly embedded = input(false);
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
    // Track language direction so chart labels re-render cleanly on AR/EN switch.
    this.l.rtl();
    const s = this.section();
    const { expected, expectedAmount } = this.state().q;
    const grouped = groups(s, r);
    const overview = s === 'Overview' ? buildOverview(grouped.items, this.l) : null;
    const capacity = s === 'Overview' ? (r.data as OverviewData).capacity : null;
    const traffic = s === 'Traffic' ? buildTraffic(grouped.items) : null;
    const finance = s === 'Finance' ? buildFinance(grouped.items) : null;
    const members = s === 'MemberSummary' ? buildMembers(grouped.items) : null;
    const memberTrends =
      s === 'MemberTrends'
        ? buildMemberTrends(grouped.items, r.data as MembershipAnalyticsData)
        : null;
    const gates = s === 'Gates' ? buildGates(grouped.items) : null;
    const paginated = (r.pagination?.totalPages ?? 1) > 1;
    const rawSummaryCharts: ChartCardSpec[] =
      s === 'Overview' && overview
        ? buildOverviewCharts(overview, capacity, this.l)
        : s === 'Traffic' && traffic
          ? buildTrafficCharts(traffic, this.l)
          : s === 'Finance' && finance
            ? buildFinanceCharts(finance, r.data as FinanceSummary, r.navigation, this.l)
            : s === 'MemberSummary' && members
              ? buildMemberCharts(members, this.l)
              : s === 'MemberTrends' && memberTrends
                ? buildMemberTrendPlanCharts(memberTrends, this.l)
                : !this.secondary() && s === 'Alerts' && Array.isArray(r.data)
                  ? buildAlertCharts(r.data as DashboardAlert[], paginated, this.l)
                  : !this.secondary() && s === 'Activity' && Array.isArray(r.data)
                    ? buildActivityCharts(r.data as DashboardEvent[], paginated, this.l)
                    : [];
    const summaryCharts = pruneEmptyCharts(rawSummaryCharts);
    const heroCharts =
      s === 'Overview' && overview
        ? buildOverviewHeroCharts(overview, capacity, this.l)
        : { gauge: null, kpis: null };
    return {
      r,
      ...grouped,
      overview,
      heroGaugeChart: heroCharts.gauge,
      heroKpiChart: heroCharts.kpis,
      traffic,
      trafficTrends:
        s === 'TrafficTrends'
          ? {
              granularity: grouped.items
                .find((i) => i.group.title === 'TrafficTrends')
                ?.group.metrics.find((m) => m.key === 'granularity'),
            }
          : null,
      heatmap: s === 'Heatmap' ? buildHeatmap(grouped.items, this.l) : null,
      occupancy: s === 'Occupancy' ? buildOccupancy(grouped.items) : null,
      finance,
      financeTrends: s === 'FinanceTrends' ? buildFinanceTrends(grouped.items, this.l) : null,
      members,
      memberTrends,
      gates,
      summaryCharts,
      gateMovementsChart: gates ? buildGateMovementsChart(gates, this.l) : null,
      table: r.pagination ? explorer(s, r) : null,
      capacity,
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
  readonly overviewActionTab = signal<'alerts' | 'attention'>('alerts');
  readonly financeTrendsTab = signal<'trends' | 'comparison'>('trends');
  readonly memberTrendsTabOverride = signal<'plans' | 'trends' | null>(null);
  readonly memberTrendsTab = computed<'plans' | 'trends'>(() => {
    const manual = this.memberTrendsTabOverride();
    if (manual) return manual;
    const mt = this.view()?.memberTrends;
    if (!mt) return 'plans';
    if (mt.hasTrendActivity || !mt.plans.length) return 'trends';
    return 'plans';
  });
  readonly visibleWarnings = computed(() => {
    const warnings = this.result().snapshot?.metadata.warnings ?? [];
    if (this.embedded() && this.section() === 'MemberTrends') {
      return warnings.filter((w) => w !== 'NoPersistedExpirationEvents');
    }
    return warnings;
  });
  readonly gateMetricOverride = signal<GateChartMetric | null>(null);
  readonly activeGateDetailTab = signal<number | 'config'>(0);
  readonly selectedGateDetail = computed(() => {
    const tab = this.activeGateDetailTab();
    const gates = this.view()?.gates?.gates ?? [];
    if (tab === 'config' || !gates.length) return null;
    return gates[tab] ?? gates[0];
  });
  readonly gateMetric = computed<GateChartMetric>(() => {
    const manual = this.gateMetricOverride();
    if (manual) return manual;
    const gates = this.view()?.gates?.gates ?? [];
    if (gates.some((g) => typeof g.latency?.averageMs?.value === 'number' && g.latency.averageMs.value > 0))
      return 'latency';
    if (gates.some((g) => typeof g.hardware?.successRate?.value === 'number'))
      return 'successRate';
    return 'revenue';
  });
  readonly gatePerfChart = computed(() => {
    const gModel = this.view()?.gates;
    if (!gModel) return null;
    this.l.rtl();
    return buildGatePerfChart(gModel, this.gateMetric(), this.l);
  });
  readonly gateMetricOptions: { key: GateChartMetric; label: string }[] = [
    { key: 'latency', label: 'latency' },
    { key: 'successRate', label: 'successRate' },
    { key: 'revenue', label: 'revenue' },
  ];
  readonly back = computed(() => {
    // Re-evaluate after a filter or page change, keeping the original URL intact.
    this.state();
    return { parent: this.router.url, parentLabel: this.section() };
  });
  badgeTone(key: string, value: Value): 'critical' | 'warning' | 'success' | 'info' | 'neutral' | null {
    if (value == null) return null;
    const v = String(value);
    if (key === 'severity') {
      if (v === 'Critical') return 'critical';
      if (v === 'Warning') return 'warning';
      return 'neutral';
    }
    if (['status', 'lifecycleStatus', 'settlementStatus', 'controllerStatus'].includes(key)) {
      if (
        ['Failed', 'TimedOut', 'Unresolved', 'OverCapacity', 'ControllerUnavailable', 'Expired'].includes(
          v,
        )
      )
        return 'critical';
      if (
        [
          'Pending',
          'Unsettled',
          'ControllerStale',
          'PendingExit',
          'PendingEntry',
          'Unknown',
          'ControllerUnknown',
          'PaidUnissued',
          'ExpiredExitValidity',
          'Overnight',
          'LongStay',
        ].includes(v)
      )
        return 'warning';
      if (['Completed', 'Settled', 'Active', 'Issued', 'Available', 'Paid', 'Inside'].includes(v))
        return 'success';
      if (['InProgress', 'Acknowledged', 'Published', 'Archived'].includes(v)) return 'info';
    }
    if (key === 'classification') return v === 'Current' ? 'neutral' : 'info';
    if (key === 'relatedEntityType' || key === 'entityType') return 'neutral';
    return null;
  }
  readonly isExplorerFlush = computed(() => {
    const v = this.view();
    return (
      !this.embedded() &&
      !this.secondary() &&
      !!v?.table &&
      !v.items.length &&
      !v.summaryCharts.length &&
      !v.extra.length
    );
  });
  isMoneyCell(key: string): boolean {
    return isMoney(key);
  }
  isPlateCell(key: string): boolean {
    return key === 'vehicleNumber';
  }
  isCodeCell(key: string): boolean {
    return key === 'ticketCode' || key === 'commandId';
  }
  isDurationMinCell(key: string): boolean {
    return key === 'durationMinutes';
  }
  isCustomerTypeCell(key: string): boolean {
    return key === 'customerType';
  }
  isDateCell(key: string): boolean {
    return /Utc$|^eventTime$|^endDate$|^businessDate$|^periodStart$|^createdAt$/i.test(key);
  }
  isLongStayMin(value: Value): boolean {
    return typeof value === 'number' && value >= 1440;
  }
  isPositiveMoney(value: Value): boolean {
    return typeof value === 'number' && value > 0;
  }
  pageRange(
    p: { pageNumber: number; pageSize: number; totalItems: number },
    rowCount: number,
  ): { from: number; to: number } {
    if (!p.totalItems || !rowCount) return { from: 0, to: 0 };
    const from = (p.pageNumber - 1) * p.pageSize + 1;
    const to = Math.min(from + rowCount - 1, p.totalItems);
    return { from, to };
  }
  isShortId(key: string, value: Value): boolean {
    if (value == null) return false;
    return this.l.isId(key, value) && String(value).length > 14;
  }
  splitPct(value: Value, total: number): number {
    if (typeof value !== 'number' || total <= 0) return 0;
    return Math.round((value / total) * 100);
  }
  deltaTone(value: Value): 'up' | 'down' | 'flat' {
    if (typeof value !== 'number' || value === 0) return 'flat';
    return value > 0 ? 'up' : 'down';
  }
  formatDelta(value: Value): string {
    if (typeof value !== 'number') return '—';
    const prefix = value > 0 ? '+' : '';
    return `${prefix}${this.l.number(value)}%`;
  }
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
