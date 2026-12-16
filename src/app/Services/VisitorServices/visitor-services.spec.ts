import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { VisitorServices } from './visitor-services';

describe('VisitorServices', () => {
  let service: VisitorServices;

  beforeEach(() => {
    TestBed.configureTestingModule({providers: [provideHttpClient(), provideHttpClientTesting()]});
    service = TestBed.inject(VisitorServices);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('keeps a classified order flat and rejects an incompatible selection response', () => {
    const http = TestBed.inject(HttpTestingController);
    service.getOrder().subscribe(order => {
      expect(order[0].categoryName).toBe('Cars');
      expect(order[0].categoryId).toBe('cars');
    });
    http.expectOne(r => r.url.endsWith('/GetOrder')).flush([{ id: 'one', categoryId: 'cars', categoryName: 'Cars' }]);
    const error = jasmine.createSpy();
    service.getExitTree().subscribe({ error });
    http.expectOne(r => r.urlWithParams.endsWith('/GetRepeated?view=tree')).flush([]);
    expect(error).toHaveBeenCalledTimes(1);
    http.verify();
  });
});
