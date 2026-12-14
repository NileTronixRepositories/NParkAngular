import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { Registrationservice } from './registrationservice';

describe('Registrationservice', () => {
  let service: Registrationservice;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(Registrationservice);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
