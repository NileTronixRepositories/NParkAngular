import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map, throwError } from 'rxjs';
import { environment } from '../../Shared/environment/environment';

export interface ActiveTicketDto {
  ticketId: string;
  ticketNumber: string;
  vehicleNumber: string | null;
  cardNumber: string | null;
  startDate: string;
  entryConfirmedAtUtc: string | null;
  validExitDate: string;
  entryGateId: string;
  entryGateNumber: number;
  isSubscriber: boolean;
  pricingMode: 'Enter' | 'Exit' | null;
  basePrice: number;
  basePriceCalculated: boolean;
  basePaymentStatus: 'Legacy' | 'Unpaid' | 'Paid' | 'NoCharge';
  sanctionAmount: number;
  paidSanctionAmount: number;
  lifecycleStatus: 'Active';
}

export interface ActiveTicketsPage {
  currentPage: number;
  pageSize: number;
  totalPages: number;
  totalItems: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
  data: ActiveTicketDto[];
}

@Injectable({ providedIn: 'root' })
export class ActiveTicketsService {
  private readonly http = inject(HttpClient);

  getPage(searchText = '', pageNumber = 1, pageSize = 25) {
    searchText = searchText.trim();
    if (
      searchText.length > 200 ||
      !Number.isInteger(pageNumber) ||
      pageNumber < 1 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100 ||
      (pageNumber - 1) * pageSize > 2147483647
    )
      return throwError(() => new Error('ActiveTickets.Invalid'));
    const params = new HttpParams({ fromObject: { searchText, pageNumber, pageSize } });
    return this.http
      .get<ActiveTicketsPage>(environment.baseUrl + '/Ticket/TicketsInsideParkV2', { params })
      .pipe(
        map((page) => {
          if (
            page?.currentPage !== pageNumber ||
            page.pageSize !== pageSize ||
            ![page.totalPages, page.totalItems].every((n) => Number.isInteger(n) && n >= 0) ||
            typeof page.hasNextPage !== 'boolean' ||
            typeof page.hasPreviousPage !== 'boolean' ||
            !Array.isArray(page.data) ||
            page.data.some(
              (row) =>
                !row?.ticketId ||
                row.lifecycleStatus !== 'Active' ||
                typeof row.ticketNumber !== 'string' ||
                (row.cardNumber != null && typeof row.cardNumber !== 'string') ||
                typeof row.basePriceCalculated !== 'boolean' ||
                !Number.isFinite(row.basePrice),
            )
          ) {
            throw new Error('Invalid active ticket page');
          }
          return page;
        }),
      );
  }
}
