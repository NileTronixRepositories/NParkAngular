import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';

import { ExitgateComponent } from './exitgate-component';
import { EXITGATE_I18N } from './exitgate.i18n';
import { CollectDailyTicketsResponse } from '../../Domain/tickets/tickets.model';
import { CollectExceedTransactionsResponse } from '../../Domain/TicketExceedTransaction/ticket-exceed-transaction.models';
import { GateOperationResponse } from '../../Domain/Gate/gate-operation.models';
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
import { LprSignalRService } from '../../Services/Gate/lpr-signalr.service';
import { SanctionService } from '../../Services/Sanction/sanction.service';
import { TicketExceedTransactionService } from '../../Services/TicketExceedTransaction/ticket-exceed-transaction.service';
import { LocalPrintService } from '../../Services/Print/local-print.service';
import { TicketPrintService } from '../../Services/Print/ticket-print.service';
import { GateOperationService } from '../../Services/Gate/gate-operation.service';
import { GateOperationStoreService } from '../../Services/Gate/gate-operation-store.service';
import { LocalHealthService } from '../../Services/Gate/local-health.service';
import { LanguageService } from '../../Services/i18n/language-service';
import { I18N_DICT } from '../../Services/i18n/i18n.tokens';
import { GateType } from '../../Domain/Auth/auth.models';

describe('Exit Gate Financial Collection Workflow (AC-1 .. AC-10)', () => {
  let fixture: ComponentFixture<ExitgateComponent>;
  let component: ExitgateComponent;
  let ticketsSvcSpy: jasmine.SpyObj<TicketsServices>;
  let exceedSvcSpy: jasmine.SpyObj<TicketExceedTransactionService>;
  let toastSpy: jasmine.SpyObj<ToastServices>;
  let langSvc: LanguageService;
  let isSupervisorRole = true;

  const noneToCollectError = () => ({
    status: 409,
    error: {
      title: 'Conflict',
      status: 409,
      detail: 'No tickets available to collect today for this gate',
      errors: [{ code: 'Tickets.NoneToCollect', message: 'No tickets available to collect' }],
    },
  });

  const makeBaseResponse = (
    overrides: Partial<CollectDailyTicketsResponse> = {},
  ): CollectDailyTicketsResponse => ({
    transactionId: 'tx-base-001',
    gateId: 'gate-exit-2',
    gateName: 'Exit Gate 2',
    date: '2026-12-14T21:00:00Z',
    totalAmount: 120,
    totalPriceCollected: 120,
    totalTicketsCollected: 3,
    ticketCollectDetails: [
      { collectedAt: '2026-12-14T21:00:00Z', ticketNumber: 'archived-ticket-1', price: 40 },
      { collectedAt: '2026-12-14T21:00:00Z', ticketNumber: 'archived-ticket-2', price: 50 },
      { collectedAt: '2026-12-14T21:00:00Z', ticketNumber: 'live-ticket-3', price: 30 },
    ],
    ...overrides,
  });

  const makeExceedResponse = (
    overrides: Partial<CollectExceedTransactionsResponse> = {},
  ): CollectExceedTransactionsResponse => ({
    collectionTransactionId: 'tx-exceed-001',
    gateId: 'gate-exit-2',
    collectedBy: 'sup-1',
    collectedName: 'Supervisor One',
    collectedAt: '2026-12-14T21:00:00Z',
    totalExceedAmountCollected: 75,
    totalTransactionsCollected: 2,
    lines: [],
    ticketExceedCollectDetails: [
      {
        transactionId: 'exc-1',
        ticketIdSnapshot: 't-1',
        ticketUniqueCode: 'T-001',
        responsibleUserId: 'c-1',
        responsibleUserName: 'Cashier 1',
        transactionCreatedAt: '2026-12-14T20:00:00Z',
        supervisorCollectedAt: '2026-12-14T21:00:00Z',
        ticketPrice: 20,
        ticketOldExceedPrice: 0,
        exceedAmount: 50,
        totalPriceAfterExceed: 70,
        vehicleNumber: 'ABC 123',
        cardNumber: null,
        isSubscriber: false,
      },
      {
        transactionId: 'exc-2',
        ticketIdSnapshot: 't-2',
        ticketUniqueCode: 'T-002',
        responsibleUserId: 'c-1',
        responsibleUserName: 'Cashier 1',
        transactionCreatedAt: '2026-12-14T20:10:00Z',
        supervisorCollectedAt: '2026-12-14T21:00:00Z',
        ticketPrice: 20,
        ticketOldExceedPrice: 0,
        exceedAmount: 25,
        totalPriceAfterExceed: 45,
        vehicleNumber: 'XYZ 999',
        cardNumber: null,
        isSubscriber: false,
      },
    ],
    ...overrides,
  });

  beforeEach(async () => {
    sessionStorage.clear();
    isSupervisorRole = true;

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
      'collectDailyTickets',
      'collectDailyTicketsWithToken',
    ]);
    ticketsSvcSpy.getTicketsForExit.and.returnValue(of({ items: [], totalPrice: 0 } as any));
    ticketsSvcSpy.searchTicketLookup.and.returnValue(of([]));

    exceedSvcSpy = jasmine.createSpyObj<TicketExceedTransactionService>(
      'TicketExceedTransactionService',
      [
        'create',
        'generateIdempotencyKey',
        'collectExceedTransactions',
        'startExceedCollectAsSupervisor',
        'collectExceedTransactionsWithToken',
      ],
    );
    exceedSvcSpy.generateIdempotencyKey.and.returnValue('idem-1');

    toastSpy = jasmine.createSpyObj<ToastServices>('ToastServices', [
      'success',
      'warn',
      'error',
      'info',
      'fromProblem',
    ]);

    await TestBed.configureTestingModule({
      imports: [ExitgateComponent],
      providers: [
        { provide: I18N_DICT, useValue: EXITGATE_I18N },
        { provide: TicketsServices, useValue: ticketsSvcSpy },
        {
          provide: GateServices,
          useValue: {
            getAll: () => of([]),
            getGateConnectionInfo: () =>
              of({
                gateId: 'gate-exit-2',
                controlIp: '1',
                hasQrPrinterName: false,
                hasReceiptPrinterName: false,
                onvifCameraSetting: null,
              }),
            getSnapshot: () => of(new Blob()),
            openGate: () => of({}),
          },
        },
        GatePeripheralFacade,
        {
          provide: AuthService,
          useValue: {
            token: 'sup-session-token',
            get isSupervisor() {
              return isSupervisorRole;
            },
            isLoggedIn: () => true,
            userName: 'supervisor-1',
            getGateId: () => 'gate-exit-2',
            getGateData: () => ({
              gateId: 'gate-exit-2',
              gateNumber: 2,
              gateType: GateType.Exit,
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
            ticketExited$: new Subject().asObservable(),
            reconnected$: new Subject().asObservable(),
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
        { provide: ScannerAttachmentService, useValue: { revokeUrl: () => {} } },
        {
          provide: LprSignalRService,
          useValue: {
            start: () => Promise.resolve(),
            stop: () => Promise.resolve(),
            vehicleDetected$: new Subject().asObservable(),
            mqttCaptureDetected$: new Subject().asObservable(),
          },
        },
        { provide: SanctionService, useValue: { getAll: () => of([]) } },
        { provide: TicketExceedTransactionService, useValue: exceedSvcSpy },
        { provide: LocalPrintService, useValue: { printHtml: () => of(true) } },
        { provide: TicketPrintService, useValue: { normalizeQrImage: () => null } },
        {
          provide: GateOperationService,
          useValue: { openGate: () => of({}), getOperation: () => of({}), listOperations: () => of([]) },
        },
        {
          provide: GateOperationStoreService,
          useValue: {
            operationUpdates$: new Subject<GateOperationResponse>().asObservable(),
            operations$: new BehaviorSubject<GateOperationResponse[]>([]).asObservable(),
            upsertOperation: (op: GateOperationResponse) => op,
            startPolling: () => {},
            stopPolling: () => {},
            recoverForGate: () => of([]),
            getPendingExitRequestsForContext: () => [],
            savePendingExitRequest: (r: any) => r,
            clearPendingExitRequest: () => {},
          },
        },
        { provide: LocalHealthService, useValue: { checkPcHealth: () => of(true) } },
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    langSvc = TestBed.inject(LanguageService);
    langSvc.set('en');

    fixture = TestBed.createComponent(ExitgateComponent);
    component = fixture.componentInstance;
    // Preserve testing of legacy paired base + sanction transition mode in this regression suite
    component.useFinanceV2Settlement = false;
    fixture.detectChanges();
    ticketsSvcSpy.getTicketsForExit.calls.reset();
    toastSpy.success.calls.reset();
    toastSpy.warn.calls.reset();
    toastSpy.error.calls.reset();
    toastSpy.info.calls.reset();
  });

  it('AC-1 & AC-6: collects base payments (including archived tickets) when exceed returns Tickets.NoneToCollect', () => {
    ticketsSvcSpy.collectDailyTickets.and.returnValue(of(makeBaseResponse()));
    exceedSvcSpy.collectExceedTransactions.and.returnValue(throwError(() => noneToCollectError()));

    component.collectDailyForGate();
    fixture.detectChanges();

    expect(component.settlementResult?.status).toBe('collected');
    expect(component.settlementResult?.base.status).toBe('collected');
    expect(component.settlementResult?.exceed.status).toBe('empty');
    expect(component.settlementResult?.totalConfirmedAmount).toBe(120);
    expect(component.settlementResult?.baseTransactionId).toBe('tx-base-001');
    expect(component.collectSummary?.totalTicketsCollected).toBe(3);
    expect(component.exceedCollectSummary).toBeNull();
    expect(toastSpy.success).toHaveBeenCalledTimes(1);
    expect(toastSpy.error).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.getTicketsForExit).toHaveBeenCalledTimes(1);
  });

  it('AC-2: collects sanction/exceed payments even when base returns Tickets.NoneToCollect', () => {
    ticketsSvcSpy.collectDailyTickets.and.returnValue(throwError(() => noneToCollectError()));
    exceedSvcSpy.collectExceedTransactions.and.returnValue(of(makeExceedResponse()));

    component.collectDailyForGate();
    fixture.detectChanges();

    expect(component.settlementResult?.status).toBe('collected');
    expect(component.settlementResult?.base.status).toBe('empty');
    expect(component.settlementResult?.exceed.status).toBe('collected');
    expect(component.settlementResult?.totalConfirmedAmount).toBe(75);
    expect(component.settlementResult?.exceedTransactionId).toBe('tx-exceed-001');
    expect(component.collectSummary).toBeNull();
    expect(component.exceedCollectSummary?.totalTransactionsCollected).toBe(2);
    expect(toastSpy.success).toHaveBeenCalledTimes(1);
    expect(toastSpy.error).not.toHaveBeenCalled();
  });

  it('AC-3: collects both base and exceed payments independently and calculates total strictly from confirmed responses', () => {
    ticketsSvcSpy.collectDailyTickets.and.returnValue(of(makeBaseResponse({ totalPriceCollected: 120.5 })));
    exceedSvcSpy.collectExceedTransactions.and.returnValue(
      of(makeExceedResponse({ totalExceedAmountCollected: 49.25 })),
    );

    component.collectDailyForGate();
    fixture.detectChanges();

    expect(component.settlementResult?.status).toBe('collected');
    expect(component.settlementResult?.totalConfirmedAmount).toBe(169.75);
    expect(component.settlementResult?.baseTransactionId).toBe('tx-base-001');
    expect(component.settlementResult?.exceedTransactionId).toBe('tx-exceed-001');
    expect(component.collectSummary).not.toBeNull();
    expect(component.exceedCollectSummary).not.toBeNull();
    expect(toastSpy.success).toHaveBeenCalledOnceWith(
      'Base parking payments and exceed transactions have been collected successfully',
    );
  });

  it('AC-4: displays an informational message (not an API error) when both return Tickets.NoneToCollect', () => {
    ticketsSvcSpy.collectDailyTickets.and.returnValue(throwError(() => noneToCollectError()));
    exceedSvcSpy.collectExceedTransactions.and.returnValue(throwError(() => noneToCollectError()));

    component.collectDailyForGate();
    fixture.detectChanges();

    expect(component.settlementResult?.status).toBe('empty');
    expect(component.settlementResult?.totalConfirmedAmount).toBe(0);
    expect(component.collectSummary).toBeNull();
    expect(component.exceedCollectSummary).toBeNull();
    expect(toastSpy.info).toHaveBeenCalledOnceWith(
      'There are no base payments or exceed transactions available to collect for this gate.',
    );
    expect(toastSpy.error).not.toHaveBeenCalled();
    expect(ticketsSvcSpy.getTicketsForExit).not.toHaveBeenCalled();
  });

  it('AC-5: preserves successful base settlement and transaction ID when exceed settlement fails with 500', () => {
    ticketsSvcSpy.collectDailyTickets.and.returnValue(of(makeBaseResponse()));
    exceedSvcSpy.collectExceedTransactions.and.returnValue(
      throwError(() => ({ status: 500, error: { detail: 'Exceed settlement database error' } })),
    );

    component.collectDailyForGate();
    fixture.detectChanges();

    expect(component.settlementResult?.status).toBe('partial');
    expect(component.settlementResult?.base.status).toBe('collected');
    expect(component.settlementResult?.exceed.status).toBe('failed');
    expect(component.settlementResult?.baseTransactionId).toBe('tx-base-001');
    expect(component.settlementResult?.totalConfirmedAmount).toBe(120);
    expect(component.collectSummary?.transactionId).toBe('tx-base-001');
    expect(component.exceedCollectSummary).toBeNull();
    expect(component.settlementResult?.exceed.errorMessage).toContain('Exceed settlement database error');
    expect(toastSpy.warn).toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('tx-base-001');
    expect(fixture.nativeElement.textContent).toContain('Exceed settlement database error');
  });

  it('AC-5 & AC-9: preserves successful exceed settlement when base fails with Gate.InvalidForDailyCollection (never suppressed)', () => {
    ticketsSvcSpy.collectDailyTickets.and.returnValue(
      throwError(() => ({
        status: 409,
        error: {
          detail: 'Gate is not configured for exit daily pricing',
          errors: [{ code: 'Gate.InvalidForDailyCollection', message: 'Gate invalid for daily collection' }],
        },
      })),
    );
    exceedSvcSpy.collectExceedTransactions.and.returnValue(of(makeExceedResponse()));

    component.collectDailyForGate();
    fixture.detectChanges();

    expect(component.settlementResult?.status).toBe('partial');
    expect(component.settlementResult?.base.status).toBe('failed');
    expect(component.settlementResult?.base.errorCode).toBe('Gate.InvalidForDailyCollection');
    expect(component.settlementResult?.exceed.status).toBe('collected');
    expect(component.settlementResult?.exceedTransactionId).toBe('tx-exceed-001');
    expect(component.settlementResult?.totalConfirmedAmount).toBe(75);
    expect(component.exceedCollectSummary?.collectionTransactionId).toBe('tx-exceed-001');
  });

  it('AC-7 & AC-8: cashier-authenticated supervisor modal collects BOTH base and exceed using the gate-scoped supervisor token and prevents duplicate submissions', () => {
    isSupervisorRole = false;
    const modalToken = 'gate-scoped-sup-token-xyz';
    exceedSvcSpy.startExceedCollectAsSupervisor.and.returnValue(of(modalToken));

    const base$ = new Subject<CollectDailyTicketsResponse>();
    const exceed$ = new Subject<CollectExceedTransactionsResponse>();
    ticketsSvcSpy.collectDailyTicketsWithToken.and.returnValue(base$.asObservable());
    exceedSvcSpy.collectExceedTransactionsWithToken.and.returnValue(exceed$.asObservable());

    // Step 1: Cashier opens modal & authenticates supervisor
    component.onCollectClick();
    expect(component.showSupervisorCollectModal).toBeTrue();
    component.supervisorUsername = 'sup1';
    component.supervisorPassword = 'secret';
    component.submitSupervisorCollect();
    expect(component.supervisorExceedCollectToken).toBe(modalToken);

    // Step 2: Confirm collection — triggers BOTH token-scoped endpoints
    component.confirmSupervisorExceedCollection();
    // Duplicate click while in-flight -> ignored
    component.confirmSupervisorExceedCollection();

    expect(ticketsSvcSpy.collectDailyTicketsWithToken).toHaveBeenCalledOnceWith(modalToken);
    expect(exceedSvcSpy.collectExceedTransactionsWithToken).toHaveBeenCalledOnceWith(modalToken);

    base$.next(makeBaseResponse());
    base$.complete();
    exceed$.next(makeExceedResponse());
    exceed$.complete();
    fixture.detectChanges();

    expect(component.settlementResult?.status).toBe('collected');
    expect(component.settlementResult?.totalConfirmedAmount).toBe(195);
    expect(component.supervisorExceedCollectToken).toBeNull(); // one-shot token consumed

    // Repeated confirmation after completion -> ignored (no duplicate financial collections)
    component.confirmSupervisorExceedCollection();
    expect(ticketsSvcSpy.collectDailyTicketsWithToken).toHaveBeenCalledTimes(1);
    expect(exceedSvcSpy.collectExceedTransactionsWithToken).toHaveBeenCalledTimes(1);
  });

  it('AC-8: prevents duplicate direct supervisor submissions while requests are in flight', () => {
    const base$ = new Subject<CollectDailyTicketsResponse>();
    const exceed$ = new Subject<CollectExceedTransactionsResponse>();
    ticketsSvcSpy.collectDailyTickets.and.returnValue(base$.asObservable());
    exceedSvcSpy.collectExceedTransactions.and.returnValue(exceed$.asObservable());

    component.onCollectClick();
    component.onCollectClick();
    component.collectDailyForGate();

    expect(ticketsSvcSpy.collectDailyTickets).toHaveBeenCalledTimes(1);
    expect(exceedSvcSpy.collectExceedTransactions).toHaveBeenCalledTimes(1);

    base$.next(makeBaseResponse());
    base$.complete();
    exceed$.next(makeExceedResponse());
    exceed$.complete();
  });

  it('AC-9: surfaces genuine authorization and uncertain network errors without auto-retrying mutations', () => {
    // 403 Unauthorized must NOT be treated as empty
    ticketsSvcSpy.collectDailyTickets.and.returnValue(
      throwError(() => ({ status: 403, error: { detail: 'Forbidden' } })),
    );
    exceedSvcSpy.collectExceedTransactions.and.returnValue(
      throwError(() => ({ status: 0 })), // uncertain network error
    );

    component.collectDailyForGate();
    fixture.detectChanges();

    expect(component.settlementResult?.status).toBe('failed');
    expect(component.settlementResult?.base.status).toBe('failed');
    expect(component.settlementResult?.exceed.status).toBe('failed');
    expect(component.settlementResult?.exceed.isUncertainNetworkError).toBeTrue();
    expect(ticketsSvcSpy.collectDailyTickets).toHaveBeenCalledTimes(1); // never auto-retried
    expect(exceedSvcSpy.collectExceedTransactions).toHaveBeenCalledTimes(1); // never auto-retried
    expect(toastSpy.error).toHaveBeenCalled();
  });

  it('AC-10: preserves Arabic and English localization for empty and collected states', () => {
    langSvc.set('ar');
    ticketsSvcSpy.collectDailyTickets.and.returnValue(throwError(() => noneToCollectError()));
    exceedSvcSpy.collectExceedTransactions.and.returnValue(throwError(() => noneToCollectError()));

    component.collectDailyForGate();
    fixture.detectChanges();

    expect(toastSpy.info).toHaveBeenCalledWith(
      'لا توجد مدفوعات أساسية أو غرامات متاحة للتحصيل لهذه البوابة.',
    );
    expect(fixture.nativeElement.textContent).toContain('لا توجد مبالغ للتحصيل');
  });
});
