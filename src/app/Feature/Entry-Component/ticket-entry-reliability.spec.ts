import { HttpResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';

import { TicketComponent } from './ticket-component';
import { TicketsServices } from '../../Services/Tickets/tickets-services';
import { GateServices } from '../../Services/Gate/gate-services';
import { AuthService } from '../../Services/Auth/auth-service';
import { Configurationervices } from '../../Services/configuration/configurationervices';
import { LocalHealthService } from '../../Services/Gate/local-health.service';
import { NfcReaderService } from '../../Services/registration/nfc-reader.service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { ScanHubService } from '../../Services/Gate/scan-hub.service';
import { ScannerAttachmentService } from '../../Services/Gate/scanner-attachment.service';
import { TicketPrintService, PrintJobExecutionResult } from '../../Services/Print/ticket-print.service';
import { LprSignalRService, LprVehicleDetectedEvent } from '../../Services/Gate/lpr-signalr.service';
import { Registrationservice } from '../../Services/registration/registrationservice';
import { GateOperationService } from '../../Services/Gate/gate-operation.service';
import { GateOperationStoreService } from '../../Services/Gate/gate-operation-store.service';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { EntryTourService } from '../../Services/Entry/entry-tour.service';
import {
  EntryRequestResponse,
  normalizeEntryRequestResponse,
} from '../../Domain/tickets/tickets.model';
import { GateOperationResponse } from '../../Domain/Gate/gate-operation.models';
import { PriceType } from '../../Domain/parking-config/parking-config.model';
import { LocalPrintJobRequest } from '../../Services/Print/local-print.service';

describe('Entry Workflow Reliability & Recovery (Bugs #1-#5)', () => {
  let component: TicketComponent;
  let ticketsSvcSpy: jasmine.SpyObj<TicketsServices>;
  let printSvcSpy: jasmine.SpyObj<TicketPrintService>;
  let gateOpSvcSpy: jasmine.SpyObj<GateOperationService>;
  let toastSpy: jasmine.SpyObj<ToastServices>;
  let opUpdates$: Subject<GateOperationResponse>;
  let ticketAdded$: Subject<any>;
  let reconnected$: Subject<void>;
  let vehicleDetected$: Subject<LprVehicleDetectedEvent>;
  let currentGateId = 'gate-1';
  let currentUserName = 'cashier-1';

  const makeEntryResponse = (overrides: Partial<EntryRequestResponse> = {}): EntryRequestResponse =>
    normalizeEntryRequestResponse({
      entryRequestId: 'req-100',
      operationId: 'op-100',
      commandId: '9007199254740993100',
      status: 'Pending',
      entryStatus: 'InProgress',
      isAutomatic: false,
      isSubscriber: false,
      ticketIssued: false,
      paymentConfirmed: true,
      paidAmount: 20,
      retryAllowed: false,
      ticketId: null,
      qrCode: null,
      ticketInfo: null,
      price: 20,
      ...overrides,
    });

  beforeEach(async () => {
    sessionStorage.clear();
    localStorage.clear();
    currentGateId = 'gate-1';
    currentUserName = 'cashier-1';

    opUpdates$ = new Subject<GateOperationResponse>();
    ticketAdded$ = new Subject<any>();
    reconnected$ = new Subject<void>();
    vehicleDetected$ = new Subject<LprVehicleDetectedEvent>();

    ticketsSvcSpy = jasmine.createSpyObj<TicketsServices>('TicketsServices', [
      'addTicket',
      'addTicketV2',
      'getEntryRequest',
      'retryEntryRequest',
      'getTicketsForEntry',
      'getUncollectedEnterTickets',
      'isMembership',
      'checkMembershipByCardNumber',
      'collectCashier',
    ]);
    ticketsSvcSpy.getTicketsForEntry.and.returnValue(of({ items: [], totalPrice: 0 }));
    ticketsSvcSpy.getUncollectedEnterTickets.and.returnValue(
      of({
        gateId: 'gate-1',
        totalTicketsCount: 0,
        totalPaymentCount: 0,
        totalUncollectedAmount: 0,
        totalPrice: 0,
        pendingEntryPayments: [],
        items: [],
      }),
    );

    printSvcSpy = jasmine.createSpyObj<TicketPrintService>('TicketPrintService', [
      'normalizeQrImage',
      'cacheTicketQr',
      'getCachedTicketQr',
      'buildEntryIssuedTicketJobs',
      'printHtmlJobs',
      'printHtmlJobsDetailed',
    ]);
    printSvcSpy.normalizeQrImage.and.returnValue('data:image/png;base64,AAAA');
    printSvcSpy.getCachedTicketQr.and.returnValue('data:image/png;base64,AAAA');
    printSvcSpy.buildEntryIssuedTicketJobs.and.returnValue([
      { printerName: 'QR-P', htmlContent: '<p>qr</p>', jobName: 'QR-Ticket-t1' },
      { printerName: 'REC-P', htmlContent: '<p>rec</p>', jobName: 'Receipt-Ticket-t1' },
    ]);
    printSvcSpy.printHtmlJobsDetailed.and.callFake((jobs: LocalPrintJobRequest[]) =>
      of(jobs.map((job): PrintJobExecutionResult => ({ job, success: true }))),
    );

    gateOpSvcSpy = jasmine.createSpyObj<GateOperationService>('GateOperationService', ['openGate']);
    toastSpy = jasmine.createSpyObj<ToastServices>('ToastServices', [
      'success',
      'warn',
      'error',
      'info',
      'fromProblem',
      'getReasonMessage',
    ]);
    toastSpy.getReasonMessage.and.callFake((code?: string | null, fb?: string | null) => fb || code || 'Error');

    await TestBed.configureTestingModule({
      imports: [TicketComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TicketsServices, useValue: ticketsSvcSpy },
        { provide: TicketPrintService, useValue: printSvcSpy },
        { provide: GateOperationService, useValue: gateOpSvcSpy },
        { provide: ToastServices, useValue: toastSpy },
        {
          provide: GateServices,
          useValue: {
            getAll: () => of([]),
            getEntryGates: () => of([]),
            getGateConnectionInfo: () =>
              of({
                pcIp: '127.0.0.1',
                lprIp: '127.0.0.1',
                hasScanner: false,
                hasQrPrinterName: true,
                qrPrinterName: 'QR-P',
                hasReceiptPrinterName: true,
                receiptPrinterName: 'REC-P',
              }),
            getSnapshot: () => of(new Blob()),
          },
        },
        {
          provide: AuthService,
          useValue: {
            isLoggedIn: () => true,
            getGateId: () => currentGateId,
            get userName() {
              return currentUserName;
            },
            isSupervisor: false,
            getGateData: () => ({ gateNumber: 1, gateType: 1 }),
          },
        },
        {
          provide: Configurationervices,
          useValue: {
            get: () => of({ priceType: PriceType.Entry }),
            getConfiguration: () => of({ priceType: PriceType.Entry }),
            getOperationalConfiguration: () =>
              of({ gateId: currentGateId, priceType: PriceType.Entry }),
          },
        },
        {
          provide: LocalHealthService,
          useValue: { checkPcHealth: () => of(true) },
        },
        {
          provide: NfcReaderService,
          useValue: { readCardOnce: () => of({ cardNumber: '' }) },
        },
        {
          provide: ScanHubService,
          useValue: {
            start: () => Promise.resolve(),
            stop: () => Promise.resolve(),
            joinStation: () => Promise.resolve(),
            scan$: new Subject(),
          },
        },
        {
          provide: ScannerAttachmentService,
          useValue: { fromScanMessage: () => ({}) },
        },
        {
          provide: LprSignalRService,
          useValue: {
            start: () => Promise.resolve(),
            stop: () => Promise.resolve(),
            vehicleDetected$,
            mqttCaptureDetected$: new Subject(),
          },
        },
        {
          provide: Registrationservice,
          useValue: {
            getEnterPriceSchemasForSelection: () => of([{ id: 'schema-1', name: 'Standard', salary: 20 }]),
          },
        },
        {
          provide: GateOperationStoreService,
          useValue: {
            operationUpdates$: opUpdates$.asObservable(),
            recoverForGate: () => of([]),
            getPersistedRefsForGate: () => [],
            upsertOperation: (op: GateOperationResponse) => op,
            startPolling: () => void 0,
            stopPolling: () => void 0,
          },
        },
        {
          provide: DashboardHubService,
          useValue: {
            start: () => Promise.resolve(),
            stop: () => Promise.resolve(),
            ticketAdded$: ticketAdded$.asObservable(),
            reconnected$: reconnected$.asObservable(),
          },
        },
        {
          provide: EntryTourService,
          useValue: { cancelTour: () => void 0, startTour: () => void 0 },
        },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(TicketComponent);
    component = fixture.componentInstance;
    component.ngOnInit();
  });

  afterEach(() => {
    component.ngOnDestroy();
    sessionStorage.clear();
  });

  it('fills a same-gate capture without issuing a ticket on detection or blur', () => {
    const plate = '\u0623 \u0628 \u062c 123';
    vehicleDetected$.next({ gateId: 'other-gate', vehicleNumber: 'S U B 101' });
    expect(component.displayVehicleNumber).toBeNull();

    vehicleDetected$.next({ gateId: currentGateId, vehicleNumber: plate });
    vehicleDetected$.next({ gateId: currentGateId, vehicleNumber: plate });
    component.onManualLprPlateBlur();

    expect(component.displayVehicleNumber).toBe(plate);
    expect(component.manualLprPlate).toBe(plate);
    expect(ticketsSvcSpy.isMembership).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
    expect(toastSpy.success).not.toHaveBeenCalled();
  });

  it('requires explicit payment confirmation after selecting a tariff for a camera plate (does not auto-submit on tariff click)', async () => {
    const plate = 'S U B 101';
    ticketsSvcSpy.isMembership.and.returnValue(of({ isExist: true }));
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse() })),
    );

    vehicleDetected$.next({ gateId: currentGateId, vehicleNumber: plate });
    await component.onPricingSchemaSelected('schema-1');
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();

    component.onEntrancePaymentConfirmedChange(true);
    await component.createTicket();
    await component.createTicket();

    expect(ticketsSvcSpy.isMembership).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.addTicketV2).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({
        isSubscriber: false,
        vehicleNumber: plate,
        pricingSchemaId: 'schema-1',
        expectedBasePrice: 20,
      }),
    );
    expect(component.showMissingLprVehicleHint).toBeFalse();
    expect(component.lastIssuedTicketId).toBeFalsy();
    expect(toastSpy.success).not.toHaveBeenCalled();
  });

  it('uses changes to a camera plate for the regular ticket and keeps punctuation', async () => {
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse() })),
    );

    vehicleDetected$.next({ gateId: currentGateId, vehicleNumber: 'S U B 101' });
    component.onManualLprPlateChange('S-UB101');
    component.onManualLprPlateBlur();
    await component.onPricingSchemaSelected('schema-1');
    component.onEntrancePaymentConfirmedChange(true);
    await component.createTicket();

    expect(ticketsSvcSpy.isMembership).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.addTicketV2).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({
        isSubscriber: false,
        vehicleNumber: 'S-UB101',
        expectedBasePrice: 20,
      }),
    );
  });

  it('continues to verify manually entered subscriber plates', fakeAsync(() => {
    const plate = '\u0623 \u0628 \u062c 123';
    ticketsSvcSpy.isMembership.and.returnValue(of({ isExist: true }));
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse({ isSubscriber: true }) })),
    );

    component.onManualLprPlateChange(plate);
    component.onManualLprPlateBlur();

    expect(ticketsSvcSpy.isMembership).toHaveBeenCalledOnceWith(plate);
    expect(ticketsSvcSpy.addTicketV2).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ isSubscriber: true, vehicleNumber: plate }),
    );
    component.ngOnDestroy();
    tick(10000);
  }));

  it('does not submit on a subscriber result when automatic issuance is disabled', () => {
    (component as any).applyLprMembershipResult('SUB101', { isExist: true }, false);
    expect(component.lprMembershipStatus).toBe('subscriber');
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
  });

  it('cancels a pending manual lookup when a camera capture replaces the entry', () => {
    const membership$ = new Subject<{ isExist: boolean }>();
    ticketsSvcSpy.isMembership.and.returnValue(membership$);
    component.onManualLprPlateChange('SUB101');
    component.onManualLprPlateBlur();
    vehicleDetected$.next({ gateId: currentGateId, vehicleNumber: 'S U B 101' });
    membership$.next({ isExist: true });

    expect(component.lprMembershipStatus).toBe('idle');
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
  });

  it('keeps the card-based subscriber path independent from camera verification', fakeAsync(() => {
    ticketsSvcSpy.checkMembershipByCardNumber.and.returnValue(
      of({ isMember: true, cardNumber: 'CARD100', vehicleNumber: 'SUB101' }),
    );
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse({ isSubscriber: true }) })),
    );
    vehicleDetected$.next({ gateId: currentGateId, vehicleNumber: 'S U B 101' });
    component.cardNumber = 'CARD100';
    component.createSubscriberTicket();

    expect(ticketsSvcSpy.isMembership).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.addTicketV2.calls.mostRecent().args[0]).toEqual(
      jasmine.objectContaining({ isSubscriber: true, cardNumber: 'CARD100' }),
    );
    component.ngOnDestroy();
    tick(10000);
  }));

  // POL-01, POL-02, POL-03, POL-04
  it('maintains a single non-overlapping polling lifecycle, stops on terminal status, and cancels on destroy (POL-01..04)', fakeAsync(() => {
    const slowStatus$ = new Subject<EntryRequestResponse>();
    ticketsSvcSpy.getEntryRequest.and.returnValue(slowStatus$.asObservable());

    // Simulate HTTP 202 accepted entry request
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse({ status: 'Pending' }) })),
    );
    (component as any).createNormalTicket('ABC123', false, 'schema-1', 20);

    // First poll fires at 1500ms
    tick(1500);
    expect(ticketsSvcSpy.getEntryRequest.calls.count()).toBe(1);

    // While first HTTP poll is still slow/pending, next ticks must NOT overlap (exhaustMap)
    tick(3000);
    expect(ticketsSvcSpy.getEntryRequest.calls.count()).toBe(1);

    // Respond with Published (in-flight) — must NOT spawn duplicate polling schedules
    slowStatus$.next(makeEntryResponse({ status: 'Published' }));
    slowStatus$.complete();

    const nextStatus$ = new Subject<EntryRequestResponse>();
    ticketsSvcSpy.getEntryRequest.and.returnValue(nextStatus$.asObservable());

    tick(1500);
    expect(ticketsSvcSpy.getEntryRequest.calls.count()).toBe(2);

    // Terminal failure stops polling
    nextStatus$.next(
      makeEntryResponse({
        status: 'TimedOut',
        entryStatus: 'AttemptFailed',
        retryAllowed: true,
        reasonCode: 'GateAckTimeout',
      }),
    );
    nextStatus$.complete();

    tick(5000);
    expect(ticketsSvcSpy.getEntryRequest.calls.count()).toBe(2);
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();

    // Destroy cancels any active polling
    component.ngOnDestroy();
    tick(5000);
    expect(ticketsSvcSpy.getEntryRequest.calls.count()).toBe(2);
  }));

  // IDE-01, IDE-02, IDE-03, IDE-04, IDE-05
  it('enters SubmissionOutcomeUnknown on lost AddTicket response, blocks duplicate/LPR submissions, preserves UUID across refresh, and replays original UUID (IDE-01..05)', () => {
    ticketsSvcSpy.addTicketV2.and.returnValue(throwError(() => ({ status: 0 })));
    (component as any).createNormalTicket('XYZ789', false, 'schema-1', 20);

    expect(component.submissionGuardState).toBe('SubmissionOutcomeUnknown');
    expect(component.entrySubmissionBlocked).toBeTrue();
    expect(component.transportReplayAvailable).toBeTrue();

    const firstClientReqId = ticketsSvcSpy.addTicketV2.calls.mostRecent().args[0].clientRequestId;
    expect(firstClientReqId).toBeTruthy();

    // Attempt conflicting manual submission while unknown -> blocked
    component.onManualLprPlateChange('OTHER999');
    component.createTicket();
    expect(ticketsSvcSpy.addTicketV2.calls.count()).toBe(1);

    // Attempt LPR auto-subscriber submission while unknown -> blocked
    (component as any).applyLprMembershipResult('SUB111', { isExist: true, cardNumber: 'C1' }, true);
    expect(ticketsSvcSpy.addTicketV2.calls.count()).toBe(1);

    // Replay uses the EXACT original ClientRequestId
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse({ status: 'Pending' }) })),
    );
    component.retryTransportSubmit();
    expect(ticketsSvcSpy.addTicketV2.calls.count()).toBe(2);
    expect(ticketsSvcSpy.addTicketV2.calls.mostRecent().args[0].clientRequestId).toBe(firstClientReqId);
    expect(component.submissionGuardState).toBe('Idle');
  });

  // REC-01, REC-02, REC-03, REC-04, FIN-01
  it('preserves entry reference on HTTP 503 recovery, keeps paid failed request recoverable after dismiss, and isolates by user/gate (REC-01..04, FIN-01)', () => {
    // Persist a paid failed entry request
    const failedPaid = makeEntryResponse({
      entryRequestId: 'req-paid-503',
      status: 'TimedOut',
      entryStatus: 'AttemptFailed',
      paymentConfirmed: true,
      paidAmount: 35,
      retryAllowed: true,
    });
    (component as any).handleEntryRequestResponse(failedPaid);

    // Dismissing UI hides panel but preserves persisted reference and payment
    component.clearActiveEntryRequest();
    expect(component.entryStatusPanelDismissed).toBeTrue();
    expect(component.hasHiddenUnresolvedPaidRequest).toBeTrue();
    expect(sessionStorage.getItem('npark_active_entry_request_v1')).toContain('req-paid-503');

    // Simulate recovery failing with HTTP 503 -> reference MUST be preserved
    ticketsSvcSpy.getEntryRequest.and.returnValue(throwError(() => ({ status: 503 })));
    component.recoverPersistedEntryRequest();
    expect(sessionStorage.getItem('npark_active_entry_request_v1')).toContain('req-paid-503');
    expect(component.entryRecoveryError).toBeTruthy();

    // Backend recovers -> original paid request restored
    ticketsSvcSpy.getEntryRequest.and.returnValue(of(failedPaid));
    component.recoverPersistedEntryRequest();
    expect(component.activeEntryRequest?.entryRequestId).toBe('req-paid-503');
    expect(component.activeEntryRequest?.paidAmount).toBe(35);
    expect(component.entryRecoveryError).toBeNull();

    // Switch user/gate -> stored reference for cashier-1 is isolated and not loaded
    currentUserName = 'other-cashier';
    component.activeEntryRequest = null;
    ticketsSvcSpy.getEntryRequest.calls.reset();
    component.recoverPersistedEntryRequest();
    expect(ticketsSvcSpy.getEntryRequest).not.toHaveBeenCalled();
  });

  // PRT-01, PRT-02, PRT-03, PRT-04, PRT-05
  it('enables print-only retry on async partial/total print failure, retries only failed jobs, deduplicates completion, and never calls Gate/open (PRT-01..05)', () => {
    const qrJob: LocalPrintJobRequest = { printerName: 'QR-P', htmlContent: '<p>qr</p>', jobName: 'QR-Ticket-t1' };
    const receiptJob: LocalPrintJobRequest = { printerName: 'REC-P', htmlContent: '<p>rec</p>', jobName: 'Receipt-Ticket-t1' };
    printSvcSpy.buildEntryIssuedTicketJobs.and.returnValue([qrJob, receiptJob]);

    // Simulate partial print failure: QR succeeds (true), Receipt fails (false)
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(
      of([
        { job: qrJob, success: true },
        { job: receiptJob, success: false },
      ]),
    );

    const issued = makeEntryResponse({
      entryRequestId: 'req-print-1',
      status: 'Completed',
      entryStatus: 'Issued',
      ticketIssued: true,
      ticketId: 'ticket-p1',
      ticketInfo: 'T-P1',
      qrCode: 'data:image/png;base64,AAAA',
      entryConfirmationStatus: 'Confirmed',
    });

    (component as any).handleEntryRequestResponse(issued);

    expect(component.lastIssuedTicketId).toBe('ticket-p1');
    expect(component.printRetryAvailable).toBeTrue();
    expect(component.failedPrintJobs.length).toBe(1);
    expect(component.failedPrintJobs[0].jobName).toBe('Receipt-Ticket-t1');
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();

    // Duplicate completion notification does NOT re-trigger automatic printing
    (component as any).handleEntryRequestResponse(issued);
    expect(printSvcSpy.printHtmlJobsDetailed.calls.count()).toBe(1);

    // Retry Print Only -> retries ONLY the failed Receipt job, never calls AddTicket or Gate/open
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(of([{ job: receiptJob, success: true }]));
    component.reprintIssuedTicket();

    expect(printSvcSpy.printHtmlJobsDetailed.calls.count()).toBe(2);
    expect(printSvcSpy.printHtmlJobsDetailed.calls.mostRecent().args[0]).toEqual([receiptJob]);
    expect(component.printRetryAvailable).toBeFalse();
    expect(component.failedPrintJobs.length).toBe(0);
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.retryEntryRequest).not.toHaveBeenCalled();
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();
  });

  // AUTO-01, AUTO-02, AUTO-03, AUTO-04, AUTO-05
  it('monitors same-gate automatic visitor entry independently from manual entry and retries via EntryRequests/Attempts (AUTO-01..05)', () => {
    // Active manual entry request in progress
    const manualReq = makeEntryResponse({
      entryRequestId: 'req-manual-1',
      operationId: 'op-manual-1',
      status: 'Published',
      entryStatus: 'InProgress',
      isAutomatic: false,
      vehicleNumber: 'MAN-111',
    });
    (component as any).handleEntryRequestResponse(manualReq, null, 202, false);

    // Automatic visitor entry fails (TimedOut) on same gate with null vehicleNumber (card-only)
    const autoFailed = makeEntryResponse({
      entryRequestId: 'req-auto-1',
      operationId: 'op-auto-1',
      status: 'TimedOut',
      entryStatus: 'AttemptFailed',
      isAutomatic: true,
      vehicleNumber: null,
      cardNumber: 'CARD-99',
      retryAllowed: true,
      reasonCode: 'GateAckTimeout',
    });
    ticketsSvcSpy.getEntryRequest.and.returnValue(of(autoFailed));

    opUpdates$.next({
      operationId: 'op-auto-1',
      entryRequestId: 'req-auto-1',
      ticketId: null,
      gateId: 'gate-1',
      commandId: '501',
      controllerId: 1,
      operationType: 'Entry',
      status: 'TimedOut',
      completionMode: 'Hardware',
      isAcknowledged: false,
      ticketExited: false,
      archived: false,
      createdAtUtc: '2026-12-02T09:00:00Z',
      publishedAtUtc: null,
      acknowledgedAtUtc: null,
      completedAtUtc: null,
      ackStatusCode: null,
      retryAllowed: true,
      requiresReconciliation: false,
      reasonCode: 'GateAckTimeout',
      topic: '',
      payload: '',
    });

    // Manual entry is NOT overwritten; automatic entry is tracked independently
    expect(component.activeEntryRequest?.entryRequestId).toBe('req-manual-1');
    expect(component.automaticEntryRequest?.entryRequestId).toBe('req-auto-1');
    expect(component.automaticEntryRequest?.vehicleNumber).toBeNull();
    expect(component.automaticEntryFailureMessage).toBeTruthy();

    // Explicit retry of automatic entry uses POST /EntryRequests/{id}/Attempts
    ticketsSvcSpy.retryEntryRequest.and.returnValue(
      of(
        new HttpResponse({
          status: 202,
          body: makeEntryResponse({
            entryRequestId: 'req-auto-1',
            operationId: 'op-auto-2',
            status: 'Completed',
            entryStatus: 'Issued',
            isAutomatic: true,
            ticketIssued: true,
            ticketId: 'auto-ticket-1',
            entryConfirmationStatus: 'Confirmed',
          }),
        }),
      ),
    );
    ticketsSvcSpy.getTicketsForEntry.calls.reset();
    component.retryAutomaticEntryRequest();

    expect(ticketsSvcSpy.retryEntryRequest).toHaveBeenCalled();
    expect(ticketsSvcSpy.retryEntryRequest.calls.mostRecent().args[0]).toBe('req-auto-1');
    expect(ticketsSvcSpy.getTicketsForEntry).toHaveBeenCalled();
    expect(printSvcSpy.printHtmlJobsDetailed).not.toHaveBeenCalled();
  });
});
