import { Injectable, inject } from '@angular/core';
import { HttpResponse } from '@angular/common/http';
import { Observable, of, catchError, map, throwError } from 'rxjs';

import {
  TicketDto,
  EntryRequestResponse,
  TicketDetailsDto,
  ParkingCardSummaryDto,
  AddTicketRequest,
  CollectDailyTicketsResponse,
  CalculateSalaryResponse,
  MembershipCheckResponse,
  CardMembershipCheckResponse,
  ValidateExitByVehicleNumberResponse,
  ValidateExitByTextRequest,
  ValidateExitByTextResponse,
  SearchTicketRequest,
  SearchTicketResponse,
  TicketDetailsFilterRequest,
  TicketDetailsItemDto,
} from '../../Domain/tickets/tickets.model';
import {
  GateOperationResponse,
  generateGateRequestId,
} from '../../Domain/Gate/gate-operation.models';
import { PagedResult } from '../../Domain/PageResult/PagedResult';

import {
  TicketCoreService,
  TicketsForGateResult,
  UncollectedEnterTicketsResult,
} from './ticket-core.service';
import { TicketSalaryService } from './ticket-salary.service';
import { MembershipCardService } from './membership-card.service';
import {
  SupervisorEntryCollectSession,
  TicketSupervisorService,
} from './ticket-supervisor.service';
import { GateType } from '../../Domain/Auth/auth.models';
import { BasePaymentReceipt, isValidNonNegativeMoney } from '../../Domain/finance/finance.models';

@Injectable({
  providedIn: 'root',
})
export class TicketsServices {
  private readonly core = inject(TicketCoreService);
  private readonly salary = inject(TicketSalaryService);
  private readonly membership = inject(MembershipCardService);
  private readonly supervisor = inject(TicketSupervisorService);

  // ========= helpers (for logging unified under facade) =========

  private logError(operation: string, error: unknown): void {
    console.error(`[TicketsServices] ${operation} failed`, error);
  }

  // ========= Same public API as before =========

  getTicketsForEntry(
    startDate: string,
    ticketNumber: string = '',
  ): Observable<TicketsForGateResult> {
    return this.core.getTicketsForEntry(startDate, ticketNumber);
  }

  getTicketsForExit(
    startDate: string,
    ticketNumber: string = '',
  ): Observable<TicketsForGateResult> {
    return this.core.getTicketsForExit(startDate, ticketNumber);
  }

  getUncollectedEnterTickets(): Observable<UncollectedEnterTicketsResult> {
    return this.core.getUncollectedEnterTickets();
  }

  // --- Add Ticket (PR #10 ACK-based Entry Request) ---

  addTicket(req: AddTicketRequest): Observable<HttpResponse<EntryRequestResponse>> {
    const formData = this.buildEntryFormData(req, false);

    return this.core.addTicket(formData).pipe(
      catchError((err) => {
        this.logError('addTicket', err);
        return throwError(() => err);
      }),
    );
  }

  /**
   * Finance V2 entrance ticket issuance (POST /api/Ticket/AddTicketV2).
   * Preserves exact multipart fields, attachments, and clientRequestId across retries.
   * For Entrance Pricing normal visitors, appends ExpectedBasePrice (including explicit "0").
   * For Exit Pricing or Subscribers, omits PricingSchemaId and ExpectedBasePrice.
   */
  addTicketV2(req: AddTicketRequest): Observable<HttpResponse<EntryRequestResponse>> {
    const formData = this.buildEntryFormData(req, true);

    return this.core.addTicketV2(formData).pipe(
      catchError((err) => {
        this.logError('addTicketV2', err);
        return throwError(() => err);
      }),
    );
  }

  private buildEntryFormData(req: AddTicketRequest, includeExpectedBasePrice: boolean): FormData {
    const formData = new FormData();
    const imageFiles = [
      req.scannedFile ?? null,
      ...(req.ticketsImages ?? []),
      ...(req.vehicleImages ?? []),
    ].filter((file): file is File => !!file);

    const clientRequestId = req.clientRequestId?.trim() || generateGateRequestId();
    formData.append('ClientRequestId', clientRequestId);
    formData.append('IsSubscriber', String(req.isSubscriber));

    const vehicleNumber = req.vehicleNumber?.trim();
    const cardNumber = req.cardNumber?.trim();

    if (vehicleNumber) {
      formData.append('VehicleNumber', vehicleNumber);
    }

    if (cardNumber) {
      formData.append('CardNumber', cardNumber);
    }

    if (!req.isSubscriber && req.pricingSchemaId?.trim()) {
      formData.append('PricingSchemaId', req.pricingSchemaId.trim());
    }

    if (
      includeExpectedBasePrice &&
      !req.isSubscriber &&
      req.expectedBasePrice !== undefined &&
      req.expectedBasePrice !== null &&
      isValidNonNegativeMoney(req.expectedBasePrice)
    ) {
      formData.append('ExpectedBasePrice', String(Number(req.expectedBasePrice.toFixed(2))));
    }

    if (req.scannerPhoto) {
      formData.append('ScannerPhoto', req.scannerPhoto, req.scannerPhoto.name);
    }

    Array.from(new Set(imageFiles)).forEach((file) => {
      formData.append('TicketsImages', file, file.name);
    });

    return formData;
  }

  getEntryRequest(entryRequestId: string): Observable<EntryRequestResponse> {
    return this.core.getEntryRequest(entryRequestId);
  }

  retryEntryRequest(
    entryRequestId: string,
    attemptRequestId: string,
  ): Observable<HttpResponse<EntryRequestResponse>> {
    return this.core.retryEntryRequest(entryRequestId, attemptRequestId);
  }

  scanTicket(qrCode: string): Observable<any> {
    return this.core.scanTicket(qrCode);
  }

  calculateTicketSalary(
    ticketId: string,
    sanctionIds?: string[],
  ): Observable<CalculateSalaryResponse | null> {
    return this.salary.calculateTicketSalary(ticketId, sanctionIds);
  }

  calculateSubscriberSalary(
    cardNumber: string,
    sanctionIds?: string[],
  ): Observable<CalculateSalaryResponse | null> {
    return this.salary.calculateSubscriberSalary(cardNumber, sanctionIds);
  }

  // --- Collect / Exit ---

  collect(id: number | string, expectedBasePrice?: number): Observable<boolean> {
    return this.core.collect(id, expectedBasePrice);
  }

  collectCashier(ticketId: string, expectedBasePrice?: number): Observable<boolean> {
    return this.core.collectCashier(ticketId, expectedBasePrice);
  }

  collectCashierV2(
    ticketId: string,
    expectedBasePrice: number,
    skipErrorToast = true,
  ): Observable<boolean> {
    return this.core.collectCashierV2(ticketId, expectedBasePrice, skipErrorToast);
  }

  verifyBasePayment(
    ticketId: string,
    expectedBasePrice: number,
    skipErrorToast = true,
  ): Observable<BasePaymentReceipt> {
    return this.core.verifyBasePayment(ticketId, expectedBasePrice, skipErrorToast);
  }

  addExitTicket(
    ticketId: string,
    requestId?: string,
  ): Observable<HttpResponse<GateOperationResponse>> {
    return this.core.addExitTicket(ticketId, requestId);
  }

  // --- Card summary ---

  getCardSummary(cardNumber: string): Observable<ParkingCardSummaryDto | null> {
    return this.membership.getCardSummary(cardNumber);
  }

  getCardSummaryByVehicleNumber(vehicleNumber: string): Observable<ParkingCardSummaryDto | null> {
    return this.membership.getCardSummaryByVehicleNumber(vehicleNumber);
  }

  checkMembershipByCardNumber(cardNumber: string): Observable<CardMembershipCheckResponse> {
    return this.membership.checkMembershipByCardNumber(cardNumber);
  }

  membershipExists(searchValue: string): Observable<MembershipCheckResponse> {
    return this.membership.membershipExists(searchValue);
  }

  isMembership(vehicleNumber: string): Observable<MembershipCheckResponse> {
    return this.membership.isMembership(vehicleNumber);
  }

  // --- Daily collect (normal gate) ---

  collectDailyTickets(): Observable<CollectDailyTicketsResponse> {
    return this.core.collectDailyTickets();
  }

  collectEnterTickets(): Observable<CollectDailyTicketsResponse> {
    return this.core.collectEnterTickets();
  }

  collectEnterTicketsAsSupervisor(credentials: {
    userName: string;
    password: string;
    gateId: string | number | null;
    gateType: GateType | null;
    gateNumber: number | null;
  }): Observable<CollectDailyTicketsResponse> {
    return this.supervisor.collectEnterTicketsAsSupervisor(credentials);
  }

  startEntryCollectAsSupervisor(credentials: {
    userName: string;
    password: string;
    gateId: string | number | null;
    gateType: GateType | null;
    gateNumber: number | null;
  }): Observable<SupervisorEntryCollectSession> {
    return this.supervisor.startEntryCollectAsSupervisor(credentials);
  }

  collectEnterTicketsWithSupervisorToken(token: string): Observable<CollectDailyTicketsResponse> {
    return this.supervisor.collectEnterTicketsWithSupervisorToken(token);
  }

  collectDailyTicketsWithToken(token: string): Observable<CollectDailyTicketsResponse> {
    return this.supervisor.collectDailyTicketsWithToken(token);
  }

  collectDailyTicketsAsSupervisor(credentials: {
    userName: string;
    password: string;
    gateType: GateType | null;
    gateNumber: number | null;
  }): Observable<CollectDailyTicketsResponse> {
    return this.supervisor.collectDailyTicketsAsSupervisor(credentials);
  }

  searchTickets(query: string): Observable<TicketDto[]> {
    return this.core.searchTickets(query);
  }

  searchTicketLookup(request: SearchTicketRequest): Observable<SearchTicketResponse[]> {
    return this.core.searchTicketLookup(request);
  }

  validateExitByVehicleNumber(
    vehicleNumber: string,
  ): Observable<ValidateExitByVehicleNumberResponse> {
    return this.core.validateExitByVehicleNumber(vehicleNumber);
  }

  validateExitByText(body: ValidateExitByTextRequest): Observable<ValidateExitByTextResponse> {
    return this.core.validateExitByText(body);
  }

  getTicketDetails(
    filter: TicketDetailsFilterRequest = {},
  ): Observable<PagedResult<TicketDetailsItemDto>> {
    return this.core.getTicketDetails(filter);
  }
}
