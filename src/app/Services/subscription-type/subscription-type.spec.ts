import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { SubscriptionType } from './subscription-type';

describe('SubscriptionType', () => {
  let service: SubscriptionType;

  beforeEach(() => {
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    service = TestBed.inject(SubscriptionType);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('lists by numeric type and writes only the allowed category fields', () => {
    const http = TestBed.inject(HttpTestingController);
    const category = { id: 'parent', name: '  Cars ', pricingSchemeType: 1, childrenCount: 3 };
    service.listCategories(1).subscribe();
    http.expectOne(r => r.urlWithParams.endsWith('/PricingSchemeCategory/GetAll?pricingSchemeType=1')).flush([]);
    for (const pricingSchemeType of [1, 2, 3]) {
      service.createCategory({ ...category, pricingSchemeType }).subscribe();
      const add = http.expectOne(r => r.url.endsWith('/PricingSchemeCategory/Add'));
      expect(add.request.method).toBe('POST');
      expect(add.request.body).toEqual({ name: 'Cars', pricingSchemeType });
      add.flush(category);
    }
    service.renameCategory(category).subscribe();
    const rename = http.expectOne(r => r.url.endsWith('/PricingSchemeCategory/Update'));
    expect(rename.request.method).toBe('PUT');
    expect(rename.request.body).toEqual({ id: 'parent', name: 'Cars' });
    rename.flush(null);
    service.deleteCategory(category.id).subscribe();
    http.expectOne(r => r.method === 'DELETE' && r.urlWithParams.endsWith('/PricingSchemeCategory/Delete?Id=parent')).flush(null);
    http.verify();
  });

  it('forwards each create assignment and distinguishes preserve, move and remove on every update', () => {
    const http = TestBed.inject(HttpTestingController);
    const categoryId = '10000000-0000-4000-8000-000000000001';
    const name = 'Standard';
    const price = 20;
    const common = { categoryId, name, price };
    const plan = { ...common, pricingSchemeType: 2, durationType: 1, totalDays: 30,
      startTime: '00:00', endTime: '23:59' } as const;
    const exit = { ...common, pricingSchemeType: 3, durationType: 2, totalHours: 1 } as const;
    service.createEnterPriceSchema({ name, salary: price, categoryId }).subscribe(result =>
      expect(result.categoryName).toBe('Cars'));
    const enter = http.expectOne(r => r.url.endsWith('/create-enter-pricing-schema'));
    expect(enter.request.body).toEqual({ name, salary: price, categoryId });
    enter.flush({ name, salary: price, categoryId, categoryName: 'Cars' });
    for (const dto of [plan, exit]) {
      service.add(dto).subscribe();
      const add = http.expectOne(r => r.url.endsWith('/PricingSchema/Add'));
      expect(add.request.body.categoryId).toBe(categoryId);
      add.flush(null);
    }
    for (const dto of [plan, exit, { name, price, pricingSchemeType: 1 } as const]) {
      for (const assignment of [undefined, categoryId, null]) {
        service.update({ ...dto, id: 'leaf', categoryId: assignment }).subscribe();
        const update = http.expectOne(r => r.url.endsWith('/PricingSchema/Update'));
        const body = update.request.body;
        expect(body.price).toBe(price);
        expect('categoryId' in body).toBe(assignment !== undefined);
        expect(body.categoryId).toBe(assignment);
        update.flush(null);
      }
    }
    http.verify();
  });

  it('combines paging, type and search with exactly one classification filter', () => {
    const http = TestBed.inject(HttpTestingController);
    for (const parent of ['standalone', 'cars']) {
      service.list(3, 5, ' Car ', 1, parent).subscribe(result =>
        expect(result.data[0].categoryName).toBe('Cars'));
      const req = http.expectOne(r => r.url.endsWith('/PricingSchema/GetAll'));
      const params = req.request.params;
      expect(params.get('PageNumber')).toBe('3');
      expect(params.get('PageSize')).toBe('5');
      expect(params.get('SearchText')).toBe('Car');
      expect(params.get('pricingSchemeType')).toBe('1');
      expect(params.get('categoryId')).toBe(parent === 'cars' ? 'cars' : null);
      expect(params.get('standaloneOnly')).toBe(parent === 'standalone' ? 'true' : null);
      req.flush({ data: [{ categoryId: 'cars', categoryName: 'Cars' }] });
    }
    http.verify();
  });
});
