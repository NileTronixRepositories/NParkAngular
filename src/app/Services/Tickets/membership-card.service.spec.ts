import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../Shared/environment/environment';
import { MembershipCardService } from './membership-card.service';

describe('MembershipCardService vehicle lookup', () => {
  let service: MembershipCardService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(MembershipCardService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('rejects a missing membership decision instead of approving visitor entry', () => {
    const result = jasmine.createSpy('result');
    const error = jasmine.createSpy('error');
    service.isMembership('ABC123').subscribe({ next: result, error });
    http.expectOne((req) => req.url.endsWith('/ParkingMemberships/IsMemberShip')).flush({});
    expect(result).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('keeps an expired membership and only the four authorized display fields', () => {
    const summary = { name: 'عميل', vehicleNumber: 'أ ب ج 123', cardNumber: '00079', endDate: '2020-01-30T23:59:59' };
    service.isMembership('أ ب ج 123').subscribe(r => {
      expect(r.summary).toEqual(summary);
      expect(r.isExist).toBeTrue();
    });
    http.expectOne(r => r.url.endsWith('IsMemberShip')).flush({
      isExist: true, summary: { ...summary, phone: 'unused', nationalId: 'unused' },
    });
  });

  it('keeps ambiguous membership and rejects strings as boolean decisions', () => {
    service.isMembership('ABC').subscribe(r => {
      expect(r.isExist).toBeTrue();
      expect(r.summary).toBeNull();
    });
    http.expectOne(r => r.url.endsWith('IsMemberShip')).flush({ isExist: true, summary: null });
    const rejected = jasmine.createSpy();
    service.isMembership('ABC').subscribe({ error: rejected });
    http.expectOne(r => r.url.endsWith('IsMemberShip')).flush({ isExist: 'false' });
    expect(rejected).toHaveBeenCalled();
  });

  for (const plate of [
    'ABC123',
    'A B C 123',
    'abc123',
    'S-UB101',
    'أبج123',
    'أ ب ج 123',
    'ابج123',
    'أبج١٢٣',
    'AB\u200cC123',
    '\uFEFFABC123',
  ]) {
    it(`passes ${JSON.stringify(plate)} unchanged to the vehicle-only endpoint`, () => {
      const result = jasmine.createSpy('membership result');
      service.isMembership(plate).subscribe(result);

      const request = http.expectOne(
        (req) => req.url === `${environment.baseUrl}/ParkingMemberships/IsMemberShip`,
      );
      expect(request.request.params.get('VehicleNumber')).toBe(plate);
      request.flush({ IsExist: false });
      expect(result).toHaveBeenCalledWith(jasmine.objectContaining({ isExist: false }));
    });
  }
});
