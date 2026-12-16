import { indexPricingTree, EntranceLeaf } from '../../Domain/Pricing/pricing-tree';
import { HttpResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';

import { TicketComponent } from './ticket-component';
import { TicketsServices } from '../../Services/Tickets/tickets-services';
import { GateConnectionInfo, GateServices } from '../../Services/Gate/gate-services';
import { AuthService } from '../../Services/Auth/auth-service';
import { Configurationervices } from '../../Services/configuration/configurationervices';
import { LocalHealthService } from '../../Services/Gate/local-health.service';
import { NfcReaderService } from '../../Services/registration/nfc-reader.service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { ScanHubService } from '../../Services/Gate/scan-hub.service';
import { ScannerAttachmentService } from '../../Services/Gate/scanner-attachment.service';
import {
  PrintJobExecutionResult,
  TicketPrintService,
} from '../../Services/Print/ticket-print.service';
import { LprSignalRService, LprVehicleDetectedEvent } from '../../Services/Gate/lpr-signalr.service';
import { Registrationservice } from '../../Services/registration/registrationservice';
import { GateOperationService } from '../../Services/Gate/gate-operation.service';
import { GateOperationStoreService } from '../../Services/Gate/gate-operation-store.service';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { EntryTourService } from '../../Services/Entry/entry-tour.service';
import { LanguageService } from '../../Services/i18n/language-service';
import {
  EntryRequestResponse,
  normalizeEntryRequestResponse,
} from '../../Domain/tickets/tickets.model';
import { GateOperationResponse } from '../../Domain/Gate/gate-operation.models';
import { PriceType } from '../../Domain/parking-config/parking-config.model';
import { LocalPrintJobRequest } from '../../Services/Print/local-print.service';

describe('Unified Ticket Issuance & Printing UX (UX-PRINT-001 .. UX-PRINT-024)', () => {
  let fixture: ComponentFixture<TicketComponent>;
  let component: TicketComponent;
  let ticketsSvcSpy: jasmine.SpyObj<TicketsServices>;
  let printSvcSpy: jasmine.SpyObj<TicketPrintService>;
  let gateOpSvcSpy: jasmine.SpyObj<GateOperationService>;
  let toastSpy: jasmine.SpyObj<ToastServices>;
  let langService: LanguageService;
  let opUpdates$: Subject<GateOperationResponse>;
  let ticketAdded$: Subject<any>;
  let reconnected$: Subject<void>;
  let vehicleDetected$: Subject<LprVehicleDetectedEvent>;
  let gateConnInfo: GateConnectionInfo;
  let currentGateId = 'gate-1';
  let currentUserName = 'cashier-1';

  const qrJobFor = (id: string): LocalPrintJobRequest => ({
    printerName: 'QR-P',
    htmlContent: `<p>qr-${id}</p>`,
    jobName: `QR-Ticket-${id}`,
  });

  const receiptJobFor = (id: string): LocalPrintJobRequest => ({
    printerName: 'REC-P',
    htmlContent: `<p>rec-${id}</p>`,
    jobName: `Receipt-Ticket-${id}`,
  });

  const makeEntryResponse = (
    overrides: Partial<EntryRequestResponse> = {},
  ): EntryRequestResponse =>
    normalizeEntryRequestResponse({
      entryRequestId: 'req-ux-1',
      operationId: 'op-ux-1',
      commandId: '9007199254740993200',
      status: 'Completed',
      entryStatus: 'Issued',
      isAutomatic: false,
      isSubscriber: false,
      ticketIssued: true,
      paymentConfirmed: true,
      paidAmount: 25,
      retryAllowed: false,
      ticketId: 'ticket-ux-1',
      ticketInfo: 'T-UX-1',
      qrCode: 'data:image/png;base64,AAAA',
      price: 25,
      createdAt: '2026-12-14T18:00:00Z',
      entryConfirmationStatus: 'Confirmed',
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

    gateConnInfo = {
      gateId: 'gate-1',
      pcIp: '127.0.0.1',
      lprIp: '127.0.0.1',
      hasScanner: false,
      hasQrPrinterName: true,
      qrPrinterName: 'QR-P',
      hasReceiptPrinterName: true,
      receiptPrinterName: 'REC-P',
    };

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
    printSvcSpy.normalizeQrImage.and.callFake((qr) =>
      typeof qr === 'string' && qr.startsWith('data:image/') ? qr : null,
    );
    printSvcSpy.getCachedTicketQr.and.returnValue('data:image/png;base64,AAAA');
    printSvcSpy.buildEntryIssuedTicketJobs.and.callFake((opts) => {
      const jobs: LocalPrintJobRequest[] = [];
      if (
        opts.printQrEnabled &&
        opts.currentIssuedQr &&
        opts.currentIssuedQrType === 'image' &&
        opts.qrPrinterName?.trim()
      ) {
        jobs.push({
          printerName: opts.qrPrinterName.trim(),
          htmlContent: '<p>qr</p>',
          jobName: `QR-Ticket-${opts.lastIssuedTicketId ?? 'unknown'}`,
        });
      }
      if (opts.printReceiptEnabled && opts.receiptPrinterName?.trim()) {
        jobs.push({
          printerName: opts.receiptPrinterName.trim(),
          htmlContent: '<p>receipt</p>',
          jobName: `Receipt-Ticket-${opts.lastIssuedTicketId ?? 'unknown'}`,
        });
      }
      return jobs;
    });
    printSvcSpy.printHtmlJobsDetailed.and.callFake((jobs: LocalPrintJobRequest[]) =>
      of(jobs.map((job): PrintJobExecutionResult => ({ job, success: true, outcome: 'succeeded' }))),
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
    toastSpy.getReasonMessage.and.callFake(
      (code?: string | null, fb?: string | null) => fb || code || 'Error',
    );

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
            getGateConnectionInfo: () => of(gateConnInfo),
            getSnapshot: () => of(new Blob()),
          },
        },
        {
          provide: AuthService,
          useValue: {
            isLoggedIn: () => true,
            getGateId: () => currentGateId,
            get userId() {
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
        { provide: LocalHealthService, useValue: { checkPcHealth: () => of(true) } },
        { provide: NfcReaderService, useValue: { readCardOnce: () => of({ cardNumber: '' }) } },
        {
          provide: ScanHubService,
          useValue: {
            start: () => Promise.resolve(),
            stop: () => Promise.resolve(),
            joinStation: () => Promise.resolve(),
            scan$: new Subject(),
          },
        },
        { provide: ScannerAttachmentService, useValue: { fromScanMessage: () => ({}) } },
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
            getEntranceTree: () =>
              of(indexPricingTree<EntranceLeaf>({ pricingSchemeType: 1, categories: [], standaloneSchemes: [{ id: 'schema-1', pricingSchemeType: 1, name: 'Standard', salary: 25 }] }, 1)),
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

    langService = TestBed.inject(LanguageService);
    langService.set('en');

    fixture = TestBed.createComponent(TicketComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    toastSpy.success.calls.reset();
    toastSpy.warn.calls.reset();
    toastSpy.error.calls.reset();
  });

  afterEach(() => {
    fixture.destroy();
    sessionStorage.clear();
  });

  function startVisitorEntry(vehicleNumber: string): void {
    component['startEntryRequest']({ isSubscriber: false, vehicleNumber, pricingSchemaId: 'schema-1' });
  }

  it('UX-PRINT-001, 002, 003, 007, 012: delays success until both QR & Receipt finish, keeps processing state & blocks duplicate clicks during slow print, then shows one consolidated success', () => {
    const addTicket$ = new Subject<HttpResponse<EntryRequestResponse>>();
    const print$ = new Subject<PrintJobExecutionResult[]>();
    ticketsSvcSpy.addTicketV2.and.returnValue(addTicket$.asObservable());
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(print$.asObservable());

    // Start ticket issuance
    startVisitorEntry('ABC123');
    expect(component.issuanceUiState).toBe('CreatingTicket');
    expect(component.entrySubmissionBlocked).toBeTrue();
    expect(toastSpy.success).not.toHaveBeenCalled();

    // Backend returns 202 Pending -> AwaitingEntryConfirmation
    addTicket$.next(
      new HttpResponse({
        status: 202,
        body: makeEntryResponse({
          status: 'Published',
          entryStatus: 'InProgress',
          ticketIssued: false,
          ticketId: null,
        }),
      }),
    );
    addTicket$.complete();
    expect(component.issuanceUiState).toBe('AwaitingEntryConfirmation');
    expect(component.entrySubmissionBlocked).toBeTrue();
    expect(toastSpy.success).not.toHaveBeenCalled();

    // Backend confirms ticket issued -> transitions immediately to SubmittingPrint, NO premature success toast!
    (component as any).handleEntryRequestResponse(makeEntryResponse());
    fixture.detectChanges();

    expect(component.issuanceUiState).toBe('SubmittingPrint');
    expect(component.entrySubmissionBlocked).toBeTrue();
    expect(toastSpy.success).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Sending ticket to printer...');

    // UX-PRINT-012: Repeated issuance clicks while printing must NOT create duplicate ticket
    component.onManualLprPlateChange('DUP999');
    component.createTicket();
    expect(ticketsSvcSpy.addTicketV2.calls.count()).toBe(1);

    // Local print service completes both QR & Receipt -> ONE consolidated success notification
    print$.next([
      { job: qrJobFor('ticket-ux-1'), success: true, outcome: 'succeeded' },
      { job: receiptJobFor('ticket-ux-1'), success: true, outcome: 'succeeded' },
    ]);
    print$.complete();
    fixture.detectChanges();

    expect(component.issuanceUiState).toBe('Completed');
    expect(component.entrySubmissionBlocked).toBeFalse();
    expect(toastSpy.success.calls.count()).toBe(1);
    expect(toastSpy.success).toHaveBeenCalledWith(
      'Ticket issued and sent to the printer successfully.',
    );
  });

  it('UX-PRINT-004: completes immediately with issuance success when printing is intentionally disabled', () => {
    component.printQrEnabled = false;
    component.printReceiptEnabled = false;

    (component as any).handleEntryRequestResponse(makeEntryResponse());

    expect(printSvcSpy.printHtmlJobsDetailed).not.toHaveBeenCalled();
    expect(component.issuanceUiState).toBe('Completed');
    expect(component.issuanceCompletedWithoutPrint).toBeTrue();
    expect(component.entrySubmissionBlocked).toBeFalse();
    expect(toastSpy.success).toHaveBeenCalledOnceWith('Ticket issued successfully.');
  });

  it('UX-PRINT-005 & 006: handles QR-only and Receipt-only printing cleanly', () => {
    // QR-only
    component.printQrEnabled = true;
    component.printReceiptEnabled = false;
    (component as any).handleEntryRequestResponse(
      makeEntryResponse({ entryRequestId: 'req-qr-only', ticketId: 't-qr-only' }),
    );
    expect(printSvcSpy.printHtmlJobsDetailed.calls.mostRecent().args[0].length).toBe(1);
    expect(printSvcSpy.printHtmlJobsDetailed.calls.mostRecent().args[0][0].jobName).toContain('QR');
    expect(component.issuanceUiState).toBe('Completed');
    expect(toastSpy.success).toHaveBeenCalledWith(
      'Ticket issued and sent to the printer successfully.',
    );

    // Receipt-only
    toastSpy.success.calls.reset();
    component.printQrEnabled = false;
    component.printReceiptEnabled = true;
    (component as any).handleEntryRequestResponse(
      makeEntryResponse({ entryRequestId: 'req-rec-only', ticketId: 't-rec-only' }),
    );
    expect(printSvcSpy.printHtmlJobsDetailed.calls.mostRecent().args[0].length).toBe(1);
    expect(printSvcSpy.printHtmlJobsDetailed.calls.mostRecent().args[0][0].jobName).toContain(
      'Receipt',
    );
    expect(component.issuanceUiState).toBe('Completed');
    expect(toastSpy.success).toHaveBeenCalledOnceWith(
      'Ticket issued and sent to the printer successfully.',
    );
  });

  it('UX-PRINT-008 & 009 & 015: handles partial failure in both directions (QR ok/Receipt fail AND Receipt ok/QR fail) and retries only failed document without re-issuing or opening gate', () => {
    // UX-PRINT-008: QR succeeds, Receipt fails
    const qr1 = qrJobFor('t-p8');
    const rec1 = receiptJobFor('t-p8');
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(
      of([
        { job: qr1, success: true, outcome: 'succeeded' },
        { job: rec1, success: false, outcome: 'failed' },
      ]),
    );
    (component as any).handleEntryRequestResponse(
      makeEntryResponse({ entryRequestId: 'req-p8', ticketId: 't-p8' }),
    );
    expect(component.issuanceUiState).toBe('PartialPrintFailure');
    expect(component.printRetryAvailable).toBeTrue();
    expect(component.failedPrintJobs.map((j) => j.jobName)).toEqual([rec1.jobName]);
    expect(toastSpy.success).not.toHaveBeenCalled();
    expect(toastSpy.warn).toHaveBeenCalled();

    // Retry prints ONLY receipt
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(
      of([{ job: rec1, success: true, outcome: 'succeeded' }]),
    );
    component.reprintIssuedTicket();
    expect(printSvcSpy.printHtmlJobsDetailed.calls.mostRecent().args[0]).toEqual([rec1]);
    expect(component.issuanceUiState).toBe('Completed');
    expect(ticketsSvcSpy.addTicketV2).not.toHaveBeenCalled();
    expect(gateOpSvcSpy.openGate).not.toHaveBeenCalled();

    // UX-PRINT-009: Receipt succeeds, QR fails
    toastSpy.success.calls.reset();
    const qr2 = qrJobFor('t-p9');
    const rec2 = receiptJobFor('t-p9');
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(
      of([
        { job: qr2, success: false, outcome: 'failed' },
        { job: rec2, success: true, outcome: 'succeeded' },
      ]),
    );
    (component as any).handleEntryRequestResponse(
      makeEntryResponse({ entryRequestId: 'req-p9', ticketId: 't-p9' }),
    );
    expect(component.issuanceUiState).toBe('PartialPrintFailure');
    expect(component.failedPrintJobs.map((j) => j.jobName)).toEqual([qr2.jobName]);

    // Retry prints ONLY QR
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(
      of([{ job: qr2, success: true, outcome: 'succeeded' }]),
    );
    component.reprintIssuedTicket();
    expect(printSvcSpy.printHtmlJobsDetailed.calls.mostRecent().args[0]).toEqual([qr2]);
    expect(component.issuanceUiState).toBe('Completed');
  });

  it('UX-PRINT-010: preserves issued ticket, timestamp, price, and unlocks lane when all print jobs definitively fail', () => {
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(
      of([
        { job: qrJobFor('t-fail'), success: false, outcome: 'failed' },
        { job: receiptJobFor('t-fail'), success: false, outcome: 'failed' },
      ]),
    );

    (component as any).handleEntryRequestResponse(
      makeEntryResponse({
        entryRequestId: 'req-fail',
        ticketId: 't-fail',
        ticketInfo: 'T-FAIL-1',
        price: 40,
        createdAt: '2026-12-14T19:00:00Z',
      }),
    );

    expect(component.issuanceUiState).toBe('PrintFailed');
    expect(component.lastIssuedTicketId).toBe('t-fail');
    expect(component.lastIssuedTicketInfo).toBe('T-FAIL-1');
    expect(component.lastIssuedPrice).toBe(40);
    expect(component.lastIssuedCreatedAt).toBe('2026-12-14T19:00:00Z');
    expect(component.printRetryAvailable).toBeTrue();
    expect(component.entrySubmissionBlocked).toBeFalse();
    expect(toastSpy.success).not.toHaveBeenCalled();
    expect(toastSpy.warn).toHaveBeenCalledOnceWith(
      'The ticket was issued successfully, but printing failed. Retry printing only.',
    );
  });

  it('UX-PRINT-011 & UX-PRINT-023: classifies lost print response / service unavailable conservatively as PrintOutcomeUnknown and unblocks UI', () => {
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(
      of([
        {
          job: qrJobFor('t-unk'),
          success: false,
          outcome: 'unknown',
          error: { status: 0 },
          outcomeUncertain: true,
        },
        {
          job: receiptJobFor('t-unk'),
          success: false,
          outcome: 'unknown',
          error: { status: 0 },
          outcomeUncertain: true,
        },
      ]),
    );

    (component as any).handleEntryRequestResponse(
      makeEntryResponse({ entryRequestId: 'req-unk', ticketId: 't-unk' }),
    );
    fixture.detectChanges();

    expect(component.issuanceUiState).toBe('PrintOutcomeUnknown');
    expect(component.printRetryAvailable).toBeTrue();
    expect(component.entrySubmissionBlocked).toBeFalse();
    expect(printSvcSpy.printHtmlJobsDetailed.calls.count()).toBe(1); // never auto-resends
    expect(toastSpy.success).not.toHaveBeenCalled();
    expect(toastSpy.warn).toHaveBeenCalledOnceWith(
      'The ticket was issued successfully, but the printing outcome could not be confirmed. Check the printer before retrying.',
    );
    expect(fixture.nativeElement.textContent).toContain(
      'Check the printer before retrying to avoid duplicate prints.',
    );
  });

  it('UX-PRINT-013 & UX-PRINT-014: repeated SignalR notifications and polling responses never trigger duplicate printing', fakeAsync(() => {
    const issued = makeEntryResponse({ entryRequestId: 'req-dedupe-1', ticketId: 't-dedupe-1' });
    ticketsSvcSpy.getEntryRequest.and.returnValue(of(issued));

    // Initial issuance response triggers print once
    (component as any).handleEntryRequestResponse(issued);
    expect(printSvcSpy.printHtmlJobsDetailed.calls.count()).toBe(1);

    // Repeated SignalR ticketAdded notification
    ticketAdded$.next({
      ticketId: 't-dedupe-1',
      entryRequestId: 'req-dedupe-1',
      gateId: 'gate-1',
    });
    // Repeated direct polling response
    (component as any).handleEntryRequestResponse(issued);
    tick(100);

    expect(printSvcSpy.printHtmlJobsDetailed.calls.count()).toBe(1);
    expect(toastSpy.success.calls.count()).toBe(1);
  }));

  it('UX-PRINT-016: warns clearly without false printing success when required printer configuration is missing', () => {
    component.printQrEnabled = true;
    component.printReceiptEnabled = false;
    component.gateConnectionInfo = {
      ...gateConnInfo,
      qrPrinterName: '',
      hasQrPrinterName: true,
    };

    (component as any).handleEntryRequestResponse(
      makeEntryResponse({ entryRequestId: 'req-noprt', ticketId: 't-noprt' }),
    );

    expect(printSvcSpy.printHtmlJobsDetailed).not.toHaveBeenCalled();
    expect(component.issuanceUiState).toBe('PrintFailed');
    expect(component.printRetryAvailable).toBeTrue();
    expect(toastSpy.success).not.toHaveBeenCalled();
    expect(toastSpy.warn).toHaveBeenCalled();
  });

  it('UX-PRINT-017: warns clearly and never reports full printing success when required visitor QR data is invalid', () => {
    component.printQrEnabled = true;
    component.printReceiptEnabled = false;
    printSvcSpy.normalizeQrImage.and.returnValue(null);

    (component as any).handleEntryRequestResponse(
      makeEntryResponse({
        entryRequestId: 'req-badqr',
        ticketId: 't-badqr',
        qrCode: 'INVALID_NON_IMAGE_QR',
      }),
    );

    expect(printSvcSpy.printHtmlJobsDetailed).not.toHaveBeenCalled();
    expect(component.issuanceUiState).toBe('PrintFailed');
    expect(component.lastIssuedTicketId).toBe('t-badqr');
    expect(toastSpy.success).not.toHaveBeenCalled();
    expect(toastSpy.warn).toHaveBeenCalledWith(
      'Ticket issued, but required QR data is invalid or unavailable. Printing could not be completed.',
    );
  });

  it('UX-PRINT-018 & UX-PRINT-019: backend issuance failure and gate ACK timeout never initiate printing or show issuance success', () => {
    // UX-PRINT-018: Backend 400 failure
    ticketsSvcSpy.addTicketV2.and.returnValue(
      throwError(() => ({ status: 400, error: { detail: 'Bad pricing schema' } })),
    );
    startVisitorEntry('ERR111');
    expect(component.issuanceUiState).toBe('Idle');
    expect(printSvcSpy.printHtmlJobsDetailed).not.toHaveBeenCalled();
    expect(toastSpy.success).not.toHaveBeenCalled();

    // UX-PRINT-019: Gate ACK timeout
    (component as any).handleEntryRequestResponse(
      makeEntryResponse({
        entryRequestId: 'req-ack-to',
        status: 'TimedOut',
        entryStatus: 'AttemptFailed',
        ticketIssued: false,
        ticketId: null,
        retryAllowed: true,
        reasonCode: 'GateAckTimeout',
      }),
    );
    expect(component.issuanceUiState).toBe('Idle');
    expect(printSvcSpy.printHtmlJobsDetailed).not.toHaveBeenCalled();
    expect(toastSpy.success).not.toHaveBeenCalled();
  });

  it('UX-PRINT-020: subscriber without receipt printing required completes immediately with zero print requests', () => {
    component.printQrEnabled = true;
    component.printReceiptEnabled = false;

    (component as any).handleEntryRequestResponse(
      makeEntryResponse({
        entryRequestId: 'req-sub-1',
        ticketId: 't-sub-1',
        isSubscriber: true,
        qrCode: null,
      }),
    );

    expect(printSvcSpy.printHtmlJobsDetailed).not.toHaveBeenCalled();
    expect(component.issuanceUiState).toBe('Completed');
    expect(component.issuanceCompletedWithoutPrint).toBeTrue();
    expect(toastSpy.success).toHaveBeenCalledOnceWith('Ticket issued successfully.');
  });

  it('UX-PRINT-021: browser refresh during in-flight printing recovers conservatively as PrintOutcomeUnknown without auto-reprinting', () => {
    const neverEndingPrint$ = new Subject<PrintJobExecutionResult[]>();
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(neverEndingPrint$.asObservable());

    (component as any).handleEntryRequestResponse(
      makeEntryResponse({ entryRequestId: 'req-refresh', ticketId: 't-refresh', ticketInfo: 'T-REF-1' }),
    );
    expect(component.issuanceUiState).toBe('SubmittingPrint');

    ticketsSvcSpy.getEntryRequest.and.returnValue(of(
      makeEntryResponse({ entryRequestId: 'req-refresh', ticketId: 't-refresh', ticketInfo: 'T-REF-1' }),
    ));
    // Simulate page refresh by destroying component and creating a fresh instance reading sessionStorage
    component.ngOnDestroy();
    const fixture2 = TestBed.createComponent(TicketComponent);
    const reloaded = fixture2.componentInstance;
    reloaded.ngOnInit();

    expect(reloaded.lastIssuedTicketId).toBe('t-refresh');
    expect(reloaded.lastIssuedTicketInfo).toBe('T-REF-1');
    expect(reloaded.issuanceUiState).toBe('PrintOutcomeUnknown');
    expect(reloaded.printRetryAvailable).toBeTrue();
    expect(printSvcSpy.printHtmlJobsDetailed.calls.count()).toBe(1); // did NOT auto-reprint on reload!
    reloaded.ngOnDestroy();
  });

  it('UX-PRINT-022: subsequent ticket issuance keeps previous ticket print context isolated even if delayed retry response arrives later', () => {
    // Ticket A fails printing
    const qrA = qrJobFor('t-A');
    const recA = receiptJobFor('t-A');
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(
      of([
        { job: qrA, success: true, outcome: 'succeeded' },
        { job: recA, success: false, outcome: 'failed' },
      ]),
    );
    (component as any).handleEntryRequestResponse(
      makeEntryResponse({ entryRequestId: 'req-A', ticketId: 't-A', ticketInfo: 'TICKET-A' }),
    );
    expect(component.issuanceUiState).toBe('PartialPrintFailure');
    expect(component.lastIssuedTicketId).toBe('t-A');

    // Operator clicks retry on Ticket A (slow response) and then immediately starts Ticket B
    const slowRetryA$ = new Subject<PrintJobExecutionResult[]>();
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(slowRetryA$.asObservable());
    component.reprintIssuedTicket();

    // Ticket B starts and completes printing cleanly
    const printB$ = new Subject<PrintJobExecutionResult[]>();
    ticketsSvcSpy.addTicketV2.and.returnValue(
      of(
        new HttpResponse({
          status: 200,
          body: makeEntryResponse({
            entryRequestId: 'req-B',
            ticketId: 't-B',
            ticketInfo: 'TICKET-B',
          }),
        }),
      ),
    );
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(printB$.asObservable());
    startVisitorEntry('BBB222');

    // Previous unresolved Ticket A recovery is preserved separately while Ticket B prints
    expect(component.lastIssuedTicketId).toBe('t-B');
    expect(component.previousUnresolvedPrintRecovery?.context.ticketId).toBe('t-A');

    printB$.next([
      { job: qrJobFor('t-B'), success: true, outcome: 'succeeded' },
      { job: receiptJobFor('t-B'), success: true, outcome: 'succeeded' },
    ]);
    printB$.complete();
    expect(component.issuanceUiState).toBe('Completed');
    expect(component.lastIssuedTicketId).toBe('t-B');

    // Delayed retry for Ticket A now FAILS — must NOT overwrite Ticket B's Completed state!
    slowRetryA$.next([{ job: recA, success: false, outcome: 'failed' }]);
    slowRetryA$.complete();

    expect(component.lastIssuedTicketId).toBe('t-B');
    expect(component.issuanceUiState).toBe('Completed');
    expect(component.printRetryAvailable).toBeFalse();
    expect(component.previousUnresolvedPrintRecovery?.context.ticketId).toBe('t-A');
    expect(component.previousUnresolvedPrintRecovery?.retryJobs).toEqual([recA]);
  });

  it('UX-PRINT-024: renders exact localized Arabic RTL and English LTR states and messages', () => {
    const print$ = new Subject<PrintJobExecutionResult[]>();
    printSvcSpy.printHtmlJobsDetailed.and.returnValue(print$.asObservable());

    // Arabic RTL
    langService.set('ar');
    (component as any).handleEntryRequestResponse(
      makeEntryResponse({ entryRequestId: 'req-ar', ticketId: 't-ar' }),
    );
    fixture.detectChanges();
    expect(component.isRTL()).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('جاري إرسال التذكرة للطابعة...');

    print$.next([
      { job: qrJobFor('t-ar'), success: true, outcome: 'succeeded' },
      { job: receiptJobFor('t-ar'), success: true, outcome: 'succeeded' },
    ]);
    print$.complete();
    fixture.detectChanges();
    expect(toastSpy.success).toHaveBeenCalledWith('تم إصدار التذكرة وإرسالها للطباعة بنجاح.');
    expect(fixture.nativeElement.textContent).toContain('تم إصدار التذكرة وإرسالها للطباعة بنجاح.');

    // English LTR
    langService.set('en');
    fixture.detectChanges();
    expect(component.isRTL()).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain(
      'Ticket issued and sent to the printer successfully.',
    );
  });
});
