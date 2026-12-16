import { indexPricingTree, EntranceLeaf } from '../../Domain/Pricing/pricing-tree';
import { HttpResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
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
import { ScanFileMessage, ScanHubService } from '../../Services/Gate/scan-hub.service';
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

describe('Entry workflow reliability and recovery', () => {
  let fixture: ComponentFixture<TicketComponent>;
  let scan$: Subject<ScanFileMessage>;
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
  const detect = (vehicleNumber: string, gateId = currentGateId) =>
    vehicleDetected$.next({ gateId, vehicleNumber });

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
    scan$ = new Subject<ScanFileMessage>();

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
            scan$,
          },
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
            getEntranceTree: () => of(indexPricingTree<EntranceLeaf>({ pricingSchemeType: 1, categories: [], standaloneSchemes: [{ id: 'schema-1', pricingSchemeType: 1, name: 'Standard', salary: 20 }] }, 1)),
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

    fixture = TestBed.createComponent(TicketComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    sessionStorage.clear();
  });

  it('ignores blank plates, other gates and the supervisor monitoring view', () => {
    detect('S U B 101', 'other-gate');
    detect('   ');
    spyOnProperty(component, 'isSupervisor').and.returnValue(true);
    detect('SUB101');
    expect(component.displayVehicleNumber).toBeNull();
    expect(ticketsSvcSpy.isMembership).not.toHaveBeenCalled();
  });

  it('rechecks a camera visitor before submitting the selected tariff', async () => {
    const plate = 'S U B 101';
    ticketsSvcSpy.isMembership.and.returnValue(of({ isExist: false }));
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse() })),
    );

    detect(plate);
    expect(component.lprMembershipStatus).toBe('non-subscriber');
    await component.onPricingSchemaSelected('schema-1');
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();

    component.onEntrancePaymentConfirmedChange(true);
    await component.createTicket();
    await component.createTicket();

    expect(ticketsSvcSpy.isMembership.calls.allArgs()).toEqual([[plate], [plate]]);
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

  it('checks edited camera text with punctuation and drops previous visitor pricing', async () => {
    ticketsSvcSpy.isMembership.and.returnValues(of({ isExist: false }), of({ isExist: true }));
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse() })),
    );

    detect('S U B 101');
    await component.onPricingSchemaSelected('schema-1');
    component.onEntrancePaymentConfirmedChange(true);
    component.onManualLprPlateChange('S-UB101');
    component.onManualLprPlateBlur();

    expect(component.entrancePaymentConfirmed).toBeFalse();
    expect(component.selectedPricingSchemaId).toBe('');
    expect(ticketsSvcSpy.isMembership.calls.allArgs()).toEqual([['S U B 101'], ['S-UB101']]);
    expect(ticketsSvcSpy.addTicketV2).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ isSubscriber: true, vehicleNumber: 'S-UB101' }),
    );
  });

  it('continues to verify manually entered subscriber plates', () => {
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
  });

  it('never auto-issues a camera visitor in exit-collection mode', () => {
    component.collectionPriceType = PriceType.Exit;
    ticketsSvcSpy.isMembership.and.returnValue(of({ isExist: false }));
    detect('VIS101');
    expect(component.lprMembershipStatus).toBe('non-subscriber');
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
  });

  it('discards superseded manual and camera results, including late errors', () => {
    const manual = new Subject<{ isExist: boolean }>();
    const first = new Subject<{ isExist: boolean }>();
    const current = new Subject<{ isExist: boolean }>();
    ticketsSvcSpy.isMembership.and.returnValues(manual, first, current);
    component.onManualLprPlateChange('SUB101');
    component.onManualLprPlateBlur();
    detect('S U B 101');
    detect('aBc123');
    detect('aBc123');
    manual.error(new Error('stale'));
    first.next({ isExist: true });
    expect(component.lprMembershipStatus).toBe('checking');
    current.next({ isExist: false });
    expect(ticketsSvcSpy.isMembership.calls.allArgs()).toEqual([['SUB101'], ['S U B 101'], ['aBc123']]);
    expect(component.lprMembershipStatus).toBe('non-subscriber');
    expect(toastSpy.error).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
  });

  it('ignores a membership result after a gate change', () => {
    const lookup = new Subject<{ isExist: boolean }>();
    ticketsSvcSpy.isMembership.and.returnValue(lookup);
    detect('SUB101');
    currentGateId = 'gate-2';
    lookup.next({ isExist: true });
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
  });

  it('never treats lookup failure as visitor approval and checks again on manual submit', async () => {
    ticketsSvcSpy.isMembership.and.returnValues(
      throwError(() => ({ status: 503 })),
      of({ isExist: true, cardNumber: 'CARD100' }),
    );
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse({ isSubscriber: true }) })),
    );
    detect('aBc123');
    expect(component.lprMembershipStatus).toBe('error');
    expect(toastSpy.error).toHaveBeenCalled();
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
    await component.createTicket();
    expect(ticketsSvcSpy.isMembership).toHaveBeenCalledTimes(2);
    expect(ticketsSvcSpy.addTicketV2).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ isSubscriber: true, vehicleNumber: 'aBc123', cardNumber: 'CARD100' }),
    );
  });

  for (const message of ['Membership expired', 'Subscriber already inside']) {
    it(`shows "${message}" from AddTicketV2 without falling back to a visitor`, () => {
      ticketsSvcSpy.isMembership.and.returnValue(of({ isExist: true }));
      ticketsSvcSpy.addTicketV2.and.returnValue(throwError(() => ({ status: 409, error: { message } })));
      detect('SUB101');
      detect('SUB101');
      expect(ticketsSvcSpy.addTicketV2).toHaveBeenCalledOnceWith(
        jasmine.objectContaining({ isSubscriber: true, vehicleNumber: 'SUB101' }),
      );
      expect(toastSpy.error).toHaveBeenCalledWith(message);
      expect(toastSpy.success).not.toHaveBeenCalled();
      expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();
    });
  }

  it('allows immediate submission with the required scanner photo after a blocked attempt', async () => {
    component.gateConnectionInfo!.hasScanner = true;
    ticketsSvcSpy.isMembership.and.returnValue(of({ isExist: true }));
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse({ isSubscriber: true }) })),
    );
    detect('SUB101');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.pricing-schema-grid')).toBeNull();
    expect(toastSpy.warn).toHaveBeenCalledWith(component.t('scanner_photo_required'));
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
    scan$.next({
      stationId: currentGateId, fileName: 'scan.jpg', contentType: 'image/jpeg',
      bytes: [1, 2], scannedAtUtc: new Date().toISOString(),
    });
    await component.createTicket();
    expect(ticketsSvcSpy.addTicketV2).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ isSubscriber: true, scannerPhoto: jasmine.any(File) }),
    );
  });

  it('retains the subscriber request across timeout and only retries its hardware attempt', async () => {
    const failed = makeEntryResponse({
      status: 'TimedOut', entryStatus: 'AttemptFailed', retryAllowed: true, isSubscriber: true,
      reasonCode: 'GateAckTimeout', paymentConfirmed: false, paidAmount: 0,
    });
    ticketsSvcSpy.isMembership.and.returnValue(of({ isExist: true }));
    ticketsSvcSpy.addTicketV2.and.returnValue(of(new HttpResponse({ body: failed })));
    const retry = new Subject<HttpResponse<EntryRequestResponse>>();
    ticketsSvcSpy.retryEntryRequest.and.returnValue(retry);
    detect('SUB101');
    detect('OTHER');
    await component.createTicket();
    component.retryActiveEntryRequest();
    component.retryActiveEntryRequest();
    detect('OTHER');
    expect(component.activeEntryRequest?.entryRequestId).toBe(failed.entryRequestId);
    expect(ticketsSvcSpy.retryEntryRequest).toHaveBeenCalledOnceWith(failed.entryRequestId, jasmine.any(String));
    expect(ticketsSvcSpy.addTicketV2).toHaveBeenCalledTimes(1);
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();
    expect(toastSpy.success).not.toHaveBeenCalled();
  });

  it('keeps the card-based subscriber path independent from camera verification', () => {
    ticketsSvcSpy.checkMembershipByCardNumber.and.returnValue(
      of({ isMember: true, cardNumber: 'CARD100', vehicleNumber: 'SUB101' }),
    );
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse({ isSubscriber: true }) })),
    );
    const plate = new Subject<{ isExist: boolean }>();
    ticketsSvcSpy.isMembership.and.returnValue(plate);
    detect('S U B 101');
    component.cardNumber = 'CARD100';
    component.createSubscriberTicket();
    plate.next({ isExist: true });

    expect(ticketsSvcSpy.addTicketV2).toHaveBeenCalledTimes(1);
    expect(ticketsSvcSpy.addTicketV2.calls.mostRecent().args[0]).toEqual(
      jasmine.objectContaining({ isSubscriber: true, cardNumber: 'CARD100' }),
    );
    expect(component.lprMembershipStatus).toBe('idle');
  });

  it('blocks a fresh ticket while a previously persisted entry is being recovered', () => {
    sessionStorage.setItem('npark_active_entry_request_v1', JSON.stringify({
      entryRequestId: 'req-100', gateId: currentGateId, userId: currentUserName,
    }));
    const recovery = new Subject<EntryRequestResponse>();
    ticketsSvcSpy.getEntryRequest.and.returnValue(recovery);
    component.recoverPersistedEntryRequest();
    detect('SUB101');
    recovery.error({ status: 503 });
    detect('SUB101');
    expect(ticketsSvcSpy.isMembership).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
    expect(component.recoverableEntryRequestRef?.entryRequestId).toBe('req-100');
  });

  it('keeps the original attempt ID when a hardware retry loses its HTTP response', () => {
    const failed = makeEntryResponse({
      status: 'TimedOut', entryStatus: 'AttemptFailed', retryAllowed: true,
      isSubscriber: true, paymentConfirmed: false, paidAmount: 0,
    });
    ticketsSvcSpy.isMembership.and.returnValue(of({ isExist: true }));
    ticketsSvcSpy.addTicketV2.and.returnValue(of(new HttpResponse({ body: failed })));
    ticketsSvcSpy.retryEntryRequest.and.returnValue(throwError(() => ({ status: 0 })));
    detect('SUB101');
    component.retryActiveEntryRequest();
    detect('SUB102');
    component.retryTransportSubmit();
    const attempts = ticketsSvcSpy.retryEntryRequest.calls.allArgs();
    expect(attempts[0]).toEqual([failed.entryRequestId, jasmine.any(String)]);
    expect(attempts[1]).toEqual(attempts[0]);
    expect(ticketsSvcSpy.addTicketV2).toHaveBeenCalledTimes(1);
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();
  });

  // POL-01, POL-02, POL-03, POL-04
  it('maintains a single non-overlapping polling lifecycle, stops on terminal status, and cancels on destroy (POL-01..04)', fakeAsync(() => {
    const slowStatus$ = new Subject<EntryRequestResponse>();
    ticketsSvcSpy.getEntryRequest.and.returnValue(slowStatus$.asObservable());

    // Simulate HTTP 202 accepted entry request
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse({ status: 'Pending' }) })),
    );
    component['startEntryRequest']({
      isSubscriber: false, vehicleNumber: 'ABC123', pricingSchemaId: 'schema-1', expectedBasePrice: 20,
    });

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
  it('blocks duplicate submissions after a lost subscriber response and replays the original UUID (IDE-01..05)', () => {
    ticketsSvcSpy.addTicketV2.and.returnValue(throwError(() => ({ status: 0 })));
    ticketsSvcSpy.isMembership.and.returnValue(of({ isExist: true, cardNumber: 'C1' }));
    detect('XYZ789');

    expect(component.submissionGuardState).toBe('SubmissionOutcomeUnknown');
    expect(component.entrySubmissionBlocked).toBeTrue();
    expect(component.transportReplayAvailable).toBeTrue();

    const firstClientReqId = ticketsSvcSpy.addTicketV2.calls.mostRecent().args[0].clientRequestId;
    expect(firstClientReqId).toBeTruthy();
    expect(sessionStorage.getItem('npark_unresolved_entry_submission_v1')).toContain(firstClientReqId!);

    // Attempt conflicting manual submission while unknown -> blocked
    component.onManualLprPlateChange('OTHER999');
    component.createTicket();
    expect(ticketsSvcSpy.addTicketV2.calls.count()).toBe(1);

    // Attempt LPR auto-subscriber submission while unknown -> blocked
    detect('SUB111');
    expect(ticketsSvcSpy.isMembership).toHaveBeenCalledOnceWith('XYZ789');
    expect(ticketsSvcSpy.addTicketV2.calls.count()).toBe(1);

    // Replay uses the EXACT original ClientRequestId
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(new HttpResponse({ status: 202, body: makeEntryResponse({ status: 'Pending' }) })),
    );
    component.retryTransportSubmit();
    expect(ticketsSvcSpy.addTicketV2.calls.count()).toBe(2);
    expect(ticketsSvcSpy.addTicketV2.calls.mostRecent().args[0].clientRequestId).toBe(firstClientReqId);
    expect(ticketsSvcSpy.addTicketV2.calls.mostRecent().args).toEqual(ticketsSvcSpy.addTicketV2.calls.first().args);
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
