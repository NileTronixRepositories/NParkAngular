import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of, Subject } from 'rxjs';

import { RegistrationComponent } from './registration-component';
import { Registrationservice } from '../../Services/registration/registrationservice';
import { RegistrationTourService } from '../../Services/registration/registration-tour.service';
import { NfcReaderService } from '../../Services/registration/nfc-reader.service';
import { ScanHubService } from '../../Services/Gate/scan-hub.service';

describe('RegistrationComponent', () => {
  let component: RegistrationComponent;
  let fixture: ComponentFixture<RegistrationComponent>;

  beforeEach(async () => {
    const regSpy = jasmine.createSpyObj<Registrationservice>('Registrationservice', [
      'getAll',
      'getMemberships',
    ]);
    regSpy.getAll.and.returnValue(of([]));
    regSpy.getMemberships.and.returnValue(
      of({
        currentPage: 1,
        pageSize: 10,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
        data: [],
      }),
    );

    await TestBed.configureTestingModule({
      imports: [RegistrationComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Registrationservice, useValue: regSpy },
        { provide: RegistrationTourService, useValue: { startTour: () => {}, cancelTour: () => {} } },
        { provide: NfcReaderService, useValue: { readUID: async () => '' } },
        {
          provide: ScanHubService,
          useValue: { start: async () => {}, joinStation: () => {}, scan$: new Subject() },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RegistrationComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
