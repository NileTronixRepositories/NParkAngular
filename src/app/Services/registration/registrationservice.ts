import { EntranceLeaf, PricingTreeDto, indexPricingTree } from '../../Domain/Pricing/pricing-tree';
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
  CreateMembershipRequest,
  EnterPriceSchemaSelectionDto,
  MembershipProfile,
  MembershipReceipt,
  ParkingMembershipDto,
  SubscriptionPlan,
  UpdateMembershipRequest,
  normalizeOptionalCardNumber,
} from '../../Domain/registration/registration-model';
import { SKIP_ERROR_TOAST } from '../../interceptors/Auth/error.interceptor';
import { postMembershipPurchase } from '../Membership/membership-purchase';

@Injectable({
  providedIn: 'root',
})
export class Registrationservice {
  private pricingBase = `${environment.baseUrl}/PricingSchema`;
  private membershipsBase = `${environment.baseUrl}/ParkingMemberships`;

  constructor(private http: HttpClient) {}

  getSubscriptionTree() {
    return this.http.get<PricingTreeDto<SubscriptionPlan>>(`${this.pricingBase}/GetWithoudPagination`, {
      params: { view: 'tree' },
    }).pipe(map(tree => indexPricingTree(tree, PricingSchemeType.Subscription)));
  }

  getEntranceTree() {
    return this.http.get<PricingTreeDto<EntranceLeaf>>(`${this.pricingBase}/enter-price-schema-for-selection`, {
      params: { view: 'tree' },
    }).pipe(map(tree => indexPricingTree(tree, PricingSchemeType.Entrance)));
  }

  getAll(): Observable<SubscriptionPlan[]> {
    return this.http
      .get<SubscriptionPlan[]>(`${this.pricingBase}/GetWithoudPagination`)
      .pipe(
        map((rows) =>
          (rows ?? []).filter(
            (plan) =>
              !!plan?.id &&
              plan.pricingSchemeType === PricingSchemeType.Subscription &&
              Number.isFinite(plan.price) &&
              plan.price >= 0 &&
              [1, 2, 3].includes(plan.durationType) &&
              Number.isInteger(plan.durationValue) &&
              plan.durationValue > 0,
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
          .map(
            (item): EnterPriceSchemaSelectionDto => ({
              id: String(item?.id ?? item?.Id ?? ''),
              name: String(item?.name ?? item?.Name ?? ''),
              salary: Number(item?.salary ?? item?.Salary ?? item?.price ?? item?.Price ?? 0),
              pricingSchemeType: normalizePricingSchemeType(
                item?.pricingSchemeType ?? item?.PricingSchemeType,
              ),
            }),
          )
          .filter((item) => !!item.id && item.pricingSchemeType === PricingSchemeType.Entrance),
      ),
    );
  }

  addMembership(
    request: CreateMembershipRequest,
    skipErrorToast = false,
  ): Observable<MembershipReceipt> {
    const form = this.profileForm(request, 'vehicleImage');
    form.set('requestId', request.requestId);
    form.set('pricingSchemeId', request.pricingSchemeId);
    form.set('expectedAmount', String(request.expectedAmount));
    form.set('expectedDurationType', String(request.expectedDurationType));
    form.set('expectedDurationValue', String(request.expectedDurationValue));
    form.set('paymentConfirmed', String(request.paymentConfirmed));
    return postMembershipPurchase(this.http, `${this.membershipsBase}/Add`, form, skipErrorToast);
  }

  getMemberships(
    pageNumber = 1,
    pageSize = 10,
    searchText?: string | null,
  ): Observable<PagedResult<ParkingMembershipDto>> {
    let params = new HttpParams()
      .set('pageNumber', String(pageNumber))
      .set('pageSize', String(pageSize));
    const trimmedSearch = typeof searchText === 'string' ? searchText.trim() : '';
    if (trimmedSearch) {
      params = params.set('searchText', trimmedSearch);
    }
    return this.http
      .get<PagedResult<ParkingMembershipDto>>(`${this.membershipsBase}/GetAll`, {
        params,
      })
      .pipe(
        map((res) => ({
          ...res,
          data: Array.isArray(res?.data)
            ? res.data.map((row) => ({
                ...row,
                cardNumber: normalizeOptionalCardNumber(row?.cardNumber),
              }))
            : [],
        })),
      );
  }

  updateMembership(request: UpdateMembershipRequest, skipErrorToast = false): Observable<void> {
    const form = this.profileForm(request, 'newVehicleImages');
    form.set('id', request.id);
    for (const id of request.removeAttachmentIds) form.append('removeAttachmentIds', id);

    const context = new HttpContext().set(SKIP_ERROR_TOAST, skipErrorToast);
    return this.http.put<void>(this.membershipsBase, form, { context });
  }

  private profileForm(
    profile: MembershipProfile,
    fileKey: 'vehicleImage' | 'newVehicleImages',
  ): FormData {
    const form = new FormData();
    form.set('name', profile.memberName);
    form.set('phone', profile.phone);
    form.set('nationalId', profile.nationalId);
    form.set('vehicleNumber', profile.vehicleNumber);
    const normalizedCard = normalizeOptionalCardNumber(profile.cardNumber);
    if (normalizedCard !== null) {
      form.set('cardNumber', normalizedCard);
    }
    for (const file of profile.files) form.append(fileKey, file);
    return form;
  }
}
