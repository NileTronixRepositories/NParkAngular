import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { environment } from '../../Shared/environment/environment';
import { MembershipFinanceService } from '../Membership/membership-finance.service';
import { createMembershipPurchase } from '../Membership/membership-purchase';
import { Registrationservice } from './registrationservice';

describe('Registrationservice', () => {
  let service: Registrationservice;
  let http: HttpTestingController;
  const url = `${environment.baseUrl}/ParkingMemberships`;
  const profile = {
    memberName: 'Test Member',
    phone: '01000000001',
    nationalId: '10000000000001',
    vehicleNumber: 'ABC 1234',
    cardNumber: 'CARD1',
    files: [new File(['front'], 'front.jpg'), new File(['back'], 'back.png')],
  };
  const plan = {
    id: '8bae59fb-66bb-4e21-a22b-d95343f92240',
    name: 'Free',
    pricingSchemeType: 2,
    price: 0,
    durationType: 2 as const,
    durationValue: 4,
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(Registrationservice);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends a free purchase with one UUID, zero amount and ordered files', () => {
    const purchase = createMembershipPurchase(plan, true);
    service.addMembership({ ...profile, ...purchase }).subscribe();
    const req = http.expectOne({ method: 'POST', url: `${url}/Add` });
    const form: FormData = req.request.body;
    expect(form.getAll('requestId')).toEqual([purchase.requestId]);
    expect(form.get('expectedAmount')).toBe('0');
    expect(form.get('paymentConfirmed')).toBe('false');
    expect(form.getAll('vehicleImage')).toEqual(profile.files);
    req.flush({ requestId: purchase.requestId });
  });

  it('rejects empty and invalid IDs before sending a purchase', () => {
    const purchase = createMembershipPurchase(plan, false);
    for (const requestId of ['', 'undefined', '00000000-0000-0000-0000-000000000000']) {
      const error = jasmine.createSpy();
      service.addMembership({ ...profile, ...purchase, requestId }).subscribe({ error });
      expect(error).toHaveBeenCalledTimes(1);
    }
    http.expectNone(`${url}/Add`);
  });

  it('updates only the profile and attachment changes', () => {
    const removeAttachmentIds = ['old-front', 'old-back'];
    service.updateMembership({ ...profile, id: 'member', removeAttachmentIds }).subscribe();
    const req = http.expectOne({ method: 'PUT', url });
    const form: FormData = req.request.body;
    expect([...new Set(form.keys())].sort()).toEqual([
      'cardNumber',
      'id',
      'name',
      'nationalId',
      'newVehicleImages',
      'phone',
      'removeAttachmentIds',
      'vehicleNumber',
    ]);
    expect(form.getAll('newVehicleImages')).toEqual(profile.files);
    expect(form.getAll('removeAttachmentIds')).toEqual(removeAttachmentIds);
    req.flush(null, { status: 204, statusText: 'No Content' });
  });

  it('renews with JSON and the exact expiration, rejecting a receipt without requestId', () => {
    const purchase = createMembershipPurchase({ ...plan, price: 125.5 }, true);
    const expectedEndDate = '2026-12-31T12:00:00.1234567';
    const error = jasmine.createSpy();
    TestBed.inject(MembershipFinanceService)
      .renewMembership('member', { ...purchase, expectedEndDate })
      .subscribe({ error });
    const req = http.expectOne({ method: 'POST', url: `${url}/member/Renew` });
    expect(req.request.body).toEqual({
      requestId: purchase.requestId,
      pricingSchemeId: plan.id,
      expectedAmount: 125.5,
      expectedDurationType: 2,
      expectedDurationValue: 4,
      paymentConfirmed: true,
      expectedEndDate,
    });
    req.flush({});
    expect(error).toHaveBeenCalledTimes(1);
  });
});
