import {
  ComponentFixture,
  TestBed,
  fakeAsync,
  tick,
  discardPeriodicTasks,
} from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject, of } from 'rxjs';
import { ExitgateComponent } from './exitgate-component';
import { ExitValidationBlockComponent } from './exit-validation-block-component/exit-validation-block-component';
import { EXITGATE_I18N } from './exitgate.i18n';
import { I18N_DICT } from '../../Services/i18n/i18n.tokens';
import { TicketDto } from '../../Domain/tickets/tickets.model';
import { AuthService } from '../../Services/Auth/auth-service';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { LprSignalRService } from '../../Services/Gate/lpr-signalr.service';
import { ScanHubService } from '../../Services/Gate/scan-hub.service';
import { LocalHealthService } from '../../Services/Gate/local-health.service';
import { SanctionService } from '../../Services/Sanction/sanction.service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { normalizeGateOperationResponse } from '../../Domain/Gate/gate-operation.models';

describe('Exit V2 operational integration', () => {
  const gateId = crypto.randomUUID(),
    ticketId = crypto.randomUUID(),
    userId = crypto.randomUUID();
  const capture = (mode: 'Backend' | 'Frontend' = 'Backend', id = crypto.randomUUID()) => ({
    gateId,
    ticketId,
    captureId: id,
    vehicleNumber: 'A B 12',
    vehicleNumberKey: 'AB12',
    automationMode: mode,
    disposition: (mode + 'Accepted') as 'BackendAccepted' | 'FrontendAccepted',
  });
  const operation = (
    id: string,
    status = 'Published',
    commandId = '9007199254740993',
    source = 'Lpr',
  ) =>
    normalizeGateOperationResponse({
      operationId: id,
      gateId,
      ticketId,
      status,
      commandId,
      source,
      controllerId: 2,
      captureId: source === 'Lpr' ? id : null,
      operationType: 'Exit',
      completionMode: 'Hardware',
      createdAtUtc: '2026-12-16T07:00:00Z',
      ticketExited: status === 'Completed',
      archived: status === 'Completed',
      isAcknowledged: ['Completed', 'Acknowledged'].includes(status),
      ackStatusCode: 0,
      retryAllowed: status === 'Acknowledged',
    });
  let fixture: ComponentFixture<ExitgateComponent>,
    page: ExitgateComponent,
    http: HttpTestingController;
  let token: string, events: Record<string, Subject<any>>, supervisor: boolean;
  const request = (path: string) => http.expectOne((req) => req.url.endsWith('/' + path));
  const ready = (mode = 'Backend', hardware = true, history: any[] = []) => {
    fixture.detectChanges();
    request('connection-info').flush({
      gateId,
      gateType: 2,
      lprAutomationMode: mode,
      enableExitGateMqtt: hardware,
      controlIp: '2',
    });
    request('Operational').flush({ gateId, priceType: 1 });
    if (page.gateConnectionInfo) request('operations').flush(history);
  };
  const validate = () => {
    page.onValidateExitByText('00076541');
    request('validate-exit-by-text').flush({ ticketId, isValidForExit: true });
    return request('ExitTicket');
  };

  beforeEach(() => {
    token = 'first';
    supervisor = false;
    sessionStorage.clear();
    localStorage.clear();
    events = {};
    for (const name of [
      'vehicleDetected$',
      'exitProcessed$',
      'mqttCaptureDetected$',
      'sessionChanged$',
      'gateOperationStatusChanged$',
      'activeTicketsChanged$',
      'gateBalanceChanged$',
      'ticketAdded$',
      'ticketExited$',
      'reconnected$',
    ]) {
      events[name] = new Subject();
    }
    const hub = {
      ...events,
      state: () => 'Connected',
      start: async () => {},
      stop: async () => {},
    };
    TestBed.configureTestingModule({
      imports: [ExitgateComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: {
            get token() {
              return token;
            },
            activeToken: () => token,
            userId,
            getGateData: () => ({ gateType: 2, gateNumber: 2 }),
            getGateId: () => gateId,
            hasGateScope: () => true,
            sessionChanged$: events['sessionChanged$'],
            exitSession: () => ({
              gateId,
              userId,
              sessionId: 'session',
              occupancyId: 'grant',
              supervisor,
              canRead: true,
              canSettle: supervisor,
            }),
          },
        },
        { provide: DashboardHubService, useValue: hub },
        { provide: LprSignalRService, useValue: hub },
        {
          provide: ScanHubService,
          useValue: { ...hub, joinStation: () => {}, scan$: new Subject() },
        },
        { provide: SanctionService, useValue: { getAll: () => of([]) } },
        { provide: LocalHealthService, useValue: { checkPcHealth: () => of(true) } },
        {
          provide: ToastServices,
          useValue: jasmine.createSpyObj('toast', [
            'success',
            'warn',
            'error',
            'info',
            'fromProblem',
          ]),
        },
      ],
    }).overrideComponent(ExitgateComponent, { set: { template: '', imports: [] } });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ExitgateComponent);
    page = fixture.componentInstance;
  });

  afterEach(() => {
    fixture.destroy();
    http.verify({ ignoreCancelled: true });
    sessionStorage.clear();
    localStorage.clear();
  });

  for (const wrong of [
    { gateType: 1 },
    { gateType: '2' },
    { gateId: null },
    { gateId: 'foreign' },
    { lprAutomationMode: null },
    { lprAutomationMode: 'Unknown' },
    { enableExitGateMqtt: false },
    { enableExitGateMqtt: null },
  ]) {
    it('fails closed for ' + JSON.stringify(wrong), () => {
      fixture.detectChanges();
      request('Operational').flush({ gateId, priceType: 1 });
      request('connection-info').flush({
        gateId,
        gateType: 2,
        lprAutomationMode: 'Backend',
        enableExitGateMqtt: true,
        ...wrong,
      });
      expect(page.isExitGateConnectionReady).toBeFalse();
      page.onValidateExitByText('123');
    });
  }

  it('rejects a late gate response after grant replacement', () => {
    fixture.detectChanges();
    token = 'second';
    request('Operational').flush({ gateId, priceType: 1 });
    request('connection-info').flush({
      gateId,
      gateType: 2,
      lprAutomationMode: 'Frontend',
      enableExitGateMqtt: false,
    });
    expect(page.gateConnectionInfo).toBeNull();
  });

  it('observes denial, reuse and a fresh attempt after timeout, ignoring late history without mutation', () => {
    ready();
    const a = capture(),
      b = capture();
    events['exitProcessed$'].next({
      ...capture(),
      disposition: 'NotEligible',
      reasonCode: 'OvernightPenaltyRequired',
    });
    expect(page.captureMessage).toBe(page.t('overnight_penalty_required'));
    events['vehicleDetected$'].next(capture('Frontend'));
    events['exitProcessed$'].next({ ...a, operation: operation(a.captureId, 'TimedOut') });
    expect(page.activeExitGateOperation?.status).toBe('TimedOut');
    const current = operation(b.captureId, 'Published', '9007199254740994');
    events['gateOperationStatusChanged$'].next(current);
    events['exitProcessed$'].next({ ...b, operation: current });
    const reuse = { ...capture(), disposition: 'OperationReused', operation: current };
    events['exitProcessed$'].next(reuse);
    events['gateOperationStatusChanged$'].next(operation(a.captureId, 'Failed'));
    expect(page.observedCapture?.captureId).toBe(reuse.captureId);
    expect(page.activeExitGateOperation?.captureId).toBe(b.captureId);
    expect(page.activeExitGateOperation?.commandId).toBe('9007199254740994');
  });

  it('deduplicates the exact capture, uses only normalized GET and permits an immediate fresh attempt', () => {
    ready('Frontend');
    const event = capture('Frontend');
    for (const invalid of [
      { captureId: 'bad' },
      { gateId: 'other' },
      { disposition: 'Rejected' },
      { duplicateOf: crypto.randomUUID() },
    ]) {
      events['vehicleDetected$'].next({ ...event, ...invalid });
    }
    events['vehicleDetected$'].next(event);
    events['vehicleDetected$'].next(event);
    const read = request('validate-exit-by-vehicle-number');
    expect(read.request.params.get('vehicleNumber')).toBe('AB12');
    read.flush({ ticketId, isValidForExit: true });
    const send = request('ExitTicket');
    const id = send.request.body.requestId;
    send.flush(operation(id, 'Failed', '1', 'Human'));
    events['vehicleDetected$'].next(event);
    events['vehicleDetected$'].next(capture('Frontend'));
    request('validate-exit-by-vehicle-number').flush({ ticketId, isValidForExit: true });
    const second = request('ExitTicket');
    expect(second.request.body.requestId).not.toBe(id);
    second.flush(operation(second.request.body.requestId, 'Pending', '2', 'Human'), {
      status: 202,
      statusText: 'Accepted',
    });
    expect(page.activeExitGateOperation?.status).toBe('Pending');
  });

  it('preserves the original request through timeout, scoped 404 and late unrelated completion', () => {
    ready();
    const send = validate();
    const body = send.request.body;
    expect(page.pendingExitRequest?.requestId).toBe(body.requestId);
    send.flush(null, { status: 504, statusText: 'Timeout' });
    request(body.requestId).flush(null, { status: 404, statusText: 'Missing' });
    events['gateOperationStatusChanged$'].next(operation(crypto.randomUUID(), 'Failed', '1'));
    expect(page.pendingExitRequest?.requestId).toBe(body.requestId);
    page.onRecoverPendingExitRequest();
    const replay = request('ExitTicket');
    expect(replay.request.body).toEqual(body);
    replay.flush(operation(body.requestId, 'Completed', '2', 'Human'));
    expect(page.pendingExitRequest).toBeNull();
    expect(page.activeExitGateOperation?.status).toBe('Completed');
  });

  it('does not clear request for a different returned operation or incomplete archive', () => {
    ready();
    const send = validate(),
      id = send.request.body.requestId;
    send.flush(operation(crypto.randomUUID()));
    request(id).flush(null, { status: 404, statusText: 'Missing' });
    events['gateOperationStatusChanged$'].next({
      ...operation(id, 'Completed', '2', 'Human'),
      archived: false,
    });
    expect(page.pendingExitRequest?.requestId).toBe(id);
    expect(page.exitSubmissionUncertain).toBeTrue();
  });

  it('recovers startup ACK and retries only database completion', () => {
    const id = crypto.randomUUID();
    ready('Backend', true, [operation(id, 'Acknowledged')]);
    expect(page.activeExitGateOperation?.status).toBe('Acknowledged');
    page.onRetryArchiveOperation(id);
    request(id + '/retry').flush(operation(id, 'Completed'));
    expect(page.activeExitGateOperation?.status).toBe('Completed');
  });

  it('requires a scoped authoritative QR operation before displaying completion', () => {
    ready();
    const event = {
      deviceId: '2',
      gateId,
      captureId: true,
      ticketExited: true,
      workflowSucceeded: true,
    };
    events['mqttCaptureDetected$'].next(event);
    expect(page.activeExitGateOperation).toBeNull();
    const id = crypto.randomUUID();
    events['mqttCaptureDetected$'].next({ ...event, operationId: id });
    request(id).flush(operation(id, 'Completed', '4', 'MqttQr'));
    expect(page.activeExitGateOperation?.status).toBe('Completed');
  });

  it('coalesces invalidations and performs read-only reconnect recovery', fakeAsync(() => {
    ready();
    const tickets = spyOn(page.ticketsRefresh, 'next'),
      balance = spyOn(page.balanceRefresh, 'next');
    events['activeTicketsChanged$'].next(undefined);
    events['activeTicketsChanged$'].next(undefined);
    tick(151);
    expect(tickets).toHaveBeenCalledTimes(1);
    expect(balance).not.toHaveBeenCalled();
    events['reconnected$'].next(undefined);
    tick(101);
    request('operations').flush([]);
    expect(balance).toHaveBeenCalledTimes(1);
    expect(tickets).toHaveBeenCalledTimes(2);
    discardPeriodicTasks();
  }));

  it('records logical completion in explicitly configured software mode', () => {
    ready('Frontend', false);
    const send = validate();
    send.flush({
      ...operation(send.request.body.requestId, 'Completed', '5', 'Human'),
      completionMode: 'Software',
      isAcknowledged: false,
      ackStatusCode: null,
    });
    expect(page.activeExitGateOperation?.completionMode).toBe('Software');
  });

  it('keeps manual opening independent of ticket validation', () => {
    ready();
    page.requestManualOpenGate();
    http.expectNone((r) => r.url.endsWith('/open'));
    page.confirmManualOpenGate();
    const req = request('open');
    expect(req.request.body.operationType).toBe('Manual');
    req.flush({ ...operation(req.request.body.requestId), operationType: 'Manual' });
  });

  it('supports optional supervisor reconciliation without retrying the command or enabling cashier actions', () => {
    fixture.destroy();
    supervisor = true;
    fixture = TestBed.createComponent(ExitgateComponent);
    page = fixture.componentInstance;
    const op = operation(crypto.randomUUID(), 'Unknown');
    ready('Backend', true, [op]);
    expect(page.cashierReady).toBeFalse();
    expect(page.reconcilableGateOperations.length).toBe(1);
    page.onRetryExitGateOperation(op.operationId);
    page.onReconcileNonExecution({ operationId: op.operationId, evidence: 'Observed on site' });
    request(op.operationId + '/reconcile-non-execution').flush(op);
    expect(page.reconcilableGateOperations.length).toBe(0);
  });

  it('observes a backend operation during payment without issuing ExitTicket', () => {
    ready();
    page.onValidateExitByText('123');
    request('validate-exit-by-text').flush({
      ticketId,
      isValidForExit: false,
      requiresBasePayment: true,
    });
    request('CalculateQrCodeTicketSalary').flush({
      ticketId,
      basePrice: 25,
      isCollectByCashier: false,
    });
    page.onCollectAndExitValidatedTicket(ticketId);
    const event = capture();
    events['exitProcessed$'].next({ ...event, operation: operation(event.captureId) });
    request('CollectCashierV2').flush(null, { status: 204, statusText: 'No Content' });
    request('validate-exit-by-text').flush({ ticketId, isValidForExit: true });
    expect(page.activeExitGateOperation?.operationId).toBe(event.captureId);
    expect(page.pendingExitRequest).toBeNull();
  });

  it('discards a payment response after session replacement', () => {
    ready();
    page.onValidateExitByText('123');
    request('validate-exit-by-text').flush({
      ticketId,
      isValidForExit: false,
      requiresBasePayment: true,
    });
    request('CalculateQrCodeTicketSalary').flush({
      ticketId,
      basePrice: 25,
      isCollectByCashier: false,
    });
    page.onCollectAndExitValidatedTicket(ticketId);
    token = 'second';
    events['sessionChanged$'].next(undefined);
    request('CollectCashierV2').flush(null, { status: 204, statusText: 'No Content' });
    expect(page.textValidationResult).toBeNull();
  });

  it('never continues paid ticket A with a mismatched validation of B', () => {
    ready();
    page.onValidateExitByText('000123');
    request('validate-exit-by-text').flush({
      ticketId,
      isValidForExit: false,
      requiresBasePayment: true,
    });
    request('CalculateQrCodeTicketSalary').flush({
      ticketId,
      basePrice: 25,
      isCollectByCashier: false,
    });
    page.onCollectAndExitValidatedTicket(ticketId);
    page.onCollectAndExitValidatedTicket(ticketId);
    const pay = request('CollectCashierV2');
    events['exitProcessed$'].next({
      ...capture(),
      ticketId: crypto.randomUUID(),
      disposition: 'NotEligible',
    });
    pay.flush(null, { status: 204, statusText: 'No Content' });
    const read = request('validate-exit-by-text');
    expect(read.request.body.text).toBe('000123');
    read.flush({ ticketId: crypto.randomUUID(), isValidForExit: true });
    expect(page.validationError).toBeTruthy();
  });

  it('populates ticket context on intentional loadDeniedCapture without calling ExitTicket or Gate/open', () => {
    ready('Backend');
    const denied = {
      ...capture('Backend'),
      disposition: 'NotEligible' as const,
      reasonCode: 'OvernightPenaltyRequired',
    };
    events['exitProcessed$'].next(denied);
    expect(page.detectedVehicleNumber).toBe('A B 12');
    expect(page.observedCapture?.captureId).toBe(denied.captureId);
    http.expectNone(() => true);

    page.loadDeniedCapture(denied);
    const val = request('validate-exit-by-vehicle-number');
    expect(val.request.params.get('vehicleNumber')).toBe('AB12');
    val.flush({
      ticketId,
      isValidForExit: false,
      requiresOvernightPenalty: true,
      reasonCode: 'OvernightPenaltyRequired',
      validExitDate: '2026-12-15',
    });
    expect(page.selectedTicketForExceed?.id).toBe(ticketId);
    http.expectNone((r) => r.url.endsWith('/ExitTicket') || r.url.endsWith('/open'));
  });

  it('handles FrontendAccepted capture with null ticketId by validating exact plate without auto-exit', () => {
    ready('Frontend');
    const unknownPlate = { ...capture('Frontend'), ticketId: null };
    events['vehicleDetected$'].next(unknownPlate);
    expect(page.detectedVehicleNumber).toBe('A B 12');
    const val = request('validate-exit-by-vehicle-number');
    expect(val.request.params.get('vehicleNumber')).toBe('AB12');
    val.flush({
      ticketId: null,
      isValidForExit: false,
      reasonCode: 'TicketNotFound',
    });
    expect(page.validationError).toBe(page.t('no_matching_ticket'));
    http.expectNone((r) => r.url.endsWith('/ExitTicket'));
  });

  it('does not drain deferred Frontend capture while a base payment recovery attempt is unresolved', () => {
    ready('Frontend');
    page.onValidateExitByText('000123');
    request('validate-exit-by-text').flush({
      ticketId,
      isValidForExit: false,
      requiresBasePayment: true,
    });
    request('CalculateQrCodeTicketSalary').flush({
      ticketId,
      basePrice: 25,
      isCollectByCashier: false,
    });
    page.onCollectAndExitValidatedTicket(ticketId);
    const otherVehicle = {
      ...capture('Frontend'),
      ticketId: crypto.randomUUID(),
      vehicleNumber: 'X Y 99',
      vehicleNumberKey: 'XY99',
    };
    events['vehicleDetected$'].next(otherVehicle);
    request('CollectCashierV2').flush(null, { status: 504, statusText: 'Timeout' });
    expect(page.pendingBasePaymentAttempt?.ticketId).toBe(ticketId);
    http.expectNone((r) => r.url.endsWith('/validate-exit-by-vehicle-number'));
    http.expectNone((r) => r.url.endsWith('/ExitTicket'));
  });

  describe('Header search ticket selection and identity validation', () => {
    const searchTicket = (overrides: Partial<TicketDto> = {}): TicketDto => ({
      id: ticketId,
      ticketNumber: 'TKT-1001',
      plate: 'ABC 123',
      cardNumber: 'CARD-1001',
      action: 'IN',
      time: '2026-12-17T08:00:00Z',
      gate: gateId,
      price: 20,
      ...overrides,
    });

    it('loads eligible search-selected ticket details without auto-exiting and submits one ExitTicket on explicit confirmation', () => {
      ready();
      page.onTicketSelected(searchTicket());

      const val = request('validate-exit-by-text');
      expect(val.request.body).toEqual({ text: 'CARD-1001' });
      val.flush({
        ticketId,
        inputText: 'CARD-1001',
        matchType: 'CardNumber',
        ticketNumber: 'TKT-1001',
        cardNumber: 'CARD-1001',
        vehicleNumber: 'ABC 123',
        startDate: '2026-12-17T08:00:00Z',
        endDate: null,
        isValidForExit: true,
        eligibility: {
          isValidForExit: true,
          reasonCode: '',
          reasonMessage: '',
          validExitDate: '2026-12-17',
          requiresBasePayment: false,
          requiresOvernightPenalty: false,
          hasOutstandingSanctions: false,
          basePrice: 20,
          exceedPrice: 0,
          totalPrice: 20,
          paidAmount: 20,
          outstandingAmount: 0,
          requiredOvernightAmount: 0,
          operationId: null,
          existingOperationId: null,
          failureReasons: [],
        },
      });

      http.expectNone((r) => r.url.endsWith('/ExitTicket'));
      expect(page.textValidationResult?.ticketId).toBe(ticketId);
      expect(page.currentExitEligibility?.isValidForExit).toBeTrue();
      expect(page.selectedValidationTicketId).toBe(ticketId);
      expect(page.requiresExplicitExitConfirmation).toBeTrue();
      expect(page.validationError).toBeNull();

      page.onConfirmValidationExit(ticketId);
      const exitReq = request('ExitTicket');
      expect(exitReq.request.body.ticketId).toBe(ticketId);
      exitReq.flush(operation(exitReq.request.body.requestId, 'Completed', '10', 'Human'));
      expect(page.activeExitGateOperation?.status).toBe('Completed');
    });

    it('loads ineligible search-selected ticket details and blocks exit confirmation', () => {
      ready();
      page.onTicketSelected(searchTicket({ cardNumber: null, plate: 'XYZ 999' }));

      const val = request('validate-exit-by-text');
      expect(val.request.body).toEqual({ text: 'XYZ 999' });
      val.flush({
        ticketId,
        inputText: 'XYZ 999',
        matchType: 'VehicleNumber',
        ticketNumber: 'TKT-1001',
        cardNumber: null,
        vehicleNumber: 'XYZ 999',
        startDate: '2026-12-15T08:00:00Z',
        endDate: null,
        isValidForExit: false,
        requiresOvernightPenalty: true,
        reasonCode: 'OvernightPenaltyRequired',
        validExitDate: '2026-12-15',
      });

      http.expectNone((r) => r.url.endsWith('/ExitTicket'));
      expect(page.textValidationResult?.ticketId).toBe(ticketId);
      expect(page.requiresExplicitExitConfirmation).toBeFalse();
      expect(page.validationError).toBe(page.t('overnight_penalty_required'));

      page.onConfirmValidationExit(ticketId);
      http.expectNone((r) => r.url.endsWith('/ExitTicket'));
    });

    it('rejects mismatched selected and validated ticket identities and prevents exit execution', () => {
      ready();
      const otherTicketId = crypto.randomUUID();
      page.onTicketSelected(searchTicket());

      const val = request('validate-exit-by-text');
      val.flush({
        ticketId: otherTicketId,
        inputText: 'CARD-1001',
        matchType: 'CardNumber',
        ticketNumber: 'TKT-9999',
        cardNumber: 'CARD-1001',
        vehicleNumber: 'OTHER 1',
        startDate: '2026-12-17T09:00:00Z',
        endDate: null,
        isValidForExit: true,
      });

      http.expectNone((r) => r.url.endsWith('/ExitTicket'));
      expect(page.textValidationResult).toBeNull();
      expect(page.currentExitEligibility).toBeNull();
      expect(page.selectedValidationTicketId).toBeNull();
      expect(page.selectedTicketForExceed).toBeNull();
      expect(page.requiresExplicitExitConfirmation).toBeFalse();
      expect(page.validationError).toBe(page.t('ticket_identity_mismatch'));

      page.onConfirmValidationExit(ticketId);
      page.onConfirmValidationExit(otherTicketId);
      http.expectNone((r) => r.url.endsWith('/ExitTicket'));
    });

    it('prevents exit authorization for archived and ambiguous search-selected tickets', () => {
      ready();
      page.onTicketSelected(searchTicket());
      request('validate-exit-by-text').flush({
        ticketId,
        inputText: 'CARD-1001',
        matchType: 'CardNumber',
        ticketNumber: 'TKT-1001',
        startDate: '2026-12-16T08:00:00Z',
        endDate: '2026-12-16T11:00:00Z',
        isValidForExit: false,
        reasonCode: 'TicketArchived',
      });

      http.expectNone((r) => r.url.endsWith('/ExitTicket'));
      expect(page.validationError).toBe(page.t('ticket_archived_msg'));
      expect(page.requiresExplicitExitConfirmation).toBeFalse();
      expect(page.selectedTicketForExceed).toBeNull();
      page.onConfirmValidationExit(ticketId);
      http.expectNone((r) => r.url.endsWith('/ExitTicket'));

      page.onTicketSelected(searchTicket({ cardNumber: null, plate: 'DUP123' }));
      request('validate-exit-by-text').flush({
        ticketId: null,
        inputText: 'DUP123',
        matchType: null,
        isValidForExit: false,
        reasonCode: 'AmbiguousTicket',
      });

      http.expectNone((r) => r.url.endsWith('/validate-exit-by-text'));
      http.expectNone((r) => r.url.endsWith('/ExitTicket'));
      expect(page.validationError).toBe(page.t('ambiguous_ticket_msg'));
      expect(page.requiresExplicitExitConfirmation).toBeFalse();
      page.onConfirmValidationExit(ticketId);
      http.expectNone((r) => r.url.endsWith('/ExitTicket'));
    });

    it('prevents duplicate ExitTicket submissions on repeated confirmation clicks', () => {
      ready();
      page.onTicketSelected(searchTicket());
      request('validate-exit-by-text').flush({
        ticketId,
        inputText: 'CARD-1001',
        matchType: 'CardNumber',
        ticketNumber: 'TKT-1001',
        cardNumber: 'CARD-1001',
        isValidForExit: true,
      });

      page.onConfirmValidationExit(ticketId);
      page.onConfirmValidationExit(ticketId);
      page.onConfirmValidationExit(ticketId);

      const exitReq = request('ExitTicket');
      expect(exitReq.request.body.ticketId).toBe(ticketId);
      exitReq.flush(operation(exitReq.request.body.requestId, 'Pending', '11', 'Human'), {
        status: 202,
        statusText: 'Accepted',
      });
      expect(page.activeExitGateOperation?.status).toBe('Pending');

      page.onConfirmValidationExit(ticketId);
      http.expectNone((r) => r.url.endsWith('/ExitTicket'));

      events['gateOperationStatusChanged$'].next(
        operation(exitReq.request.body.requestId, 'Completed', '11', 'Human'),
      );
      expect(page.activeExitGateOperation?.status).toBe('Completed');
      page.onConfirmValidationExit(ticketId);
      http.expectNone((r) => r.url.endsWith('/ExitTicket'));
    });

    it('preserves automatic exit for direct QR/card scanning and Frontend LPR workflows', () => {
      ready('Frontend');

      // Direct QR/card scan still auto-exits when eligible
      page.onValidateExitByText('QR-AUTO-001');
      request('validate-exit-by-text').flush({
        ticketId,
        inputText: 'QR-AUTO-001',
        matchType: 'QrCode',
        isValidForExit: true,
      });
      const scanExit = request('ExitTicket');
      expect(scanExit.request.body.ticketId).toBe(ticketId);
      expect(page.requiresExplicitExitConfirmation).toBeFalse();
      scanExit.flush(operation(scanExit.request.body.requestId, 'Completed', '12', 'Human'));

      // Frontend LPR capture still auto-exits when eligible
      const lprTicketId = crypto.randomUUID();
      const lprEvent = { ...capture('Frontend'), ticketId: lprTicketId };
      events['vehicleDetected$'].next(lprEvent);
      request('validate-exit-by-vehicle-number').flush({
        ticketId: lprTicketId,
        isValidForExit: true,
      });
      const lprExit = request('ExitTicket');
      expect(lprExit.request.body.ticketId).toBe(lprTicketId);
      lprExit.flush({
        ...operation(lprExit.request.body.requestId, 'Completed', '13', 'Human'),
        ticketId: lprTicketId,
      });
    });
  });
});

describe('ExitValidationBlockComponent confirmation guards', () => {
  const ticketA = crypto.randomUUID();
  const ticketB = crypto.randomUUID();

  let fixture: ComponentFixture<ExitValidationBlockComponent>;
  let comp: ExitValidationBlockComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ExitValidationBlockComponent],
      providers: [{ provide: I18N_DICT, useValue: EXITGATE_I18N }],
    });
    fixture = TestBed.createComponent(ExitValidationBlockComponent);
    comp = fixture.componentInstance;
    comp.gateConnectionReady = true;
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('shows explicit confirmation action for matching eligible search-selected ticket and emits once when clicked', () => {
    const confirmSpy = spyOn(comp.confirmExit, 'emit');
    comp.expectedTicketId = ticketA;
    comp.requiresExplicitConfirmation = true;
    comp.textResult = {
      ticketId: ticketA,
      inputText: 'CARD-1',
      matchType: 'CardNumber',
      ticketNumber: 'T-1',
      cardNumber: 'CARD-1',
      vehicleNumber: 'ABC 123',
      startDate: '2026-12-17T08:00:00Z',
      endDate: null,
      isValidForExit: true,
    };
    fixture.detectChanges();

    expect(comp.canConfirmExit).toBeTrue();
    const btn: HTMLButtonElement | null = fixture.nativeElement.querySelector(
      '.result-exit-action-btn',
    );
    expect(btn).not.toBeNull();
    btn!.click();
    expect(confirmSpy).toHaveBeenCalledOnceWith(ticketA);
  });

  it('hides confirmation button and ignores confirm when identity mismatches or ticket is archived/ambiguous', () => {
    const confirmSpy = spyOn(comp.confirmExit, 'emit');

    // Mismatched ticket identity
    comp.expectedTicketId = ticketA;
    comp.requiresExplicitConfirmation = true;
    comp.textResult = {
      ticketId: ticketB,
      inputText: 'CARD-1',
      matchType: 'CardNumber',
      ticketNumber: 'T-2',
      cardNumber: 'CARD-1',
      vehicleNumber: 'XYZ 9',
      startDate: '2026-12-17T08:00:00Z',
      endDate: null,
      isValidForExit: true,
    };
    fixture.detectChanges();
    expect(comp.hasIdentityMismatch).toBeTrue();
    expect(comp.canConfirmExit).toBeFalse();
    expect(fixture.nativeElement.querySelector('.result-exit-action-btn')).toBeNull();
    comp.onConfirm();
    expect(confirmSpy).not.toHaveBeenCalled();

    // Archived ticket
    comp.textResult = {
      ...comp.textResult,
      ticketId: ticketA,
      isValidForExit: false,
      reasonCode: 'TicketArchived',
      endDate: '2026-12-16T12:00:00Z',
    };
    fixture.detectChanges();
    expect(comp.isArchivedOrAmbiguous).toBeTrue();
    expect(comp.canConfirmExit).toBeFalse();
    expect(fixture.nativeElement.querySelector('.result-exit-action-btn')).toBeNull();
    comp.onConfirm();
    expect(confirmSpy).not.toHaveBeenCalled();

    // Ambiguous ticket
    comp.textResult = {
      ...comp.textResult,
      ticketId: null,
      endDate: null,
      isValidForExit: false,
      reasonCode: 'AmbiguousTicket',
    };
    fixture.detectChanges();
    expect(comp.isArchivedOrAmbiguous).toBeTrue();
    expect(comp.canConfirmExit).toBeFalse();
    expect(fixture.nativeElement.querySelector('.result-exit-action-btn')).toBeNull();
    comp.onConfirm();
    expect(confirmSpy).not.toHaveBeenCalled();
  });
});
