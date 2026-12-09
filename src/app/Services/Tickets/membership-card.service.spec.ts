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
