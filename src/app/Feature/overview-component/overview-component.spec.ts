import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of, Subject } from 'rxjs';

import { OverviewComponent } from './overview-component';
import { OverviewServices } from '../../Services/OverView/overview-services';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { OverviewTourService } from '../../Services/OverView/overview-tour.service';

describe('OverviewComponent', () => {
  let component: OverviewComponent;
  let fixture: ComponentFixture<OverviewComponent>;
  let overviewSpy: jasmine.SpyObj<OverviewServices>;

  beforeEach(async () => {
    overviewSpy = jasmine.createSpyObj<OverviewServices>('OverviewServices', [
      'getDashboard',
      'getTicketsInsidePark',
      'getActiveMemberships',
      'getInactiveMemberships',
      'getMembershipsExpireNextSevenDays',
    ]);
    overviewSpy.getDashboard.and.returnValue(of({} as any));
    overviewSpy.getTicketsInsidePark.and.returnValue(of([]));
    overviewSpy.getActiveMemberships.and.returnValue(of([]));
    overviewSpy.getInactiveMemberships.and.returnValue(of([]));
    overviewSpy.getMembershipsExpireNextSevenDays.and.returnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [OverviewComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: OverviewServices, useValue: overviewSpy },
        {
          provide: DashboardHubService,
          useValue: {
            start: async () => {},
            stop: () => {},
            ticketAdded$: new Subject(),
            ticketExited$: new Subject(),
            gateOperationStatusChanged$: new Subject(),
          },
        },
        { provide: OverviewTourService, useValue: { startTour: () => {}, cancelTour: () => {} } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(OverviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('formats current category labels for categorized, standalone, and legacy membership reports (HPR-FE-T61/T62/T64)', () => {
    expect(
      component.currentPlanLabel({
        pricingSchemeId: 'plan-1',
        pricingSchemeName: 'Monthly',
        pricingCategoryId: 'cat-1',
        pricingCategoryName: 'Civilian',
      }),
    ).toBe('Civilian / Monthly');

    expect(
      component.currentPlanLabel({
        pricingSchemeId: 'plan-2',
        pricingSchemeName: 'VIP Annual',
        pricingCategoryId: null,
        pricingCategoryName: null,
      }),
    ).toBe('VIP Annual');

    // Older backend response without pricingCategoryName falls back safely
    expect(
      component.currentPlanLabel({
        pricingSchemeId: 'plan-3',
        pricingSchemeName: 'Legacy Plan',
      }),
    ).toBe('Legacy Plan');
  });
});
