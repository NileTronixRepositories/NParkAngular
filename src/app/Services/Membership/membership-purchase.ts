import { HttpClient, HttpContext } from '@angular/common/http';
import { Observable, map, throwError } from 'rxjs';
import {
  MembershipPurchase,
  MembershipReceipt,
  RenewMembershipRequest,
  SubscriptionPlan,
} from '../../Domain/Membership/membership-finance.models';
import { SKIP_ERROR_TOAST } from '../../interceptors/Auth/error.interceptor';
import { generateRequestId } from './membership-date.util';

// Build once on confirmation. A retry must reuse this snapshot, even after a price change.
export function createMembershipPurchase(
  plan: SubscriptionPlan,
  paymentConfirmed: boolean,
): MembershipPurchase {
  return {
    requestId: generateRequestId(),
    pricingSchemeId: plan.id,
    expectedAmount: plan.price,
    expectedDurationType: plan.durationType,
    expectedDurationValue: plan.durationValue,
    paymentConfirmed: plan.price > 0 && paymentConfirmed,
  };
}

export function postMembershipPurchase(
  http: HttpClient,
  url: string,
  body: FormData | RenewMembershipRequest,
  skipErrorToast: boolean,
): Observable<MembershipReceipt> {
  const requestId = body instanceof FormData ? body.get('requestId') : body.requestId;
  if (
    typeof requestId !== 'string' ||
    !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(requestId) ||
    requestId === '00000000-0000-0000-0000-000000000000'
  ) {
    return throwError(() => new Error('Invalid membership request ID'));
  }

  const context = new HttpContext().set(SKIP_ERROR_TOAST, skipErrorToast);
  return http.post<MembershipReceipt>(url, body, { context }).pipe(
    map((receipt) => {
      // Keep the original operation pending if the server did not acknowledge this exact ID.
      if (receipt?.requestId?.toLowerCase() !== requestId.toLowerCase()) {
        throw new Error('Membership receipt does not match the submitted request');
      }
      return receipt;
    }),
  );
}
