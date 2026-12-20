import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { TicketsServices } from './tickets-services';
import { TicketCoreService } from './ticket-core.service';
import { ReportsService } from '../Reports/reports.service';
import { ToastServices } from '../Toster/toast-services';
import { LanguageService } from '../i18n/language-service';
import {
  isEntryRequestFailed,
  isEntryRequestInFlight,
  isEntryRequestIssued,
  normalizeEntryRequestResponse,
} from '../../Domain/tickets/tickets.model';

describe('PR #10 — ACK-Based Ticket Issuance & Entry Workflow Contracts', () => {
  let ticketsService: TicketsServices;
  let ticketCoreService: TicketCoreService;
  let reportsService: ReportsService;
  let toastService: ToastServices;
  let langService: LanguageService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    ticketsService = TestBed.inject(TicketsServices);
    ticketCoreService = TestBed.inject(TicketCoreService);
    reportsService = TestBed.inject(ReportsService);
    toastService = TestBed.inject(ToastServices);
    langService = TestBed.inject(LanguageService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('sends ClientRequestId in AddTicket multipart payload and accepts HTTP 202 InProgress response with null ticketId', () => {
    const clientRequestId = '11111111-1111-4111-8111-111111111111';
    let capturedStatus = 0;
    let capturedLocation: string | null | undefined;
    let capturedBody: any = null;

    ticketsService
      .addTicket({
        clientRequestId,
        isSubscriber: false,
        vehicleNumber: 'ABC-123',
        pricingSchemaId: 'schema-1',
      })
      .subscribe((httpRes) => {
        capturedStatus = httpRes.status;
        capturedLocation = httpRes.headers.get('Location');
        capturedBody = httpRes.body;
      });

    const req = httpMock.expectOne((r) => r.url.endsWith('/Ticket/AddTicket'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body instanceof FormData).toBeTrue();
    const formData = req.request.body as FormData;
    expect(formData.get('ClientRequestId')).toBe(clientRequestId);
    expect(formData.get('IsSubscriber')).toBe('false');
    expect(formData.get('VehicleNumber')).toBe('ABC-123');
    expect(formData.get('PricingSchemaId')).toBe('schema-1');

    req.flush(
      {
        entryRequestId: 'req-001',
        operationId: 'op-001',
        commandId: '9007199254740993123',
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
        price: null,
      },
      {
        status: 202,
        statusText: 'Accepted',
        headers: { Location: '/api/Ticket/EntryRequests/req-001' },
      },
    );

    expect(capturedStatus).toBe(202);
    expect(capturedLocation).toBe('/api/Ticket/EntryRequests/req-001');
    expect(capturedBody).not.toBeNull();
    expect(capturedBody.entryRequestId).toBe('req-001');
    expect(capturedBody.commandId).toBe('9007199254740993123');
    expect(capturedBody.paymentConfirmed).toBeTrue();
    expect(capturedBody.paidAmount).toBe(20);
    expect(isEntryRequestInFlight(capturedBody)).toBeTrue();
    expect(isEntryRequestIssued(capturedBody)).toBeFalse();
    expect(isEntryRequestFailed(capturedBody)).toBeFalse();
  });

  it('polls GET /Ticket/EntryRequests/{id} and recognizes Completed/Issued with Confirmed entryConfirmationStatus', () => {
    let result: any = null;

    ticketsService.getEntryRequest('req-001').subscribe((res) => {
      result = res;
    });

    const req = httpMock.expectOne((r) => r.url.endsWith('/Ticket/EntryRequests/req-001'));
    expect(req.request.method).toBe('GET');

    req.flush({
      entryRequestId: 'req-001',
      operationId: 'op-001',
      commandId: '101',
      status: 'Completed',
      entryStatus: 'Issued',
      isAutomatic: false,
      isSubscriber: false,
      ticketIssued: true,
      paymentConfirmed: true,
      paidAmount: 20,
      retryAllowed: false,
      ticketId: 'ticket-guid-1',
      qrCode: 'base64-qr-image',
      ticketInfo: 'T-001',
      price: 20,
      entryConfirmationStatus: 'Confirmed',
      isCashierCollected: true,
    });

    expect(isEntryRequestIssued(result)).toBeTrue();
    expect(isEntryRequestInFlight(result)).toBeFalse();
    expect(isEntryRequestFailed(result)).toBeFalse();
    expect(result.ticketId).toBe('ticket-guid-1');
  });

  it('treats subscriber completed EntryRequest with empty QR as valid issued ticket', () => {
    const normalized = normalizeEntryRequestResponse({
      entryRequestId: 'req-sub-1',
      operationId: 'op-sub-1',
      commandId: '202',
      status: 'Completed',
      entryStatus: 'Issued',
      isSubscriber: true,
      ticketIssued: true,
      paymentConfirmed: false,
      paidAmount: 0,
      retryAllowed: false,
      ticketId: 'sub-ticket-1',
      qrCode: null,
      entryConfirmationStatus: 'Confirmed',
    });

    expect(isEntryRequestIssued(normalized)).toBeTrue();
    expect(normalized.qrCode).toBeNull();
  });

  it('retries failed EntryRequest via POST /Ticket/EntryRequests/{id}/Attempts with attemptRequestId and preserves payment', () => {
    const attemptRequestId = '22222222-2222-4222-8222-222222222222';
    let retryRes: any = null;

    ticketsService.retryEntryRequest('req-fail-1', attemptRequestId).subscribe((res) => {
      retryRes = res.body;
    });

    const req = httpMock.expectOne((r) => r.url.endsWith('/Ticket/EntryRequests/req-fail-1/Attempts'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ attemptRequestId });

    req.flush(
      {
        entryRequestId: 'req-fail-1',
        operationId: 'op-retry-2',
        commandId: '102',
        status: 'Published',
        entryStatus: 'InProgress',
        ticketIssued: false,
        paymentConfirmed: true,
        paidAmount: 20,
        retryAllowed: false,
      },
      { status: 202, statusText: 'Accepted' },
    );

    expect(retryRes.operationId).toBe('op-retry-2');
    expect(retryRes.paymentConfirmed).toBeTrue();
    expect(retryRes.paidAmount).toBe(20);
    expect(isEntryRequestInFlight(retryRes)).toBeTrue();
  });

  it('recognizes Failed, TimedOut, and Unknown terminal states with retained payment', () => {
    const failed = normalizeEntryRequestResponse({
      entryRequestId: 'req-f',
      status: 'TimedOut',
      entryStatus: 'AttemptFailed',
      ticketIssued: false,
      paymentConfirmed: true,
      paidAmount: 25,
      retryAllowed: true,
      reasonCode: 'GateAckTimeout',
    });

    expect(isEntryRequestFailed(failed)).toBeTrue();
    expect(isEntryRequestIssued(failed)).toBeFalse();
    expect(failed.retryAllowed).toBeTrue();
    expect(failed.paymentConfirmed).toBeTrue();
    expect(failed.paidAmount).toBe(25);
  });

  it('maps pendingEntryPayments, totalPaymentCount, and totalUncollectedAmount in getUncollectedEnterTickets', () => {
    let result: any = null;

    ticketCoreService.getUncollectedEnterTickets().subscribe((res) => {
      result = res;
    });

    const req = httpMock.expectOne((r) => r.url.endsWith('/Ticket/uncollected-enter-tickets'));
    req.flush({
      gateId: 'gate-1',
      totalTicketsCount: 1,
      totalOriginalPrice: 20,
      totalPaymentCount: 2,
      totalUncollectedAmount: 45,
      tickets: [
        {
          ticketId: 't-1',
          ticketUniqueCode: 'CODE1',
          source: 'Active',
          startDate: '2026-12-01T10:00:00Z',
          endDate: null,
          originalPrice: 20,
          vehicleNumber: 'ABC123',
          cardNumber: null,
          isSubscriber: false,
          gateId: 'gate-1',
          exitGateId: null,
        },
      ],
      pendingEntryPayments: [
        {
          entryRequestId: 'req-pending-1',
          paymentSourceId: 'pay-1',
          cashierId: 'cashier-1',
          gateId: 'gate-1',
          amount: 25,
          confirmedAtUtc: '2026-12-01T10:05:00Z',
          settledBy: null,
          settledAt: null,
          entryStatus: 'AttemptFailed',
        },
      ],
    });

    expect(result.totalTicketsCount).toBe(1);
    expect(result.totalPaymentCount).toBe(2);
    expect(result.totalUncollectedAmount).toBe(45);
    expect(result.pendingEntryPayments.length).toBe(1);
    expect(result.pendingEntryPayments[0].entryRequestId).toBe('req-pending-1');
    expect(result.pendingEntryPayments[0].amount).toBe(25);
  });

  it('normalizes pendingEntryPayments and confirmedBasePaidToCashier in Entrance Cashier Report', () => {
    let report: any = null;

    reportsService
      .getEntranceCashierTicketsReport('user-1', '2026-12-01', '2026-12-01')
      .subscribe((res) => {
        report = res;
      });

    const req = httpMock.expectOne((r) =>
      r.url.includes('/reports/entrance-cashiers/user-1/tickets'),
    );
    req.flush({
      userId: 'user-1',
      cashierName: 'Cashier A',
      username: 'cashierA',
      roleId: 'r1',
      roleNameEn: 'Cashier',
      roleNameAr: 'كاشير',
      from: '2026-12-01',
      to: '2026-12-01',
      summary: {
        totalEnteredTicketsCount: 2,
        insideParkTicketsCount: 1,
        outsideParkTicketsCount: 1,
        confirmedBasePaidToCashier: 65,
      },
      insideParkTickets: [],
      outsideParkTickets: [],
      pendingEntryPayments: [
        {
          entryRequestId: 'req-cashier-1',
          paymentSourceId: 'pay-c1',
          cashierId: 'user-1',
          gateId: 'gate-1',
          amount: 25,
          confirmedAtUtc: '2026-12-01T10:15:00Z',
          settledBy: null,
          settledAt: null,
          entryStatus: 'AttemptFailed',
        },
      ],
    });

    expect(report.summary.confirmedBasePaidToCashier).toBe(65);
    expect(report.pendingEntryPayments.length).toBe(1);
    expect(report.pendingEntryPayments[0].amount).toBe(25);
  });

  it('routes PendingEntryPayment collection history items separately from active tickets in Supervisor Collections Report', () => {
    let report: any = null;

    reportsService
      .getSupervisorCollectionsReport('sup-1', '2026-12-01', '2026-12-01')
      .subscribe((res) => {
        report = res;
      });

    const req = httpMock.expectOne((r) =>
      r.url.includes('/reports/supervisors/sup-1/collection-report'),
    );
    req.flush({
      supervisorId: 'sup-1',
      supervisorName: 'Supervisor 1',
      fromDate: '2026-12-01',
      toDate: '2026-12-01',
      totalAmountCollected: 50,
      pendingEntryPaymentsCount: 1,
      pendingEntryPaymentsAmount: 20,
      settledPendingEntryPaymentsCount: 1,
      settledPendingEntryPaymentsAmount: 30,
      pendingEntryPayments: [
        {
          entryRequestId: 'req-unsettled-1',
          paymentSourceId: 'pay-u1',
          cashierId: 'c1',
          gateId: 'g1',
          amount: 20,
          confirmedAtUtc: '2026-12-01T11:00:00Z',
          settledBy: null,
          settledAt: null,
          entryStatus: 'AttemptFailed',
        },
      ],
      transactions: [
        {
          transactionId: 'tx-1',
          transactionTypeId: 1,
          transactionType: 'EnterTickets',
          collectedAt: '2026-12-01T12:00:00Z',
          collectedBy: 'sup-1',
          collectedByName: 'Supervisor 1',
          totalItemsCollected: 1,
          totalAmountCollected: 30,
          tickets: [
            {
              itemId: 'item-1',
              sourceRecordId: 'pay-s1',
              source: 'PendingEntryPayment',
              ticketUniqueCode: '',
              amountCollected: 30,
              responsibleUserId: 'c1',
              responsibleUserName: 'Cashier 1',
            },
          ],
        },
      ],
    });

    expect(report.activeTicketCollections.length).toBe(0);
    expect(report.pendingEntryPayments.length).toBe(1);
    expect(report.settledPendingEntryPayments.length).toBe(1);
    expect(report.summary.pendingEntryPaymentsCount).toBe(1);
    expect(report.summary.pendingEntryPaymentsAmount).toBe(20);
    expect(report.summary.settledPendingEntryPaymentsCount).toBe(1);
    expect(report.summary.settledPendingEntryPaymentsAmount).toBe(30);
  });

  it('localizes PR #10 Problem Details error codes in both Arabic and English', () => {
    langService.set('en');
    expect(toastService.getReasonMessage('GateAckTimeout')).toContain('ACK');
    expect(toastService.getReasonMessage('EntryAttemptInProgress')).toContain('already in progress');
    expect(toastService.getReasonMessage('EntryResourceReserved')).toContain('reserved');
    expect(toastService.getReasonMessage('ParkingFull')).toContain('Parking full');
    expect(toastService.getReasonMessage('EntryCapacityBusy')).toContain('same request');
    expect(toastService.getReasonMessage('EntryCapacityUnavailable')).toContain('cannot be verified');

    langService.set('ar');
    expect(toastService.getReasonMessage('GateAckTimeout')).toContain('ACK');
    expect(toastService.getReasonMessage('EntrySubscriberIdentityMismatch')).toContain('المشترك');
    expect(toastService.getReasonMessage('ParkingFull')).toContain('ممتلئ');
  });
});
