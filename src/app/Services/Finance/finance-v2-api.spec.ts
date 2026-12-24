import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { isPaymentSelectableForParkingSettlement } from '../../Domain/finance/finance.models';
import { FinanceService } from './finance.service';
import { TicketsServices } from '../Tickets/tickets-services';
import { AuthService } from '../Auth/auth-service';
import { GateType } from '../../Domain/Auth/auth.models';

describe('Finance V2 API Service & Strict Customer Payment Contracts', () => {
  let financeSvc: FinanceService;
  let ticketsSvc: TicketsServices;
  let authSvc: AuthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    financeSvc = TestBed.inject(FinanceService);
    ticketsSvc = TestBed.inject(TicketsServices);
    authSvc = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('requests all dates, asserts the gate and rejects cross-gate balances', () => {
    const error = jasmine.createSpy();
    financeSvc.getGateOutstandingBalance('a', 2, 'cashier').subscribe({ error });
    const req = httpMock.expectOne((r) => r.url.endsWith('/Finance/gate-outstanding-balance'));
    expect(req.request.method).toBe('GET');
    expect(req.request.params.toString()).toBe(
      'gateId=a&pageNumber=2&pageSize=25&employeeUserId=cashier',
    );
    req.flush({ gateId: 'b', totalOutstandingAmount: 100 });
    expect(error).toHaveBeenCalled();
  });

  it('requests current parking balances and restricts dated cohorts to unsettled sources', () => {
    const gateId = 'gate-a';
    for (const dated of [false, true]) {
      financeSvc
        .getEmployeeBalances(
          { gateId, from: dated ? '2026-12-01' : undefined },
          { token: 'isolated' },
        )
        .subscribe((page) => expect(page.pagination.totalItems).toBe(75));
      const req = httpMock.expectOne((r) => r.url.endsWith('/Finance/balances'));
      const q = req.request.params;
      expect(q.get('parkingOnly')).toBe('true');
      expect(q.get('paymentGateId')).toBe(gateId);
      expect(q.get('view')).toBe(dated ? 'Period' : 'Current');
      expect(q.get('settlementStatus')).toBe(dated ? 'Unsettled' : null);
      expect(req.request.headers.get('Authorization')).toBe('Bearer isolated');
      req.flush({
        metadata: { dataStatus: 'Partial', accessScope: 'Gate', scopeGateId: gateId },
        data: [],
        pagination: { totalItems: 75 },
        totals: { unsettledAmount: 120 },
      });
    }
  });

  it('blocks unresolved and ambiguous selections and permits undated sources to reach preview', () => {
    financeSvc.getUnsettledPayments({ employeeUserId: 'a' }).subscribe((page) => {
      expect(page.data.map((row) => isPaymentSelectableForParkingSettlement(row))).toEqual([
        true,
        false,
        false,
        false,
      ]);
      expect(page.data[0].paymentConfirmedAtUtc).toBeNull();
    });
    const req = httpMock.expectOne((r) => r.url.endsWith('/Finance/payments/explorer'));
    expect(req.request.params.get('cashierId')).toBe('a');
    expect(req.request.params.get('settlementStatus')).toBe('Unsettled');
    req.flush({
      metadata: { dataStatus: 'Partial' },
      pagination: { totalItems: 4 },
      totals: { unsettledAmount: 50 },
      data: ['Unsettled', 'Unresolved', 'Settled', 'Unsettled'].map((settlementStatus, i) => ({
        category: 'Base',
        sourceRecordId: String(i),
        cashierId: 'a',
        paymentGateId: 'b',
        amount: 20,
        ambiguous: i === 3,
        confirmedAtUtc: null,
        settlementStatus,
      })),
    });
  });

  it('validates date range (from <= to, to < 9999-12-31) and page bounds before issuing HTTP requests', () => {
    let err1: any = null;
    financeSvc.getUnsettledPayments({ from: '2026-12-16', to: '2026-12-15' }).subscribe({
      error: (e) => (err1 = e),
    });
    expect(err1).toBeTruthy();

    let err2: any = null;
    financeSvc.getUnsettledPayments({ to: '9999-12-31' }).subscribe({
      error: (e) => (err2 = e),
    });
    expect(err2).toBeTruthy();

    let err3: any = null;
    financeSvc.getUnsettledPayments({ pageSize: 101 }).subscribe({
      error: (e) => (err3 = e),
    });
    expect(err3).toBeTruthy();
  });

  it('supports POST preview, POST confirmation, GET history, GET by id, GET by-request with isolated temporary supervisor token', () => {
    // Active cashier token must NOT be overwritten
    sessionStorage.setItem('auth_token', 'cashier-jwt-token');

    const tempToken = 'temp-supervisor-jwt';
    financeSvc
      .previewSettlement(
        {
          employeeUserId: 'emp-1',
          items: [
            { category: 'Base', sourceRecordId: 'ticket-1' },
            { category: 'Sanction', sourceRecordId: 'tx-1' },
          ],
        },
        { token: tempToken },
      )
      .subscribe();

    const prevReq = httpMock.expectOne((r) => r.url.endsWith('/Finance/settlements/preview'));
    expect(prevReq.request.headers.get('Authorization')).toBe(`Bearer ${tempToken}`);
    expect(prevReq.request.body).toEqual({
      employeeUserId: 'emp-1',
      items: [
        { category: 'Base', sourceRecordId: 'ticket-1' },
        { category: 'Sanction', sourceRecordId: 'tx-1' },
      ],
    });
    prevReq.flush({
      employeeUserId: 'emp-1',
      gateId: 'gate-1',
      eligible: true,
      transactionCount: 2,
      totalAmount: 55,
      items: [],
      unavailable: [],
      alreadySettled: [],
    });

    financeSvc
      .confirmSettlement(
        {
          requestId: 'req-uuid-1',
          employeeUserId: 'emp-1',
          items: [{ category: 'Base', sourceRecordId: 'ticket-1' }],
          expectedTotalAmount: 30,
        },
        { token: tempToken },
      )
      .subscribe();
    const confReq = httpMock.expectOne((r) => r.url.endsWith('/Finance/settlements'));
    expect(confReq.request.method).toBe('POST');
    expect(confReq.request.headers.get('Authorization')).toBe(`Bearer ${tempToken}`);
    confReq.flush({
      settlementId: 'set-1',
      requestId: 'req-uuid-1',
      supervisorUserId: 'sup-1',
      employeeUserId: 'emp-1',
      gateId: 'gate-1',
      settledAtUtc: '2026-12-15T08:00:00Z',
      businessDate: '2026-12-15',
      transactionCount: 1,
      totalAmount: 30,
      items: [],
    });

    financeSvc
      .getSettlements({ from: '2026-12-15', to: '2026-12-15' }, { token: tempToken })
      .subscribe();
    const listReq = httpMock.expectOne((r) => r.url.endsWith('/Finance/settlements'));
    expect(listReq.request.method).toBe('GET');
    listReq.flush({
      pageNumber: 1,
      pageSize: 25,
      totalItems: 1,
      totalAmount: 30,
      transactionCount: 1,
      data: [],
    });

    financeSvc.getSettlementById('set-1', { token: tempToken }).subscribe();
    const idReq = httpMock.expectOne((r) => r.url.endsWith('/Finance/settlements/set-1'));
    idReq.flush({ settlementId: 'set-1', requestId: 'req-uuid-1', items: [] });

    financeSvc.getSettlementByRequestId('req-uuid-1', { token: tempToken }).subscribe();
    const byReq = httpMock.expectOne((r) =>
      r.url.endsWith('/Finance/settlements/by-request/req-uuid-1'),
    );
    byReq.flush({ settlementId: 'set-1', requestId: 'req-uuid-1', items: [] });

    // Cashier session remained untouched
    expect(authSvc.token).toBe('cashier-jwt-token');
  });

  it('rejects an expired temporary supervisor token without touching the cashier', () => {
    sessionStorage.setItem('auth_token', 'cashier-jwt-token');
    const error = jasmine.createSpy();
    financeSvc
      .authenticateSupervisorForGate({
        userName: 'SupervisorOne',
        password: 'test-only',
        gateType: GateType.Exit,
        gateNumber: 2,
      })
      .subscribe({ error });
    const payload = btoa(JSON.stringify({ userId: 'sup-1', exp: 1, gateId: 'g1' }));
    httpMock
      .expectOne((r) => r.url.endsWith('/auth/SuperVisorLogin'))
      .flush({
        token: `test.${payload}.sig`,
        roleName: 'Supervisor',
        permissions: [],
      });
    expect(error).toHaveBeenCalled();
    expect(authSvc.token).toBe('cashier-jwt-token');
  });

  it('authenticates temporary supervisor via SuperVisorLogin without overwriting cashier session', () => {
    sessionStorage.setItem('auth_token', 'cashier-jwt-token');
    const fakePayload = btoa(
      JSON.stringify({
        sub: 'sup-guid-1',
        exp: Math.floor(Date.now() / 1000) + 3600,
        unique_name: 'SupervisorOne',
        role: 'Supervisor',
        gateId: 'gate-exit-2',
        permission: ['CollectTickets'],
      }),
    );
    const fakeJwt = `eyJhbGciOiJIUzI1NiJ9.${fakePayload}.sig`;

    let session: any = null;
    financeSvc
      .authenticateSupervisorForGate({
        userName: 'SupervisorOne',
        password: 'secret',
        gateType: GateType.Exit,
        gateNumber: 2,
      })
      .subscribe((s) => (session = s));

    const req = httpMock.expectOne((r) => r.url.endsWith('/auth/SuperVisorLogin'));
    req.flush({ token: fakeJwt, roleName: 'Supervisor', permissions: ['CollectTickets'] });

    expect(session.supervisorUserId).toBe('sup-guid-1');
    expect(session.gateId).toBe('gate-exit-2');
    expect(authSvc.token).toBe('cashier-jwt-token');
  });

  it('AddTicketV2 sends ExpectedBasePrice (including explicit 0, without trailing .00 on whole numbers) in Entrance mode and omits tariff/amount in Exit mode', () => {
    // 1. Entrance Pricing with explicit 0 (free entrance tariff)
    ticketsSvc
      .addTicketV2({
        clientRequestId: 'req-free-1',
        isSubscriber: false,
        vehicleNumber: 'ABC 123',
        pricingSchemaId: 'free-schema-1',
        expectedBasePrice: 0,
      })
      .subscribe();

    const freeReq = httpMock.expectOne((r) => r.url.endsWith('/Ticket/AddTicketV2'));
    const freeForm = freeReq.request.body as FormData;
    expect(freeForm.get('ClientRequestId')).toBe('req-free-1');
    expect(freeForm.get('PricingSchemaId')).toBe('free-schema-1');
    expect(freeForm.get('ExpectedBasePrice')).toBe('0');
    freeReq.flush(
      { entryRequestId: 'er-1', status: 'Pending', entryStatus: 'InProgress' },
      { status: 202, statusText: 'Accepted' },
    );

    // 2. Entrance Pricing with whole number and decimal amounts
    ticketsSvc
      .addTicketV2({
        clientRequestId: 'req-whole-1',
        isSubscriber: false,
        vehicleNumber: 'DEF 456',
        pricingSchemaId: 'paid-schema-1',
        expectedBasePrice: 10,
      })
      .subscribe();

    const wholeReq = httpMock.expectOne((r) => r.url.endsWith('/Ticket/AddTicketV2'));
    expect((wholeReq.request.body as FormData).get('ExpectedBasePrice')).toBe('10');
    wholeReq.flush(
      { entryRequestId: 'er-whole', status: 'Pending', entryStatus: 'InProgress' },
      { status: 202, statusText: 'Accepted' },
    );

    ticketsSvc
      .addTicketV2({
        clientRequestId: 'req-frac-1',
        isSubscriber: false,
        vehicleNumber: 'GHI 789',
        pricingSchemaId: 'paid-schema-2',
        expectedBasePrice: 10.25,
      })
      .subscribe();

    const fracReq = httpMock.expectOne((r) => r.url.endsWith('/Ticket/AddTicketV2'));
    expect((fracReq.request.body as FormData).get('ExpectedBasePrice')).toBe('10.25');
    fracReq.flush(
      { entryRequestId: 'er-frac', status: 'Pending', entryStatus: 'InProgress' },
      { status: 202, statusText: 'Accepted' },
    );

    // 3. Exit Pricing omits PricingSchemaId and ExpectedBasePrice
    ticketsSvc
      .addTicketV2({
        clientRequestId: 'req-exit-1',
        isSubscriber: false,
        vehicleNumber: 'XYZ 999',
      })
      .subscribe();

    const exitReq = httpMock.expectOne((r) => r.url.endsWith('/Ticket/AddTicketV2'));
    const exitForm = exitReq.request.body as FormData;
    expect(exitForm.get('PricingSchemaId')).toBeNull();
    expect(exitForm.get('ExpectedBasePrice')).toBeNull();
    exitReq.flush(
      { entryRequestId: 'er-2', status: 'Pending', entryStatus: 'InProgress' },
      { status: 202, statusText: 'Accepted' },
    );
  });

  it('CollectCashierV2 handles HTTP 204 and explicit zero, rejects negative/overprecision amounts, and VerifyBasePayment normalizes Archive receipts', () => {
    let ok = false;
    ticketsSvc.collectCashierV2('ticket-free-1', 0).subscribe((res) => (ok = res));
    const zeroReq = httpMock.expectOne((r) => r.url.endsWith('/Ticket/CollectCashierV2'));
    expect(zeroReq.request.body).toEqual({ ticketId: 'ticket-free-1', expectedBasePrice: 0 });
    zeroReq.flush(null, { status: 204, statusText: 'No Content' });
    expect(ok).toBeTrue();

    let badErr: any = null;
    ticketsSvc.collectCashierV2('ticket-1', -5).subscribe({ error: (e) => (badErr = e) });
    expect(badErr).toBeTruthy();

    let overPrecisionErr: any = null;
    ticketsSvc.collectCashierV2('ticket-1', 10.123).subscribe({
      error: (e) => (overPrecisionErr = e),
    });
    expect(overPrecisionErr).toBeTruthy();

    let receipt: any = null;
    ticketsSvc.verifyBasePayment('ticket-arc-1', 30).subscribe((r) => (receipt = r));
    const verifyReq = httpMock.expectOne((r) => r.url.endsWith('/Ticket/VerifyBasePayment'));
    expect(verifyReq.request.body).toEqual({ ticketId: 'ticket-arc-1', expectedBasePrice: 30 });
    verifyReq.flush({
      ticketId: 'ticket-arc-1',
      status: 'Confirmed',
      source: 'Archive',
      amount: 30,
      cashierId: 'cashier-1',
      gateId: 'gate-exit-1',
      paymentConfirmedAtUtc: '2026-12-15T07:00:00Z',
      pricingMode: 'Exit',
    });
    expect(receipt.source).toBe('Archive');
    expect(receipt.status).toBe('Confirmed');
    expect(receipt.amount).toBe(30);
  });

  it('requires 204 and rejects incomplete confirmation evidence', () => {
    const failure = jasmine.createSpy('unconfirmed');
    ticketsSvc.collectCashierV2('target', 25).subscribe({ error: failure });
    httpMock.expectOne((r) => r.url.endsWith('/CollectCashierV2')).flush({});
    ticketsSvc.verifyBasePayment('target', 25).subscribe({ error: failure });
    httpMock
      .expectOne((r) => r.url.endsWith('/VerifyBasePayment'))
      .flush({
        ticketId: 'target',
        amount: 25,
        source: 'Ticket',
        cashierId: 'user',
        gateId: 'gate',
        pricingMode: 'Exit',
        paymentConfirmedAtUtc: '2026-12-15T07:00:00Z',
      });
    expect(failure).toHaveBeenCalledTimes(2);
  });

  it('supports unified whole-drawer gate settlement preview, confirmation, history, by-id, and by-request endpoints (WP H, I)', () => {
    sessionStorage.setItem('auth_token', 'cashier-jwt-token');
    const tempToken = 'temp-supervisor-jwt';

    let preview: any = null;
    financeSvc.previewGateSettlement({ token: tempToken }).subscribe((p) => (preview = p));
    const prevReq = httpMock.expectOne((r) => r.url.endsWith('/Finance/gate-settlements/preview'));
    expect(prevReq.request.method).toBe('POST');
    expect(prevReq.request.body).toEqual({});
    expect(prevReq.request.headers.get('Authorization')).toBe(`Bearer ${tempToken}`);
    prevReq.flush({
      gateId: 'gate-1',
      currency: 'EGP',
      totalOutstandingAmount: 5000,
      totalPaymentCount: 6,
      transactionCount: 6,
      baseAmount: 2300,
      baseCount: 2,
      sanctionAmount: 0,
      sanctionCount: 0,
      membershipAmount: 2700,
      membershipCount: 4,
      newMembershipAmount: 1800,
      newMembershipCount: 2,
      renewalAmount: 900,
      renewalCount: 2,
      settlementEligibleAmount: 5000,
      settlementEligibleCount: 6,
      reviewAmount: 0,
      reviewCount: 0,
      employees: [],
      canSettle: true,
      blockingReasons: [],
      snapshotToken: 'snap-5000',
    });
    expect(preview.canSettle).toBeTrue();
    expect(preview.snapshotToken).toBe('snap-5000');

    let receipt: any = null;
    financeSvc
      .confirmGateSettlement(
        {
          requestId: '0c6eecbb-09ef-4375-9208-4e67e5429af2',
          expectedTotalAmount: 5000,
          snapshotToken: 'snap-5000',
        },
        { token: tempToken },
      )
      .subscribe((r) => (receipt = r));
    const confReq = httpMock.expectOne((r) => r.url.endsWith('/Finance/gate-settlements'));
    expect(confReq.request.method).toBe('POST');
    expect(confReq.request.body).toEqual({
      requestId: '0c6eecbb-09ef-4375-9208-4e67e5429af2',
      expectedTotalAmount: 5000,
      snapshotToken: 'snap-5000',
    });
    confReq.flush({
      gateSettlementId: 'gs-1',
      requestId: '0c6eecbb-09ef-4375-9208-4e67e5429af2',
      gateId: 'gate-1',
      supervisorUserId: 'sup-1',
      supervisorName: 'Ahmed',
      settledAtUtc: '2026-12-23T10:00:00Z',
      businessDate: '2026-12-23',
      currency: 'EGP',
      totalAmount: 5000,
      transactionCount: 6,
      baseAmount: 2300,
      baseCount: 2,
      sanctionAmount: 0,
      sanctionCount: 0,
      membershipAmount: 2700,
      membershipCount: 4,
      newMembershipAmount: 1800,
      newMembershipCount: 2,
      renewalAmount: 900,
      renewalCount: 2,
      settlementEligibleCount: 6,
      reviewCount: 0,
      employees: [],
      parkingSettlementIds: ['ps-1'],
      membershipSettlementIds: ['ms-1'],
      items: [],
    });
    expect(receipt.gateSettlementId).toBe('gs-1');

    financeSvc
      .getGateSettlements({ pageNumber: 1, pageSize: 25, from: '2026-12-01', to: '2026-12-23' }, { token: tempToken })
      .subscribe();
    const histReq = httpMock.expectOne((r) => r.url.endsWith('/Finance/gate-settlements'));
    expect(histReq.request.method).toBe('GET');
    expect(histReq.request.params.get('from')).toBe('2026-12-01');
    histReq.flush({ pageNumber: 1, pageSize: 25, totalItems: 1, totalAmount: 5000, transactionCount: 6, data: [] });

    financeSvc.getGateSettlementById('gs-1', { token: tempToken }).subscribe();
    httpMock
      .expectOne((r) => r.url.endsWith('/Finance/gate-settlements/gs-1'))
      .flush({ gateSettlementId: 'gs-1', requestId: '0c6eecbb-09ef-4375-9208-4e67e5429af2', items: [] });

    financeSvc
      .getGateSettlementByRequestId('0c6eecbb-09ef-4375-9208-4e67e5429af2', { token: tempToken })
      .subscribe();
    httpMock
      .expectOne((r) =>
        r.url.endsWith('/Finance/gate-settlements/by-request/0c6eecbb-09ef-4375-9208-4e67e5429af2'),
      )
      .flush({ gateSettlementId: 'gs-1', requestId: '0c6eecbb-09ef-4375-9208-4e67e5429af2', items: [] });

    expect(authSvc.token).toBe('cashier-jwt-token');
  });
});
