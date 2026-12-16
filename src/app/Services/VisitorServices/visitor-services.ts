import { ExitLeaf, PricingTreeDto, PricingContractError, indexPricingTree } from '../../Domain/Pricing/pricing-tree';
import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, catchError, map, throwError } from 'rxjs';
import {
  DurationType,
  PricingSchemeType,
  RepeatedPricingDto,
} from '../../Domain/VisitorDTO/visitorPriceSchema.model';
import { normalizePricingSchemeType } from '../../Domain/Pricing/pricing-scheme.models';
import { environment } from '../../Shared/environment/environment';

@Injectable({
  providedIn: 'root',
})
export class VisitorServices {
  private http = inject(HttpClient);
  private baseUrl = `${environment.baseUrl}/PricingSchema`;

  getExitTree() {
    return this.http.get<PricingTreeDto<ExitLeaf>>(`${this.baseUrl}/GetRepeated`, {
      params: { view: 'tree' },
    }).pipe(map(tree => indexPricingTree(tree, PricingSchemeType.Exit)));
  }

  /** Get compatible Exit Pricing tiers only from GET /api/PricingSchema/GetRepeated */
  getRepeated(): Observable<RepeatedPricingDto[]> {
    return this.http.get<any[]>(`${this.baseUrl}/GetRepeated`).pipe(
      map((rows) =>
        (Array.isArray(rows) ? rows : [])
          .map((item) => this.normalizeItem(item))
          .filter((item) => !!item.id && item.pricingSchemeType === PricingSchemeType.Exit),
      ),
      catchError((err) => {
        console.error('Error loading repeated pricing schemas:', err);
        return throwError(() => err);
      }),
    );
  }

  /** Get the saved Exit Pricing order from GET /api/PricingSchema/GetOrder */
  getOrder(): Observable<RepeatedPricingDto[]> {
    return this.http.get<any[]>(`${this.baseUrl}/GetOrder`).pipe(
      map(rows => {
        if (!Array.isArray(rows)) throw new PricingContractError();
        const items = rows.map(row => this.normalizeItem(row));
        if (items.some(item => !item.id)) throw new PricingContractError();
        return items;
      }),
    );
  }

  /** Replace Exit Pricing order atomically via POST /api/PricingSchema/AddOrder (HTTP 204) */
  addOrder(orderSchema: { pricingSchemaId: string; count: number }[]): Observable<void> {
    const sanitized = orderSchema.map((entry) => ({
      pricingSchemaId: entry.pricingSchemaId,
      count: entry.count,
    }));
    const url = `${environment.baseUrl}/PricingSchema/AddOrder`;
    return this.http.post<void>(url, { orderSchema: sanitized });
  }

  private normalizeItem(raw: any): RepeatedPricingDto {
    return {
      id: String(raw?.id ?? raw?.Id ?? raw?.pricingSchemaId ?? raw?.PricingSchemaId ?? ''),
      name: String(raw?.name ?? raw?.Name ?? ''),
      price: Number(raw?.price ?? raw?.Price ?? 0),
      isRepeated: !!(raw?.isRepeated ?? raw?.IsRepeated),
      totalHours: raw?.totalHours ?? raw?.TotalHours ?? null,
      durationType: (raw?.durationType ?? raw?.DurationType ?? DurationType.Hours) as DurationType,
      pricingSchemeType: normalizePricingSchemeType(
        raw?.pricingSchemeType ?? raw?.PricingSchemeType,
      ),
      categoryId: raw?.categoryId ?? raw?.CategoryId ?? null,
      categoryName: raw?.categoryName ?? raw?.CategoryName ?? null,
      count: raw?.count ?? raw?.Count ?? raw?.order ?? raw?.Order ?? undefined,
    };
  }
}
