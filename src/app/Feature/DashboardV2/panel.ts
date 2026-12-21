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
import { Action, Group, Metric, Value, groups, explorer, Snapshot } from './presentation';
import { Ledger } from './ledger';
import { Charts } from './charts';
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
  diagnostics: Metric[];
  hasAdvanced: boolean;
}
export interface FinanceModel {
  primaryRevenue: Metric[];
  transactionCount?: Metric;
  secondaryMoney: { metric: Metric; sub?: Metric; tone?: 'warning' | 'neutral' }[];
  qualityFlags: Metric[];
  paymentCohort: { group: Group; rows: Group[] } | null;
  topPerformers: { title: string; name?: Metric; count?: Metric; amount?: Metric }[];
  detailMetrics: Metric[];
  detailGroups: { group: Group; rows: Group[] }[];
  hasAdvanced: boolean;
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
  summaryMetrics: Metric[];
  plans: MemberPlanRow[];
  hasOtherActions: boolean;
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

  const hasAdvanced =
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
    secondaryMoney.push({ metric: settlementAmount, sub: settlementCount, tone: 'neutral' });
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
    hasAdvanced: detailMetrics.length > 0 || detailGroups.length > 0,
  };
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

function buildMemberTrends(items: { group: Group; rows: Group[] }[]): MemberTrendsModel {
  const root = items.find((i) => i.group.title === 'MemberTrends')?.group.metrics ?? [];
  const summaryMetrics = root.filter(
    (m) => !(m.key === 'expirationTrend' && m.value == null),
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

  return { summaryMetrics, plans, hasOtherActions };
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

  return { mqttReady, busiestGate, configMetrics, gates };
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
    const grouped = groups(s, r);
    return {
      r,
      ...grouped,
      overview: s === 'Overview' ? buildOverview(grouped.items, this.l) : null,
      traffic: s === 'Traffic' ? buildTraffic(grouped.items) : null,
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
      finance: s === 'Finance' ? buildFinance(grouped.items) : null,
      members: s === 'MemberSummary' ? buildMembers(grouped.items) : null,
      memberTrends: s === 'MemberTrends' ? buildMemberTrends(grouped.items) : null,
      gates: s === 'Gates' ? buildGates(grouped.items) : null,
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
