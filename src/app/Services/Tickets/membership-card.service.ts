import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, of, map, catchError, throwError } from 'rxjs';

import {
  CardMembershipCheckResponse,
  MembershipCheckResponse,
  VehicleMembershipLookupResponse,
  ParkingCardSummaryDto,
} from '../../Domain/tickets/tickets.model';
import { environment } from '../../Shared/environment/environment';

@Injectable({
  providedIn: 'root',
})
export class MembershipCardService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.baseUrl;
  private readonly membershipsUrl = `${this.baseUrl}/ParkingMemberships`;
  private readonly isMembershipUrl = `${this.baseUrl}/ParkingMemberships/IsMemberShip`;

  private logError(operation: string, error: unknown): void {
    console.error(`[MembershipCardService] ${operation} failed`, error);
  }

  getCardSummary(cardNumber: string): Observable<ParkingCardSummaryDto | null> {
    const trimmed = cardNumber?.trim();
    if (!trimmed) return of(null);

    const params = new HttpParams().set('CardNumber', trimmed);

    return this.http.get<any>(`${this.membershipsUrl}/GetCardSummary`, { params }).pipe(
      map((res: any) => res as ParkingCardSummaryDto),
      catchError((err) => {
        this.logError('GET /ParkingMemberships/GetCardSummary', err);
        return of(null);
      }),
    );
  }

  checkMembershipByCardNumber(cardNumber: string): Observable<CardMembershipCheckResponse> {
    const trimmed = cardNumber?.trim();
    if (!trimmed) {
      return of({ isMember: false });
    }

    const params = new HttpParams().set('cardNumber', trimmed);

    return this.http.get<any>(`${this.membershipsUrl}/check-by-card-number`, { params }).pipe(
      map(
        (res: any): CardMembershipCheckResponse => {
          const summary = this.extractSummary(res);
          const rawSummary = summary as any;

          return {
            isMember: !!(res?.isMember ?? res?.IsMember),
            cardNumber:
              res?.cardNumber ??
              res?.CardNumber ??
              rawSummary?.cardNumber ??
              rawSummary?.CardNumber ??
              trimmed,
            vehicleNumber:
              res?.vehicleNumber ??
              res?.VehicleNumber ??
              rawSummary?.vehicleNumber ??
              rawSummary?.VehicleNumber ??
              null,
            summary,
          };
        },
      ),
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
    const isExist = res?.isExist ?? res?.IsExist;
    if (typeof isExist !== 'boolean') throw new Error('Invalid IsMemberShip response');
    const raw = isExist ? res.summary ?? res.Summary : null;
    const name = raw?.name ?? raw?.Name;
    const card = raw?.cardNumber ?? raw?.CardNumber;
    const vehicle = raw?.vehicleNumber ?? raw?.VehicleNumber;
    const endDate = raw?.endDate ?? raw?.EndDate;
    const summary = [name, card, vehicle, endDate].every(value => typeof value === 'string') &&
      /^\d{4}-\d{2}-\d{2}/.test(endDate)
      ? { name, cardNumber: card, vehicleNumber: vehicle, endDate }
      : null;
    return { isExist, summary, cardNumber: typeof card === 'string' ? card : null, vehicleNumber };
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
