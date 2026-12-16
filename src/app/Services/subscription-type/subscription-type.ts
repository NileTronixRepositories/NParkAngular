import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../Shared/environment/environment';
import { normalizePricingSchemeType } from '../../Domain/Pricing/pricing-scheme.models';
import {
  CategoryAssignment,
  PricingCategoryDto,
  CreatePricingCategoryRequest,
  UpdatePricingCategoryRequest,
  CreateEnterPricingSchemaRequest,
  CreateEnterPricingSchemaResponse,
  DurationType,
  PricingSchemaAddDto,
  PricingSchemaRow,
  PricingSchemaUpdateRequest,
  PricingSchemeType,
  SubscriptionPricingSchemaAddDto,
} from '../../Domain/Subscription-type/subscription-type.models';
import { PagedResult } from '../../Domain/PageResult/PagedResult';

type ApiListResponse<T> = T[] | { items: T[] } | { data: T[] };

@Injectable({ providedIn: 'root' })
export class SubscriptionType {
  private base = `${environment.baseUrl}/PricingSchema`;

  private categories = `${environment.baseUrl}/PricingSchemeCategory`;

  constructor(private http: HttpClient) {}

  listCategories(pricingSchemeType?: PricingSchemeType) {
    const params = new HttpParams();
    return this.http.get<PricingCategoryDto[]>(`${this.categories}/GetAll`, {
      params: pricingSchemeType === undefined ? params : params.set('pricingSchemeType', pricingSchemeType),
    });
  }

  createCategory({ name, pricingSchemeType }: CreatePricingCategoryRequest) {
    return this.http.post<PricingCategoryDto>(`${this.categories}/Add`, { name: name.trim(), pricingSchemeType });
  }

  renameCategory({ id, name }: UpdatePricingCategoryRequest) {
    return this.http.put<void>(`${this.categories}/Update`, { id, name: name.trim() });
  }

  deleteCategory(Id: string) {
    return this.http.delete<void>(`${this.categories}/Delete`, { params: { Id } });
  }

  private assignment({ categoryId }: CategoryAssignment): CategoryAssignment {
    return categoryId === undefined ? {} : { categoryId };
  }

  list(
    page = 1,
    pageSize = 10,
    q = '',
    pricingSchemeType?: PricingSchemeType | null,
    parent?: string | null,
  ): Observable<PagedResult<PricingSchemaRow>> {
    let params = new HttpParams().set('PageNumber', String(page)).set('PageSize', String(pageSize));

    if (parent === 'standalone') params = params.set('standaloneOnly', true);
    else if (parent) params = params.set('categoryId', parent);

    const searchText = (q ?? '').trim();
    if (searchText) {
      params = params.set('SearchText', searchText);
    }

    if (pricingSchemeType !== null && pricingSchemeType !== undefined) {
      params = params.set('pricingSchemeType', String(pricingSchemeType));
    }

    return this.http
      .get<ApiListResponse<PricingSchemaRow> | any>(`${this.base}/GetAll`, {
        params,
        headers: { 'Cache-Control': 'no-cache' },
      })
      .pipe(
        map((res: any) => {
          const data: PricingSchemaRow[] = (res?.data ?? res?.items ?? res ?? []).map((item: any) =>
            this.normalizeRow(item),
          );
          return {
            currentPage: res?.currentPage ?? page,
            pageSize: res?.pageSize ?? pageSize,
            totalPages: res?.totalPages ?? 1,
            totalItems: res?.totalItems ?? data.length ?? 0,
            data,
            hasPreviousPage: !!res?.hasPreviousPage,
            hasNextPage: !!res?.hasNextPage,
          } as PagedResult<PricingSchemaRow>;
        }),
      );
  }

  private toHms(t?: string | null): string | null {
    if (!t) return null;
    const trimmed = String(t).trim();
    if (/^\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
    if (/^\d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
    return null;
  }

  private static DAY_DEFAULT = '00:00:00';
  private static DAY_END = '23:59:59';

  add(dto: PricingSchemaAddDto): Observable<void> {
    return this.http.post<void>(`${this.base}/Add`, this.buildPayload(dto));
  }

  update(dto: PricingSchemaUpdateRequest): Observable<void> {
    const fields = dto.pricingSchemeType === PricingSchemeType.Entrance
      ? { ...this.assignment(dto), name: dto.name.trim(), price: Number(dto.price),
          pricingSchemeType: dto.pricingSchemeType, isEnterPriceSchema: true }
      : this.buildPayload(dto);
    return this.http.put<void>(`${this.base}/Update`, { id: dto.id, ...fields });
  }

  private buildPayload(dto: PricingSchemaAddDto): PricingSchemaAddDto {
    if (dto.pricingSchemeType === PricingSchemeType.Subscription) return this.buildSubscriptionPayload(dto);
    return {
      ...this.assignment(dto),
      name: dto.name.trim(),
      pricingSchemeType: PricingSchemeType.Exit,
      durationType: DurationType.Hours,
      totalHours: Number(dto.totalHours),
      price: Number(dto.price),
      isRepeated: true,
      isEnterPriceSchema: false,
    };
  }

  createEnterPriceSchema(
    request: CreateEnterPricingSchemaRequest,
  ): Observable<CreateEnterPricingSchemaResponse> {
    const payload: CreateEnterPricingSchemaRequest = {
      ...this.assignment(request),
      name: (request.name ?? '').trim(),
      salary: Number(request.salary ?? 0),
    };

    return this.http
      .post<CreateEnterPricingSchemaResponse>(`${this.base}/create-enter-pricing-schema`, payload)
      .pipe(map((res: any) => this.normalizeEnterResponse(res)));
  }

  delete(id: string): Observable<void> {
    const sid = String(id).trim();
    return this.http.delete<void>(`${this.base}/Delete`, {
      params: new HttpParams().set('Id', sid),
    });
  }

  private buildSubscriptionPayload(
    dto: SubscriptionPricingSchemaAddDto,
  ): SubscriptionPricingSchemaAddDto {
    const isDays = dto.durationType === DurationType.Days;
    const isHours = dto.durationType === DurationType.Hours;

    const payload: SubscriptionPricingSchemaAddDto = {
      ...this.assignment(dto),
      name: (dto.name ?? '').trim(),
      pricingSchemeType: PricingSchemeType.Subscription,
      durationType: dto.durationType,
      price: Number(dto.price ?? 0),
      startTime: this.toHms(dto.startTime) ?? SubscriptionType.DAY_DEFAULT,
      endTime: this.toHms(dto.endTime) ?? SubscriptionType.DAY_END,
      isRepeated: false,
      isEnterPriceSchema: false,
    };

    if (isDays) {
      payload.totalDays = Number(dto.totalDays ?? 0);
    } else if (isHours) {
      payload.totalHours = Number(dto.totalHours ?? 0);
    }

    return payload;
  }

  private normalizeRow(row: any): PricingSchemaRow {
    return {
      categoryId: row?.categoryId ?? row?.CategoryId ?? null,
      categoryName: row?.categoryName ?? row?.CategoryName ?? null,
      id: row?.id ?? row?.Id ?? '',
      name: row?.name ?? row?.Name ?? '',
      pricingSchemeType: normalizePricingSchemeType(
        row?.pricingSchemeType ?? row?.PricingSchemeType,
      ),
      durationType: row?.durationType ?? row?.DurationType ?? DurationType.Days,
      startTime: row?.startTime ?? row?.StartTime ?? null,
      endTime: row?.endTime ?? row?.EndTime ?? null,
      price: Number(row?.price ?? row?.Price ?? row?.salary ?? row?.Salary ?? 0),
      isRepeated: !!(row?.isRepeated ?? row?.IsRepeated),
      totalDays: row?.totalDays ?? row?.TotalDays ?? null,
      totalHours: row?.totalHours ?? row?.TotalHours ?? null,
      isEnterPriceSchema: !!(row?.isEnterPriceSchema ?? row?.IsEnterPriceSchema),
    };
  }

  private normalizeEnterResponse(res: any): CreateEnterPricingSchemaResponse {
    return {
      categoryId: res?.categoryId ?? res?.CategoryId ?? null,
      categoryName: res?.categoryName ?? res?.CategoryName ?? null,
      id: res?.id ?? res?.Id ?? '',
      name: res?.name ?? res?.Name ?? '',
      salary: Number(res?.salary ?? res?.Salary ?? 0),
      isEnterPriceSchema: !!(res?.isEnterPriceSchema ?? res?.IsEnterPriceSchema),
      pricingSchemeType: normalizePricingSchemeType(
        res?.pricingSchemeType ?? res?.PricingSchemeType,
      ),
    };
  }
}
