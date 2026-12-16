import { indexPricingTree, EntranceLeaf } from '../../Domain/Pricing/pricing-tree';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';

import {
  Configurationervices,
  InvalidOperationalConfigurationError,
} from './configurationervices';
import {
  OperationalPricingConfiguration,
  PriceType,
} from '../../Domain/parking-config/parking-config.model';
import { TicketComponent } from '../../Feature/Entry-Component/ticket-component';
import { TicketsServices } from '../Tickets/tickets-services';
import { GateServices } from '../Gate/gate-services';
import { AuthService } from '../Auth/auth-service';
import { LocalHealthService } from '../Gate/local-health.service';
import { NfcReaderService } from '../registration/nfc-reader.service';
import { ToastServices } from '../Toster/toast-services';
import { ScanHubService } from '../Gate/scan-hub.service';
import { ScannerAttachmentService } from '../Gate/scanner-attachment.service';
import { TicketPrintService } from '../Print/ticket-print.service';
import { LprSignalRService } from '../Gate/lpr-signalr.service';
import { Registrationservice } from '../registration/registrationservice';
import { GateOperationService } from '../Gate/gate-operation.service';
import { GateOperationStoreService } from '../Gate/gate-operation-store.service';
import { DashboardHubService } from '../OverView/dashboard-hub.service';
import { EntryTourService } from '../Entry/entry-tour.service';

describe('FIN-021 — Operational Pricing Configuration Service & Entry Integration', () => {
  describe('Configurationervices.getOperationalConfiguration', () => {
    let service: Configurationervices;
    let httpMock: HttpTestingController;

    beforeEach(() => {
      TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting()],
      });
      service = TestBed.inject(Configurationervices);
      httpMock = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
      httpMock.verify();
    });

    it('calls GET /api/ParkingConfiguration/Operational and treats numeric 0 (Entrance Pricing) as valid', () => {
      let result: OperationalPricingConfiguration | undefined;
      service.getOperationalConfiguration().subscribe((cfg) => (result = cfg));

      const req = httpMock.expectOne((r) => r.url.endsWith('/ParkingConfiguration/Operational'));
      expect(req.request.method).toBe('GET');
      expect(req.request.params.keys().length).toBe(0);

      req.flush({ gateId: 'gate-uuid-1', priceType: 0 });
      expect(result).toEqual({ gateId: 'gate-uuid-1', priceType: PriceType.Entry });
    });

    it('parses numeric 1 as Exit Pricing', () => {
      let result: OperationalPricingConfiguration | undefined;
      service.getOperationalConfiguration().subscribe((cfg) => (result = cfg));

      const req = httpMock.expectOne((r) => r.url.endsWith('/ParkingConfiguration/Operational'));
      req.flush({ gateId: 'gate-uuid-2', priceType: 1 });
      expect(result).toEqual({ gateId: 'gate-uuid-2', priceType: PriceType.Exit });
    });

    it('rejects invalid priceType values (2, string "0", null, or missing gateId) without defaulting', () => {
      const badPayloads = [
        { gateId: 'gate-1', priceType: 2 },
        { gateId: 'gate-1', priceType: '0' },
        { gateId: 'gate-1', priceType: null },
        { gateId: '', priceType: 0 },
        null,
      ];

      for (const payload of badPayloads) {
        let caught: unknown = null;
        service.getOperationalConfiguration().subscribe({
          next: () => fail('Expected InvalidOperationalConfigurationError'),
          error: (err) => (caught = err),
        });
        const req = httpMock.expectOne((r) => r.url.endsWith('/ParkingConfiguration/Operational'));
        req.flush(payload);
        expect(caught instanceof InvalidOperationalConfigurationError).toBeTrue();
      }
    });
  });

  describe('TicketComponent operational configuration state machine', () => {
    let component: TicketComponent;
    let opConfig$: Subject<OperationalPricingConfiguration>;
    let configSpy: jasmine.SpyObj<Configurationervices>;
    let registrationSpy: jasmine.SpyObj<Registrationservice>;
    let ticketsSpy: jasmine.SpyObj<TicketsServices>;
    let currentGateId = 'gate-1';
    let currentRole = 'EntranceCashier';

    beforeEach(async () => {
      sessionStorage.clear();
      localStorage.clear();
      currentGateId = 'gate-1';
      currentRole = 'EntranceCashier';
      opConfig$ = new Subject<OperationalPricingConfiguration>();

      configSpy = jasmine.createSpyObj<Configurationervices>('Configurationervices', [
        'getOperationalConfiguration',
        'getConfiguration',
      ]);
      configSpy.getOperationalConfiguration.and.callFake(() => opConfig$.asObservable());

      registrationSpy = jasmine.createSpyObj<Registrationservice>('Registrationservice', [
        'getEntranceTree',
      ]);
      registrationSpy.getEntranceTree.and.returnValue(
        of(indexPricingTree<EntranceLeaf>({ pricingSchemeType: 1, categories: [], standaloneSchemes: [{ id: 'schema-1', pricingSchemeType: 1, name: 'Car', salary: 25 }] }, 1)),
      );

      ticketsSpy = jasmine.createSpyObj<TicketsServices>('TicketsServices', [
        'addTicketV2',
        'getEntryRequest',
        'retryEntryRequest',
        'getTicketsForEntry',
        'getUncollectedEnterTickets',
        'isMembership',
        'checkMembershipByCardNumber',
      ]);
      ticketsSpy.getTicketsForEntry.and.returnValue(of({ items: [], totalPrice: 0 }));

      await TestBed.configureTestingModule({
        imports: [TicketComponent],
        providers: [
          provideRouter([]),
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: Configurationervices, useValue: configSpy },
          { provide: Registrationservice, useValue: registrationSpy },
          { provide: TicketsServices, useValue: ticketsSpy },
          {
            provide: AuthService,
            useValue: {
              isLoggedIn: () => true,
              get role() {
                return currentRole;
              },
              get userName() {
                return 'cashier-1';
              },
              getGateId: () => currentGateId,
              isSupervisor: false,
              getGateData: () => ({ gateNumber: 1, gateType: 1 }),
              clearUserData: jasmine.createSpy('clearUserData'),
            },
          },
          {
            provide: GateServices,
            useValue: {
              getAll: () => of([]),
              getGateConnectionInfo: () =>
                of({
                  gateId: currentGateId,
                  controlIp: '1',
                  hasQrPrinterName: true,
                  qrPrinterName: 'QR',
                  hasReceiptPrinterName: true,
                  receiptPrinterName: 'REC',
                }),
              getSnapshot: () => of(new Blob()),
            },
          },
          { provide: LocalHealthService, useValue: { checkPcHealth: () => of(true) } },
          { provide: NfcReaderService, useValue: { readUID: () => Promise.resolve('') } },
          {
            provide: ToastServices,
            useValue: jasmine.createSpyObj('ToastServices', [
              'success',
              'warn',
              'error',
              'info',
              'fromProblem',
              'getReasonMessage',
            ]),
          },
          {
            provide: ScanHubService,
            useValue: {
              start: () => Promise.resolve(),
              stop: () => Promise.resolve(),
              joinStation: () => {},
              scan$: new Subject(),
            },
          },
          { provide: ScannerAttachmentService, useValue: { fromScanMessage: () => ({}) } },
          {
            provide: TicketPrintService,
            useValue: {
              normalizeQrImage: () => null,
              getCachedTicketQr: () => null,
              buildEntryIssuedTicketJobs: () => [],
              printHtmlJobsDetailed: () => of([]),
            },
          },
          {
            provide: LprSignalRService,
            useValue: {
              start: () => Promise.resolve(),
              stop: () => Promise.resolve(),
              vehicleDetected$: new Subject(),
              mqttCaptureDetected$: new Subject(),
            },
          },
          { provide: GateOperationService, useValue: { openGate: () => of({}) } },
          {
            provide: GateOperationStoreService,
            useValue: {
              operationUpdates$: new Subject(),
              recoverForGate: () => of([]),
              getPersistedRefsForGate: () => [],
            },
          },
          {
            provide: DashboardHubService,
            useValue: {
              start: () => Promise.resolve(),
              stop: () => Promise.resolve(),
              ticketAdded$: new Subject(),
              reconnected$: new Subject(),
            },
          },
          { provide: EntryTourService, useValue: { cancelTour: () => {}, startTour: () => {} } },
        ],
      }).compileComponents();

      const fixture = TestBed.createComponent(TicketComponent);
      component = fixture.componentInstance;
      component.ngOnInit();
    });

    afterEach(() => {
      component.ngOnDestroy();
    });

    it('starts unresolved (Loading, null collectionPriceType) and does NOT fetch tariffs prematurely', () => {
      expect(component.operationalConfigStatus).toBe('Loading');
      expect(component.collectionPriceType).toBeNull();
      expect(component.requiresEntrancePricingSchema).toBeFalse();
      expect(component.isExitCollectionMode).toBeFalse();
      expect(configSpy.getConfiguration).not.toHaveBeenCalled();
      expect(registrationSpy.getEntranceTree).not.toHaveBeenCalled();
    });

    it('resolves Exit Pricing (1) without fetching entrance tariffs and clears obsolete tariff selections', () => {
      component.selectedPricingSchemaId = 'stale-schema';
      opConfig$.next({ gateId: 'gate-1', priceType: PriceType.Exit });

      expect(component.operationalConfigStatus).toBe('Ready');
      expect(component.collectionPriceType).toBe(PriceType.Exit);
      expect(component.isExitCollectionMode).toBeTrue();
      expect(component.requiresEntrancePricingSchema).toBeFalse();
      expect(component.selectedPricingSchemaId).toBe('');
      expect(registrationSpy.getEntranceTree).not.toHaveBeenCalled();
    });

    it('resolves Entrance Pricing (0) and only then loads entrance tariffs', () => {
      opConfig$.next({ gateId: 'gate-1', priceType: PriceType.Entry });

      expect(component.operationalConfigStatus).toBe('Ready');
      expect(component.collectionPriceType).toBe(PriceType.Entry);
      expect(component.requiresEntrancePricingSchema).toBeTrue();
      expect(registrationSpy.getEntranceTree).toHaveBeenCalledTimes(1);
    });

    it('never defaults to Entrance Pricing on 401, 403 GateForbidden, 409 OperationalUnavailable, or timeout', () => {
      const cases = [
        { err: { status: 401 }, expectedKind: 'Unauthorized' },
        {
          err: { status: 403, error: { errors: [{ code: 'Configuration.GateForbidden' }] } },
          expectedKind: 'Forbidden',
        },
        {
          err: {
            status: 409,
            error: { errors: [{ code: 'Configuration.OperationalUnavailable' }] },
          },
          expectedKind: 'Unavailable',
        },
        { err: { status: 0, name: 'TimeoutError' }, expectedKind: 'Network' },
      ];

      for (const tc of cases) {
        configSpy.getOperationalConfiguration.and.returnValue(throwError(() => tc.err));
        component.retryOperationalConfiguration();

        expect(component.operationalConfigStatus).toBe('Error');
        expect(component.collectionPriceType).toBeNull();
        expect(component.requiresEntrancePricingSchema).toBeFalse();
        expect(component.operationalConfigErrorKind).toBe(tc.expectedKind as any);
        expect(registrationSpy.getEntranceTree).not.toHaveBeenCalled();
      }
    });

    it('rejects a response whose gateId mismatches the active gate and ignores stale responses after gate switch', () => {
      const firstReq$ = new Subject<OperationalPricingConfiguration>();
      const secondReq$ = new Subject<OperationalPricingConfiguration>();
      configSpy.getOperationalConfiguration.and.returnValues(
        firstReq$.asObservable(),
        secondReq$.asObservable(),
      );

      // Start request for gate-1
      currentGateId = 'gate-1';
      component.loadParkingCollectionMode();

      // Switch to gate-2 before gate-1 finishes
      currentGateId = 'gate-2';
      component.loadParkingCollectionMode();

      // Delayed response from gate-1 arrives -> MUST be ignored!
      firstReq$.next({ gateId: 'gate-1', priceType: PriceType.Entry });
      expect(component.operationalConfigStatus).toBe('Loading');
      expect(component.collectionPriceType).toBeNull();

      // Wrong gateId returned for gate-2 -> GateMismatch error!
      secondReq$.next({ gateId: 'gate-999', priceType: PriceType.Exit });
      expect(component.operationalConfigStatus).toBe('Error');
      expect(component.operationalConfigErrorKind).toBe('GateMismatch');
      expect(component.collectionPriceType).toBeNull();
    });
  });
});
