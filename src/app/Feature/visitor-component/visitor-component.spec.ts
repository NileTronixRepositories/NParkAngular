import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AuthService } from '../../Services/Auth/auth-service';
import { VisitorTourService } from '../../Services/VisitorServices/visitor-tour.service';
import { VisitorComponent } from './visitor-component';

describe('VisitorComponent', () => {
  let component: VisitorComponent;
  let fixture: ComponentFixture<VisitorComponent>;
  let http: HttpTestingController;

  const exitTreePayload = {
    pricingSchemeType: 3,
    categories: [
      {
        id: 'cat-civ-exit',
        name: 'Civilian',
        children: [
          {
            id: 'exit-civ-1',
            name: 'First Hour',
            price: 20,
            durationType: 2,
            totalHours: 1,
            isRepeated: true,
            pricingSchemeType: 3,
          },
        ],
      },
      {
        id: 'cat-mil-exit',
        name: 'Military',
        children: [
          {
            id: 'exit-mil-1',
            name: 'First Hour',
            price: 10,
            durationType: 2,
            totalHours: 1,
            isRepeated: true,
            pricingSchemeType: 3,
          },
        ],
      },
    ],
    standaloneSchemes: [
      {
        id: 'exit-vip-1',
        name: 'VIP Flat',
        price: 50,
        durationType: 2,
        totalHours: 2,
        isRepeated: true,
        pricingSchemeType: 3,
      },
    ],
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { hasPermission: () => true } },
        { provide: VisitorTourService, useValue: { startTour: () => {}, cancelTour: () => {} } },
      ],
      imports: [VisitorComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(VisitorComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
  });

  it('should create and load grouped exit tree and flat saved order independently (HPR-FE-T52/T53)', () => {
    http.expectOne((r) => r.urlWithParams.endsWith('/PricingSchema/GetRepeated?view=tree')).flush(exitTreePayload);
    http.expectOne((r) => r.url.endsWith('/PricingSchema/GetOrder')).flush([
      {
        id: 'exit-civ-1',
        name: 'First Hour',
        categoryId: 'cat-civ-exit',
        categoryName: 'Civilian',
        pricingSchemeType: 3,
        price: 20,
        durationType: 2,
        totalHours: 1,
        isRepeated: true,
        count: 1,
      },
    ]);
    fixture.detectChanges();

    expect(component).toBeTruthy();
    expect(component.picked().length).toBe(1);
    expect(component.label(component.picked()[0])).toBe('Civilian / First Hour');
  });

  it('expands categories locally with zero HTTP calls and builds one flat global order across categories and standalone tiers (HPR-FE-T54..T58)', () => {
    http.expectOne((r) => r.urlWithParams.endsWith('/PricingSchema/GetRepeated?view=tree')).flush(exitTreePayload);
    http.expectOne((r) => r.url.endsWith('/PricingSchema/GetOrder')).flush([]);
    fixture.detectChanges();

    // Expand both parent categories in DOM -> zero HTTP requests, zero order mutations
    const headers = Array.from(
      fixture.nativeElement.querySelectorAll('button[aria-expanded]'),
    ) as HTMLButtonElement[];
    expect(headers.length).toBe(2);
    headers[0].click();
    headers[1].click();
    fixture.detectChanges();
    http.expectNone(() => true);
    expect(component.picked().length).toBe(0);

    // Add leaves from Civilian, Military, and Standalone into ONE global sequence
    component.addToPicked('exit-civ-1');
    component.addToPicked('exit-mil-1');
    component.addToPicked('exit-vip-1');
    // Attempting to add a category ID is ignored
    component.addToPicked('cat-civ-exit');
    fixture.detectChanges();

    expect(component.picked().map((p) => p.id)).toEqual(['exit-civ-1', 'exit-mil-1', 'exit-vip-1']);
    expect(component.picked().map((p) => component.label(p))).toEqual([
      'Civilian / First Hour',
      'Military / First Hour',
      'VIP Flat',
    ]);

    // Reorder positions: move index 2 -> index 0
    component.dropReorder({ previousIndex: 2, currentIndex: 0 } as any);
    expect(component.picked().map((p) => p.id)).toEqual(['exit-vip-1', 'exit-civ-1', 'exit-mil-1']);

    // Save global order -> sends distinct positive counts 1, 2, 3 with leaf IDs only
    component.submitOrder();
    const saveReq = http.expectOne((r) => r.url.endsWith('/PricingSchema/AddOrder'));
    expect(saveReq.request.method).toBe('POST');
    expect(saveReq.request.body).toEqual({
      orderSchema: [
        { pricingSchemaId: 'exit-vip-1', count: 1 },
        { pricingSchemaId: 'exit-civ-1', count: 2 },
        { pricingSchemaId: 'exit-mil-1', count: 3 },
      ],
    });
    saveReq.flush(null);
    http.expectOne((r) => r.url.endsWith('/PricingSchema/GetOrder')).flush([]);
  });

  it('surfaces an explicit compatibility error and locks save when tree response is incompatible (HPR-FE-T68)', () => {
    http.expectOne((r) => r.urlWithParams.endsWith('/PricingSchema/GetRepeated?view=tree')).flush([]);
    http.expectOne((r) => r.url.endsWith('/PricingSchema/GetOrder')).flush([]);
    fixture.detectChanges();

    expect(component.error()).toBeTruthy();
    expect(component.locked()).toBeTrue();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain(component.error()!);
  });
});
