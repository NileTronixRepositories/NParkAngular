import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { OverviewServices } from './overview-services';

describe('OverviewServices', () => {
  let service: OverviewServices;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OverviewServices);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('preserves pricingCategoryId and pricingCategoryName on active, inactive, and expiring membership reports (HPR-FE-T61)', () => {
    const sampleRow = {
      id: 'm-1',
      name: 'Member 1',
      phone: '01000000001',
      nationalId: '10000000000001',
      vehicleNumber: 'ABC 123',
      cardNumber: 'CARD-1',
      pricingSchemeId: 'p-1',
      pricingSchemeName: 'Monthly',
      pricingCategoryId: 'c-1',
      pricingCategoryName: 'Civilian',
      createdAt: '2026-12-01T10:00:00',
      endDate: '2026-12-31T10:00:00',
    };

    service.getActiveMemberships().subscribe((rows) => {
      expect(rows[0].pricingCategoryName).toBe('Civilian');
      expect(rows[0].pricingCategoryId).toBe('c-1');
    });
    http.expectOne((r) => r.url.endsWith('/ParkingMemberships/GetActiveMembership')).flush([sampleRow]);

    service.getInactiveMemberships().subscribe((rows) => {
      expect(rows[0].pricingCategoryName).toBeNull();
    });
    http
      .expectOne((r) => r.url.endsWith('/ParkingMemberships/GetInactiveMembership'))
      .flush([{ ...sampleRow, pricingCategoryId: null, pricingCategoryName: null }]);

    service.getMembershipsExpireNextSevenDays().subscribe((rows) => {
      expect(rows[0].pricingCategoryName).toBe('Civilian');
    });
    http
      .expectOne((r) => r.url.endsWith('/ParkingMemberships/GetMembershipExpireNextSevenDays'))
      .flush([sampleRow]);
  });
});
