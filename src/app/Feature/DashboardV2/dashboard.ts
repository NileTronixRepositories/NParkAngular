import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { combineLatest, distinctUntilChanged, map, merge, startWith } from 'rxjs';
import { Section } from '../../Domain/DashboardV2/contracts';
import { AuthService } from '../../Services/Auth/auth-service';
import {
  DashboardService,
  filterKeys,
  financeOnly,
  Query,
  sortFields,
  validRange,
} from '../../Services/DashboardV2/dashboard.service';
import { cairoDay, period, Refresh } from '../../Services/DashboardV2/refresh';
import { Labels } from './labels';
import { Panel } from './panel';

const views: Partial<Record<Section, string>> = {
  Tickets:
    'All Inside Active Unconfirmed Issued ConfirmedEntries CompletedExits Overnight ExpiredExitValidity LongStay PendingExit ExitAwaitingArchive',
  EntryRequests:
    'All Pending InProgress AcknowledgedAwaitingIssuance PaidUnissued AttemptFailed Issued',
  GateOperations:
    'All Pending AwaitingPersistence ReservedEntries PendingExit ExitAwaitingArchive HardwareOutcomes Latency',
  Memberships:
    'All Active Expired Upcoming ExpiringToday ExpiringTomorrow ExpiringWithin7Days ExpiringWithin30Days Creation Renewal History',
  Payments: 'SanctionTickets',
  Settlements: 'Lines Receipts',
  EmployeeBalances: 'Current Period',
};
const options: Record<string, string> = {
  dateBasis: 'Created Outcome Acknowledged Completed Published',
  operationType: 'Entry Exit Manual LockCardButton',
  completionMode: 'Hardware Software',
  paymentCategory: 'Base Sanction Membership',
  settlementStatus: 'Settled Unsettled Unresolved',
  customerType: 'Visitor Subscriber Unknown',
  gateRole: 'Entry Exit Payment',
  basePaymentStatus: 'Legacy Unpaid Paid NoCharge',
  action: 'Creation Renewal',
  sortDirection: 'Asc Desc',
  pageSize: '10 25 50 100',
  movementType: 'All Entry Exit',
  weekday: 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday',
  granularity: 'Auto Hourly Daily Weekly Monthly',
};
const flags =
  'missingCashier missingPaymentGate missingSupervisor office parkingOnly ambiguous unattributed undated invalidDuration legacyDuration missingIssuance resourcesReserved paymentConfirmed'.split(
    ' ',
  );
const displayKeys = new Set(['sortBy', 'sortDirection', 'pageSize']);
const dateScopeKeys = new Set([
  'from',
  'to',
  'fromUtc',
  'toUtc',
  'asOfUtc',
  'enteredBeforeUtc',
  'weekday',
  'hourOfDay',
  'dateBasis',
  'granularity',
]);
const idDurationKeys = new Set([
  'minimumDurationMinutes',
  'maximumDurationMinutes',
  'ticketId',
  'membershipId',
  'entryRequestId',
  'settlementId',
  'sourceRecordId',
  'pricingSchemeId',
  'errorCode',
]);
const primaryExplorerKeys: Partial<Record<Section, string[]>> = {
  Tickets: ['customerType', 'basePaymentStatus', 'settlementStatus', 'from', 'to'],
  EntryRequests: ['status', 'customerType', 'from', 'to'],
  GateOperations: ['status', 'operationType', 'completionMode', 'from', 'to'],
  Memberships: ['from', 'to'],
  Payments: ['from', 'to', 'paymentCategory', 'settlementStatus'],
  Settlements: ['from', 'to', 'paymentCategory'],
  EmployeeBalances: ['from', 'to', 'settlementStatus', 'paymentCategory'],
};
export interface FilterField {
  key: string;
  options?: string[];
  type: string;
}
export interface FilterGroup {
  id: string;
  labelKey: string;
  icon: string;
  isFlags?: boolean;
  fields: FilterField[];
}
const analytics: Partial<Record<Section, Section[]>> = {
  Traffic: ['TrafficTrends', 'Heatmap', 'Occupancy'],
  Finance: ['FinanceTrends'],
  MemberSummary: ['MemberTrends'],
};
export function filterOptions(s: Section, q: Query) {
  const keys = s === 'Overview' ? ['from', 'to'] : filterKeys(s);
  const sorts = sortFields(s, q['view']);
  if (sorts.length) keys.push('sortBy', 'sortDirection', 'pageSize');
  if (s === 'Traffic') keys.push('movementType');
  if (analytics[s]) keys.push('granularity');
  const fixed =
    (s === 'Memberships' && !['Creation', 'Renewal', 'History'].includes(q['view'])) ||
    (s === 'EmployeeBalances' && q['view'] !== 'Period') ||
    (s === 'Tickets' && !['Issued', 'ConfirmedEntries', 'CompletedExits'].includes(q['view']));
  return keys
    .filter((k) => {
      if (['from', 'to'].includes(k)) return !fixed && !q['fromUtc'];
      if (k === 'settlementStatus' && (s === 'Settlements' || (s === 'EmployeeBalances' && fixed)))
        return false;
      if (['fromUtc', 'toUtc', 'asOfUtc', 'enteredBeforeUtc'].includes(k)) return !!q[k];
      if (fixed && ['weekday', 'hourOfDay'].includes(k)) return false;
      return true;
    })
    .map((key) => {
      const list =
        key === 'sortBy'
          ? sorts.join(' ')
          : key === 'view'
            ? views[s]
            : key === 'status'
              ? s === 'EntryRequests'
                ? 'Prepared InProgress Acknowledged AttemptFailed Issued'
                : s === 'GateOperations'
                  ? 'Pending Published Acknowledged Completed Failed TimedOut Unknown'
                  : undefined
              : flags.includes(key)
                ? 'true false'
                : options[key];
      return {
        key,
        options: list?.split(' '),
        type:
          key === 'from' || key === 'to'
            ? 'date'
            : key.endsWith('Minutes') || key === 'hourOfDay' || key === 'controllerId'
              ? 'number'
              : 'text',
      };
    });
}

@Component({
  selector: 'np-dashboard',
  imports: [Panel, RouterLink, FormsModule],
  providers: [Refresh, Labels],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dashboard {
  readonly route = inject(ActivatedRoute);
  readonly router = inject(Router);
  readonly api = inject(DashboardService);
  readonly auth = inject(AuthService);
  readonly refresh = inject(Refresh);
  readonly l = inject(Labels);
  readonly section: Section = this.route.snapshot.data['section'];

  readonly finance = financeOnly(this.section);
  readonly sections: Section[] = [
    'Overview',
    'Traffic',
    'Finance',
    'MemberSummary',
    'Gates',
    'Alerts',
    'Activity',
  ];
  readonly explorers: Section[] = [
    'Tickets',
    'EntryRequests',
    'GateOperations',
    'Memberships',
    'Payments',
    'EmployeeBalances',
    'Settlements',
  ];
  readonly periods = ['today', 'yesterday', 'week', 'last30', 'month', 'custom'];
  readonly day = merge(this.refresh.day, this.refresh.resumed.pipe(map(() => cairoDay()))).pipe(
    distinctUntilChanged(),
  );
  readonly state = toSignal(
    combineLatest([this.route.paramMap, this.route.queryParamMap, this.day]).pipe(
      map(([params, query, today]) => {
        const q: Query = {};
        for (const key of query.keys) if (query.getAll(key).length === 1) q[key] = query.get(key)!;
        const preset = q['period'] ?? (q['fromUtc'] || q['from'] || q['to'] ? 'custom' : 'today');
        const dates = this.hasPeriod() && preset !== 'custom' ? period(preset, today) : {};
        return { id: params.get('id') ?? undefined, q: { ...q, ...dates } as Query, preset, today };
      }),
    ),
    { requireSync: true },
  );
  readonly draft = signal<Query>({});
  readonly filtersOpen = signal(false);
  readonly isExplorer = computed(() => this.explorers.includes(this.section));
  value(key: string) {
    return this.draft()[key] ?? this.state().q[key] ?? '';
  }
  readonly activeFilters = computed(() =>
    this.fields().filter(
      (f) => this.state().q[f.key] && !['from', 'to', 'fromUtc', 'toUtc'].includes(f.key),
    ),
  );
  readonly fields = computed<FilterField[]>(() =>
    filterOptions(this.section, { ...this.state().q, ...this.draft() }),
  );
  readonly viewField = computed(() => {
    const f = this.fields().find((x) => x.key === 'view');
    return f?.options?.length ? f : null;
  });
  readonly searchField = computed(() => this.fields().find((x) => x.key === 'search') ?? null);
  readonly displayFields = computed(() => this.fields().filter((f) => displayKeys.has(f.key)));
  readonly primaryFields = computed(() => {
    if (!this.isExplorer()) return [] as FilterField[];
    const preferred = primaryExplorerKeys[this.section] ?? [];
    const byKey = new Map(this.fields().map((f) => [f.key, f]));
    return preferred
      .map((k) => byKey.get(k))
      .filter((f): f is FilterField => !!f)
      .slice(0, 3);
  });
  readonly advancedGroups = computed<FilterGroup[]>(() => {
    const inlineKeys = new Set<string>([
      ...displayKeys,
      ...(this.isExplorer() && this.viewField() ? ['view'] : []),
      ...(this.isExplorer() && this.searchField() ? ['search'] : []),
      ...this.primaryFields().map((f) => f.key),
    ]);
    const rest = this.fields().filter((f) => !inlineKeys.has(f.key));
    const dates: FilterField[] = [];
    const operational: FilterField[] = [];
    const ids: FilterField[] = [];
    const diag: FilterField[] = [];
    for (const f of rest) {
      if (flags.includes(f.key)) diag.push(f);
      else if (dateScopeKeys.has(f.key)) dates.push(f);
      else if (idDurationKeys.has(f.key)) ids.push(f);
      else operational.push(f);
    }
    const out: FilterGroup[] = [];
    if (dates.length)
      out.push({ id: 'dates', labelKey: 'filterGroupDates', icon: 'bi-calendar3', fields: dates });
    if (operational.length)
      out.push({
        id: 'operational',
        labelKey: 'filterGroupOperational',
        icon: 'bi-funnel',
        fields: operational,
      });
    if (ids.length)
      out.push({
        id: 'ids',
        labelKey: 'filterGroupIds',
        icon: 'bi-hash',
        fields: ids,
      });
    if (diag.length)
      out.push({
        id: 'diagnostics',
        labelKey: 'filterGroupDiagnostics',
        icon: 'bi-shield-check',
        isFlags: true,
        fields: diag,
      });
    return out;
  });
  readonly hasAdvancedControls = computed(
    () => this.advancedGroups().length > 0 || this.displayFields().length > 0,
  );
  readonly activeAdvancedCount = computed(() => {
    const q = this.state().q;
    const advKeys = new Set<string>([
      ...this.advancedGroups().flatMap((g) => g.fields.map((f) => f.key)),
      ...this.displayFields().map((f) => f.key),
    ]);
    let count = 0;
    for (const k of advKeys) if (q[k]) count++;
    return count;
  });
  readonly visibleActiveChips = computed(() => {
    const hideView = !!this.viewField() && this.isExplorer();
    return this.activeFilters().filter((f) => !(hideView && f.key === 'view'));
  });
  readonly hasActiveQueryFilters = computed(() => {
    const q = this.state().q;
    return this.visibleActiveChips().length > 0 || !!(q['from'] || q['to'] || q['fromUtc'] || q['toUtc']);
  });
  readonly hasPendingDraft = computed(() => {
    const d = this.draft();
    const q = this.state().q;
    return Object.entries(d).some(([k, v]) => (q[k] ?? '') !== v);
  });
  readonly isFiltersPanelOpen = computed(
    () => this.filtersOpen() || (!this.isExplorer() && this.state().q['period'] === 'custom'),
  );
  toggleFilters() {
    this.filtersOpen.set(!this.isFiltersPanelOpen());
  }
  isViewActive(opt: string): boolean {
    const cur = this.value('view');
    if (cur) return cur === opt;
    if (opt === '' || opt === 'All') return true;
    if (this.section === 'EmployeeBalances' && opt === 'Current') return true;
    if (this.section === 'Settlements' && opt === 'Lines') return true;
    return false;
  }
  selectView(opt: string) {
    this.draft.update((d) => ({ ...d, view: opt }));
    this.apply();
  }
  removeFilter(key: string) {
    this.draft.update((d) => ({ ...d, [key]: '' }));
    this.apply();
  }
  clearDateRange() {
    this.draft.update((d) => ({ ...d, from: '', to: '', fromUtc: '', toUtc: '' }));
    const q = { ...this.state().q, ...this.draft() };
    for (const k of ['from', 'to', 'fromUtc', 'toUtc', 'period']) delete q[k];
    this.navigate(q);
  }
  readonly subPanels = computed(() => analytics[this.section] ?? []);
  readonly activeSubPanel = signal<Section | null>(null);
  readonly selectedSubPanel = computed(() => {
    const list = this.subPanels();
    if (list.length <= 1) return null;
    const cur = this.activeSubPanel();
    return cur && list.includes(cur) ? cur : list[0];
  });
  readonly secondaryPanels = computed(() => {
    if (this.section === 'Overview') return ['Alerts'] as Section[];
    const selected = this.selectedSubPanel();
    if (selected) return [selected];
    return this.subPanels();
  });
  readonly panels = computed(() => [this.section, ...this.secondaryPanels()]);
  readonly access = toSignal(
    this.auth.sessionChanged$.pipe(
      startWith(undefined),
      map((_, revision) => {
        const allowed = this.api.allowed(this.section);
        if (allowed && this.auth.canViewDashboard) void this.refresh.hub.start().catch(() => {});
        return allowed ? [revision] : [];
      }),
    ),
    { requireSync: true },
  );
  get parent() {
    return typeof history.state?.parent === 'string' &&
      /^\/(overview|finance\/reconciliation)([/?]|$)/.test(history.state.parent)
      ? (history.state.parent as string)
      : undefined;
  }
  get parentLabel() {
    return history.state?.parentLabel as string | undefined;
  }
  hasPeriod() {
    return [
      'Overview',
      'Traffic',
      'Finance',
      'MemberSummary',
      'Gates',
      'Gate',
      'Activity',
      'Alerts',
      'TrafficTrends',
      'Heatmap',
      'Occupancy',
      'MemberTrends',
      'FinanceTrends',
    ].includes(this.section);
  }
  routeFor(s: Section) {
    return (
      (financeOnly(s) ? '/finance/reconciliation/' : '/overview/') + (s === 'Overview' ? '' : s)
    );
  }
  carry(s: Section) {
    if (
      !this.hasPeriod() ||
      !['Overview', 'Traffic', 'Finance', 'MemberSummary', 'Gates', 'Alerts', 'Activity'].includes(
        s,
      )
    )
      return {};
    const { preset, q } = this.state();
    return preset === 'custom'
      ? { from: q['from'], to: q['to'], fromUtc: q['fromUtc'], toUtc: q['toUtc'] }
      : { period: preset };
  }
  edit(key: string, value: string) {
    this.draft.update((d) => ({ ...d, [key]: value }));
  }
  apply(reset = false) {
    const q: Query = reset ? {} : { ...this.state().q, ...this.draft() };
    if (this.section === 'Memberships' && !['Creation', 'Renewal', 'History'].includes(q['view'])) {
      for (const k of ['from', 'to', 'fromUtc', 'toUtc']) delete q[k];
    }
    if (
      this.section === 'Tickets' &&
      !['Issued', 'ConfirmedEntries', 'CompletedExits'].includes(q['view'])
    ) {
      for (const k of ['from', 'to', 'fromUtc', 'toUtc', 'hourOfDay', 'weekday']) delete q[k];
    }
    if (this.draft()['view'] !== undefined && q['view'] !== 'Inside') {
      delete q['asOfUtc'];
      delete q['enteredBeforeUtc'];
    }
    if (this.draft()['view'] !== undefined && this.draft()['view'] !== this.state().q['view'])
      delete q['sortBy'];
    if (!reset) {
      delete q['pageNumber'];
      delete q['expected'];
      delete q['expectedAmount'];
      if (this.draft()['from'] || this.draft()['to']) q['period'] = 'custom';
      else if (this.hasPeriod() && this.state().preset !== 'custom') {
        q['period'] = this.state().preset;
        delete q['from'];
        delete q['to'];
      }
      if (q['view'] === 'SanctionTickets') q['paymentCategory'] = 'Sanction';
      if (
        this.section === 'EmployeeBalances' &&
        q['view'] === 'Period' &&
        !q['from'] &&
        !q['to'] &&
        !q['fromUtc']
      )
        Object.assign(q, period('today'));
      if (this.section === 'EmployeeBalances' && q['view'] !== 'Period') {
        for (const k of ['from', 'to', 'toUtc', 'fromUtc', 'settlementStatus']) delete q[k];
      }
    }
    this.navigate(q);
  }
  choose(preset: string) {
    const q = { ...this.state().q, period: preset } as Query;
    for (const key of ['fromUtc', 'toUtc', 'pageNumber', 'expected', 'expectedAmount'])
      delete q[key];
    if (preset !== 'custom') {
      delete q['from'];
      delete q['to'];
    }
    this.navigate(q);
  }
  navigate(q: Query) {
    this.draft.set({});
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '')),
      state: { parent: this.parent, parentLabel: this.parentLabel },
    });
  }
  selectSubPanel(s: Section) {
    this.activeSubPanel.set(s);
  }
  reload() {
    if (this.auth.canViewDashboard) void this.refresh.hub.start().catch(() => {});
    this.refresh.manual.next();
  }
  readonly valid = validRange;
}
