import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { AuthService, DASHBOARD_PERMISSIONS } from '../../Services/Auth/auth-service';
import { LanguageService } from '../../Services/i18n/language-service';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import {
  DashboardService,
  paths,
  queryFor,
  reconciliationQuery,
  validRange,
} from '../../Services/DashboardV2/dashboard.service';
import { Refresh, period, cairoDay, affected } from '../../Services/DashboardV2/refresh';
import { DrillDown } from '../../Domain/DashboardV2/contracts';
import { dashboardRoutes } from './routes';
import {
  entity,
  explorer,
  financialPage,
  groupReceiptsByLogicalSettlement,
  groups,
  Snapshot,
} from './presentation';
import { Labels } from './labels';
import { filterOptions } from './dashboard';
import { Panel } from './panel';
import { buckets } from './charts';

describe('Dashboard V2', () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const inside: DrillDown = {
    resource: 'Tickets',
    scope: 'Live',
    dateBasis: 'State',
    filters: { view: 'Inside' },
  };
  const snapshot = (data: object, navigation: Record<string, DrillDown> = {}, view?: string) =>
    ({
      pagination: null,
      totalAmount: null,
      totals: null,
      quality: null,
      metadata: {
        generatedAtUtc: '2026-12-20T12:00:00Z',
        businessTimeZone: 'Africa/Cairo',
        scopeGateId: null,
        range: null,
        legacyFallbackCount: 0,
        dataStatus: 'Complete',
        warnings: [],
        dateBasis: 'State',
        scope: 'Live',
        accessScope: 'Global',
      },
      data,
      navigation,
      appliedFilters: { view },
    }) as Snapshot;
  let service: DashboardService;
  let http: HttpTestingController;
  let auth: {
    canViewDashboard: boolean;
    canAccessFinanceReconciliation: boolean;
    hasPermission: () => boolean;
  };
  let hints: Subject<{ affectedSections: string[] }>;
  let reconnect: Subject<void>;
  beforeEach(() => {
    hints = new Subject();
    reconnect = new Subject();
    auth = {
      canViewDashboard: true,
      canAccessFinanceReconciliation: true,
      hasPermission: () => true,
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        Refresh,
        Labels,
        { provide: AuthService, useValue: auth },
        {
          provide: DashboardHubService,
          useValue: { invalidated$: hints, reconnected$: reconnect },
        },
      ],
    });
    service = TestBed.inject(DashboardService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('registers all 22 Dashboard reads behind the dashboard grants', () => {
    expect(Object.values(paths).filter((x) => x.startsWith('Dashboard/v2/')).length).toBe(22);
    for (const route of dashboardRoutes.filter((x) => x.path?.startsWith('overview'))) {
      expect(route.data?.['permissions']).toEqual(jasmine.arrayContaining(DASHBOARD_PERMISSIONS));
      expect(route.canActivate?.length).toBe(1);
    }
  });
  it('opens the 17 inside sessions without parent dates, then routes pending issuance to its request', () => {
    const model = groups(
      'Overview',
      snapshot({ capacity: { vehiclesInside: 17 } }, { vehiclesInside: inside }),
    );
    const a = model.items[0].group.metrics[0].links[0];
    expect(service.destination(a.target, a.expected)?.toString()).toBe(
      '/overview/Tickets?view=Inside&expected=17',
    );
    const row = explorer(
      'Tickets',
      snapshot([
        { recordType: 'PendingEntryRequest', ticketId: id, drillDown: entity('EntryRequest', id) },
      ]),
    ).records[0];
    expect(service.destination(row.actions[0].target)?.toString()).toBe(
      '/overview/EntryRequest/' + id,
    );
  });
  it('preserves false, sub-millisecond bucket bounds, and ignores scope overrides and page state', () => {
    const fromUtc = '2026-04-23T22:00:00.0000001Z',
      toUtc = '2026-04-24T00:00:00.0000001Z';
    const filters = {
      view: 'ConfirmedEntries',
      fromUtc,
      toUtc,
      invalidDuration: false,
      customerType: null,
      pageNumber: 8,
      scopeGateId: id,
    };
    const point = buckets('TrafficTrends', {
      points: [{ fromUtc, confirmedEntries: 4, entryDrillDown: { ...inside, filters } }],
    })[0];
    expect(service.destination(point.bars[0].target!)?.queryParams).toEqual({
      fromUtc,
      toUtc,
      view: 'ConfirmedEntries',
      invalidDuration: 'false',
    });
    expect(queryFor('Overview', filters)).toEqual({});
  });
  it('honors grouping for sanctions, receipts and current balances', () => {
    expect(financialPage('Payments', snapshot([], {}, 'SanctionTickets'))?.kind).toBe(
      'sanctionTickets',
    );
    expect(financialPage('Payments', snapshot([]))?.kind).toBe('transactions');
    expect(financialPage('Settlements', snapshot([], {}, 'Receipts'))?.kind).toBe('receipts');
    expect(
      queryFor('EmployeeBalances', { view: 'Current', from: '2026-12-20', parkingOnly: true }),
    ).toEqual({ view: 'Current', parkingOnly: 'true' });
    const cohort = {
      view: 'Period',
      from: '2026-12-01',
      to: '2026-12-20',
      settlementStatus: 'Unsettled',
    };
    expect(queryFor('EmployeeBalances', cohort)).toEqual(cohort);
  });
  it('isolates nested financial links from the whole period cohort', () => {
    const target: DrillDown = {
      ...inside,
      resource: 'Payments',
      filters: { settlementStatus: 'Unsettled' },
    };
    const m = groups(
      'Finance',
      snapshot(
        { paymentCohort: [{ transactionCount: 2, drillDown: target }] },
        { transactionCount: inside },
      ),
    );
    expect(m.items[0].group.metrics[0].links[0].target).toBe(target);
  });
  it('compares only matching populations and keeps intentional false dimensions', () => {
    const period = { from: '2026-12-20', missingCashier: 'false' };
    expect(reconciliationQuery('Payments', { ...period, pageNumber: '2', sortBy: 'date' })).toEqual(
      period,
    );
    expect(reconciliationQuery('Payments', {})).toBeNull();
    expect(
      reconciliationQuery('Payments', { ...period, settlementStatus: 'Unsettled' }),
    ).toBeNull();
    expect(reconciliationQuery('EmployeeBalances', { ...period, view: 'Period' })).toEqual(period);
    expect(reconciliationQuery('EmployeeBalances', { view: 'Current' })).toEqual({});
    expect(reconciliationQuery('Settlements', period)).toBeNull();
  });
  it('compares server totals on an empty later page, without refetching the summary on pagination', () => {
    const fixture = TestBed.createComponent(Panel);
    fixture.componentRef.setInput('section', 'Payments');
    const show = (pageNumber: string, transactionCount: number) => {
      fixture.componentRef.setInput('state', {
        q: { from: '2026-12-20', pageNumber },
        today: '2026-12-20',
      });
      fixture.detectChanges();
      http
        .expectOne((r) => r.url.endsWith('payments/explorer'))
        .flush({
          ...snapshot([]),
          totals: { totalAmount: 315, transactionCount },
          pagination: {
            totalItems: transactionCount,
            pageNumber: Number(pageNumber),
            totalPages: 1,
            pageSize: 25,
          },
        });
    };
    show('2', 20);
    http
      .expectOne((r) => r.url.endsWith('finance/summary') && !r.params.has('pageNumber'))
      .flush(snapshot({ totalConfirmedRevenue: 315, transactionCount: 20 }));
    expect(fixture.componentInstance.comparison()?.status).toBe('totalsMatch');
    show('3', 19);
    expect(fixture.componentInstance.comparison()?.status).toBe('totalsDiffer');
  });
  it('keeps the balance explorer independent when the dashboard grant is absent', () => {
    auth.canViewDashboard = false;
    const fixture = TestBed.createComponent(Panel);
    fixture.componentRef.setInput('section', 'EmployeeBalances');
    fixture.componentRef.setInput('state', { q: {}, today: '2026-12-20' });
    fixture.detectChanges();
    http
      .expectOne((r) => r.url.endsWith('/balances') && r.params.get('view') === 'Current')
      .flush({
        ...snapshot([]),
        pagination: { totalItems: 0, pageNumber: 1, totalPages: 0, pageSize: 25 },
      });
    expect(fixture.componentInstance.comparison()).toBeUndefined();
    expect(fixture.componentInstance.view()?.table?.records).toEqual([]);
  });
  it('distinguishes filtered settlement lines, included payments and the full receipt', () => {
    const lines: DrillDown = {
      ...inside,
      resource: 'Settlements',
      filters: { settlementId: id, cashierId: id },
    };
    const receipt = { ...lines, filters: { settlementId: id } };
    const payments: DrillDown = { ...receipt, resource: 'Payments' };
    const row = explorer(
      'Settlements',
      snapshot(
        [
          {
            settlementId: id,
            lineCount: 1,
            amount: 10,
            includedPaymentCount: 3,
            includedPaymentAmount: 30,
            drillDown: lines,
            fullReceipt: receipt,
            includedPayments: payments,
          },
        ],
        {},
        'Receipts',
      ),
    ).records[0];
    const target = (key: string) => row.cells.find((c) => c.key === key)?.action?.target;
    expect(target('amount')).toBe(lines);
    expect(target('settlementId')).toBe(receipt);
    expect(target('includedPaymentAmount')).toBe(payments);
  });
  it('does not turn a free renewal into a payment', () => {
    const free = explorer(
      'Memberships',
      snapshot(
        [{ membershipId: id, action: 'Renewal', amount: null, paymentId: null }],
        {},
        'History',
      ),
    ).records[0];
    expect(free.actions.map((a) => a.target.resource)).toEqual(['Membership']);
    expect(free.cells.find((c) => c.key === 'amount')?.value).toBeNull();
  });
  it('shows only ticket media identifiers and keeps the original ticket identity', () => {
    const ticket = groups(
      'Ticket',
      snapshot({
        ticket: { ticketId: id },
        attachmentIds: [id],
        captureIds: [id],
        captureUrl: 'secret',
      }),
    );
    expect(ticket.items.map((i) => i.group.title)).toEqual([
      'ticket',
      'attachmentIds',
      'captureIds',
    ]);
    expect(JSON.stringify(ticket)).not.toContain('secret');
  });
  it('rejects mixed time bases and reversed fractions without rounding away a valid bucket', () => {
    const fromUtc = '2026-12-20T01:00:00.0000001Z',
      toUtc = '2026-12-20T01:00:00.0000002Z';
    expect(validRange({ fromUtc, toUtc })).toBeTrue();
    expect(validRange({ fromUtc: toUtc, toUtc: fromUtc })).toBeFalse();
    expect(validRange({ fromUtc, toUtc, from: '2026-12-20' })).toBeFalse();
    expect(validRange({ fromUtc })).toBeFalse();
  });
  it('denies unauthorized profiles, configuration and dashboard reads without sending HTTP', () => {
    auth.hasPermission = () => false;
    expect(service.destination(entity('Employee', id))).toBeNull();
    expect(service.destination({ ...inside, resource: 'ParkingConfiguration' })).toBeNull();
    auth.canViewDashboard = false;
    service.read('Overview', {}).subscribe({ error: (e) => expect(e.status).toBe(403) });
    expect(service.destination(inside)).toBeNull();
    expect(service.destination({ ...inside, resource: 'Payments' })).toBeTruthy();
    expect(service.destination({ ...inside, resource: 'Settlements' })).toBeNull();
  });
  it('validates Cairo dates, DST boundaries, hourly and yearly limits', () => {
    expect(cairoDay(new Date('2026-07-01T21:05:00Z'))).toBe('2026-07-02');
    expect(cairoDay(new Date('2026-12-01T21:05:00Z'))).toBe('2026-12-01');
    expect(period('week', '2026-04-25').from).toBe('2026-04-19');
    expect(period('yesterday', '2026-01-01').to).toBe('2025-12-31');
    expect(validRange({ from: '2026-01-01', to: '2026-02-01', granularity: 'Hourly' })).toBeFalse();
    expect(validRange({ from: '2025-01-01', to: '2026-02-01' })).toBeFalse();
  });
  it('coalesces only affected hints, then resyncs on reconnect', fakeAsync(() => {
    const visibility = spyOnProperty(document, 'hidden', 'get').and.returnValue(false);
    const spy = jasmine.createSpy();
    const sub = TestBed.inject(Refresh).updates('FinanceTrends').subscribe(spy);
    hints.next({ affectedSections: ['Gates'] });
    tick(400);
    expect(spy).not.toHaveBeenCalled();
    hints.next({ affectedSections: ['Finance'] });
    hints.next({ affectedSections: ['Finance'] });
    tick(400);
    expect(spy).toHaveBeenCalledTimes(1);
    reconnect.next();
    expect(spy).toHaveBeenCalledTimes(2);
    visibility.and.returnValue(true);
    hints.next({ affectedSections: ['Finance'] });
    tick(400);
    expect(spy).toHaveBeenCalledTimes(2);
    visibility.and.returnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(spy).toHaveBeenCalledTimes(3);
    expect(affected('EmployeeBalances', ['CashierBalances'])).toBeTrue();
    sub.unsubscribe();
  }));
  it('cancels obsolete reads and reports a conflict without replay', () => {
    const f = TestBed.createComponent(Panel);
    f.componentRef.setInput('section', 'Tickets');
    f.componentRef.setInput('state', { q: { view: 'Inside' }, today: '2026-12-20' });
    f.detectChanges();
    const old = http.expectOne((r) => r.params.get('view') === 'Inside');
    f.componentRef.setInput('state', { q: { view: 'Active' }, today: '2026-12-20' });
    f.detectChanges();
    expect(old.cancelled).toBeTrue();
    http
      .expectOne((r) => r.params.get('view') === 'Active')
      .flush({}, { status: 409, statusText: 'Conflict' });
    expect(f.componentInstance.result().error).toBe('409');
  });
  it('keeps full, unavailable and physical capacity distinct', () => {
    const l = TestBed.inject(Labels);
    expect(l.format('totalCapacity', null)).toBe(l.t('Unavailable'));
    expect(l.format('availableAdmissionSlots', 0)).toBe('0');
    const f = TestBed.createComponent(Panel);
    f.componentRef.setInput('section', 'Overview');
    f.componentRef.setInput('state', { q: { from: '2026-12-01' }, today: '2026-12-20' });
    f.detectChanges();
    const r = http.expectOne((r) => r.url.endsWith('/overview') && !r.params.has('from'));
    r.flush(
      snapshot({
        capacity: {
          totalCapacity: 100,
          vehiclesInside: 97,
          reservedEntrySlots: 3,
          availablePhysicalSpaces: 3,
          availableAdmissionSlots: 0,
          isFull: true,
          isCapacityConfigured: true,
          occupancyPercentage: 97,
        },
      }),
    );
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain(l.t('noAdmission'));
    expect(f.componentInstance.view()?.capacity?.availablePhysicalSpaces).toBe(3);
  });
  it('marks a changed population after a drill-down and keeps its server total', () => {
    const f = TestBed.createComponent(Panel);
    f.componentRef.setInput('section', 'Tickets');
    f.componentRef.setInput('state', {
      q: { expected: '17', view: 'Inside' },
      today: '2026-12-20',
    });
    f.detectChanges();
    const req = http.expectOne(
      (r) => r.params.get('view') === 'Inside' && !r.params.has('expected'),
    );
    req.flush({
      ...snapshot([]),
      pagination: { totalItems: 16, totalPages: 1, pageNumber: 1, pageSize: 25 },
    });
    expect(f.componentInstance.view()?.changed).toBeTrue();
    expect(f.componentInstance.view()?.r.pagination?.totalItems).toBe(16);
  });
  it('preserves decimal command IDs and ignores payloads in detail views', () => {
    const view = groups(
      'GateOperation',
      snapshot({ commandId: '18446744073709551615', rawPayload: 'redacted', password: 'redacted' }),
    );
    expect(view.items[0].group.metrics.map((m) => m.value)).toEqual(['18446744073709551615']);
  });
  it('formats numeric identifiers without grouping separators and labels gate items cleanly', () => {
    const lang = TestBed.inject(LanguageService);
    const l = TestBed.inject(Labels);
    expect(l.format('controllerId', 54320)).toBe('54320');
    expect(l.format('gateNumber', 1200)).toBe('1200');
    lang.set('en');
    expect(l.t('p90Minutes')).toBe('P90 Minutes');
    lang.set('ar');
    expect(l.t('p90Minutes')).toBe('المئين ٩٠ بالدقائق');
    const view = groups('Gates', snapshot({ gates: [{ gateId: id, gateNumber: 1 }] }));
    expect(view.items.map((i) => i.group.title)).toEqual(['Gate']);
  });
  it('exposes typed dropdown options for operation and entry-request filter enums', () => {
    const opFields = filterOptions('GateOperations', {});
    expect(opFields.find((f) => f.key === 'status')?.options).toEqual([
      'Pending',
      'Published',
      'Acknowledged',
      'Completed',
      'Failed',
      'TimedOut',
      'Unknown',
    ]);
    expect(opFields.find((f) => f.key === 'operationType')?.options).toContain('LockCardButton');
    expect(opFields.find((f) => f.key === 'completionMode')?.options).toEqual([
      'Hardware',
      'Software',
    ]);
    const reqFields = filterOptions('EntryRequests', {});
    expect(reqFields.find((f) => f.key === 'status')?.options).toEqual([
      'Prepared',
      'InProgress',
      'Acknowledged',
      'AttemptFailed',
      'Issued',
    ]);
  });
  it('preserves exact asOfUtc drill-down bounds on historical occupancy points', () => {
    const asOfUtc = '2026-12-20T14:00:00Z';
    const asOf: DrillDown = {
      resource: 'Tickets',
      scope: 'AsOf',
      dateBasis: 'State',
      filters: { view: 'Inside', asOfUtc },
    };
    const point = buckets('Occupancy', {
      points: [
        {
          fromUtc: '2026-12-20T13:00:00Z',
          toUtc: asOfUtc,
          opening: 5,
          closing: 7,
          peak: 9,
          average: 6.5,
          openingDrillDown: asOf,
          closingDrillDown: asOf,
          peakDrillDown: asOf,
        },
      ],
    })[0];
    expect(service.destination(point.bars[2].target!)?.toString()).toBe(
      '/overview/Tickets?view=Inside&asOfUtc=2026-12-20T14:00:00Z',
    );
  });
  it('keeps the rendered snapshot during same-filter refresh and clears it on 403', () => {
    spyOnProperty(document, 'hidden', 'get').and.returnValue(false);
    const f = TestBed.createComponent(Panel);
    f.componentRef.setInput('section', 'Overview');
    f.componentRef.setInput('state', { q: {}, today: '2026-12-20' });
    f.detectChanges();
    http
      .expectOne((r) => r.url.endsWith('/overview'))
      .flush(snapshot({ capacity: { vehiclesInside: 4 } }));
    expect(f.componentInstance.result().snapshot).toBeTruthy();

    TestBed.inject(Refresh).manual.next();
    expect(f.componentInstance.result().loading).toBeTrue();
    expect(f.componentInstance.result().snapshot).toBeTruthy();

    http
      .expectOne((r) => r.url.endsWith('/overview'))
      .flush({}, { status: 403, statusText: 'Forbidden' });
    expect(f.componentInstance.result().error).toBe('403');
    expect(f.componentInstance.result().snapshot).toBeUndefined();
  });

  it('groups unified gate receipts by parent gateSettlementId while keeping legacy and office receipts distinct (WP L1)', () => {
    const dummyLink = { resource: 'Settlements', scope: 'Period', dateBasis: 'SettledAtUtc', filters: {} } as DrillDown;
    const grouped = groupReceiptsByLogicalSettlement([
      {
        settlementId: 'comp-parking-1',
        gateSettlementId: 'gate-settle-1',
        componentSettlementId: 'comp-parking-1',
        settledAtUtc: '2026-12-23T10:00:00Z',
        supervisorId: 'sup-1',
        lineCount: 2,
        amount: 2300,
        drillDown: dummyLink,
        supervisor: null,
        includedPayments: null,
        fullReceipt: dummyLink,
        includedPaymentCount: 2,
        includedPaymentAmount: 2300,
      },
      {
        settlementId: 'comp-mem-1',
        gateSettlementId: 'gate-settle-1',
        componentSettlementId: 'comp-mem-1',
        settledAtUtc: '2026-12-23T10:00:00Z',
        supervisorId: 'sup-1',
        lineCount: 4,
        amount: 2700,
        drillDown: dummyLink,
        supervisor: null,
        includedPayments: null,
        fullReceipt: dummyLink,
        includedPaymentCount: 4,
        includedPaymentAmount: 2700,
      },
      {
        settlementId: 'legacy-1',
        gateSettlementId: null,
        componentSettlementId: null,
        settledAtUtc: '2026-12-20T10:00:00Z',
        supervisorId: 'sup-1',
        lineCount: 1,
        amount: 500,
        drillDown: dummyLink,
        supervisor: null,
        includedPayments: null,
        fullReceipt: dummyLink,
        includedPaymentCount: 1,
        includedPaymentAmount: 500,
      },
      {
        settlementId: 'office-1',
        gateSettlementId: 'gate-settle-1',
        componentSettlementId: 'office-1',
        office: true,
        settledAtUtc: '2026-12-23T10:00:00Z',
        supervisorId: 'sup-1',
        lineCount: 1,
        amount: 800,
        drillDown: dummyLink,
        supervisor: null,
        includedPayments: null,
        fullReceipt: dummyLink,
        includedPaymentCount: 1,
        includedPaymentAmount: 800,
      },
    ]);

    expect(grouped.length).toBe(3);
    expect(grouped[0].gateSettlementId).toBe('gate-settle-1');
    expect(grouped[0].amount).toBe(5000);
    expect(grouped[0].lineCount).toBe(6);
    expect(grouped[0].componentSettlementIds).toEqual(['comp-parking-1', 'comp-mem-1']);
    expect(grouped[1].settlementId).toBe('legacy-1');
    expect(grouped[2].settlementId).toBe('office-1');
  });
});
