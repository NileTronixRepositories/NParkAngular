import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../Shared/environment/environment';
import { PagedResult } from '../../Domain/PageResult/PagedResult';
import {
  PricingSchemeType,
  normalizePricingSchemeType,
} from '../../Domain/Pricing/pricing-scheme.models';
import {
  EnterPriceSchemaSelectionDto,
  ParkingMembershipDto,
  PricingSchemaDto,
} from '../../Domain/registration/registration-model';

export type { PricingSchemaDto } from '../../Domain/registration/registration-model';

@Injectable({
  providedIn: 'root',
})
export class Registrationservice {
  private pricingBase = `${environment.baseUrl}/PricingSchema`;
  private membershipsBase = `${environment.baseUrl}/ParkingMemberships`;

  constructor(private http: HttpClient) {}

  /**
   * Returns Subscription pricing schemes only from GET /api/PricingSchema/GetWithoudPagination.
   */
  getAll(): Observable<PricingSchemaDto[]> {
    return this.http.get<any[]>(`${this.pricingBase}/GetWithoudPagination`).pipe(
      map((rows) =>
        (Array.isArray(rows) ? rows : [])
          .map((item): PricingSchemaDto => ({
            id: String(item?.id ?? item?.Id ?? ''),
            name: String(item?.name ?? item?.Name ?? ''),
            description: item?.description ?? item?.Description ?? null,
            salary: item?.salary ?? item?.Salary ?? null,
            pricingSchemeType: normalizePricingSchemeType(
              item?.pricingSchemeType ?? item?.PricingSchemeType,
            ),
          }))
          .filter(
            (item) =>
              !!item.id &&
              item.pricingSchemeType === PricingSchemeType.Subscription,
          ),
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

  addMembership(fd: FormData) {
    return this.http.post(`${this.membershipsBase}/Add`, fd);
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

  updateMembership(id: string, fd: FormData): Observable<any> {
    return this.http.put(`${this.membershipsBase}`, fd);
  }
}
