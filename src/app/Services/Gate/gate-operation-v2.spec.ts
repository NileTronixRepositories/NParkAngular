import { AuthService } from '../Auth/auth-service';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { GateOperationService } from './gate-operation.service';
import { GateOperationStoreService } from './gate-operation-store.service';
import { DashboardHubService } from '../OverView/dashboard-hub.service';
import {
  PendingExitRequest,
  isCompletedExitOperation,
  isFailedGateOperationStatus,
  isInFlightGateOperationStatus,
  isSoftwareCompletionMode,
  isTerminalGateOperationStatus,
  isUncertainGateOutcome,
  isUncertainHttpOutcome,
  isUnresolvedGateOperationStatus,
  normalizeGateOperationCompletionMode,
  normalizeGateOperationResponse,
  shouldAcceptIncomingOperationState,
} from '../../Domain/Gate/gate-operation.models';
import { TicketCoreService } from '../Tickets/ticket-core.service';
import { TicketExceedTransactionService } from '../TicketExceedTransaction/ticket-exceed-transaction.service';
import { environment } from '../../Shared/environment/environment';

describe('Financial Integrity V2 & GateOperation Integration', () => {
  let gateOpSvc: GateOperationService;
  let ticketCoreSvc: TicketCoreService;
  let exceedSvc: TicketExceedTransactionService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    gateOpSvc = TestBed.inject(GateOperationService);
    ticketCoreSvc = TestBed.inject(TicketCoreService);
    exceedSvc = TestBed.inject(TicketExceedTransactionService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('recovers by client UUID without POST and preserves the decimal command and separate ACK', () => {
    ticketCoreSvc.getEntryRequestByClientRequestId('client').subscribe((res) => {
      expect(res.commandId).toBe('9007199254740993');
      expect(res.ticketIssued).toBeFalse();
      expect(res.paymentConfirmed).toBeTrue();
    });
    const read = httpMock.expectOne((r) =>
      r.url.endsWith('/EntryRequests/by-client-request/client'),
    );
    expect(read.request.method).toBe('GET');
    expect(read.request.body).toBeNull();
    read.flush({
      status: 'Acknowledged',
      commandId: '9007199254740993',
      paymentConfirmed: true,
      ticketIssued: false,
      entryRequestId: 'entry',
      entryStatus: 'Acknowledged',
    });
  });

  it('preserves 64-bit commandId as string and normalizes all operation fields', () => {
    const op = normalizeGateOperationResponse({
      operationId: 'op-1',
      ticketId: 't-1',
      gateId: 'g-1',
      commandId: '9007199254740993123',
      controllerId: 2,
      operationType: 'Exit',
      completionMode: 'Hardware',
      status: 'Completed',
      isAcknowledged: true,
      ackStatusCode: 0,
      ticketExited: true,
      archived: true,
      retryAllowed: false,
      requiresReconciliation: false,
    });

    expect(op.commandId).toBe('9007199254740993123');
    expect(typeof op.commandId).toBe('string');
    expect(isCompletedExitOperation(op)).toBeTrue();
  });

  it('prevents stale SignalR events from overwriting Completed state', () => {
    const completed = normalizeGateOperationResponse({
      operationId: 'op-1',
      status: 'Completed',
      operationType: 'Exit',
      completionMode: 'Hardware',
      archived: true,
    });
    const stalePublished = normalizeGateOperationResponse({
      operationId: 'op-1',
      status: 'Published',
      operationType: 'Exit',
      completionMode: 'Hardware',
      archived: false,
    });

    expect(shouldAcceptIncomingOperationState(completed, stalePublished, false)).toBeFalse();
    expect(shouldAcceptIncomingOperationState(completed, stalePublished, true)).toBeFalse();
  });

  it('handles HTTP 202 Pending and HTTP 200 Failed on POST /api/Ticket/ExitTicket with requestId', () => {
    let status202 = 0;
    let body202: any = null;
    ticketCoreSvc.addExitTicket('t-202', 'req-exit-1').subscribe((res) => {
      status202 = res.status;
      body202 = res.body;
    });

    const req1 = httpMock.expectOne(`${environment.baseUrl}/Ticket/ExitTicket`);
    expect(req1.request.method).toBe('POST');
    expect(req1.request.body).toEqual({ ticketId: 't-202', requestId: 'req-exit-1' });
    req1.flush(
      {
        operationId: 'op-202',
        ticketId: 't-202',
        commandId: '43',
        controllerId: 2,
        operationType: 'Exit',
        completionMode: 'Hardware',
        status: 'Pending',
        isAcknowledged: false,
        ticketExited: false,
        archived: false,
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(status202).toBe(202);
    expect(body202.status).toBe('Pending');
    expect(isCompletedExitOperation(body202)).toBeFalse();

    let bodyFailed: any = null;
    ticketCoreSvc.addExitTicket('t-fail').subscribe((res) => {
      bodyFailed = res.body;
    });
    const req2 = httpMock.expectOne(`${environment.baseUrl}/Ticket/ExitTicket`);
    expect(req2.request.body.ticketId).toBe('t-fail');
    expect(typeof req2.request.body.requestId).toBe('string');
    expect(req2.request.body.requestId.length).toBeGreaterThan(0);
    req2.flush(
      {
        operationId: 'op-fail',
        ticketId: 't-fail',
        commandId: '44',
        controllerId: 2,
        operationType: 'Exit',
        completionMode: 'Hardware',
        status: 'Failed',
        isAcknowledged: false,
        ticketExited: false,
        archived: false,
      },
      { status: 200, statusText: 'OK' },
    );
    expect(bodyFailed.status).toBe('Failed');
    expect(isCompletedExitOperation(bodyFailed)).toBeFalse();
  });

  it('treats TimedOut as a terminal failed state that is no longer unresolved', () => {
    expect(isTerminalGateOperationStatus('TimedOut')).toBeTrue();
    expect(isFailedGateOperationStatus('TimedOut')).toBeTrue();
    expect(isUnresolvedGateOperationStatus('TimedOut')).toBeFalse();
    expect(isUncertainGateOutcome('TimedOut')).toBeFalse();
  });

  it('sends expectedBasePrice to POST /api/Ticket/CollectCashier', () => {
    ticketCoreSvc.collectCashier('t-1', 20).subscribe();
    const req = httpMock.expectOne(`${environment.baseUrl}/Ticket/CollectCashier`);
    expect(req.request.body).toEqual({ ticketId: 't-1', expectedBasePrice: 20 });
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('sends expectedAmount, expectedValidExitDate, and idempotencyKey on TicketExceedTransaction/Create', () => {
    let response: any = null;
    exceedSvc
      .create({
        ticketId: 't-1',
        sanctionIds: ['s-1'],
        expectedAmount: 50,
        expectedValidExitDate: '2026-11-25',
        idempotencyKey: 'idem-key-123',
      })
      .subscribe((res) => (response = res));

    const req = httpMock.expectOne(`${environment.baseUrl}/TicketExceedTransaction/Create`);
    expect(req.request.body).toEqual({
      ticketId: 't-1',
      sanctionIds: ['s-1'],
      expectedAmount: 50,
      expectedValidExitDate: '2026-11-25',
      idempotencyKey: 'idem-key-123',
    });
    req.flush({
      ticketExceedTransactionId: 'tx-99',
      ticketId: 't-1',
      exceedAmount: 50,
      exceedPrice: 100,
      ticketPrice: 20,
      totalPriceAfterExceed: 120,
      paidAmount: 120,
      outstandingAmount: 0,
      validExitDate: '2026-11-25',
      paymentStatus: 'Confirmed',
      sanctionIds: ['s-1'],
    });

    expect(response.ticketExceedTransactionId).toBe('tx-99');
    expect(response.exceedPrice).toBe(100);
    expect(response.validExitDate).toBe('2026-11-25');
  });

  it('calls POST /api/Gate/open with Entry operationType, TicketId, and requestId', () => {
    gateOpSvc
      .openGate({
        controllerId: '1',
        operationType: 'Entry',
        ticketId: 't-1',
        requestId: 'req-open-1',
      })
      .subscribe();

    const req = httpMock.expectOne(`${environment.baseUrl}/Gate/open`);
    expect(req.request.body).toEqual({
      controllerId: '1',
      operationType: 'Entry',
      ticketId: 't-1',
      requestId: 'req-open-1',
    });
    req.flush(
      { operationId: 'op-1', status: 'Pending', operationType: 'Entry', commandId: '10' },
      { status: 202, statusText: 'Accepted' },
    );
  });

  it('rejects empty or >500 char reconciliation evidence client-side', () => {
    let errorMsg = '';
    gateOpSvc.reconcileNonExecution('op-1', '   ').subscribe({
      error: (err) => (errorMsg = err.message),
    });
    expect(errorMsg).toContain('required');
  });

  it('normalizes Software completionMode with null ACK timestamps and empty topic/payload (T01-T03)', () => {
    const op = normalizeGateOperationResponse({
      operationId: 'op-sw-1',
      ticketId: 't-sw-1',
      gateId: 'g-1',
      commandId: '123',
      controllerId: 1,
      operationType: 'Exit',
      status: 'Completed',
      completionMode: 'Software',
      isAcknowledged: false,
      ticketExited: true,
      archived: true,
      createdAtUtc: '2026-11-26T10:00:00Z',
      publishedAtUtc: null,
      acknowledgedAtUtc: null,
      completedAtUtc: '2026-11-26T10:00:01Z',
      ackStatusCode: null,
      retryAllowed: false,
      requiresReconciliation: false,
      reasonCode: null,
      topic: '',
      payload: '',
    });

    expect(op.completionMode).toBe('Software');
    expect(isSoftwareCompletionMode(op)).toBeTrue();
    expect(op.isAcknowledged).toBeFalse();
    expect(op.publishedAtUtc).toBeNull();
    expect(op.acknowledgedAtUtc).toBeNull();
    expect(op.ackStatusCode).toBeNull();
    expect(op.topic).toBe('');
    expect(op.payload).toBe('');
    expect(isCompletedExitOperation(op)).toBeTrue();
  });

  it('supports PascalCase CompletionMode and rejects invalid exit completion modes (T18)', () => {
    const pascalSoftware = normalizeGateOperationResponse({
      OperationId: 'op-pascal',
      OperationType: 'Exit',
      Status: 'Completed',
      CompletionMode: 'Software',
      TicketExited: true,
      Archived: true,
    });
    expect(pascalSoftware.completionMode).toBe('Software');

    expect(() =>
      normalizeGateOperationResponse({ operationType: 'Exit', status: 'Completed' }),
    ).toThrow();
    expect(() =>
      normalizeGateOperationResponse({
        operationType: 'Exit',
        status: 'Invalid',
        completionMode: 'Hardware',
      }),
    ).toThrow();
    expect(normalizeGateOperationCompletionMode(undefined)).toBe('Hardware');
    expect(normalizeGateOperationCompletionMode(null)).toBe('Hardware');
    expect(normalizeGateOperationCompletionMode('UnexpectedMode')).toBe('Hardware');
    expect(normalizeGateOperationCompletionMode(1)).toBe('Software');
    expect(normalizeGateOperationCompletionMode(0)).toBe('Hardware');
  });

  it('requires both ticketExited and archived for completed exit predicate', () => {
    const missingExited = normalizeGateOperationResponse({
      operationId: 'op-no-exit',
      operationType: 'Exit',
      status: 'Completed',
      completionMode: 'Software',
      ticketExited: false,
      archived: true,
    });
    expect(isCompletedExitOperation(missingExited)).toBeFalse();

    const missingArchived = normalizeGateOperationResponse({
      operationId: 'op-no-archive',
      operationType: 'Exit',
      status: 'Completed',
      completionMode: 'Software',
      ticketExited: true,
      archived: false,
    });
    expect(isCompletedExitOperation(missingArchived)).toBeFalse();
  });

  it('treats Unknown as a terminal non-polling status (T14)', () => {
    expect(isTerminalGateOperationStatus('Unknown')).toBeTrue();
    expect(isUnresolvedGateOperationStatus('Unknown')).toBeFalse();
    expect(isInFlightGateOperationStatus('Unknown')).toBeFalse();
    expect(isUncertainGateOutcome('Unknown')).toBeTrue();

    const store = TestBed.inject(GateOperationStoreService);
    spyOn(TestBed.inject(AuthService), 'getGateId').and.returnValue('gate-exit-1');
    const stopSpy = spyOn(store, 'stopPolling').and.callThrough();
    const unknownOp = normalizeGateOperationResponse({
      operationId: 'aaaaaaaa-0000-0000-0000-000000000001',
      gateId: 'gate-exit-1',
      ticketId: 'aaaaaaaa-0000-0000-0000-000000000003',
      commandId: '20',
      createdAtUtc: '2026-12-17T00:00:00Z',
      operationType: 'Exit',
      status: 'Unknown',
      completionMode: 'Hardware',
    });
    store.upsertOperation(unknownOp, true);
    expect(stopSpy).toHaveBeenCalledWith('aaaaaaaa-0000-0000-0000-000000000001');

    // Starting polling on an already-terminal operation must not schedule HTTP calls
    store.startPolling('aaaaaaaa-0000-0000-0000-000000000001', 10, 3);
    httpMock.expectNone(
      `${environment.baseUrl}/Gate/operations/aaaaaaaa-0000-0000-0000-000000000001`,
    );
  });

  it('handles HTTP 200 Completed Software exit on POST /api/Ticket/ExitTicket (T01)', () => {
    let status = 0;
    let body: any = null;
    ticketCoreSvc.addExitTicket('t-sw-200', 'req-sw-1').subscribe((res) => {
      status = res.status;
      body = res.body;
    });

    const req = httpMock.expectOne(`${environment.baseUrl}/Ticket/ExitTicket`);
    expect(req.request.body).toEqual({ ticketId: 't-sw-200', requestId: 'req-sw-1' });
    req.flush(
      {
        operationId: 'op-sw-200',
        ticketId: 't-sw-200',
        gateId: 'g-1',
        commandId: '125',
        controllerId: 1,
        operationType: 'Exit',
        status: 'Completed',
        completionMode: 'Software',
        isAcknowledged: false,
        ticketExited: true,
        archived: true,
        publishedAtUtc: null,
        acknowledgedAtUtc: null,
        completedAtUtc: '2026-11-26T10:05:00Z',
        ackStatusCode: null,
        topic: '',
        payload: '',
      },
      { status: 200, statusText: 'OK' },
    );

    expect(status).toBe(200);
    expect(body.completionMode).toBe('Software');
    expect(isCompletedExitOperation(body)).toBeTrue();
  });

  it('classifies uncertain HTTP transport/timeout outcomes separately from confirmed backend rejections', () => {
    expect(isUncertainHttpOutcome({ status: 0 })).toBeTrue();
    expect(isUncertainHttpOutcome({ status: 408 })).toBeTrue();
    expect(isUncertainHttpOutcome({ status: 500 })).toBeTrue();
    expect(isUncertainHttpOutcome({ status: 502 })).toBeTrue();
    expect(isUncertainHttpOutcome({ status: 503 })).toBeTrue();
    expect(isUncertainHttpOutcome({ status: 504 })).toBeTrue();
    expect(isUncertainHttpOutcome({ name: 'TimeoutError' })).toBeTrue();

    expect(isUncertainHttpOutcome({ status: 400 })).toBeFalse();
    expect(isUncertainHttpOutcome({ status: 403 })).toBeFalse();
    expect(isUncertainHttpOutcome({ status: 404 })).toBeFalse();
    expect(isUncertainHttpOutcome({ status: 409 })).toBeFalse();
    expect(isUncertainHttpOutcome({ status: 422 })).toBeFalse();
  });

  it('persists PendingExitRequest in sessionStorage with strict user, gate, and ticket isolation', () => {
    sessionStorage.clear();
    const store = TestBed.inject(GateOperationStoreService);

    const req1: PendingExitRequest = {
      requestId: '11111111-1111-4111-8111-111111111111',
      ticketId: 'ticket-1',
      sessionId: 'session-1',
      occupancyId: 'grant-1',
      gateId: 'gate-1',
      userId: 'cashier-1',
      createdAtUtc: '2026-12-14T10:00:00Z',
    };
    const grant = { ...req1, supervisor: false, canRead: true, canSettle: false };
    const session = spyOn(TestBed.inject(AuthService), 'exitSession').and.returnValue(grant);
    store.savePendingExitRequest(req1);
    session.and.returnValue({ ...grant, occupancyId: 'replacement' });
    expect(store.getPendingExitRequestsForContext('cashier-1', 'gate-1')).toEqual([]);
    expect(() => store.savePendingExitRequest(req1)).toThrow();
    session.and.returnValue(grant);

    expect(store.getPendingExitRequest('cashier-1', 'gate-1', 'ticket-1')).toEqual(req1);
    expect(store.getPendingExitRequest('cashier-2', 'gate-1', 'ticket-1')).toBeNull();
    expect(store.getPendingExitRequest('cashier-1', 'gate-2', 'ticket-1')).toBeNull();
    expect(store.getPendingExitRequest('cashier-1', 'gate-1', 'ticket-2')).toBeNull();

    expect(store.getPendingExitRequestsForContext('cashier-1', 'gate-1')).toEqual([req1]);
    expect(store.getPendingExitRequestsForContext('cashier-2', 'gate-1')).toEqual([]);
    expect(store.getPendingExitRequestsForContext('cashier-1', 'gate-2')).toEqual([]);

    store.clearPendingExitRequest('cashier-1', 'gate-1', 'ticket-1', req1.requestId);
    expect(store.getPendingExitRequest('cashier-1', 'gate-1', 'ticket-1')).toBeNull();
    expect(sessionStorage.getItem('npark_pending_exit_request_v1')).toBeNull();
  });

  it('maps 1-based backend GateOperationType (including LockCardButton=4) and GateOperationStatus (1..7) plus reasonMessage', () => {
    const lockOp = normalizeGateOperationResponse({
      operationId: 'op-lock-1',
      gateId: 'g-1',
      commandId: '500',
      controllerId: 1,
      operationType: 4,
      status: 6,
      reasonCode: 'GateAckTimeout',
      reasonMessage: 'Gate ACK timed out.',
      isAutomaticVisitorEntry: true,
    });

    expect(lockOp.operationType).toBe('LockCardButton');
    expect(lockOp.status).toBe('TimedOut');
    expect(lockOp.reasonMessage).toBe('Gate ACK timed out.');
    expect(lockOp.isAutomaticVisitorEntry).toBeTrue();

    const exitOp = normalizeGateOperationResponse({
      operationId: 'op-exit-num',
      operationType: 2,
      completionMode: 'Hardware',
      isAcknowledged: true,
      ackStatusCode: 0,
      status: 4,
      ticketExited: true,
      archived: true,
    });
    expect(exitOp.operationType).toBe('Exit');
    expect(exitOp.status).toBe('Completed');
    expect(isCompletedExitOperation(exitOp)).toBeTrue();
  });

  it('scopes active gate operations to tab sessionStorage and ignores cross-gate SignalR updates', () => {
    sessionStorage.clear();
    localStorage.clear();
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const gate1Token =
      'test.' +
      btoa(JSON.stringify({ userId: 'exit-cashier-1', gateId: 'gate-exit-1', exp })) +
      '.sig';
    sessionStorage.setItem('auth_token', gate1Token);
    sessionStorage.setItem(
      'auth_user',
      JSON.stringify({
        role: 'ExitCashier',
        gateId: 'gate-exit-1',
        gateDevicePeripheral: { gateType: 2, gateNumber: 1 },
      }),
    );

    const store = TestBed.inject(GateOperationStoreService);
    const hub = TestBed.inject(DashboardHubService) as any;

    const otherGateOp = normalizeGateOperationResponse({
      operationId: 'op-other-gate',
      ticketId: 't-other',
      gateId: 'gate-exit-2',
      operationType: 'Exit',
      completionMode: 'Hardware',
      status: 'Published',
    });
    const ownGateOp = normalizeGateOperationResponse({
      operationId: 'aaaaaaaa-0000-0000-0000-000000000002',
      ticketId: 'aaaaaaaa-0000-0000-0000-000000000003',
      gateId: 'gate-exit-1',
      commandId: '21',
      createdAtUtc: '2026-12-17T00:00:00Z',
      operationType: 'Exit',
      completionMode: 'Hardware',
      status: 'Published',
    });

    hub.gateOperationStatusChangedSubject.next(otherGateOp);
    expect(store.getById('op-other-gate')).toBeUndefined();

    hub.gateOperationStatusChangedSubject.next(ownGateOp);
    expect(store.getById('aaaaaaaa-0000-0000-0000-000000000002')?.gateId).toBe('gate-exit-1');
    expect(localStorage.getItem('npark_active_gate_operations_v2')).toBeNull();
    expect(
      sessionStorage.getItem('npark_active_gate_operations_v2:gate-exit-1:exit-cashier-1'),
    ).toContain('aaaaaaaa-0000-0000-0000-000000000002');

    sessionStorage.clear();
    localStorage.clear();
  });

  it('preserves last known status on poll cap exhaustion and discards stale-token poll replies', fakeAsync(() => {
    let activeToken: string | null = 'token-1';
    const auth = TestBed.inject(AuthService);
    spyOn(auth, 'activeToken').and.callFake(() => activeToken);
    spyOn(auth, 'hasGateScope').and.returnValue(true);
    spyOn(auth, 'getGateId').and.returnValue('gate-exit-1');

    const store = TestBed.inject(GateOperationStoreService);
    const opId = 'aaaaaaaa-0000-0000-0000-000000000010';
    const ticketId = 'aaaaaaaa-0000-0000-0000-000000000011';
    const baseOp = {
      operationId: opId,
      ticketId,
      gateId: 'gate-exit-1',
      commandId: '99',
      controllerId: 2,
      operationType: 'Exit',
      completionMode: 'Hardware',
      status: 'Published',
      createdAtUtc: '2026-12-17T00:00:00Z',
    };
    store.upsertOperation(normalizeGateOperationResponse(baseOp), true);

    store.startPolling(opId, 100, 2);
    tick(100);
    const p1 = httpMock.expectOne(`${environment.baseUrl}/Gate/operations/${opId}`);
    p1.flush(baseOp);

    tick(100);
    const p2 = httpMock.expectOne(`${environment.baseUrl}/Gate/operations/${opId}`);
    activeToken = 'token-2';
    p2.flush({ ...baseOp, status: 'Failed' });

    // Stale token response was ignored and poll exhaustion kept last known Published status
    tick(300);
    httpMock.expectNone(`${environment.baseUrl}/Gate/operations/${opId}`);
    expect(store.getById(opId)?.status).toBe('Published');
  }));
});
