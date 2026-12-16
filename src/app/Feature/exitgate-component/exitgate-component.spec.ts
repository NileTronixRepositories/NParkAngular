import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';

import { ExitgateComponent } from './exitgate-component';
import { EXITGATE_I18N } from './exitgate.i18n';
import { ExitValidationBlockComponent } from './exit-validation-block-component/exit-validation-block-component';
import {
  GateOperationResponse,
  PendingExitRequest,
  normalizeGateOperationResponse,
} from '../../Domain/Gate/gate-operation.models';
import { TicketsServices } from '../../Services/Tickets/tickets-services';
import { GateServices } from '../../Services/Gate/gate-services';
import { GatePeripheralFacade } from '../../Services/Gate/gate-peripheral.facade';
import { AuthService } from '../../Services/Auth/auth-service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { NfcReaderService } from '../../Services/registration/nfc-reader.service';
import { ExitTourService } from '../../Services/Exit/exit-tour.service';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { ScanHubService } from '../../Services/Gate/scan-hub.service';
import { ScannerAttachmentService } from '../../Services/Gate/scanner-attachment.service';
import {
  LprSignalRService,
  MqttCaptureDetectedEvent,
} from '../../Services/Gate/lpr-signalr.service';
import { SanctionService } from '../../Services/Sanction/sanction.service';
import { TicketExceedTransactionService } from '../../Services/TicketExceedTransaction/ticket-exceed-transaction.service';
import { LocalPrintService } from '../../Services/Print/local-print.service';
import { TicketPrintService } from '../../Services/Print/ticket-print.service';
import { GateOperationService } from '../../Services/Gate/gate-operation.service';
import { GateOperationStoreService } from '../../Services/Gate/gate-operation-store.service';
import { LocalHealthService } from '../../Services/Gate/local-health.service';
import { LanguageService } from '../../Services/i18n/language-service';
import { I18N_DICT } from '../../Services/i18n/i18n.tokens';
import { TicketExitedNotification } from '../../Domain/OverView/dashboard-notifications.model';

describe('ExitgateComponent (Software & Hardware Exit Modes)', () => {
  let component: ExitgateComponent;
  let fixture: ComponentFixture<ExitgateComponent>;

  let ticketExitedSubject: Subject<TicketExitedNotification>;
  let reconnectedSubject: Subject<void>;
  let mqttCaptureSubject: Subject<MqttCaptureDetectedEvent>;
  let operationUpdatesSubject: Subject<GateOperationResponse>;

  let ticketsSvcSpy: jasmine.SpyObj<TicketsServices>;
  let gateSvcSpy: jasmine.SpyObj<GateServices>;
  let toastSpy: jasmine.SpyObj<ToastServices>;
  let gateOpStoreSpy: jasmine.SpyObj<GateOperationStoreService>;
  let gateOpSvcSpy: jasmine.SpyObj<GateOperationService>;
  let exceedSvcSpy: jasmine.SpyObj<TicketExceedTransactionService>;
  let langSvc: LanguageService;
  let currentGateId: string;
  let currentUserName: string;

  const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const PENDING_EXIT_STORAGE_KEY = 'npark_pending_exit_request_v1';

  const readSessionPending = (): PendingExitRequest[] => {
    const raw = sessionStorage.getItem(PENDING_EXIT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  };

  const writeSessionPending = (items: PendingExitRequest[]): void => {
    if (items.length === 0) {
      sessionStorage.removeItem(PENDING_EXIT_STORAGE_KEY);
    } else {
      sessionStorage.setItem(PENDING_EXIT_STORAGE_KEY, JSON.stringify(items));
    }
  };

  const sameScope = (a: string, b: string): boolean =>
    String(a ?? '')
      .trim()
      .toLowerCase() ===
    String(b ?? '')
      .trim()
      .toLowerCase();

  const makeOp = (overrides: Partial<GateOperationResponse> = {}): GateOperationResponse =>
    normalizeGateOperationResponse({
      operationId: 'op-1',
      ticketId: 'ticket-1',
      gateId: 'gate-1',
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
      ...overrides,
    });

  beforeEach(async () => {
    sessionStorage.clear();
    currentGateId = 'gate-1';
    currentUserName = 'cashier-1';

    ticketExitedSubject = new Subject<TicketExitedNotification>();
    reconnectedSubject = new Subject<void>();
    mqttCaptureSubject = new Subject<MqttCaptureDetectedEvent>();
    operationUpdatesSubject = new Subject<GateOperationResponse>();

    ticketsSvcSpy = jasmine.createSpyObj<TicketsServices>('TicketsServices', [
      'getTicketsForExit',
      'validateExitByText',
      'addExitTicket',
      'collectCashier',
      'collectCashierV2',
      'verifyBasePayment',
      'calculateTicketSalary',
      'searchTickets',
      'searchTicketLookup',
    ]);
    ticketsSvcSpy.getTicketsForExit.and.returnValue(of({ items: [], totalPrice: 0 } as any));
    ticketsSvcSpy.searchTicketLookup.and.returnValue(of([]));

    gateSvcSpy = jasmine.createSpyObj<GateServices>('GateServices', [
      'getAll',
      'getGateConnectionInfo',
      'getSnapshot',
      'openGate',
    ]);
    gateSvcSpy.getAll.and.returnValue(of([]));
    gateSvcSpy.getGateConnectionInfo.and.returnValue(
      of({
        gateId: 'gate-1',
        controlIp: '1',
        hasQrPrinterName: false,
        hasReceiptPrinterName: false,
        onvifCameraSetting: null,
      }),
    );

    toastSpy = jasmine.createSpyObj<ToastServices>('ToastServices', [
      'success',
      'warn',
      'error',
      'fromProblem',
    ]);

    gateOpStoreSpy = jasmine.createSpyObj<GateOperationStoreService>(
      'GateOperationStoreService',
      [
        'upsertOperation',
        'startPolling',
        'stopPolling',
        'refreshOperation',
        'recoverForGate',
        'savePendingExitRequest',
        'getPendingExitRequest',
        'getPendingExitRequestsForContext',
        'clearPendingExitRequest',
      ],
      {
        operationUpdates$: operationUpdatesSubject.asObservable(),
        operations$: new BehaviorSubject<GateOperationResponse[]>([]).asObservable(),
      },
    );
    gateOpStoreSpy.upsertOperation.and.callFake((op) => op);
    gateOpStoreSpy.recoverForGate.and.returnValue(of([]));
    gateOpStoreSpy.savePendingExitRequest.and.callFake((req: PendingExitRequest) => {
      const remaining = readSessionPending().filter(
        (item) =>
          !(
            sameScope(item.userId, req.userId) &&
            sameScope(item.gateId, req.gateId) &&
            sameScope(item.ticketId, req.ticketId)
          ),
      );
      remaining.unshift(req);
      writeSessionPending(remaining);
      return req;
    });
    gateOpStoreSpy.getPendingExitRequest.and.callFake(
      (userId: string, gateId: string, ticketId: string) =>
        readSessionPending().find(
          (item) =>
            sameScope(item.userId, userId) &&
            sameScope(item.gateId, gateId) &&
            sameScope(item.ticketId, ticketId),
        ) ?? null,
    );
    gateOpStoreSpy.getPendingExitRequestsForContext.and.callFake((userId: string, gateId: string) =>
      readSessionPending().filter(
        (item) => sameScope(item.userId, userId) && sameScope(item.gateId, gateId),
      ),
    );
    gateOpStoreSpy.clearPendingExitRequest.and.callFake(
      (userId: string, gateId: string, ticketId: string, requestId?: string) => {
        const remaining = readSessionPending().filter((item) => {
          const matches =
            sameScope(item.userId, userId) &&
            sameScope(item.gateId, gateId) &&
            sameScope(item.ticketId, ticketId);
          if (!matches) return true;
          if (requestId) return !sameScope(item.requestId, requestId);
          return false;
        });
        writeSessionPending(remaining);
      },
    );

    gateOpSvcSpy = jasmine.createSpyObj<GateOperationService>('GateOperationService', [
      'openGate',
      'getOperation',
      'listOperations',
      'retryOperation',
      'reconcileNonExecution',
    ]);

    exceedSvcSpy = jasmine.createSpyObj<TicketExceedTransactionService>(
      'TicketExceedTransactionService',
      ['create', 'generateIdempotencyKey'],
    );
    exceedSvcSpy.create.and.returnValue(of() as any);
    exceedSvcSpy.generateIdempotencyKey.and.returnValue('idem-1');

    await TestBed.configureTestingModule({
      imports: [ExitgateComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: I18N_DICT, useValue: EXITGATE_I18N },
        { provide: TicketsServices, useValue: ticketsSvcSpy },
        { provide: GateServices, useValue: gateSvcSpy },
        GatePeripheralFacade,
        {
          provide: AuthService,
          useValue: {
            token: 'test-token',
            isSupervisor: false,
            isLoggedIn: () => true,
            get userName() {
              return currentUserName;
            },
            getGateId: () => currentGateId,
            getGateData: () => ({
              gateId: currentGateId,
              gateNumber: 2,
              hasPc: true,
              hasLpr: false,
            }),
          },
        },
        { provide: ToastServices, useValue: toastSpy },
        { provide: NfcReaderService, useValue: { readUID: () => Promise.resolve('') } },
        { provide: ExitTourService, useValue: { startTour: () => {}, cancelTour: () => {} } },
        { provide: Router, useValue: { navigate: jasmine.createSpy('navigate') } },
        {
          provide: DashboardHubService,
          useValue: {
            start: () => Promise.resolve(),
            stop: () => Promise.resolve(),
            ticketExited$: ticketExitedSubject.asObservable(),
            reconnected$: reconnectedSubject.asObservable(),
          },
        },
        {
          provide: ScanHubService,
          useValue: {
            start: () => Promise.resolve(),
            stop: () => Promise.resolve(),
            joinStation: () => {},
            scan$: new Subject().asObservable(),
          },
        },
        {
          provide: ScannerAttachmentService,
          useValue: { revokeUrl: () => {} },
        },
        {
          provide: LprSignalRService,
          useValue: {
            start: () => Promise.resolve(),
            stop: () => Promise.resolve(),
            vehicleDetected$: new Subject().asObservable(),
            mqttCaptureDetected$: mqttCaptureSubject.asObservable(),
          },
        },
        { provide: SanctionService, useValue: { getAll: () => of([]) } },
        {
          provide: TicketExceedTransactionService,
          useValue: exceedSvcSpy,
        },
        { provide: LocalPrintService, useValue: { printHtml: () => of() } },
        { provide: TicketPrintService, useValue: { normalizeQrImage: () => null } },
        { provide: GateOperationService, useValue: gateOpSvcSpy },
        { provide: GateOperationStoreService, useValue: gateOpStoreSpy },
        { provide: LocalHealthService, useValue: { checkPcHealth: () => of(true) } },
      ],
    }).compileComponents();

    langSvc = TestBed.inject(LanguageService);
    langSvc.set('en');

    fixture = TestBed.createComponent(ExitgateComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    ticketsSvcSpy.getTicketsForExit.calls.reset();
    toastSpy.success.calls.reset();
    toastSpy.warn.calls.reset();
    toastSpy.error.calls.reset();
    gateOpStoreSpy.recoverForGate.calls.reset();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('completes Software exit on HTTP 200 without ACK, stops polling, refreshes lists, and restores focus (T01-T03, T23)', () => {
    const swOp = makeOp({
      operationId: 'op-sw-1',
      ticketId: 'ticket-sw-1',
      status: 'Completed',
      completionMode: 'Software',
      isAcknowledged: false,
      ticketExited: true,
      archived: true,
      topic: '',
      payload: '',
    });

    ticketsSvcSpy.validateExitByText.and.returnValue(
      of({
        isValidForExit: true,
        ticketId: 'ticket-sw-1',
        ticketNumber: 'T-100',
      } as any),
    );
    ticketsSvcSpy.addExitTicket.and.returnValue(of(new HttpResponse({ status: 200, body: swOp })));

    const initialFocusNonce = component.focusValidationTextNonce;
    const initialSanctionsNonce = component.sanctionsTicketsRefreshNonce;

    component.onValidateExitByText('QR-100');

    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(1);
    expect(gateSvcSpy.openGate).not.toHaveBeenCalled();
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();
    expect(gateOpStoreSpy.startPolling).not.toHaveBeenCalled();
    expect(gateOpStoreSpy.stopPolling).toHaveBeenCalledWith('op-sw-1');
    expect(component.validationOpenGateError).toBeNull();
    expect(component.validationMessage).toBe('Exit recorded successfully');
    expect(toastSpy.success).toHaveBeenCalledWith('Exit recorded successfully');
    expect(ticketsSvcSpy.getTicketsForExit).toHaveBeenCalledTimes(1);
    expect(component.sanctionsTicketsRefreshNonce).toBe(initialSanctionsNonce + 1);
    expect(component.focusValidationTextNonce).toBeGreaterThan(initialFocusNonce);
  });

  it('starts polling for Hardware exit HTTP 202 Pending and completes on SignalR update (T04, T05, T21)', () => {
    const hwPending = makeOp({
      operationId: 'op-hw-1',
      ticketId: 'ticket-hw-1',
      status: 'Pending',
      completionMode: 'Hardware',
      ticketExited: false,
      archived: false,
    });
    const hwCompleted = makeOp({
      operationId: 'op-hw-1',
      ticketId: 'ticket-hw-1',
      status: 'Completed',
      completionMode: 'Hardware',
      isAcknowledged: true,
      ticketExited: true,
      archived: true,
    });

    ticketsSvcSpy.validateExitByText.and.returnValue(
      of({ isValidForExit: true, ticketId: 'ticket-hw-1' } as any),
    );
    ticketsSvcSpy.addExitTicket.and.returnValue(
      of(new HttpResponse({ status: 202, body: hwPending })),
    );

    component.onValidateExitByText('QR-HW');

    expect(gateOpStoreSpy.startPolling).toHaveBeenCalledWith('op-hw-1');
    expect(component.validationMessage).toBe('Waiting for Gate Confirmation');
    expect(toastSpy.success).not.toHaveBeenCalled();

    operationUpdatesSubject.next(hwCompleted);

    expect(gateOpStoreSpy.stopPolling).toHaveBeenCalledWith('op-hw-1');
    expect(component.validationMessage).toBe('Exit recorded successfully');
    expect(toastSpy.success).toHaveBeenCalledTimes(1);
    expect(ticketsSvcSpy.getTicketsForExit).toHaveBeenCalledTimes(1);
  });

  it('displays failure on HTTP 200 with Failed status (T06)', () => {
    const failedOp = makeOp({
      operationId: 'op-fail-1',
      ticketId: 'ticket-fail-1',
      status: 'Failed',
      completionMode: 'Software',
      ticketExited: false,
      archived: false,
    });

    ticketsSvcSpy.validateExitByText.and.returnValue(
      of({ isValidForExit: true, ticketId: 'ticket-fail-1' } as any),
    );
    ticketsSvcSpy.addExitTicket.and.returnValue(
      of(new HttpResponse({ status: 200, body: failedOp })),
    );

    component.onValidateExitByText('QR-FAIL');

    expect(gateOpStoreSpy.stopPolling).toHaveBeenCalledWith('op-fail-1');
    expect(toastSpy.success).not.toHaveBeenCalled();
    expect(toastSpy.error).toHaveBeenCalledWith('Failed to complete exit');
    expect(component.validationOpenGateError).toBe('Failed to complete exit');
  });

  it('handles MQTT QR Software exit with gateOpened=false and ticketExited=true without calling ExitTicket again (T09, T10)', () => {
    const swOp = makeOp({
      operationId: 'op-mqtt-1',
      ticketId: 'ticket-mqtt-1',
      status: 'Completed',
      completionMode: 'Software',
      isAcknowledged: false,
      ticketExited: true,
      archived: true,
      topic: '',
      payload: '',
    });
    gateOpStoreSpy.refreshOperation.and.returnValue(of(swOp));

    mqttCaptureSubject.next({
      deviceId: '1',
      captureId: true,
      operationId: 'op-mqtt-1',
      operationStatus: 'Completed',
      ticketId: 'ticket-mqtt-1',
      isValidForExit: true,
      ticketExited: true,
      gateOpened: false,
      workflowSucceeded: true,
      openGateTopic: '',
      openGatePayload: '',
    });

    expect(gateOpStoreSpy.refreshOperation).toHaveBeenCalledWith('op-mqtt-1');
    expect(ticketsSvcSpy.addExitTicket).not.toHaveBeenCalled();
    expect(gateSvcSpy.openGate).not.toHaveBeenCalled();
    expect(toastSpy.success).toHaveBeenCalledTimes(1);
    expect(toastSpy.error).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.getTicketsForExit).toHaveBeenCalledTimes(1);
  });

  it('deduplicates SignalR GateOperationStatusChanged, TicketExited, and REST completion events (T11, T12)', () => {
    const swOp = makeOp({
      operationId: 'op-dedup-1',
      ticketId: 'ticket-dedup-1',
      status: 'Completed',
      completionMode: 'Software',
      ticketExited: true,
      archived: true,
    });

    // SignalR arrives before REST response
    component.textValidationResult = { isValidForExit: true, ticketId: 'ticket-dedup-1' } as any;
    operationUpdatesSubject.next(swOp);
    operationUpdatesSubject.next(swOp);
    ticketExitedSubject.next({
      ticketId: 'ticket-dedup-1' as any,
      gateId: 'gate-1',
      gateNumber: 2,
      exitDate: '2026-11-26T10:00:01Z',
      hour: 10,
      price: 20,
    });

    // Subsequent REST completion for the same operation
    ticketsSvcSpy.addExitTicket.and.returnValue(of(new HttpResponse({ status: 200, body: swOp })));
    component.addExitTicket({ id: 'ticket-dedup-1' } as any);

    expect(toastSpy.success).toHaveBeenCalledTimes(1);
    expect(ticketsSvcSpy.getTicketsForExit).toHaveBeenCalledTimes(1);
  });

  it('handles GateExitMqttDisabled as terminal failure and retries with fresh requestId without repaying (T13, T15)', () => {
    const canceledOp = makeOp({
      operationId: 'op-canceled-1',
      ticketId: 'ticket-retry-1',
      status: 'Failed',
      completionMode: 'Hardware',
      reasonCode: 'GateExitMqttDisabled',
      ticketExited: false,
      archived: false,
    });
    const retryCompletedOp = makeOp({
      operationId: 'op-retry-2',
      ticketId: 'ticket-retry-1',
      status: 'Completed',
      completionMode: 'Software',
      ticketExited: true,
      archived: true,
    });

    ticketsSvcSpy.addExitTicket.and.returnValues(
      of(new HttpResponse({ status: 200, body: canceledOp })),
      of(new HttpResponse({ status: 200, body: retryCompletedOp })),
    );

    component.addExitTicket({ id: 'ticket-retry-1' } as any);

    expect(gateOpStoreSpy.stopPolling).toHaveBeenCalledWith('op-canceled-1');
    expect(component.validationOpenGateError).toBe(
      'The previous hardware exit operation was canceled. Please retry the exit.',
    );

    component.onRetryExitGateOperation('op-canceled-1');

    expect(ticketsSvcSpy.collectCashier).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(2);
    const firstReqId = ticketsSvcSpy.addExitTicket.calls.argsFor(0)[1];
    const secondReqId = ticketsSvcSpy.addExitTicket.calls.argsFor(1)[1];
    expect(firstReqId).toBeTruthy();
    expect(secondReqId).toBeTruthy();
    expect(secondReqId).not.toEqual(firstReqId);
    expect(component.validationMessage).toBe('Exit recorded successfully');
  });

  it('stops polling on Unknown terminal operation and preserves gate config validation (T07, T08, T14)', () => {
    const unknownOp = makeOp({
      operationId: 'op-unk-1',
      ticketId: 'ticket-unk-1',
      status: 'Unknown',
      completionMode: 'Hardware',
      ticketExited: false,
      archived: false,
    });

    ticketsSvcSpy.addExitTicket.and.returnValue(
      of(new HttpResponse({ status: 200, body: unknownOp })),
    );

    component.addExitTicket({ id: 'ticket-unk-1' } as any);
    expect(gateOpStoreSpy.stopPolling).toHaveBeenCalledWith('op-unk-1');
    expect(toastSpy.warn).toHaveBeenCalled();

    // Missing controller mapping blocks validation (T08)
    component.gateConnectionInfo = {
      gateId: 'gate-1',
      controlIp: '',
      hasQrPrinterName: false,
      hasReceiptPrinterName: false,
    };
    expect(component.isExitGateConnectionReady).toBeFalse();
    component.onValidateExitByText('QR-BLOCKED');
    expect(ticketsSvcSpy.validateExitByText).not.toHaveBeenCalled();
  });

  it('blocks exit for unpaid ticket and requires fee collection (T17)', () => {
    ticketsSvcSpy.validateExitByText.and.returnValue(
      of({
        isValidForExit: false,
        ticketId: 'ticket-unpaid',
        reasonCode: 'BasePaymentRequired',
        requiresBasePayment: true,
      } as any),
    );
    ticketsSvcSpy.calculateTicketSalary.and.returnValue(
      of({
        ticketId: 'ticket-unpaid',
        basePrice: 25,
        totalSalary: 25,
        isCollectByCashier: false,
      } as any),
    );

    component.onValidateExitByText('QR-UNPAID');

    expect(ticketsSvcSpy.addExitTicket).not.toHaveBeenCalled();
    expect(component.validationAwaitingCollection).toBeTrue();
    expect(component.validationMessage).toBe('Awaiting exit fee collection');
  });

  it('provides required Arabic and English exit translations and validation block labels (T19, T20)', () => {
    expect(EXITGATE_I18N.en['collect_and_open_gate']).toBe('Confirm Collection & Complete Exit');
    expect(EXITGATE_I18N.en['awaiting_exit_collection']).toBe('Awaiting exit fee collection');
    expect(EXITGATE_I18N.en['validate_open_gate']).toBe('Validate & Complete Exit');
    expect(EXITGATE_I18N.en['open_gate']).toBe('Confirm Exit');
    expect(EXITGATE_I18N.en['opening_gate']).toBe('Recording exit...');
    expect(EXITGATE_I18N.en['waiting_gate_confirmation']).toBe('Processing exit...');
    expect(EXITGATE_I18N.en['gate_opened_successfully']).toBe('Exit recorded successfully');
    expect(EXITGATE_I18N.en['open_gate_failed']).toBe('Failed to complete exit');
    expect(EXITGATE_I18N.en['gate_exit_mqtt_disabled']).toBe(
      'The previous hardware exit operation was canceled. Please retry the exit.',
    );

    expect(EXITGATE_I18N.ar['collect_and_open_gate']).toBe('تأكيد التحصيل وتسجيل الخروج');
    expect(EXITGATE_I18N.ar['awaiting_exit_collection']).toBe('في انتظار تحصيل رسوم الخروج');
    expect(EXITGATE_I18N.ar['validate_open_gate']).toBe('تحقق وسجل الخروج');
    expect(EXITGATE_I18N.ar['open_gate']).toBe('تأكيد الخروج');
    expect(EXITGATE_I18N.ar['opening_gate']).toBe('جاري تسجيل الخروج...');
    expect(EXITGATE_I18N.ar['waiting_gate_confirmation']).toBe('جاري تنفيذ عملية الخروج');
    expect(EXITGATE_I18N.ar['gate_opened_successfully']).toBe('تم تسجيل الخروج بنجاح');
    expect(EXITGATE_I18N.ar['open_gate_failed']).toBe('تعذر تسجيل الخروج');
    expect(EXITGATE_I18N.ar['gate_exit_mqtt_disabled']).toBe(
      'تم إلغاء عملية الخروج السابقة الخاصة بالبوابة. يرجى إعادة محاولة تسجيل الخروج.',
    );

    const validationFixture = TestBed.createComponent(ExitValidationBlockComponent);
    const validationCmp = validationFixture.componentInstance;

    validationCmp.activeOperation = makeOp({
      status: 'Failed',
      reasonCode: 'GateExitMqttDisabled',
      completionMode: 'Hardware',
    });
    expect(validationCmp.operationStatusLabelKey).toBe('gate_exit_mqtt_disabled');
    expect(validationCmp.canRetryNewExit).toBeTrue();

    validationCmp.activeOperation = makeOp({
      status: 'Unknown',
      completionMode: 'Hardware',
    });
    expect(validationCmp.operationStatusLabelKey).toBe('gate_execution_unknown');
    expect(validationCmp.canRetryNewExit).toBeTrue();

    validationCmp.activeOperation = makeOp({
      status: 'Pending',
      completionMode: 'Hardware',
    });
    expect(validationCmp.operationStatusLabelKey).toBe('waiting_gate_confirmation_hardware');
  });

  // =========================================================================
  // Exit Idempotency & HTTP Request Recovery Tests (TC-01 through TC-16)
  // =========================================================================

  it('TC-01 / TC-16: generates a valid UUID, persists it before HTTP submission, and clears context on completion', () => {
    const swOp = makeOp({
      operationId: 'op-tc01',
      ticketId: 'ticket-tc01',
      commandId: '9007199254740993456',
      status: 'Completed',
      completionMode: 'Software',
      ticketExited: true,
      archived: true,
    });
    let persistedBeforeHttp: PendingExitRequest | null = null;
    const response$ = new Subject<HttpResponse<GateOperationResponse>>();

    ticketsSvcSpy.addExitTicket.and.callFake((ticketId: string, requestId?: string) => {
      persistedBeforeHttp = gateOpStoreSpy.getPendingExitRequest(
        currentUserName,
        currentGateId,
        ticketId,
      );
      expect(persistedBeforeHttp).not.toBeNull();
      expect(persistedBeforeHttp!.requestId).toBe(requestId!);
      return response$.asObservable();
    });

    component.addExitTicket({ id: 'ticket-tc01' } as any);

    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(1);
    const sentRequestId = ticketsSvcSpy.addExitTicket.calls.argsFor(0)[1]!;
    expect(sentRequestId).toMatch(UUID_V4_REGEX);
    expect(persistedBeforeHttp).not.toBeNull();
    expect(persistedBeforeHttp!.userId).toBe('cashier-1');
    expect(persistedBeforeHttp!.gateId).toBe('gate-1');
    expect(persistedBeforeHttp!.ticketId).toBe('ticket-tc01');

    // Complete operation -> clears resolved PendingExitRequest from sessionStorage (TC-16, AC-13)
    response$.next(new HttpResponse({ status: 200, body: swOp }));
    response$.complete();

    expect(component.pendingExitRequest).toBeNull();
    expect(component.exitSubmissionUncertain).toBeFalse();
    expect(gateOpStoreSpy.getPendingExitRequest('cashier-1', 'gate-1', 'ticket-tc01')).toBeNull();
    expect(component.activeExitGateOperation?.commandId).toBe('9007199254740993456');
    expect(component.validationMessage).toBe('Exit recorded successfully');
  });

  it('TC-02 / TC-13: recovers completed Software exit after lost HTTP response by replaying original UUID without creating a new exit', () => {
    const completedSwOp = makeOp({
      operationId: 'op-tc02',
      ticketId: 'ticket-tc02',
      commandId: '9007199254740993777',
      status: 'Completed',
      completionMode: 'Software',
      isAcknowledged: false,
      ticketExited: true,
      archived: true,
    });

    // Initial HTTP call loses response after backend completed the operation
    ticketsSvcSpy.addExitTicket.and.returnValues(
      throwError(() => ({ status: 0, message: 'Network Error' })),
      of(new HttpResponse({ status: 200, body: completedSwOp })),
    );

    component.addExitTicket({ id: 'ticket-tc02' } as any);

    const originalRequestId = ticketsSvcSpy.addExitTicket.calls.argsFor(0)[1]!;
    expect(component.exitSubmissionUncertain).toBeTrue();
    expect(component.activeExitGateOperation).toBeNull();
    expect(toastSpy.success).not.toHaveBeenCalled();
    expect(
      gateOpStoreSpy.getPendingExitRequest('cashier-1', 'gate-1', 'ticket-tc02')?.requestId,
    ).toBe(originalRequestId);

    // Replay reuses EXACT original UUID and recovers the completed operation
    component.onRecoverPendingExitRequest();

    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(2);
    expect(ticketsSvcSpy.addExitTicket.calls.argsFor(1)[1]).toBe(originalRequestId);
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();
    expect(gateSvcSpy.openGate).not.toHaveBeenCalled();
    expect(component.exitSubmissionUncertain).toBeFalse();
    expect(component.pendingExitRequest).toBeNull();
    expect(gateOpStoreSpy.getPendingExitRequest('cashier-1', 'gate-1', 'ticket-tc02')).toBeNull();
    expect(component.validationMessage).toBe('Exit recorded successfully');
    expect(toastSpy.success).toHaveBeenCalledTimes(1);
  });

  it('TC-03: preserves original UUID on HTTP timeout (TimeoutError / 504) and reuses it on replay', () => {
    const hwPending = makeOp({
      operationId: 'op-tc03',
      ticketId: 'ticket-tc03',
      status: 'Pending',
      completionMode: 'Hardware',
      ticketExited: false,
      archived: false,
    });

    ticketsSvcSpy.addExitTicket.and.returnValues(
      throwError(() => ({ name: 'TimeoutError', message: 'Timeout has occurred' })),
      throwError(() => ({ status: 504, message: 'Gateway Timeout' })),
      of(new HttpResponse({ status: 202, body: hwPending })),
    );

    component.addExitTicket({ id: 'ticket-tc03' } as any);
    const firstId = ticketsSvcSpy.addExitTicket.calls.argsFor(0)[1]!;
    expect(component.exitSubmissionUncertain).toBeTrue();
    expect(component.activeExitGateOperation).toBeNull();

    // First replay hits 504 -> still preserves original UUID
    component.onRecoverPendingExitRequest();
    expect(ticketsSvcSpy.addExitTicket.calls.argsFor(1)[1]).toBe(firstId);
    expect(component.exitSubmissionUncertain).toBeTrue();

    // Second replay succeeds -> still reuses EXACT original UUID
    component.onRecoverPendingExitRequest();
    expect(ticketsSvcSpy.addExitTicket.calls.argsFor(2)[1]).toBe(firstId);
    expect(component.exitSubmissionUncertain).toBeFalse();
    expect(gateOpStoreSpy.startPolling).toHaveBeenCalledWith('op-tc03');
  });

  it('TC-04: preserves request identity on network disconnect and reuses it even if ticket is re-submitted', () => {
    ticketsSvcSpy.addExitTicket.and.returnValue(throwError(() => ({ status: 0 })));

    component.addExitTicket({ id: 'ticket-tc04' } as any);
    const firstId = ticketsSvcSpy.addExitTicket.calls.argsFor(0)[1]!;

    expect(component.exitSubmissionUncertain).toBeTrue();
    expect(component.pendingExitRequest?.requestId).toBe(firstId);
    expect(toastSpy.success).not.toHaveBeenCalled();

    // Even if the cashier scans/submits the same ticket again, the original UUID is reused (no conflicting UUID)
    component.addExitTicket({ id: 'ticket-tc04' } as any);
    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(2);
    expect(ticketsSvcSpy.addExitTicket.calls.argsFor(1)[1]).toBe(firstId);
  });

  it('TC-05: restores unresolved PendingExitRequest after browser refresh without auto-submitting ExitTicket', () => {
    ticketsSvcSpy.addExitTicket.and.returnValue(throwError(() => ({ status: 0 })));
    component.addExitTicket({ id: 'ticket-tc05' } as any);
    const originalRequestId = ticketsSvcSpy.addExitTicket.calls.argsFor(0)[1]!;

    // Simulate browser refresh by destroying and creating a brand-new component instance
    fixture.destroy();
    ticketsSvcSpy.addExitTicket.calls.reset();
    gateOpStoreSpy.recoverForGate.and.returnValue(of([]));

    const refreshedFixture = TestBed.createComponent(ExitgateComponent);
    const refreshedComponent = refreshedFixture.componentInstance;
    refreshedFixture.detectChanges();

    // Must NOT automatically initiate POST /api/Ticket/ExitTicket or Gate/open on refresh
    expect(ticketsSvcSpy.addExitTicket).not.toHaveBeenCalled();
    expect(gateSvcSpy.openGate).not.toHaveBeenCalled();
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();

    // Must restore original unresolved PendingExitRequest context
    expect(refreshedComponent.pendingExitRequest?.requestId).toBe(originalRequestId);
    expect(refreshedComponent.pendingExitRequest?.ticketId).toBe('ticket-tc05');
    expect(refreshedComponent.exitSubmissionUncertain).toBeTrue();
    expect(toastSpy.success).not.toHaveBeenCalled();

    // Explicit replay after refresh reuses the restored original UUID
    const recoveredOp = makeOp({
      operationId: 'op-tc05',
      ticketId: 'ticket-tc05',
      status: 'Completed',
      completionMode: 'Software',
      ticketExited: true,
      archived: true,
    });
    ticketsSvcSpy.addExitTicket.and.returnValue(
      of(new HttpResponse({ status: 200, body: recoveredOp })),
    );

    refreshedComponent.onRecoverPendingExitRequest();
    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(1);
    expect(ticketsSvcSpy.addExitTicket.calls.argsFor(0)[1]).toBe(originalRequestId);
    expect(refreshedComponent.pendingExitRequest).toBeNull();
    expect(refreshedComponent.exitSubmissionUncertain).toBeFalse();

    refreshedFixture.destroy();
  });

  it('TC-06: prevents duplicate concurrent HTTP submissions on rapid duplicate button clicks', () => {
    const inFlight$ = new Subject<HttpResponse<GateOperationResponse>>();
    ticketsSvcSpy.addExitTicket.and.returnValue(inFlight$.asObservable());

    component.addExitTicket({ id: 'ticket-tc06' } as any);
    component.addExitTicket({ id: 'ticket-tc06' } as any);
    component.onRecoverPendingExitRequest();

    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(1);

    inFlight$.next(
      new HttpResponse({
        status: 200,
        body: makeOp({ operationId: 'op-tc06', ticketId: 'ticket-tc06' }),
      }),
    );
    inFlight$.complete();
  });

  it('TC-07 / TC-08 / TC-09: generates a fresh UUID on explicit retry after confirmed Failed, TimedOut, and Unknown statuses', () => {
    const statuses: Array<'Failed' | 'TimedOut' | 'Unknown'> = ['Failed', 'TimedOut', 'Unknown'];

    for (const terminalStatus of statuses) {
      sessionStorage.clear();
      ticketsSvcSpy.addExitTicket.calls.reset();
      toastSpy.warn.calls.reset();
      toastSpy.error.calls.reset();

      const ticketId = `ticket-${terminalStatus.toLowerCase()}`;
      const terminalOp = makeOp({
        operationId: `op-${terminalStatus}-1`,
        ticketId,
        status: terminalStatus,
        completionMode: 'Hardware',
        ticketExited: false,
        archived: false,
      });
      const retryCompletedOp = makeOp({
        operationId: `op-${terminalStatus}-2`,
        ticketId,
        status: 'Completed',
        completionMode: 'Hardware',
        isAcknowledged: true,
        ticketExited: true,
        archived: true,
      });

      ticketsSvcSpy.addExitTicket.and.returnValues(
        of(new HttpResponse({ status: 200, body: terminalOp })),
        of(new HttpResponse({ status: 200, body: retryCompletedOp })),
      );

      component.addExitTicket({ id: ticketId } as any);

      if (terminalStatus === 'Unknown') {
        expect(toastSpy.warn).toHaveBeenCalledWith('Gate Execution Unknown');
        expect(component.validationOpenGateError).toBe('Gate Execution Unknown');
      }
      // Terminal unsuccessful status clears the dead PendingExitRequest
      expect(gateOpStoreSpy.getPendingExitRequest('cashier-1', 'gate-1', ticketId)).toBeNull();

      // Explicit fresh retry generates a brand-new UUID
      component.onRetryExitGateOperation(terminalOp.operationId);

      expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(2);
      const firstId = ticketsSvcSpy.addExitTicket.calls.argsFor(0)[1]!;
      const secondId = ticketsSvcSpy.addExitTicket.calls.argsFor(1)[1]!;
      expect(firstId).toMatch(UUID_V4_REGEX);
      expect(secondId).toMatch(UUID_V4_REGEX);
      expect(secondId).not.toEqual(firstId);
      expect(component.validationMessage).toBe('Exit recorded successfully');
    }
  });

  it('TC-10: SignalR reconnection performs read-only sync and never requests a new exit or hardware command', () => {
    ticketsSvcSpy.addExitTicket.and.returnValue(throwError(() => ({ status: 0 })));
    component.addExitTicket({ id: 'ticket-tc10' } as any);
    ticketsSvcSpy.addExitTicket.calls.reset();

    const completedOp = makeOp({
      operationId: 'op-tc10',
      ticketId: 'ticket-tc10',
      status: 'Completed',
      completionMode: 'Hardware',
      isAcknowledged: true,
      ticketExited: true,
      archived: true,
    });
    gateOpStoreSpy.recoverForGate.and.returnValue(of([completedOp]));

    reconnectedSubject.next();

    expect(ticketsSvcSpy.addExitTicket).not.toHaveBeenCalled();
    expect(gateSvcSpy.openGate).not.toHaveBeenCalled();
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();
    expect(gateOpStoreSpy.recoverForGate).toHaveBeenCalledWith('gate-1', '1', 'ticket-tc10');
    expect(component.pendingExitRequest).toBeNull();
    expect(component.exitSubmissionUncertain).toBeFalse();
    expect(component.validationMessage).toBe('Exit recorded successfully');
  });

  it('TC-11: isolates persisted PendingExitRequest across different users, gates, and tickets', () => {
    ticketsSvcSpy.addExitTicket.and.returnValue(throwError(() => ({ status: 0 })));

    // User 1 on Gate 1 fails on Ticket A
    component.addExitTicket({ id: 'ticket-A' } as any);
    const reqIdA = ticketsSvcSpy.addExitTicket.calls.argsFor(0)[1]!;

    // Different ticket B on same user/gate MUST get a new UUID
    component.addExitTicket({ id: 'ticket-B' } as any);
    const reqIdB = ticketsSvcSpy.addExitTicket.calls.argsFor(1)[1]!;
    expect(reqIdB).not.toBe(reqIdA);

    // Different user on Gate 1 MUST NOT reuse User 1's request for Ticket A
    currentUserName = 'cashier-2';
    component.addExitTicket({ id: 'ticket-A' } as any);
    const reqIdUser2 = ticketsSvcSpy.addExitTicket.calls.argsFor(2)[1]!;
    expect(reqIdUser2).not.toBe(reqIdA);

    // Different gate for User 1 MUST NOT reuse Gate 1's request for Ticket A
    currentUserName = 'cashier-1';
    currentGateId = 'gate-2';
    component.addExitTicket({ id: 'ticket-A' } as any);
    const reqIdGate2 = ticketsSvcSpy.addExitTicket.calls.argsFor(3)[1]!;
    expect(reqIdGate2).not.toBe(reqIdA);
  });

  it('TC-12: preserves confirmed base and sanction payments without duplicate payment during exit recovery', () => {
    ticketsSvcSpy.addExitTicket.and.returnValues(
      throwError(() => ({ status: 0 })),
      of(
        new HttpResponse({
          status: 200,
          body: makeOp({
            operationId: 'op-tc12',
            ticketId: 'ticket-paid-sanction',
            status: 'Completed',
            completionMode: 'Software',
            ticketExited: true,
            archived: true,
          }),
        }),
      ),
    );

    component.selectedTicketForExceed = {
      id: 'ticket-paid-sanction',
      startDate: '2026-12-14T08:00:00Z',
      vehicleNumber: 'ABC-123',
      cardNumber: null,
      uniqueCode: 'T-12',
      isSubscribe: false,
      price: 50,
    };

    component.exitSelectedTicketAfterExceed();
    expect(component.exitSubmissionUncertain).toBeTrue();

    component.onRecoverPendingExitRequest();

    expect(ticketsSvcSpy.collectCashier).not.toHaveBeenCalled();
    expect(exceedSvcSpy.create).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(2);
    expect(ticketsSvcSpy.addExitTicket.calls.argsFor(1)[1]).toBe(
      ticketsSvcSpy.addExitTicket.calls.argsFor(0)[1],
    );
    expect(component.validationMessage).toBe('Exit recorded successfully');
  });

  it('TC-14: recovers Hardware Exit Mode operation (Pending -> Acknowledged -> Completed) without unintended new commands', () => {
    const hwPending = makeOp({
      operationId: 'op-hw-14',
      ticketId: 'ticket-hw-14',
      commandId: '9007199254740993999',
      status: 'Pending',
      completionMode: 'Hardware',
      isAcknowledged: false,
      ticketExited: false,
      archived: false,
    });
    const hwAck = makeOp({
      operationId: 'op-hw-14',
      ticketId: 'ticket-hw-14',
      commandId: '9007199254740993999',
      status: 'Acknowledged',
      completionMode: 'Hardware',
      isAcknowledged: true,
      ticketExited: false,
      archived: false,
    });
    const hwCompleted = makeOp({
      operationId: 'op-hw-14',
      ticketId: 'ticket-hw-14',
      commandId: '9007199254740993999',
      status: 'Completed',
      completionMode: 'Hardware',
      isAcknowledged: true,
      ticketExited: true,
      archived: true,
    });

    // Lost response during initial Hardware exit -> read-only check recovers Pending op
    ticketsSvcSpy.addExitTicket.and.returnValue(throwError(() => ({ status: 0 })));
    component.addExitTicket({ id: 'ticket-hw-14' } as any);
    expect(component.exitSubmissionUncertain).toBeTrue();

    gateOpStoreSpy.recoverForGate.and.returnValue(of([hwPending]));
    component.onCheckPendingExitStatus();

    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(1);
    expect(gateOpStoreSpy.startPolling).toHaveBeenCalledWith('op-hw-14');
    expect(component.exitSubmissionUncertain).toBeFalse();
    expect(component.validationMessage).toBe('Waiting for Gate Confirmation');
    expect(component.activeExitGateOperation?.commandId).toBe('9007199254740993999');

    // Acknowledged waits for application completion (no false success yet)
    operationUpdatesSubject.next(hwAck);
    expect(component.validationMessage).toBe('Completing Ticket Archive');
    expect(toastSpy.success).not.toHaveBeenCalled();

    // Completed clears persisted request context and shows authoritative success
    operationUpdatesSubject.next(hwCompleted);
    expect(gateOpStoreSpy.stopPolling).toHaveBeenCalledWith('op-hw-14');
    expect(gateOpStoreSpy.getPendingExitRequest('cashier-1', 'gate-1', 'ticket-hw-14')).toBeNull();
    expect(component.validationMessage).toBe('Exit recorded successfully');
    expect(toastSpy.success).toHaveBeenCalledTimes(1);
    expect(gateSvcSpy.openGate).not.toHaveBeenCalled();
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();
  });

  it('TC-15: handles GateRequestIdConflict without silently replacing UUID or triggering another exit attempt', () => {
    ticketsSvcSpy.addExitTicket.and.returnValue(
      throwError(() => ({
        status: 409,
        error: {
          errors: [{ code: 'GateRequestIdConflict', message: 'Request ID conflict' }],
        },
      })),
    );

    component.addExitTicket({ id: 'ticket-tc15' } as any);

    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(1);
    expect(gateSvcSpy.openGate).not.toHaveBeenCalled();
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();
    expect(component.exitRequestConflict).toBeTrue();
    expect(component.exitSubmissionUncertain).toBeFalse();
    expect(component.pendingExitRequest).toBeNull();
    expect(gateOpStoreSpy.getPendingExitRequest('cashier-1', 'gate-1', 'ticket-tc15')).toBeNull();
    expect(toastSpy.success).not.toHaveBeenCalled();
    expect(toastSpy.error).toHaveBeenCalledWith(EXITGATE_I18N.en['exit_request_id_conflict']);
  });

  it('handles GateOperationPending 409 by recovering the blocking operation without generating a new attempt', () => {
    const blockingOp = makeOp({
      operationId: 'op-blocking-1',
      ticketId: 'ticket-pending-409',
      status: 'Published',
      completionMode: 'Hardware',
      ticketExited: false,
      archived: false,
    });
    ticketsSvcSpy.addExitTicket.and.returnValue(
      throwError(() => ({
        status: 409,
        error: {
          code: 'GateOperationPending',
          existingOperationId: 'op-blocking-1',
        },
      })),
    );
    gateOpStoreSpy.refreshOperation.and.returnValue(of(blockingOp));

    component.addExitTicket({ id: 'ticket-pending-409' } as any);

    expect(ticketsSvcSpy.addExitTicket).toHaveBeenCalledTimes(1);
    expect(gateOpStoreSpy.refreshOperation).toHaveBeenCalledWith('op-blocking-1');
    expect(component.activeExitGateOperation?.operationId).toBe('op-blocking-1');
    expect(gateOpStoreSpy.startPolling).toHaveBeenCalledWith('op-blocking-1');
    expect(component.exitSubmissionUncertain).toBeFalse();
    expect(
      gateOpStoreSpy.getPendingExitRequest('cashier-1', 'gate-1', 'ticket-pending-409'),
    ).toBeNull();
  });

  it('handles TicketExited SignalR notification without price without crashing and filters cross-gate events', () => {
    const initialSanctionsNonce = component.sanctionsTicketsRefreshNonce;

    ticketExitedSubject.next({
      ticketId: 'ticket-other-gate',
      gateId: 'gate-other',
      gateNumber: '3',
      exitDate: '2026-12-16T10:00:00',
    });

    expect(component.sanctionsTicketsRefreshNonce).toBe(initialSanctionsNonce + 1);
    expect(ticketsSvcSpy.getTicketsForExit).not.toHaveBeenCalled();
    expect(toastSpy.success).not.toHaveBeenCalled();

    ticketExitedSubject.next({
      ticketId: 'ticket-same-gate',
      gateId: 'gate-1',
      gateNumber: '2',
      exitDate: '2026-12-16T10:05:00',
    });

    expect(ticketsSvcSpy.getTicketsForExit).toHaveBeenCalledTimes(1);
    expect(toastSpy.success).toHaveBeenCalledWith('Gate 2 - Ticket #ticket-same-gate exited');
  });

  it('preserves multiple same-day exits for the same vehicle plate in the exit tickets table', () => {
    ticketsSvcSpy.getTicketsForExit.and.returnValue(
      of({
        totalPrice: 40,
        items: [
          {
            id: 'ticket-a',
            plate: 'ABC 123',
            action: 'OUT',
            time: '2026-12-16T09:00:00',
            gate: '2',
            price: 20,
          },
          {
            id: 'ticket-b',
            plate: 'ABC 123',
            action: 'OUT',
            time: '2026-12-16T11:00:00',
            gate: '2',
            price: 20,
          },
        ],
      } as any),
    );

    component.reloadList();

    expect(component.tickets.length).toBe(2);
    expect(component.filtered.length).toBe(2);
  });

  it('calls POST /api/Gate/operations/{id}/retry via onRetryArchiveOperation for Acknowledged exits', () => {
    const completedOp = makeOp({
      operationId: 'op-ack-1',
      ticketId: 'ticket-ack-1',
      status: 'Completed',
      completionMode: 'Hardware',
      isAcknowledged: true,
      ticketExited: true,
      archived: true,
    });
    gateOpSvcSpy.retryOperation.and.returnValue(
      of(new HttpResponse({ status: 200, body: completedOp })),
    );

    component.onRetryArchiveOperation('op-ack-1');

    expect(gateOpSvcSpy.retryOperation).toHaveBeenCalledOnceWith('op-ack-1');
    expect(component.activeExitGateOperation?.status).toBe('Completed');
    expect(toastSpy.success).toHaveBeenCalledWith('Exit recorded successfully');
  });

  it('fetches authoritative validExitDate when selecting an overdue ticket directly from sanctions list', () => {
    ticketsSvcSpy.calculateTicketSalary.and.returnValue(
      of({
        ticketId: 'ticket-overdue-direct',
        enterDate: '2026-12-15T10:00:00',
        totalSalary: 20,
        basePrice: 20,
        exceedPrice: 0,
        totalPrice: 20,
        paidAmount: 20,
        outstandingAmount: 0,
        quotedSanctions: 0,
        requiredOvernightAmount: 0,
        validExitDate: '2026-12-15',
        reasonCode: 'OvernightPenaltyRequired',
        requiresOvernightPenalty: true,
        isExitValid: false,
        isValidForExit: false,
        isCollectByCashier: true,
      }),
    );
    component.allSanctions = [
      { id: 's-ov', name: 'Overnight', description: 'Overnight fine', amount: 50 },
    ];
    exceedSvcSpy.create.and.returnValue(
      of({
        ticketExceedTransactionId: 'tx-ov-1',
        ticketId: 'ticket-overdue-direct',
        exceedAmount: 50,
        exceedPrice: 50,
        ticketPrice: 20,
        totalPriceAfterExceed: 70,
        paidAmount: 70,
        outstandingAmount: 0,
        validExitDate: '2026-12-16',
        gateId: 'gate-1',
        userCollectId: 'c-1',
        superVisorCollectorId: null,
        sanctionIds: ['s-ov'],
        paymentStatus: 'Confirmed',
        paymentConfirmedAtUtc: '2026-12-16T12:00:00Z',
        createdAt: '2026-12-16T14:00:00',
        qrCode: null,
        ticketInfo: 'AB146441',
      }),
    );

    component.onExceedTicketSelected({
      id: 'ticket-overdue-direct',
      startDate: '2026-12-15T10:00:00',
      vehicleNumber: 'د ج ح 123',
      cardNumber: null,
      uniqueCode: 'AB146441',
      isSubscribe: false,
      price: 20,
    });
    component.selectedSanctionIds = ['s-ov'];
    component.submitExceedForValidatedTicket();

    expect(exceedSvcSpy.create).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({
        ticketId: 'ticket-overdue-direct',
        expectedAmount: 50,
        expectedValidExitDate: '2026-12-15',
      }),
    );
  });

  it('requires inline confirmation before sending Manual Open Gate command', () => {
    const manualOp = makeOp({
      operationId: 'op-manual-1',
      operationType: 'Manual',
      status: 'Completed',
      completionMode: 'Software',
      ticketId: null,
    });
    gateOpSvcSpy.openGate.and.returnValue(of(new HttpResponse({ status: 200, body: manualOp })));

    expect(component.confirmingManualOpen).toBeFalse();
    component.requestManualOpenGate();
    expect(component.confirmingManualOpen).toBeTrue();
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();

    component.cancelManualOpenGate();
    expect(component.confirmingManualOpen).toBeFalse();
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();

    component.requestManualOpenGate();
    component.confirmManualOpenGate();
    expect(component.confirmingManualOpen).toBeFalse();
    expect(gateOpSvcSpy.openGate).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({
        controllerId: '1',
        operationType: 'Manual',
      }),
    );
  });

  it('populates reconcilableGateOperations for TimedOut/Unknown ops and reconciles via supervisor panel', () => {
    const timedOutOp = makeOp({
      operationId: 'op-sup-to-1',
      ticketId: 'ticket-sup-1',
      operationType: 'Exit',
      status: 'TimedOut',
      completionMode: 'Hardware',
      ticketExited: false,
      archived: false,
    });
    const reconciledOp = makeOp({
      operationId: 'op-sup-to-1',
      ticketId: 'ticket-sup-1',
      operationType: 'Exit',
      status: 'Failed',
      completionMode: 'Hardware',
      ticketExited: false,
      archived: false,
    });

    const authStub = TestBed.inject(AuthService) as any;
    authStub.isSupervisor = () => true;
    gateOpSvcSpy.reconcileNonExecution.and.returnValue(of(reconciledOp));

    operationUpdatesSubject.next(timedOutOp);
    expect(component.reconcilableGateOperations.length).toBe(1);
    expect(component.reconcilableGateOperations[0].operationId).toBe('op-sup-to-1');

    component.supervisorReconcileEvidence['op-sup-to-1'] = 'Verified barrier stayed closed on CCTV';
    component.onSupervisorReconcileOperation('op-sup-to-1');

    expect(gateOpSvcSpy.reconcileNonExecution).toHaveBeenCalledOnceWith(
      'op-sup-to-1',
      'Verified barrier stayed closed on CCTV',
    );
    expect(component.reconcilableGateOperations.length).toBe(0);
    expect(component.supervisorReconcileEvidence['op-sup-to-1']).toBeUndefined();
  });
});
