import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, of, map, catchError, throwError } from 'rxjs';

import {
  CardMembershipCheckResponse,
  MembershipCheckResponse,
  VehicleMembershipLookupResponse,
  ParkingCardSummaryDto,
} from '../../Domain/tickets/tickets.model';
import { normalizeOptionalCardNumber } from '../../Domain/registration/registration-model';
import { AuthService } from '../Auth/auth-service';
import { environment } from '../../Shared/environment/environment';

@Injectable({
  providedIn: 'root',
})
export class MembershipCardService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly baseUrl = environment.baseUrl;
  private readonly membershipsUrl = `${this.baseUrl}/ParkingMemberships`;
  private readonly isMembershipUrl = `${this.baseUrl}/ParkingMemberships/IsMemberShip`;

  private logError(operation: string, error: unknown): void {
    console.error(`[MembershipCardService] ${operation} failed`, error);
  }

  getCardSummary(cardNumber: string): Observable<ParkingCardSummaryDto | null> {
    if (!this.auth.hasPermission('ReadMemberships')) {
      return of(null);
    }
    const trimmed = normalizeOptionalCardNumber(cardNumber);
    if (!trimmed) return of(null);

    const params = new HttpParams().set('CardNumber', trimmed);

    return this.http.get<any>(`${this.membershipsUrl}/GetCardSummary`, { params }).pipe(
      map((res: any) => {
        if (!res || typeof res !== 'object') return null;
        return {
          ...res,
          cardNumber: normalizeOptionalCardNumber(res.cardNumber ?? res.CardNumber),
        } as ParkingCardSummaryDto;
      }),
      catchError((err) => {
        this.logError('GET /ParkingMemberships/GetCardSummary', err);
        return of(null);
      }),
    );
  }

  checkMembershipByCardNumber(cardNumber: string): Observable<CardMembershipCheckResponse> {
    const trimmed = normalizeOptionalCardNumber(cardNumber);
    if (!trimmed) {
      return of({ isMember: false });
    }

    const params = new HttpParams().set('cardNumber', trimmed);

    return this.http.get<any>(`${this.membershipsUrl}/check-by-card-number`, { params }).pipe(
      map((res: any): CardMembershipCheckResponse => {
        if (typeof res === 'boolean') {
          return {
            isMember: res,
            cardNumber: trimmed,
            vehicleNumber: null,
            summary: null,
          };
        }
        const summary = this.extractSummary(res);
        const rawSummary = summary as any;
        const resolvedCard = normalizeOptionalCardNumber(
          res?.cardNumber ??
            res?.CardNumber ??
            rawSummary?.cardNumber ??
            rawSummary?.CardNumber ??
            trimmed,
        );

        return {
          isMember: !!(res?.isMember ?? res?.IsMember),
          cardNumber: resolvedCard,
          vehicleNumber:
            res?.vehicleNumber ??
            res?.VehicleNumber ??
            rawSummary?.vehicleNumber ??
            rawSummary?.VehicleNumber ??
            null,
          summary: summary
            ? {
                ...summary,
                cardNumber: normalizeOptionalCardNumber(
                  rawSummary?.cardNumber ?? rawSummary?.CardNumber,
                ),
              }
            : null,
        };
      }),
      catchError((err) => {
        this.logError('GET /ParkingMemberships/check-by-card-number', err);
        return throwError(() => err);
      }),
    );
  }

  membershipExists(searchValue: string): Observable<MembershipCheckResponse> {
    const trimmed = searchValue?.trim();
    if (!trimmed) {
      return of({ isExist: false });
    }

    const params = new HttpParams().set('searchValue', trimmed);

    return this.http.get<any>(`${this.membershipsUrl}/membership-exists`, { params }).pipe(
      map((res: any) => this.mapMembershipExistsResponse(res, trimmed)),
      catchError((err) => {
        this.logError('GET /ParkingMemberships/membership-exists', err);
        return throwError(() => err);
      }),
    );
  }

  isMembership(vehicleNumber: string): Observable<VehicleMembershipLookupResponse> {
    if (!vehicleNumber || /^\p{White_Space}*$/u.test(vehicleNumber)) {
      return of({ isExist: false });
    }

    const params = new HttpParams().set('VehicleNumber', vehicleNumber);

    return this.http.get<VehicleMembershipLookupResponse>(this.isMembershipUrl, { params }).pipe(
      map(res => this.mapMembershipResponse(res, vehicleNumber)),
    );
  }

  private extractSummary(res: any): ParkingCardSummaryDto | null {
    return (res?.summary ??
      res?.Summary ??
      res?.membership ??
      res?.Membership ??
      res?.data ??
      res?.Data ??
      null) as ParkingCardSummaryDto | null;
  }

  private mapMembershipResponse(res: any, vehicleNumber: string): VehicleMembershipLookupResponse {
    // Support boolean-only response when session is not authorized to view membership summary
    if (typeof res === 'boolean') {
      return { isExist: res, summary: null, cardNumber: null, vehicleNumber };
    }

    const isExist = res?.isExist ?? res?.IsExist;
    if (typeof isExist !== 'boolean') throw new Error('Invalid IsMemberShip response');

    const raw = isExist ? (res.summary ?? res.Summary ?? null) : null;
    const name = raw?.name ?? raw?.Name;
    const rawCard = raw?.cardNumber !== undefined ? raw.cardNumber : raw?.CardNumber;
    const vehicle = raw?.vehicleNumber ?? raw?.VehicleNumber;
    const endDate = raw?.endDate ?? raw?.EndDate;

    const cardIsValidOptional =
      rawCard === null || rawCard === undefined || typeof rawCard === 'string';
    const normalizedCard =
      typeof rawCard === 'string' ? normalizeOptionalCardNumber(rawCard) : null;

    const summary =
      raw &&
      typeof name === 'string' &&
      typeof vehicle === 'string' &&
      typeof endDate === 'string' &&
      cardIsValidOptional &&
      /^\d{4}-\d{2}-\d{2}/.test(endDate)
        ? { name, cardNumber: normalizedCard, vehicleNumber: vehicle, endDate }
        : null;

    const topLevelCard = res?.cardNumber ?? res?.CardNumber;
    const effectiveCard =
      normalizedCard ??
      (typeof topLevelCard === 'string' ? normalizeOptionalCardNumber(topLevelCard) : null);

    return {
      isExist,
      summary,
      cardNumber: effectiveCard,
      vehicleNumber,
    };
  }

  private mapMembershipExistsResponse(res: any, searchValue: string): MembershipCheckResponse {
    if (typeof res === 'boolean') {
      return {
        isExist: res,
        vehicleNumber: res ? searchValue : null,
        cardNumber: null,
        summary: null,
      };
    }

    const summary = this.extractSummary(res);
    const rawSummary = summary as any;

    const isExist = !!(
      res?.isExist ??
      res?.IsExist ??
      res?.exists ??
      res?.Exists ??
      res?.isMember ??
      res?.IsMember ??
      res?.found ??
      res?.Found ??
      summary
    );

    return {
      isExist,
      cardNumber:
        res?.cardNumber ??
        res?.CardNumber ??
        rawSummary?.cardNumber ??
        rawSummary?.CardNumber ??
        null,
      vehicleNumber:
        res?.vehicleNumber ??
        res?.VehicleNumber ??
        rawSummary?.vehicleNumber ??
        rawSummary?.VehicleNumber ??
        (isExist ? searchValue : null),
      summary,
    };
  }
}
