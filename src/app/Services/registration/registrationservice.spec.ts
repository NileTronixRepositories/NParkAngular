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

  it('omits cardNumber for cardless creation/update, preserves leading zeros & casing, and supports server-side searchText', () => {
    const purchase = createMembershipPurchase(plan, false);
    service.addMembership({ ...profile, cardNumber: '   ', ...purchase }).subscribe();
    const createReq = http.expectOne({ method: 'POST', url: `${url}/Add` });
    expect((createReq.request.body as FormData).has('cardNumber')).toBeFalse();
    createReq.flush({ requestId: purchase.requestId });

    const purchase2 = createMembershipPurchase(plan, false);
    service.addMembership({ ...profile, cardNumber: ' 000017aB ', ...purchase2 }).subscribe();
    const createWithCard = http.expectOne({ method: 'POST', url: `${url}/Add` });
    expect((createWithCard.request.body as FormData).get('cardNumber')).toBe('000017aB');
    createWithCard.flush({ requestId: purchase2.requestId });

    service
      .updateMembership({ ...profile, cardNumber: null, id: 'member', removeAttachmentIds: [] })
      .subscribe();
    const updateReq = http.expectOne({ method: 'PUT', url });
    expect((updateReq.request.body as FormData).has('cardNumber')).toBeFalse();
    updateReq.flush(null, { status: 204, statusText: 'No Content' });

    service.getMemberships(1, 10, ' 000017 ').subscribe((res) => {
      expect(res.data[0].cardNumber).toBeNull();
    });
    const searchReq = http.expectOne((r) => r.url === `${url}/GetAll`);
    expect(searchReq.request.params.get('searchText')).toBe('000017');
    expect(searchReq.request.params.get('pageNumber')).toBe('1');
    expect(searchReq.request.params.get('pageSize')).toBe('10');
    searchReq.flush({
      currentPage: 1,
      pageSize: 10,
      totalItems: 1,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
      data: [{ id: 'm-1', name: 'Sample', cardNumber: '' }],
    });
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

  it('loads each tree once and resolves duplicate names by parent and leaf IDs', () => {
    service.getSubscriptionTree().subscribe(tree => {
      expect(tree.byId.get(plan.id)?.price).toBe(0);
      expect(tree.parentById.get('second')?.name).toBe('Military');
      expect(tree.leaves.length).toBe(2);
    });
    http.expectOne(r => r.urlWithParams.endsWith('/GetWithoudPagination?view=tree')).flush({
      pricingSchemeType: 2, standaloneSchemes: [], categories: [
        { id: 'a', name: 'Civilian', children: [plan] },
        { id: 'b', name: 'Military', children: [{ ...plan, id: 'second' }] },
      ],
    });
    service.getEntranceTree().subscribe(tree => expect(tree.leaves.length).toBe(0));
    http.expectOne(r => r.urlWithParams.endsWith('/enter-price-schema-for-selection?view=tree')).flush({
      pricingSchemeType: 1, standaloneSchemes: [], categories: [],
    });
  });

  it('fails the entire tree for flat, nested, duplicate, mismatched or invalid financial data', () => {
    const group = { id: 'group', name: 'G', children: [plan] };
    const tree = { pricingSchemeType: 2, standaloneSchemes: [], categories: [group] };
    for (const bad of [[], {}, { ...tree, pricingSchemeType: 1 }, { ...tree, standaloneSchemes: [plan] },
      ...[{ price: -1 }, { durationValue: 0 }, { durationType: 4 }, { id: '' }, { id: 'group' },
        { children: [] }, { pricingSchemeType: 3 }].map(values =>
          ({ ...tree, categories: [{ ...group, children: [{ ...plan, ...values }] }] }))]) {
      const error = jasmine.createSpy();
      service.getSubscriptionTree().subscribe({ error });
      http.expectOne(r => r.urlWithParams.endsWith('?view=tree')).flush(bad);
      expect(error).toHaveBeenCalledTimes(1);
    }
  });
});
