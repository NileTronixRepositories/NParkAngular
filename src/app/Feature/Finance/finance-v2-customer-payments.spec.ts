import { Configurationervices } from '../../Services/configuration/configurationervices';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';

import { ExitgateComponent } from '../exitgate-component/exitgate-component';
import { EXITGATE_I18N } from '../exitgate-component/exitgate.i18n';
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
import { I18N_DICT } from '../../Services/i18n/i18n.tokens';
import { GateType } from '../../Domain/Auth/auth.models';
import { FinanceRecoveryService } from '../../Services/Finance/finance-recovery.service';

describe('Finance V2 Exit Customer Payments, Base Payment Recovery & Sanction Integrity', () => {
  let fixture: ComponentFixture<ExitgateComponent>;
  let component: ExitgateComponent;
  let ticketsSvcSpy: jasmine.SpyObj<TicketsServices>;
  let exceedSvcSpy: jasmine.SpyObj<TicketExceedTransactionService>;
  let toastSpy: jasmine.SpyObj<ToastServices>;
  let recoverySvc: FinanceRecoveryService;
  let activeUserId = 'cashier-uuid-1';
  let activeGateId = 'gate-exit-1';

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    activeUserId = 'cashier-uuid-1';
    activeGateId = 'gate-exit-1';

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
    ]);
    ticketsSvcSpy.getTicketsForExit.and.returnValue(of({ items: [], totalPrice: 0 } as any));
    ticketsSvcSpy.searchTicketLookup.and.returnValue(of([]));

    exceedSvcSpy = jasmine.createSpyObj<TicketExceedTransactionService>(
      'TicketExceedTransactionService',
      ['create', 'generateIdempotencyKey', 'collectExceedTransactions'],
    );
    exceedSvcSpy.generateIdempotencyKey.and.returnValue('sanction-idem-key-1');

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
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: I18N_DICT, useValue: EXITGATE_I18N },
        { provide: TicketsServices, useValue: ticketsSvcSpy },
        {
          provide: GateServices,
          useValue: {
            getAll: () => of([]),
            getGateConnectionInfo: () =>
              of({
                gateId: activeGateId,
                controlIp: '2', gateType:2, lprAutomationMode:'Backend', enableExitGateMqtt:true,
                hasQrPrinterName: false,
                hasReceiptPrinterName: false,
                onvifCameraSetting: null,
              }),
            getSnapshot: () => of(new Blob()),
          },
        },
        GatePeripheralFacade,
        {provide: Configurationervices, useValue:{getOperationalConfiguration:()=>of({gateId:activeGateId,priceType:1})}},
        {
          provide: AuthService,
          useValue: {
            token: 'cashier-jwt', activeToken: () => 'cashier-jwt', sessionChanged$:new Subject(),
            exitSession:()=>({userId:activeUserId,gateId:activeGateId,sessionId:'login',occupancyId:'grant',canRead:true}),
            isSupervisor: false,
            isLoggedIn: () => true,
            get userId() {
              return activeUserId;
            },
            get userName() {
              return activeUserId;
            },
            getGateId: () => activeGateId,
            getGateData: () => ({
              gateId: activeGateId,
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
            state:()=> 'Connected', gateBalanceChanged$:new Subject(),activeTicketsChanged$:new Subject(),ticketAdded$:new Subject(),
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
            state:()=> 'Connected', exitProcessed$:new Subject(),reconnected$:new Subject(),
            vehicleDetected$: new Subject().asObservable(),
            mqttCaptureDetected$: new Subject().asObservable(),
          },
        },
        {
          provide: SanctionService,
          useValue: {
            getAll: () =>
              of([
                { id: 's-1', name: 'Overnight', amount: 25 },
                { id: 's-2', name: 'Lost Ticket', amount: 50 },
              ]),
          },
        },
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
            operationUpdates$: new Subject().asObservable(),
            operations$: new BehaviorSubject([]).asObservable(),
            upsertOperation: (op: any) => op,
            startPolling: () => {},
            stopPolling: () => {},
            recoverForGate: () => of([]),
            getPendingExitRequestsForContext: () => [],
            savePendingExitRequest: (r: any) => r,
            clearPendingExitRequest: () => {},
          },
        },
        { provide: LocalHealthService, useValue: { checkPcHealth: () => of(true) } },
      ],
    }).compileComponents();

    recoverySvc = TestBed.inject(FinanceRecoveryService);
    fixture = TestBed.createComponent(ExitgateComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('CollectCashierV2 sends authoritative basePrice only (never totalPrice/sanctions) and clears loading flag on error via finalize', () => {
    component.salarySummary = {
      ticketId: 'ticket-100',
      enterDate: '2026-12-15T06:00:00Z',
      totalSalary: 999, // Deliberately distinct from basePrice to ensure basePrice is used
      basePrice: 30,
      exceedPrice: 50,
      totalPrice: 80,
      paidAmount: 0,
      outstandingAmount: 80,
      quotedSanctions: 50,
      requiredOvernightAmount: 0,
      validExitDate: '2026-12-15',
      reasonCode: 'BasePaymentRequired',
      requiresOvernightPenalty: false,
      isExitValid: false,
      isValidForExit: false,
      isCollectByCashier: false,
    };

    ticketsSvcSpy.collectCashierV2.and.returnValue(
      throwError(() => ({
        status: 409,
        error: { errors: [{ code: 'BaseQuoteChanged', message: 'Quote changed' }] },
      })),
    );
    ticketsSvcSpy.calculateTicketSalary.and.returnValue(of(component.salarySummary));

    ticketsSvcSpy.validateExitByText.and.returnValue(of({ticketId:'ticket-100',requiresBasePayment:true,isValidForExit:false} as any));
    component.onValidateExitByText('QR100');
    component.onCollectAndExitValidatedTicket('ticket-100');

    expect(ticketsSvcSpy.collectCashierV2).toHaveBeenCalledOnceWith('ticket-100', 30, true);
    expect(component.basePaymentInFlight).toBeFalse();
    // Refreshed authoritative quote on BaseQuoteChanged
    expect(ticketsSvcSpy.calculateTicketSalary).toHaveBeenCalled();
  });

  it('freezes attempt on lost CollectCashierV2 response, survives reload, verifies archived receipt without re-charging, and enforces actor/gate scope', () => {
    component.salarySummary = {
      ticketId: 'ticket-rec-1',
      enterDate: '2026-12-15T06:00:00Z',
      totalSalary: 30,
      basePrice: 30,
      exceedPrice: 0,
      totalPrice: 30,
      paidAmount: 0,
      outstandingAmount: 30,
      quotedSanctions: 0,
      requiredOvernightAmount: 0,
      validExitDate: '2026-12-15',
      reasonCode: 'BasePaymentRequired',
      requiresOvernightPenalty: false,
      isExitValid: false,
      isValidForExit: false,
      isCollectByCashier: false,
    };

    ticketsSvcSpy.calculateTicketSalary.and.returnValue(of(component.salarySummary));
    ticketsSvcSpy.validateExitByText.and.returnValue(of({ticketId:'ticket-rec-1',requiresBasePayment:true,isValidForExit:false} as any));
    component.onValidateExitByText('QR101');
    // Simulate lost HTTP response (status 0)
    ticketsSvcSpy.collectCashierV2.and.returnValue(throwError(() => ({ status: 0 })));
    component.onCollectAndExitValidatedTicket('ticket-rec-1');

    expect(component.pendingBasePaymentAttempt?.ticketId).toBe('ticket-rec-1');
    expect(component.pendingBasePaymentAttempt?.expectedBasePrice).toBe(30);
    expect(component.validationCollectingAndExiting).toBeFalse();

    // Duplicate charge blocked while unresolved
    component.onCollectAndExitValidatedTicket('ticket-rec-1');
    expect(ticketsSvcSpy.collectCashierV2.calls.count()).toBe(1);

    // Wrong cashier does NOT see this pending recovery record
    activeUserId = 'other-cashier-uuid';
    component.restoreFinanceRecoveryForCurrentContext();
    expect(component.pendingBasePaymentAttempt).toBeNull();

    // Original cashier reloads -> pending recovery record restored
    activeUserId = 'cashier-uuid-1';
    component.restoreFinanceRecoveryForCurrentContext();
    expect(component.pendingBasePaymentAttempt?.ticketId).toBe('ticket-rec-1');

    // First verify returns 409 BasePayment.Unpaid -> stays frozen!
    ticketsSvcSpy.verifyBasePayment.and.returnValue(
      throwError(() => ({
        status: 409,
        error: { errors: [{ code: 'BasePayment.Unpaid', message: 'Not observed yet' }] },
      })),
    );
    component.verifyPendingBasePayment();
    expect(component.pendingBasePaymentAttempt).not.toBeNull();
    expect(ticketsSvcSpy.collectCashierV2.calls.count()).toBe(1); // Never retried mutation!

    // Second verify returns 200 Archive Confirmed receipt -> resolves and stores ONE logical receipt without opening gate
    ticketsSvcSpy.verifyBasePayment.and.returnValue(
      of({
        ticketId: 'ticket-rec-1',
        status: 'Confirmed',
        source: 'Archive',
        amount: 30,
        cashierId: 'cashier-uuid-1',
        gateId: 'gate-exit-1',
        paymentConfirmedAtUtc: '2026-12-15T07:00:00Z',
        pricingMode: 'Exit',
      }),
    );
    component.verifyPendingBasePayment();

    expect(component.pendingBasePaymentAttempt).toBeNull();
    expect(component.verifiedBasePaymentReceipt?.source).toBe('Archive');
    expect(ticketsSvcSpy.addExitTicket).not.toHaveBeenCalled(); // Verification never opens gate
    expect(
      recoverySvc.getVerifiedBasePaymentReceipt(
        { actorId: 'cashier-uuid-1', gateId: 'gate-exit-1' },
        'ticket-rec-1',
      )?.source,
    ).toBe('Archive');
  });

  it('preserves observed past validExitDate for overnight sanctions, persists idempotency key across reload, and replays exact payload', () => {
    component.selectedTicketForExceed = {
      id: 'ticket-overnight-1',
      startDate: '2026-12-13T10:00:00',
      vehicleNumber: 'ABC 123',
      cardNumber: null,
      uniqueCode: 'T-OV-1',
      isSubscribe: false,
      price: 20,
    };
    component.currentExitEligibility = {
      isValidForExit: false,
      reasonCode: 'OvernightPenaltyRequired',
      reasonMessage: 'Overnight required',
      validExitDate: '2026-12-13', // Observed past validity date!
      requiresBasePayment: false,
      requiresOvernightPenalty: true,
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
    };
    component.textValidationResult = {ticketId:'ticket-overnight-1',eligibility:component.currentExitEligibility} as any;
    component.selectedSanctionIds = ['s-1'];

    // Lost network response on first attempt
    exceedSvcSpy.create.and.returnValue(throwError(() => ({ status: 0 })));
    component.submitExceedForValidatedTicket();

    expect(exceedSvcSpy.create).toHaveBeenCalledOnceWith({
      ticketId: 'ticket-overnight-1',
      sanctionIds: ['s-1'],
      expectedAmount: 25,
      expectedValidExitDate: '2026-12-13', // Preserved observed past date!
      idempotencyKey: 'sanction-idem-key-1',
    });
    expect(component.pendingSanctionRecovery?.idempotencyKey).toBe('sanction-idem-key-1');
    expect(component.registeringExceed).toBeFalse();

    // Simulate reload + exact replay
    component.restoreFinanceRecoveryForCurrentContext();
    expect(component.pendingSanctionRecovery?.expectedValidExitDate).toBe('2026-12-13');

    exceedSvcSpy.create.and.returnValue(
      of({
        ticketExceedTransactionId: 'exc-tx-99',
        ticketId: 'ticket-overnight-1',
        exceedAmount: 25,
        exceedPrice: 25,
        ticketPrice: 20,
        totalPriceAfterExceed: 45,
        paidAmount: 45,
        outstandingAmount: 0,
        validExitDate: '2026-12-15',
        gateId: 'gate-exit-1',
        userCollectId: 'cashier-uuid-1',
        superVisorCollectorId: null,
        sanctionIds: ['s-1'],
        paymentStatus: 'Confirmed',
        paymentConfirmedAtUtc: '2026-12-15T07:30:00Z',
        createdAt: '2026-12-15T09:30:00',
        qrCode: null,
        ticketInfo: 'T-OV-1',
      }),
    );

    component.replayPendingSanction();
    expect(exceedSvcSpy.create.calls.count()).toBe(2);
    expect(exceedSvcSpy.create.calls.mostRecent().args[0].idempotencyKey).toBe('sanction-idem-key-1');
    expect(component.pendingSanctionRecovery).toBeNull();
    expect(component.isExceedRegistered).toBeTrue();
  });

  it('opens Finance V2 settlement modal from exit balance without invoking legacy collect-all endpoints', () => {
    component.openFinanceV2SettlementModal();
    expect(component.showFinanceV2SettlementModal).toBeTrue();
    expect(ticketsSvcSpy.collectDailyTickets).not.toHaveBeenCalled();
    expect(exceedSvcSpy.collectExceedTransactions).not.toHaveBeenCalled();
  });

  for (const invalid of [{paymentStatus:undefined},{ticketExceedTransactionId:''},{gateId:'other'},
    {userCollectId:'other'}, {exceedAmount:26}, {validExitDate:'2026-02-31'}, {sanctionIds:['s-2']},
    {paymentConfirmedAtUtc:'yesterday'}]) {
    it('retains exact sanction request without printing on malformed 200 '+JSON.stringify(invalid),()=>{
      const print = spyOn(TestBed.inject(LocalPrintService),'printHtml');
      component.selectedTicketForExceed = {id:'ticket'} as any;
      component.textValidationResult = {ticketId:'ticket',validExitDate:'2026-12-15'} as any;
      component.selectedSanctionIds=['s-1'];
      exceedSvcSpy.create.and.returnValue(of({
        ticketId:'ticket',paymentStatus:'Confirmed',ticketExceedTransactionId:'tx',gateId:activeGateId,
        userCollectId:activeUserId,exceedAmount:25, validExitDate:'2026-12-16',sanctionIds:['s-1'],
        paymentConfirmedAtUtc:'2026-12-16T07:00:00Z', ...invalid,
      } as any));
      component.submitExceedForValidatedTicket();
      component.submitExceedForValidatedTicket();
      expect(exceedSvcSpy.create).toHaveBeenCalledTimes(1);
      expect(component.pendingSanctionRecovery?.status).toBe('OutcomeUnknown');
      expect(component.isExceedRegistered).toBeFalse();
      expect(print).not.toHaveBeenCalled();
      expect(ticketsSvcSpy.addExitTicket).not.toHaveBeenCalled();
    });
  }

  it('preserves confirmed sanction payment when printing fails without re-charging', () => {
    const printSpy = spyOn(TestBed.inject(LocalPrintService), 'printHtml').and.returnValue(
      throwError(() => new Error('Printer offline')),
    );
    component.gateConnectionInfo = {
      ...(component.gateConnectionInfo as any),
      hasReceiptPrinterName: true,
      receiptPrinterName: 'Thermal-1',
    };
    component.selectedTicketForExceed = { id: 'ticket-print-1' } as any;
    component.textValidationResult = {
      ticketId: 'ticket-print-1',
      validExitDate: '2026-12-15',
    } as any;
    component.selectedSanctionIds = ['s-1'];

    exceedSvcSpy.create.and.returnValue(
      of({
        ticketExceedTransactionId: 'tx-print-fail-1',
        ticketId: 'ticket-print-1',
        exceedAmount: 25,
        exceedPrice: 25,
        ticketPrice: 20,
        totalPriceAfterExceed: 45,
        paidAmount: 45,
        outstandingAmount: 0,
        validExitDate: '2026-12-16',
        gateId: activeGateId,
        userCollectId: activeUserId,
        superVisorCollectorId: null,
        sanctionIds: ['s-1'],
        paymentStatus: 'Confirmed',
        paymentConfirmedAtUtc: '2026-12-16T07:00:00Z',
        createdAt: '2026-12-16T09:00:00',
        qrCode: null,
        ticketInfo: 'T-1',
      }),
    );

    component.submitExceedForValidatedTicket();
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(exceedSvcSpy.create).toHaveBeenCalledTimes(1);
    expect(component.isExceedRegistered).toBeTrue();
    expect(component.pendingSanctionRecovery).toBeNull();
    expect(component.ticketExceedTransaction?.ticketExceedTransactionId).toBe('tx-print-fail-1');
  });
});
