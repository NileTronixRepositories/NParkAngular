import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HubConnectionState } from '@microsoft/signalr';
import { Subject } from 'rxjs';

import { AuthService } from '../../Services/Auth/auth-service';
import { LprSignalRService, LprVehicleDetectedEvent } from '../../Services/Gate/lpr-signalr.service';
import { ScanHubService } from '../../Services/Gate/scan-hub.service';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { environment } from '../../Shared/environment/environment';
import { TicketComponent } from './ticket-component';

describe('TicketComponent camera entry', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('checks the raw camera plate once and waits for confirmed issuance after ACK', async () => {
    const events = new Subject<LprVehicleDetectedEvent>();
    const plate = 'أ  ب ج 123';
    const detect = () => events.next({ gateId: ' GATE-1 ', vehicleNumber: plate });
    await TestBed.configureTestingModule({
      imports: [TicketComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            role: 'EntranceCashier',
            userId: 'cashier-id', userName: 'cashier-1',
            isLoggedIn: () => true,
            getGateId: () => 'gate-1',
            getGateData: () => ({ gateNumber: 1, gateType: 1 }),
          },
        },
        {
          provide: LprSignalRService,
          useValue: {
            vehicleDetected$: events,
            mqttCaptureDetected$: new Subject(),
            start: async () => {},
            stop: async () => {},
          },
        },
      ],
    }).compileComponents();

    spyOn(TestBed.inject(DashboardHubService), 'start').and.resolveTo();
    const scanner = TestBed.inject(ScanHubService);
    spyOn(scanner, 'start').and.resolveTo();
    spyOn(scanner, 'joinStation').and.resolveTo();
    const success = spyOn(TestBed.inject(ToastServices), 'success');
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(TicketComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    http.expectOne((r) => r.url.endsWith('/Gate/operations')).flush([]);
    http.expectNone(r => r.url.endsWith('/Gate/GetAll'));
    http.expectOne(r => r.url.endsWith('/Finance/gate-outstanding-balance')).flush(null,
      { status: 503, statusText: 'Unavailable' });
    const flushTickets = () =>
      http.expectOne((r) => r.url.endsWith('/Ticket/GetTicketForEntry')).flush({ ticketInfo: [] });
    flushTickets();
    http.expectOne((r) => r.url.endsWith('/Operational')).flush({ gateId: 'gate-1', priceType: 1 });

    // SignalR can connect before gate configuration is available.
    events.next({ gateId: 'gate-1', vehicleNumber: 'OLD' });
    detect();
    http.expectNone((r) => r.url.endsWith('/ParkingMemberships/IsMemberShip'));
    http.expectOne((r) => r.url.endsWith('/Gate/gate-1/connection-info')).flush({
      gateId: 'gate-1', gateType: 1,
      lprIp: '127.0.0.1',
      hasScanner: false,
    });
    detect();
    component.onManualLprPlateBlur();
    fixture.detectChanges();
    await Promise.resolve();
    const field: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea');
    expect(field.value).toBe('أ ب ج 123');
    expect(component.manualLprPlate).toBe(plate);
    const lookup = http.expectOne((r) => r.url.endsWith('/ParkingMemberships/IsMemberShip'));
    expect(lookup.request.method).toBe('GET');
    expect(lookup.request.params.get('VehicleNumber')).toBe(plate);
    lookup.flush({ IsExist: true, Summary: { CardNumber: 'C1', VehicleNumber: 'أبج123' } });

    const add = http.expectOne((r) => r.url.endsWith('/Ticket/AddTicketV2'));
    const body: FormData = add.request.body;
    expect(add.request.method).toBe('POST');
    expect(body.get('IsSubscriber')).toBe('true');
    expect(body.get('VehicleNumber')).toBe(plate);
    expect(body.get('CardNumber')).toBe('C1');
    expect(body.get('ClientRequestId')).toBeTruthy();
    expect(body.has('ExpectedBasePrice')).toBeFalse();
    expect(body.has('PricingSchemaId')).toBeFalse();
    const pending = {
      entryRequestId: 'req-100',
      status: 'Pending',
      entryStatus: 'InProgress',
      isSubscriber: true,
      vehicleNumber: plate,
      paymentConfirmed: false,
      price: 0,
      paidAmount: 0,
    };
    add.flush(pending, { status: 202, statusText: 'Accepted' });
    detect();
    component.refreshActiveEntryRequest();
    http.expectOne((r) => r.url.endsWith('/EntryRequests/req-100')).flush({
      ...pending,
      status: 'Acknowledged',
      entryStatus: 'Acknowledged',
    });
    expect(component.lastIssuedTicketId).toBeFalsy();
    expect(success).not.toHaveBeenCalled();
    component.refreshActiveEntryRequest();
    http.expectOne((r) => r.url.endsWith('/EntryRequests/req-100')).flush({
      ...pending,
      status: 'Completed',
      entryStatus: 'Issued',
      entryConfirmationStatus: 'Confirmed',
      ticketIssued: true,
      ticketId: 'sub-1',
    });
    flushTickets();
    expect(component.lastIssuedTicketId).toBe('sub-1');
    expect(component.lastIssuedPrice).toBe(0);
    expect(success).toHaveBeenCalledTimes(1);
    detect();
    // Any duplicate POST, manual gate command or extra membership lookup fails verification.
    http.match(r => r.url.endsWith('/Finance/gate-outstanding-balance')).forEach(req =>
      req.flush(null, { status: 503, statusText: 'Unavailable' }));
    http.verify();
  });

  it('loads entrance pricing tree once, expands locally with zero HTTP calls, resets on price change/removal, and submits leaf ID only (HPR-FE-T22..T36)', async () => {
    let activeGate = 'gate-1';
    const events = new Subject<LprVehicleDetectedEvent>();

    await TestBed.configureTestingModule({
      imports: [TicketComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            role: 'EntranceCashier',
            userId: 'cashier-id', userName: 'cashier-1',
            isLoggedIn: () => true,
            getGateId: () => activeGate,
            getGateData: () => ({ gateNumber: 1, gateType: 1 }),
          },
        },
        {
          provide: LprSignalRService,
          useValue: {
            vehicleDetected$: events,
            mqttCaptureDetected$: new Subject(),
            start: async () => {},
            stop: async () => {},
          },
        },
      ],
    }).compileComponents();

    spyOn(TestBed.inject(DashboardHubService), 'start').and.resolveTo();
    const scanner = TestBed.inject(ScanHubService);
    spyOn(scanner, 'start').and.resolveTo();
    spyOn(scanner, 'joinStation').and.resolveTo();

    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(TicketComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    http.expectOne((r) => r.url.endsWith('/Gate/operations')).flush([]);
    http.expectNone(r => r.url.endsWith('/Gate/GetAll'));
    http.expectOne(r => r.url.endsWith('/Finance/gate-outstanding-balance')).flush(null,
      { status: 503, statusText: 'Unavailable' });
    http.expectOne((r) => r.url.endsWith('/Ticket/GetTicketForEntry')).flush({ ticketInfo: [] });
    http.expectOne((r) => r.url.endsWith('/Gate/gate-1/connection-info')).flush({
      gateId: 'gate-1', gateType: 1,
      lprIp: null,
      hasScanner: false,
    });
    http.expectOne((r) => r.url.endsWith('/Operational')).flush({ gateId: 'gate-1', priceType: 0 });

    // Single tree request, never calls administrative PricingSchemeCategory/GetAll
    http.expectNone((r) => r.url.includes('/PricingSchemeCategory'));
    const treeReq = http.expectOne((r) =>
      r.urlWithParams.endsWith('/PricingSchema/enter-price-schema-for-selection?view=tree'),
    );
    treeReq.flush({
      pricingSchemeType: 1,
      categories: [
        {
          id: 'cat-civ',
          name: 'Civilian',
          children: [{ id: 'leaf-civ-car', name: 'Passenger Car', salary: 20, pricingSchemeType: 1 }],
        },
        {
          id: 'cat-mil',
          name: 'Military',
          children: [{ id: 'leaf-mil-car', name: 'Passenger Car', salary: 10, pricingSchemeType: 1 }],
        },
      ],
      standaloneSchemes: [{ id: 'leaf-vip', name: 'VIP', salary: 100, pricingSchemeType: 1 }],
    });
    fixture.detectChanges();

    // Expand parent categories locally -> ZERO HTTP requests and NO payment confirmation mutation (T23/T35)
    component.onPricingSchemaSelected('leaf-civ-car');
    fixture.detectChanges();
    const headers = Array.from(
      fixture.nativeElement.querySelectorAll('app-pricing-tree button[aria-expanded]'),
    ) as HTMLButtonElement[];
    expect(headers.length).toBe(2);
    headers[1].click();
    fixture.detectChanges();
    expect(component.selectedPricingSchemaId).toBe('leaf-civ-car');
    http.expectNone(() => true);

    // Selecting another leaf resets confirmation (T28)
    await component.onPricingSchemaSelected('leaf-mil-car');
    expect(component.selectedPricingSchemaId).toBe('leaf-mil-car');
    http.expectNone(r => r.url.endsWith('/AddTicketV2'));

    // Refresh with changed price resets confirmation (T29)
    component.retryPricingSchemasLoad();
    http
      .expectOne((r) => r.urlWithParams.endsWith('/enter-price-schema-for-selection?view=tree'))
      .flush({
        pricingSchemeType: 1,
        categories: [
          {
            id: 'cat-mil',
            name: 'Military',
            children: [{ id: 'leaf-mil-car', name: 'Passenger Car', salary: 15, pricingSchemeType: 1 }],
          },
        ],
        standaloneSchemes: [],
      });
    http.expectNone(r => r.url.endsWith('/AddTicketV2'));
    expect(component.selectedPricingSchemaId).toBe('leaf-mil-car');

    // Refresh where selected leaf disappeared clears selection (T30) & empty tree does not loop (T31)
    component.retryPricingSchemasLoad();
    http
      .expectOne((r) => r.urlWithParams.endsWith('/enter-price-schema-for-selection?view=tree'))
      .flush({ pricingSchemeType: 1, categories: [], standaloneSchemes: [] });
    expect(component.selectedPricingSchemaId).toBe('');
    expect(component.pricingCatalog?.leaves.length).toBe(0);
    // Calling createTicket without selection must NOT loop-fetch the already loaded empty tree
    await component.createTicket();
    http.expectNone((r) => r.urlWithParams.includes('enter-price-schema-for-selection'));

    // Malformed flat response produces localized compatibility error (T32/T68)
    component.retryPricingSchemasLoad();
    http
      .expectOne((r) => r.urlWithParams.endsWith('/enter-price-schema-for-selection?view=tree'))
      .flush([]);
    expect(component.pricingCatalog).toBeNull();
    expect(component.pricingSchemasError).toBeTruthy();

    // Stale tree response after gate context change is ignored (T34)
    component.retryPricingSchemasLoad();
    const staleReq = http.expectOne((r) =>
      r.urlWithParams.endsWith('/enter-price-schema-for-selection?view=tree'),
    );
    activeGate = 'gate-2';
    staleReq.flush({
      pricingSchemeType: 1,
      categories: [],
      standaloneSchemes: [{ id: 'leaf-stale', name: 'Stale', salary: 5, pricingSchemeType: 1 }],
    });
    expect(component.pricingCatalog).toBeNull();

    // Restore gate and verify visitor AddTicketV2 sends leaf PricingSchemaId & ExpectedBasePrice, never CategoryId (T36)
    activeGate = 'gate-1';
    component.retryPricingSchemasLoad();
    http
      .expectOne((r) => r.urlWithParams.endsWith('/enter-price-schema-for-selection?view=tree'))
      .flush({
        pricingSchemeType: 1,
        categories: [
          {
            id: 'cat-civ',
            name: 'Civilian',
            children: [{ id: 'leaf-civ-car', name: 'Passenger Car', salary: 20, pricingSchemeType: 1 }],
          },
        ],
        standaloneSchemes: [],
      });
    await component.onPricingSchemaSelected('leaf-civ-car');
    component.manualLprPlate = 'ABC 123';
    await component.createTicket();
    const lookupReq = http.expectOne((r) => r.url.endsWith('/ParkingMemberships/IsMemberShip'));
    lookupReq.flush({ IsExist: false });
    const addReq = http.expectOne((r) => r.url.endsWith('/Ticket/AddTicketV2'));
    const body: FormData = addReq.request.body;
    expect(body.get('PricingSchemaId')).toBe('leaf-civ-car');
    expect(body.get('ExpectedBasePrice')).toBe('20');
    expect(body.has('CategoryId')).toBeFalse();
    expect(body.has('categoryId')).toBeFalse();
    addReq.flush(
      {
        entryRequestId: 'req-vis-1',
        status: 'Completed',
        entryStatus: 'Issued',
        entryConfirmationStatus: 'Confirmed',
        ticketIssued: true,
        ticketId: 'vis-ticket-1',
        isSubscriber: false,
        paymentConfirmed: true,
        paidAmount: 20,
        price: 20,
      },
      { status: 200, statusText: 'OK' },
    );
    http.expectOne((r) => r.url.endsWith('/Ticket/GetTicketForEntry')).flush({ ticketInfo: [] });

    http.match(r => r.url.endsWith('/Finance/gate-outstanding-balance')).forEach(req =>
      req.flush(null, { status: 503, statusText: 'Unavailable' }));
    http.verify();
  });
});

describe('TicketComponent direct scanner attachment', () => {
  const validJpegBase64 = btoa('fake-jpeg-bytes');
  const validPngBase64 = btoa('fake-png-bytes');

  function makeFakeHubConnection(state: HubConnectionState = HubConnectionState.Connected) {
    return {
      state,
      start: jasmine.createSpy('start').and.resolveTo(),
      stop: jasmine.createSpy('stop').and.resolveTo(),
      on: jasmine.createSpy('on'),
      off: jasmine.createSpy('off'),
      onreconnecting: jasmine.createSpy('onreconnecting'),
      onreconnected: jasmine.createSpy('onreconnected'),
      onclose: jasmine.createSpy('onclose'),
      invoke: jasmine.createSpy('invoke').and.resolveTo(),
    };
  }

  async function setupEntry(options: {
    hasScanner?: boolean;
    isSupervisor?: boolean;
    gateId?: string;
    connections?: ReturnType<typeof makeFakeHubConnection>[];
  } = {}) {
    localStorage.clear();
    sessionStorage.clear();
    let activeGate = options.gateId ?? 'gate-1';
    let loggedIn = true;
    const sessionChanged$ = new Subject<void>();
    const isSupervisor = options.isSupervisor ?? false;
    const hubs = options.connections ?? [makeFakeHubConnection()];

    await TestBed.configureTestingModule({
      imports: [TicketComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            role: isSupervisor ? 'Supervisor' : 'EntranceCashier',
            isSupervisor,
            userId: 'cashier-id',
            userName: 'cashier-1',
            sessionChanged$,
            hasPermission: () => true,
            isLoggedIn: () => loggedIn,
            getGateId: () => activeGate,
            getGateData: () => ({ gateNumber: 1, gateType: 1, hasScanner: options.hasScanner ?? true }),
          },
        },
        {
          provide: LprSignalRService,
          useValue: {
            vehicleDetected$: new Subject<LprVehicleDetectedEvent>(),
            mqttCaptureDetected$: new Subject(),
            start: async () => {},
            stop: async () => {},
          },
        },
      ],
    }).compileComponents();

    spyOn(TestBed.inject(DashboardHubService), 'start').and.resolveTo();
    const scanHub = TestBed.inject(ScanHubService);
    const buildSpy = spyOn<any>(scanHub, 'buildConnection').and.returnValues(...hubs);
    const joinSpy = spyOn(scanHub, 'joinStation').and.callThrough();
    const toast = TestBed.inject(ToastServices);
    const warnSpy = spyOn(toast, 'warn');
    const errorSpy = spyOn(toast, 'error');
    const http = TestBed.inject(HttpTestingController);

    const flushInit = (hasScanner = options.hasScanner ?? true) => {
      http.match((r) => r.url.endsWith('/Gate/operations')).forEach((r) => r.flush([]));
      http.match((r) => r.url.endsWith('/Finance/gate-outstanding-balance')).forEach((r) =>
        r.flush(null, { status: 503, statusText: 'Unavailable' }),
      );
      http.expectOne((r) => r.url.endsWith('/Ticket/GetTicketForEntry')).flush({ ticketInfo: [] });
      http.expectOne((r) => r.url.endsWith(`/Gate/${activeGate}/connection-info`)).flush({
        gateId: activeGate,
        gateType: 1,
        lprIp: null,
        hasScanner,
      });
      http.expectOne((r) => r.url.endsWith('/Operational')).flush({
        gateId: activeGate,
        priceType: 1,
      });
    };

    const fixture = TestBed.createComponent(TicketComponent);
    fixture.detectChanges();
    flushInit();

    return {
      fixture,
      component: fixture.componentInstance,
      http,
      scanHub,
      buildSpy,
      joinSpy,
      warnSpy,
      errorSpy,
      hubs,
      sessionChanged$,
      flushInit,
      setActiveGate: (nextGate: string) => {
        activeGate = nextGate;
      },
      setLoggedIn: (value: boolean) => {
        loggedIn = value;
      },
    };
  }

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('connects directly without JoinStation, attaches valid scans regardless of StationId, and submits ScannerPhoto (SC-01..SC-08, SC-12, SC-15)', async () => {
    const hub = makeFakeHubConnection();
    const { fixture, component, http, joinSpy } = await setupEntry({
      hasScanner: true,
      connections: [hub],
    });

    expect(hub.start).toHaveBeenCalledTimes(1);
    expect(hub.invoke).not.toHaveBeenCalled();
    expect(joinSpy).not.toHaveBeenCalled();

    const deliver = hub.on.calls.first().args[1] as (msg: unknown) => void;
    deliver({ stationId: 'gate-1', fileName: 'match.jpg', contentType: 'image/jpeg', bytes: validJpegBase64 });
    deliver({ stationId: 'gate-99', fileName: 'different.png', contentType: 'image/png', bytes: validPngBase64 });
    deliver({ stationId: 'KIOSK-01', fileName: 'kiosk.jpg', contentType: 'image/jpeg', bytes: validJpegBase64 });
    deliver({ stationId: '', fileName: 'empty.png', contentType: 'image/png', bytes: [1, 2, 3] });
    deliver({ fileName: 'missing.jpg', contentType: 'image/jpeg', bytes: validJpegBase64 });

    expect(component.uploadedVehicleImages.length).toBe(5);
    expect(component.uploadedVehicleImages.every((img) => img.source === 'scanner')).toBeTrue();
    expect(component.uploadedVehicleImages.every((img) => img.url.startsWith('blob:'))).toBeTrue();
    expect(component.uploadedVehicleImages.map((img) => img.name)).toEqual([
      'match.jpg',
      'different.png',
      'kiosk.jpg',
      'empty.png',
      'missing.jpg',
    ]);

    component.manualLprPlate = 'ABC 123';
    await component.createTicket();
    http.expectOne((r) => r.url.endsWith('/ParkingMemberships/IsMemberShip')).flush({ IsExist: false });
    const addReq = http.expectOne((r) => r.url.endsWith('/Ticket/AddTicketV2'));
    const body: FormData = addReq.request.body;
    const scannerPhoto = body.get('ScannerPhoto') as File | null;
    const otherImages = body.getAll('TicketsImages') as File[];
    expect(scannerPhoto).toBeInstanceOf(File);
    expect(scannerPhoto?.name).toBe('missing.jpg');
    expect(otherImages.length).toBe(4);

    addReq.flush({
      entryRequestId: 'req-scan-1',
      status: 'Completed',
      entryStatus: 'Issued',
      entryConfirmationStatus: 'Confirmed',
      ticketIssued: true,
      ticketId: 'ticket-scan-1',
      isSubscriber: false,
      paymentConfirmed: false,
      paidAmount: 0,
      price: 0,
    });
    http.expectOne((r) => r.url.endsWith('/Ticket/GetTicketForEntry')).flush({ ticketInfo: [] });
    http.match((r) => r.url.endsWith('/Finance/gate-outstanding-balance')).forEach((req) =>
      req.flush(null, { status: 503, statusText: 'Unavailable' }),
    );
    fixture.destroy();
    http.verify();
  });

  it('safely rejects unsupported PDF and invalid Base64 payloads without attaching (SC-09, SC-10)', async () => {
    const hub = makeFakeHubConnection();
    const { fixture, component, warnSpy, errorSpy } = await setupEntry({
      hasScanner: true,
      connections: [hub],
    });

    const deliver = hub.on.calls.first().args[1] as (msg: unknown) => void;
    deliver({ stationId: 'KIOSK-01', fileName: 'document.pdf', contentType: 'application/pdf', bytes: validJpegBase64 });
    deliver({ stationId: 'KIOSK-01', fileName: 'corrupt.jpg', contentType: 'image/jpeg', bytes: '%%%not-valid-base64%%%' });

    expect(component.uploadedVehicleImages.length).toBe(0);
    expect(warnSpy).toHaveBeenCalledWith(component.t('invalid_vehicle_image'));
    expect(errorSpy).toHaveBeenCalledWith(component.t('invalid_vehicle_image'));
    fixture.destroy();
  });

  it('restores reception after SignalR reconnect and ignores obsolete connection events (SC-11, SC-13, SC-17)', async () => {
    const firstHub = makeFakeHubConnection();
    const secondHub = makeFakeHubConnection();
    const { fixture, component, flushInit } = await setupEntry({
      hasScanner: true,
      connections: [firstHub, secondHub],
    });

    const deliverFirst = firstHub.on.calls.first().args[1] as (msg: unknown) => void;
    firstHub.state = HubConnectionState.Reconnecting;
    firstHub.onreconnecting.calls.first().args[0]();
    firstHub.state = HubConnectionState.Connected;
    firstHub.onreconnected.calls.first().args[0]();

    deliverFirst({ stationId: 'OTHER', fileName: 'reconnected.jpg', contentType: 'image/jpeg', bytes: validJpegBase64 });
    expect(component.uploadedVehicleImages.length).toBe(1);
    expect(firstHub.invoke).not.toHaveBeenCalled();

    // Navigate away and return to Entry page: no duplicate subscriptions and obsolete connection ignored.
    fixture.destroy();
    expect(firstHub.stop).toHaveBeenCalledTimes(1);

    const nextFixture = TestBed.createComponent(TicketComponent);
    nextFixture.detectChanges();
    flushInit(true);
    const nextComponent = nextFixture.componentInstance;

    const deliverSecond = secondHub.on.calls.first().args[1] as (msg: unknown) => void;
    deliverFirst({ stationId: 'OTHER', fileName: 'obsolete.jpg', contentType: 'image/jpeg', bytes: validJpegBase64 });
    deliverSecond({ stationId: 'KIOSK-01', fileName: 'fresh.png', contentType: 'image/png', bytes: validPngBase64 });

    expect(nextComponent.uploadedVehicleImages.length).toBe(1);
    expect(nextComponent.uploadedVehicleImages[0].name).toBe('fresh.png');
    nextFixture.destroy();
  });

  it('preserves scanner-disabled gate behavior and supervisor / auth context restrictions (SC-14, SC-16)', async () => {
    const disabledHub = makeFakeHubConnection();
    const disabledSetup = await setupEntry({
      hasScanner: false,
      connections: [disabledHub],
    });
    expect(disabledSetup.buildSpy).not.toHaveBeenCalled();
    expect(disabledHub.start).not.toHaveBeenCalled();
    disabledSetup.fixture.destroy();

    TestBed.resetTestingModule();
    const supervisorHub = makeFakeHubConnection();
    const supervisorSetup = await setupEntry({
      hasScanner: true,
      isSupervisor: true,
      connections: [supervisorHub],
    });
    expect(supervisorSetup.buildSpy).not.toHaveBeenCalled();
    expect(supervisorHub.start).not.toHaveBeenCalled();
    (supervisorSetup.scanHub as any).scanSubject.next({
      stationId: 'KIOSK-01',
      fileName: 'supervisor-ignored.jpg',
      contentType: 'image/jpeg',
      bytes: validJpegBase64,
    });
    expect(supervisorSetup.component.uploadedVehicleImages.length).toBe(0);
    supervisorSetup.fixture.destroy();

    TestBed.resetTestingModule();
    const contextHub = makeFakeHubConnection();
    const contextSetup = await setupEntry({
      hasScanner: true,
      connections: [contextHub],
    });
    const deliver = contextHub.on.calls.first().args[1] as (msg: unknown) => void;
    contextSetup.setActiveGate('gate-2');
    deliver({ stationId: 'KIOSK-01', fileName: 'wrong-context.jpg', contentType: 'image/jpeg', bytes: validJpegBase64 });
    expect(contextSetup.component.uploadedVehicleImages.length).toBe(0);

    contextSetup.setActiveGate('gate-1');
    contextSetup.sessionChanged$.next();
    deliver({ stationId: 'KIOSK-01', fileName: 'after-logout.jpg', contentType: 'image/jpeg', bytes: validJpegBase64 });
    expect(contextSetup.component.uploadedVehicleImages.length).toBe(0);
    expect(contextHub.stop).toHaveBeenCalledTimes(1);
    contextSetup.fixture.destroy();
  });
});

describe('TicketComponent direct Ambir scanner integration', () => {
  const validPngBase64 = btoa('fake-ambir-png-bytes');
  const validJpegBase64 = btoa('fake-signalr-jpeg-bytes');
  let envSnapshot: typeof environment;

  function makeFakeHubConnection(options: { rejectStart?: boolean } = {}) {
    const startSpy = options.rejectStart
      ? jasmine.createSpy('start').and.rejectWith(new Error('ReadNfc offline'))
      : jasmine.createSpy('start').and.resolveTo();
    return {
      state: HubConnectionState.Connected,
      start: startSpy,
      stop: jasmine.createSpy('stop').and.resolveTo(),
      on: jasmine.createSpy('on'),
      off: jasmine.createSpy('off'),
      onreconnecting: jasmine.createSpy('onreconnecting'),
      onreconnected: jasmine.createSpy('onreconnected'),
      onclose: jasmine.createSpy('onclose'),
      invoke: jasmine.createSpy('invoke').and.resolveTo(),
    };
  }

  async function setupAmbirEntry(options: {
    ambirEnabled?: boolean;
    ambirBaseUrl?: string;
    hasScanner?: boolean;
    isSupervisor?: boolean;
    rejectSignalR?: boolean;
    cameraUrl?: string | null;
  } = {}) {
    localStorage.clear();
    sessionStorage.clear();
    environment.ambirScannerEnabled = options.ambirEnabled ?? true;
    environment.ambirScannerBaseUrl = options.ambirBaseUrl ?? 'https://localhost:53052';

    let activeGate = 'gate-1';
    let loggedIn = true;
    const sessionChanged$ = new Subject<void>();
    const isSupervisor = options.isSupervisor ?? false;
    const hub = makeFakeHubConnection({ rejectStart: options.rejectSignalR });

    await TestBed.configureTestingModule({
      imports: [TicketComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            role: isSupervisor ? 'Supervisor' : 'EntranceCashier',
            isSupervisor,
            userId: 'cashier-id',
            userName: 'cashier-1',
            sessionChanged$,
            hasPermission: () => true,
            isLoggedIn: () => loggedIn,
            getGateId: () => activeGate,
            getGateData: () => ({
              gateNumber: 1,
              gateType: 1,
              hasScanner: options.hasScanner ?? true,
            }),
          },
        },
        {
          provide: LprSignalRService,
          useValue: {
            vehicleDetected$: new Subject<LprVehicleDetectedEvent>(),
            mqttCaptureDetected$: new Subject(),
            start: async () => {},
            stop: async () => {},
          },
        },
      ],
    }).compileComponents();

    spyOn(TestBed.inject(DashboardHubService), 'start').and.resolveTo();
    const scanHub = TestBed.inject(ScanHubService);
    spyOn<any>(scanHub, 'buildConnection').and.returnValue(hub);
    const toast = TestBed.inject(ToastServices);
    const warnSpy = spyOn(toast, 'warn');
    const errorSpy = spyOn(toast, 'error');
    const http = TestBed.inject(HttpTestingController);

    const fixture = TestBed.createComponent(TicketComponent);
    fixture.detectChanges();

    http.match((r) => r.url.endsWith('/Gate/operations')).forEach((r) => r.flush([]));
    http
      .match((r) => r.url.endsWith('/Finance/gate-outstanding-balance'))
      .forEach((r) => r.flush(null, { status: 503, statusText: 'Unavailable' }));
    http.expectOne((r) => r.url.endsWith('/Ticket/GetTicketForEntry')).flush({ ticketInfo: [] });
    http.expectOne((r) => r.url.endsWith('/Gate/gate-1/connection-info')).flush({
      gateId: 'gate-1',
      gateType: 1,
      lprIp: '127.0.0.1',
      hasScanner: options.hasScanner ?? true,
      onvifCameraSetting: options.cameraUrl ? { id: 'cam-1', url: options.cameraUrl } : null,
    });
    http.expectOne((r) => r.url.endsWith('/Operational')).flush({
      gateId: 'gate-1',
      priceType: 1,
    });
    fixture.detectChanges();

    return {
      fixture,
      component: fixture.componentInstance,
      http,
      hub,
      warnSpy,
      errorSpy,
      sessionChanged$,
      setActiveGate: (nextGate: string) => {
        activeGate = nextGate;
      },
      setLoggedIn: (value: boolean) => {
        loggedIn = value;
      },
    };
  }

  beforeEach(() => {
    envSnapshot = { ...environment };
  });

  afterEach(() => {
    Object.assign(environment, envSnapshot);
    localStorage.clear();
    sessionStorage.clear();
  });

  it('hides Start Scan under legacy configuration, for supervisors, and for scanner-disabled gates (TC-13)', async () => {
    const legacy = await setupAmbirEntry({ ambirEnabled: false, hasScanner: true });
    expect(legacy.fixture.nativeElement.querySelector('.ambir-scan-btn')).toBeNull();
    expect(legacy.fixture.nativeElement.querySelector('.camera-snapshot-btn')).not.toBeNull();
    legacy.fixture.destroy();

    TestBed.resetTestingModule();
    const disabledGate = await setupAmbirEntry({ ambirEnabled: true, hasScanner: false });
    expect(disabledGate.fixture.nativeElement.querySelector('.ambir-scan-btn')).toBeNull();
    disabledGate.fixture.destroy();

    TestBed.resetTestingModule();
    const supervisor = await setupAmbirEntry({
      ambirEnabled: true,
      hasScanner: true,
      isSupervisor: true,
    });
    expect(supervisor.component.canUseAmbirScanner).toBeFalse();
    expect(supervisor.fixture.nativeElement.querySelector('.ambir-scan-btn')).toBeNull();
    supervisor.fixture.destroy();
  });

  it('scans duplex/multi-page documents directly, prevents double-click duplicates, satisfies scanner-required validation, submits all pages without duplicates, and revokes removed blob URLs (TC-02..TC-04, TC-08, TC-10, TC-11, TC-14)', async () => {
    const { fixture, component, http } = await setupAmbirEntry({
      ambirEnabled: true,
      hasScanner: true,
    });

    const scanBtn = fixture.nativeElement.querySelector('.ambir-scan-btn') as HTMLButtonElement;
    expect(scanBtn).not.toBeNull();

    // TC-08: Rapid double click triggers only one POST /api/twain request.
    scanBtn.click();
    fixture.detectChanges();
    expect(scanBtn.disabled).toBeTrue();
    scanBtn.click();
    component.startAmbirScan();

    const scanReq = http.expectOne('https://localhost:53052/api/twain');
    expect(scanReq.request.method).toBe('POST');
    scanReq.flush({
      commandId: 'cmd-duplex',
      method: 'scan',
      results: {},
      data: {
        images: [
          {
            imageId: 'img-front',
            pageNumber: 1,
            sheetNumber: 1,
            side: 0,
            base64Data: validPngBase64,
            format: 'png',
            mimeType: 'image/png',
          },
          {
            imageId: 'img-back',
            pageNumber: 2,
            sheetNumber: 1,
            side: 1,
            base64Data: validPngBase64,
            format: 'png',
            mimeType: 'image/png',
          },
          {
            imageId: 'img-p3',
            pageNumber: 3,
            sheetNumber: 2,
            side: 0,
            base64Data: validPngBase64,
            format: 'png',
            mimeType: 'image/png',
          },
        ],
      },
    });
    fixture.detectChanges();

    expect(component.ambirScanLoading).toBeFalse();
    expect(component.uploadedVehicleImages.length).toBe(3);
    expect(component.uploadedVehicleImages.every((img) => img.source === 'scanner')).toBeTrue();
    expect(component.uploadedVehicleImages.every((img) => img.file instanceof File)).toBeTrue();
    expect(component.uploadedVehicleImages.every((img) => img.url.startsWith('blob:'))).toBeTrue();
    // Does not automatically issue a ticket or open a gate when scanning completes.
    http.expectNone((r) => r.url.endsWith('/Ticket/AddTicketV2'));
    http.expectNone((r) => r.url.endsWith('/Gate/open'));

    // TC-11: Removing one scanned page removes preview and revokes blob URL.
    const revokeSpy = spyOn(URL, 'revokeObjectURL').and.callThrough();
    const removedUrl = component.uploadedVehicleImages[2].url;
    component.removeVehicleImage(2);
    expect(component.uploadedVehicleImages.length).toBe(2);
    expect(revokeSpy).toHaveBeenCalledWith(removedUrl);

    // Preserve manual upload alongside Ambir duplex images.
    const manualFile = new File(['manual'], 'manual.jpg', { type: 'image/jpeg' });
    const dt = new DataTransfer();
    dt.items.add(manualFile);
    await component.onVehicleImagesSelected(dt.files);
    expect(component.uploadedVehicleImages.length).toBe(3);

    // TC-10 & TC-14: Scanner-required gate passes using Ambir images; latest scanner side is ScannerPhoto,
    // remaining duplex side + manual image go in TicketsImages without duplication.
    component.manualLprPlate = 'ABC 789';
    await component.createTicket();
    http
      .expectOne((r) => r.url.endsWith('/ParkingMemberships/IsMemberShip'))
      .flush({ IsExist: false });

    const addReq = http.expectOne((r) => r.url.endsWith('/Ticket/AddTicketV2'));
    const body: FormData = addReq.request.body;
    const scannerPhoto = body.get('ScannerPhoto') as File | null;
    const ticketsImages = body.getAll('TicketsImages') as File[];

    expect(scannerPhoto).toBeInstanceOf(File);
    expect(scannerPhoto?.name).toContain('p2-back');
    expect(ticketsImages.length).toBe(2);
    expect(ticketsImages.some((f) => f.name.includes('p1-front'))).toBeTrue();
    expect(ticketsImages.some((f) => f.name === 'manual.jpg')).toBeTrue();
    expect(ticketsImages.some((f) => f === scannerPhoto)).toBeFalse();

    addReq.flush({
      entryRequestId: 'req-ambir-1',
      status: 'Completed',
      entryStatus: 'Issued',
      entryConfirmationStatus: 'Confirmed',
      ticketIssued: true,
      ticketId: 'ticket-ambir-1',
      isSubscriber: false,
      paymentConfirmed: false,
      paidAmount: 0,
      price: 0,
    });
    http.expectOne((r) => r.url.endsWith('/Ticket/GetTicketForEntry')).flush({ ticketInfo: [] });
    http
      .match((r) => r.url.endsWith('/Finance/gate-outstanding-balance'))
      .forEach((req) => req.flush(null, { status: 503, statusText: 'Unavailable' }));
    fixture.destroy();
    http.verify();
  });

  it('keeps both integrations independent and coexisting when either Ambir or ReadNfc fails (TC-01, TC-05, TC-06, TC-07)', async () => {
    // TC-05 & TC-06: Ambir failure does not disrupt SignalR; both can attach in the same session.
    const both = await setupAmbirEntry({ ambirEnabled: true, hasScanner: true });
    both.component.startAmbirScan();
    both.http
      .expectOne('https://localhost:53052/api/twain')
      .error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });

    expect(both.errorSpy).toHaveBeenCalledWith(both.component.t('ambir_scan_unavailable'));
    expect(both.component.ambirScanLoading).toBeFalse();

    const deliverSignalR = both.hub.on.calls.first().args[1] as (msg: unknown) => void;
    deliverSignalR({
      stationId: 'KIOSK-01',
      fileName: 'legacy.jpg',
      contentType: 'image/jpeg',
      bytes: validJpegBase64,
    });
    expect(both.component.uploadedVehicleImages.length).toBe(1);
    expect(both.component.uploadedVehicleImages[0].name).toBe('legacy.jpg');

    // Now Ambir recovers and scans in the same session alongside the SignalR image.
    both.component.startAmbirScan();
    both.http.expectOne('https://localhost:53052/api/twain').flush({
      commandId: 'cmd-coexist',
      method: 'scan',
      results: {},
      data: {
        images: [
          {
            imageId: 'ambir-1',
            pageNumber: 1,
            side: 0,
            base64Data: validPngBase64,
            format: 'png',
            mimeType: 'image/png',
          },
        ],
      },
    });
    expect(both.component.uploadedVehicleImages.length).toBe(2);
    expect(both.component.uploadedVehicleImages.every((i) => i.source === 'scanner')).toBeTrue();
    both.fixture.destroy();

    // TC-07: Stopped ReadNfc / failed SignalR start does not prevent direct Ambir scanning.
    TestBed.resetTestingModule();
    const signalRDown = await setupAmbirEntry({
      ambirEnabled: true,
      hasScanner: true,
      rejectSignalR: true,
    });
    await Promise.resolve();
    signalRDown.component.startAmbirScan();
    signalRDown.http.expectOne('https://localhost:53052/api/twain').flush({
      commandId: 'cmd-no-signalr',
      method: 'scan',
      results: {},
      data: {
        images: [
          {
            imageId: 'ambir-only',
            pageNumber: 1,
            side: 0,
            base64Data: validPngBase64,
            format: 'png',
            mimeType: 'image/png',
          },
        ],
      },
    });
    expect(signalRDown.component.uploadedVehicleImages.length).toBe(1);
    expect(signalRDown.component.uploadedVehicleImages[0].source).toBe('scanner');
    signalRDown.fixture.destroy();
  });

  it('handles invalid Base64 responses and ignores late responses after logout (TC-09, TC-12)', async () => {
    const { fixture, component, http, errorSpy, sessionChanged$, setLoggedIn } =
      await setupAmbirEntry({
        ambirEnabled: true,
        hasScanner: true,
      });

    // TC-09: Invalid Base64 payload rejected with validation error and zero attachments.
    component.startAmbirScan();
    http.expectOne('https://localhost:53052/api/twain').flush({
      commandId: 'cmd-corrupt',
      method: 'scan',
      results: {},
      data: {
        images: [
          {
            imageId: 'bad-img',
            pageNumber: 1,
            side: 0,
            base64Data: '%%%corrupt-base64%%%',
            format: 'png',
            mimeType: 'image/png',
          },
        ],
      },
    });
    expect(component.uploadedVehicleImages.length).toBe(0);
    expect(errorSpy).toHaveBeenCalledWith(component.t('ambir_scan_invalid_image'));

    // TC-12: Logout during active scan aborts the in-flight request and ignores any late response.
    component.startAmbirScan();
    const inFlightReq = http.expectOne('https://localhost:53052/api/twain');
    expect(component.ambirScanLoading).toBeTrue();

    setLoggedIn(false);
    sessionChanged$.next();

    expect(inFlightReq.cancelled).toBeTrue();
    expect(component.ambirScanLoading).toBeFalse();
    expect(component.uploadedVehicleImages.length).toBe(0);
    fixture.destroy();
  });
});
