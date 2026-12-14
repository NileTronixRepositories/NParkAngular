import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../Shared/environment/environment';
import { PagedResult } from '../../Domain/PageResult/PagedResult';
import {
  PricingSchemeType,
  normalizePricingSchemeType,
} from '../../Domain/Pricing/pricing-scheme.models';
import {
  DurationTypeValue,
  EnterPriceSchemaSelectionDto,
  MembershipReceipt,
  ParkingMembershipDto,
  PricingSchemaDto,
  SubscriptionPlan,
} from '../../Domain/registration/registration-model';
import { SKIP_ERROR_TOAST } from '../../interceptors/Auth/error.interceptor';

export type { PricingSchemaDto, SubscriptionPlan } from '../../Domain/registration/registration-model';

@Injectable({
  providedIn: 'root',
})
export class Registrationservice {
  private pricingBase = `${environment.baseUrl}/PricingSchema`;
  private membershipsBase = `${environment.baseUrl}/ParkingMemberships`;

  constructor(private http: HttpClient) {}

  /**
   * Returns Subscription pricing schemes only from GET /api/PricingSchema/GetWithoudPagination,
   * preserving price, durationType, and durationValue for payment confirmation and renewal quotes.
   */
  getAll(): Observable<SubscriptionPlan[]> {
    return this.http.get<any[]>(`${this.pricingBase}/GetWithoudPagination`).pipe(
      map((rows) =>
        (Array.isArray(rows) ? rows : [])
          .map((item): SubscriptionPlan | null => {
            const schemeType = normalizePricingSchemeType(
              item?.pricingSchemeType ?? item?.PricingSchemeType,
            );
            const id = String(item?.id ?? item?.Id ?? '');
            if (!id || schemeType !== PricingSchemeType.Subscription) {
              return null;
            }

            const durationType = this.normalizeDurationType(
              item?.durationType ?? item?.DurationType,
            );
            const durationValue = this.resolveDurationValue(item, durationType);
            const rawPrice =
              item?.price ?? item?.Price ?? item?.salary ?? item?.Salary ?? 0;
            const parsedPrice = Number(rawPrice);

            return {
              id,
              name: String(item?.name ?? item?.Name ?? ''),
              description: item?.description ?? item?.Description ?? null,
              price: Number.isNaN(parsedPrice) ? 0 : parsedPrice,
              pricingSchemeType: schemeType,
              durationType,
              durationValue,
              startTime: item?.startTime ?? item?.StartTime ?? null,
              endTime: item?.endTime ?? item?.EndTime ?? null,
            };
          })
          .filter((item): item is SubscriptionPlan => item !== null),
      ),
    );
  }

  /**
   * Returns Entrance pricing schemes only from GET /api/PricingSchema/enter-price-schema-for-selection.
   */
  getEnterPriceSchemasForSelection(): Observable<EnterPriceSchemaSelectionDto[]> {
    return this.http.get<any[]>(`${this.pricingBase}/enter-price-schema-for-selection`).pipe(
      map((rows) =>
        (Array.isArray(rows) ? rows : [])
          .map((item): EnterPriceSchemaSelectionDto => ({
            id: String(item?.id ?? item?.Id ?? ''),
            name: String(item?.name ?? item?.Name ?? ''),
            salary: Number(item?.salary ?? item?.Salary ?? item?.price ?? item?.Price ?? 0),
            pricingSchemeType: normalizePricingSchemeType(
              item?.pricingSchemeType ?? item?.PricingSchemeType,
            ),
          }))
          .filter(
            (item) =>
              !!item.id &&
              item.pricingSchemeType === PricingSchemeType.Entrance,
          ),
      ),
    );
  }

  addMembership(fd: FormData, skipErrorToast = false): Observable<MembershipReceipt> {
    const context = new HttpContext().set(SKIP_ERROR_TOAST, skipErrorToast);
    return this.http.post<any>(`${this.membershipsBase}/Add`, fd, { context }).pipe(
      map((res) => this.normalizeReceipt(res)),
    );
  }

  getMemberships(pageNumber = 1, pageSize = 10): Observable<PagedResult<ParkingMembershipDto>> {
    const params = new HttpParams().set('pageNumber', pageNumber).set('pageSize', pageSize);
    return this.http.get<PagedResult<ParkingMembershipDto>>(`${this.membershipsBase}/GetAll`, {
      params,
    });
  }

  deleteMembership(id: string): Observable<any> {
    return this.http.delete(`${this.membershipsBase}/${id}`);
  }

  updateMembership(id: string, fd: FormData, skipErrorToast = false): Observable<void> {
    const context = new HttpContext().set(SKIP_ERROR_TOAST, skipErrorToast);
    return this.http.put<void>(`${this.membershipsBase}`, fd, { context });
  }

  private normalizeDurationType(raw: unknown): DurationTypeValue {
    const numeric = Number(raw);
    if (numeric === 1 || numeric === 2 || numeric === 3) {
      return numeric;
    }
    const text = String(raw ?? '').trim().toLowerCase();
    if (text === 'days') return 1;
    if (text === 'hours') return 2;
    if (text === 'year' || text === 'years' || text === 'calendaryears') return 3;
    return 1;
  }

  private resolveDurationValue(item: any, durationType: DurationTypeValue): number {
    const direct = item?.durationValue ?? item?.DurationValue;
    if (direct !== undefined && direct !== null && direct !== '') {
      const parsed = Number(direct);
      if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    }

    if (durationType === 1) {
      const days = Number(item?.totalDays ?? item?.TotalDays ?? 0);
      return Number.isNaN(days) ? 0 : days;
    }

    if (durationType === 2) {
      const hours = Number(item?.totalHours ?? item?.TotalHours ?? 0);
      return Number.isNaN(hours) ? 0 : hours;
    }

    // Calendar year default when backend only sends durationType = 3 without explicit durationValue
    return 1;
  }

  private normalizeReceipt(raw: any): MembershipReceipt {
    const statusRaw = String(raw?.settlementStatus ?? raw?.SettlementStatus ?? '');
    return {
      membershipId: String(raw?.membershipId ?? raw?.MembershipId ?? ''),
      historyId: String(raw?.historyId ?? raw?.HistoryId ?? ''),
      transactionId:
        raw?.transactionId ?? raw?.TransactionId
          ? String(raw?.transactionId ?? raw?.TransactionId)
          : null,
      requestId: String(raw?.requestId ?? raw?.RequestId ?? ''),
      pricingSchemeId: String(raw?.pricingSchemeId ?? raw?.PricingSchemeId ?? ''),
      previousEndDate:
        raw?.previousEndDate ?? raw?.PreviousEndDate
          ? String(raw?.previousEndDate ?? raw?.PreviousEndDate)
          : null,
      periodStartDate: String(raw?.periodStartDate ?? raw?.PeriodStartDate ?? ''),
      newEndDate: String(raw?.newEndDate ?? raw?.NewEndDate ?? ''),
      amount: Number(raw?.amount ?? raw?.Amount ?? 0),
      paymentConfirmed: Boolean(raw?.paymentConfirmed ?? raw?.PaymentConfirmed),
      settlementStatus: statusRaw === 'NotApplicable' ? 'NotApplicable' : 'Unsettled',
    };
  }
}
