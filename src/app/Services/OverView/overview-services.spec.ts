import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { OverviewServices } from './overview-services';

describe('OverviewServices', () => {
  let service: OverviewServices;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(OverviewServices);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
