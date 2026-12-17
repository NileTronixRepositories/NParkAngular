import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';

import { AuthService } from '../../Services/Auth/auth-service';
import { LprSignalRService, LprVehicleDetectedEvent } from '../../Services/Gate/lpr-signalr.service';
import { ScanHubService } from '../../Services/Gate/scan-hub.service';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { ToastServices } from '../../Services/Toster/toast-services';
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
