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
            userName: 'cashier-1',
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
    http.match((r) => r.url.endsWith('/Gate/GetAll')).forEach((request) => request.flush([]));
    const flushTickets = () =>
      http.expectOne((r) => r.url.endsWith('/Ticket/GetTicketForEntry')).flush({ ticketInfo: [] });
    flushTickets();
    http.expectOne((r) => r.url.endsWith('/Operational')).flush({ gateId: 'gate-1', priceType: 1 });

    // SignalR can connect before gate configuration is available.
    events.next({ gateId: 'gate-1', vehicleNumber: 'OLD' });
    detect();
    http.expectNone((r) => r.url.endsWith('/ParkingMemberships/IsMemberShip'));
    http.expectOne((r) => r.url.endsWith('/Gate/gate-1/connection-info')).flush({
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
    http.verify();
  });
});
