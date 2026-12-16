import { indexPricingTree, ExitLeaf } from '../../Domain/Pricing/pricing-tree';
import { AuthService } from '../Auth/auth-service';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { of, throwError } from 'rxjs';

import {
  PricingSchemeType,
  isValidPricingSchemeType,
  normalizePricingSchemeType,
} from '../../Domain/Pricing/pricing-scheme.models';
import { DurationType } from '../../Domain/Subscription-type/subscription-type.models';
import {
  PriceType,
  PrintType,
  VehiclePassengerData,
} from '../../Domain/parking-config/parking-config.model';
import { Configurationervices } from '../configuration/configurationervices';
import { SubscriptionType } from './subscription-type';
import { Registrationservice } from '../registration/registrationservice';
import { VisitorServices } from '../VisitorServices/visitor-services';
import { ErrorExtractorService } from '../Shared/error-extractor.service';
import { ToastServices } from '../Toster/toast-services';
import { LanguageService } from '../i18n/language-service';
import { AltaeriffaComponent } from '../../Feature/Altaeriffa-component/Altaeriffa-component';
import { AltaeriffaTourService } from '../AltaeriffaTour/Altaeriffa-tour.service';
import { VisitorComponent } from '../../Feature/visitor-component/visitor-component';
import { VisitorTourService } from '../VisitorServices/visitor-tour.service';
import { environment } from '../../Shared/environment/environment';

describe('Pricing System Separation & Configuration Integration', () => {
  let httpMock: HttpTestingController;
  let configSvc: Configurationervices;
  let pricingSvc: SubscriptionType;
  let registrationSvc: Registrationservice;
  let visitorSvc: VisitorServices;
  let errorExtractor: ErrorExtractorService;
  let toastSvc: ToastServices;
  let langSvc: LanguageService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    httpMock = TestBed.inject(HttpTestingController);
    configSvc = TestBed.inject(Configurationervices);
    pricingSvc = TestBed.inject(SubscriptionType);
    registrationSvc = TestBed.inject(Registrationservice);
    visitorSvc = TestBed.inject(VisitorServices);
    errorExtractor = TestBed.inject(ErrorExtractorService);
    toastSvc = TestBed.inject(ToastServices);
    langSvc = TestBed.inject(LanguageService);
  });

  afterEach(() => {
    httpMock.verify();
  });

  // ===== Shared Models =====
  it('normalizes PricingSchemeType safely without inventing categories for missing/invalid values', () => {
    expect(PricingSchemeType.Entrance).toBe(1);
    expect(PricingSchemeType.Subscription).toBe(2);
    expect(PricingSchemeType.Exit).toBe(3);

    expect(normalizePricingSchemeType(1)).toBe(PricingSchemeType.Entrance);
    expect(normalizePricingSchemeType('2')).toBe(PricingSchemeType.Subscription);
    expect(normalizePricingSchemeType('Exit')).toBe(PricingSchemeType.Exit);

    expect(normalizePricingSchemeType(null)).toBeNull();
    expect(normalizePricingSchemeType(undefined)).toBeNull();
    expect(normalizePricingSchemeType(99)).toBeNull();
    expect(normalizePricingSchemeType('Legacy')).toBeNull();
    expect(isValidPricingSchemeType('Invalid')).toBeFalse();
  });

  // ===== Admin Parking Configuration (CFG-01..CFG-06) =====
  it('saves ParkingConfiguration without pricingSchemaId and handles HTTP 204 (CFG-02, CFG-03)', () => {
    let completed = false;
    configSvc
      .updateConfig({
        entryGatesCount: 1,
        exitGatesCount: 1,
        allowedParkingSlots: 100,
        priceType: PriceType.Entry,
        gracePeriodMinutes: 15,
        vehiclePassengerData: VehiclePassengerData.VehiclePlate,
        printType: PrintType.QrCode,
        dateTimeFlag: true,
        ticketIdFlag: true,
        feesFlag: true,
        entryGates: [],
        exitGates: [],
      })
      .subscribe({ complete: () => (completed = true) });

    const req = httpMock.expectOne(`${environment.baseUrl}/ParkingConfiguration/Update`);
    expect(req.request.method).toBe('POST');
    expect('pricingSchemaId' in req.request.body).toBeFalse();
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(completed).toBeTrue();
  });

  it('loads ParkingConfiguration cleanly when deprecated pricingSchemaId is null (CFG-04)', () => {
    let loaded: any = null;
    configSvc.getConfiguration().subscribe((cfg) => (loaded = cfg));

    const req = httpMock.expectOne(`${environment.baseUrl}/ParkingConfiguration/Get`);
    req.flush({
      entryGatesCount: 1,
      exitGatesCount: 1,
      allowedParkingSlots: 50,
      gracePeriodMinutes: 10,
      priceType: PriceType.Entry,
      vehiclePassengerData: VehiclePassengerData.Both,
      printType: PrintType.QrCode,
      dateTimeFlag: true,
      ticketIdFlag: true,
      feesFlag: true,
      pricingSchemaId: null,
      pricingSchemaName: '',
      entryGates: [],
      exitGates: [],
    });

    expect(loaded.priceType).toBe(PriceType.Entry);
    expect(loaded.pricingSchemaId).toBeNull();
  });

  // ===== Pricing Management API Contracts (PRC-01..PRC-19) =====
  it('creates Entrance, Subscription (Days/Hours/Year), and Exit schemes with exact payloads', () => {
    // 1. Entrance creation uses salary on create-enter-pricing-schema
    let enterRes: any = null;
    pricingSvc
      .createEnterPriceSchema({ name: 'Private Car', salary: 20 })
      .subscribe((r) => (enterRes = r));
    const reqEnter = httpMock.expectOne(
      `${environment.baseUrl}/PricingSchema/create-enter-pricing-schema`,
    );
    expect(reqEnter.request.body).toEqual({ name: 'Private Car', salary: 20 });
    reqEnter.flush({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Private Car',
      salary: 20,
      isEnterPriceSchema: true,
      pricingSchemeType: 1,
    });
    expect(enterRes.pricingSchemeType).toBe(PricingSchemeType.Entrance);

    // 2. Subscription creation (Days) -> HTTP 204
    let subDone = false;
    pricingSvc
      .add({
        name: 'Monthly Subscription',
        pricingSchemeType: PricingSchemeType.Subscription,
        durationType: DurationType.Days,
        totalDays: 30,
        price: 500,
        startTime: '00:00',
        endTime: '23:59',
      })
      .subscribe({ complete: () => (subDone = true) });
    const reqSub = httpMock.expectOne(`${environment.baseUrl}/PricingSchema/Add`);
    expect(reqSub.request.body).toEqual({
      name: 'Monthly Subscription',
      pricingSchemeType: 2,
      durationType: 1,
      totalDays: 30,
      price: 500,
      startTime: '00:00:00',
      endTime: '23:59:00',
      isRepeated: false,
      isEnterPriceSchema: false,
    });
    reqSub.flush(null, { status: 204, statusText: 'No Content' });
    expect(subDone).toBeTrue();

    // 3. Exit creation (Fixed Hours, no time window, no totalDays) -> HTTP 204
    let exitDone = false;
    pricingSvc
      .add({
        name: 'First Hour',
        pricingSchemeType: PricingSchemeType.Exit,
        durationType: DurationType.Hours,
        totalHours: 1,
        price: 20,
      })
      .subscribe({ complete: () => (exitDone = true) });
    const reqExit = httpMock.expectOne(`${environment.baseUrl}/PricingSchema/Add`);
    expect(reqExit.request.body).toEqual({
      name: 'First Hour',
      pricingSchemeType: 3,
      durationType: 2,
      totalHours: 1,
      price: 20,
      isRepeated: true,
      isEnterPriceSchema: false,
    });
    reqExit.flush(null, { status: 204, statusText: 'No Content' });
    expect(exitDone).toBeTrue();
  });

  it('updates Entrance scheme using price (not salary) and preserves pricingSchemeType (PRC-10)', () => {
    let updated = false;
    pricingSvc
      .update({
        id: '11111111-1111-1111-1111-111111111111',
        name: 'Private Car',
        price: 25,
        pricingSchemeType: PricingSchemeType.Entrance,
      })
      .subscribe({ complete: () => (updated = true) });

    const req = httpMock.expectOne(`${environment.baseUrl}/PricingSchema/Update`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Private Car',
      price: 25,
      pricingSchemeType: 1,
      isEnterPriceSchema: true,
    });
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(updated).toBeTrue();
  });

  it('sends server-side pricingSchemeType filter to GetAll and omits it for All (PRC-14..PRC-18)', () => {
    pricingSvc.list(1, 10, '', PricingSchemeType.Subscription).subscribe();
    const reqFiltered = httpMock.expectOne(
      (r) =>
        r.url === `${environment.baseUrl}/PricingSchema/GetAll` &&
        r.params.get('pricingSchemeType') === '2' &&
        r.params.get('PageNumber') === '1',
    );
    reqFiltered.flush({ currentPage: 1, pageSize: 10, totalItems: 1, totalPages: 1, data: [] });

    pricingSvc.list(2, 10, 'car', null).subscribe();
    const reqAll = httpMock.expectOne(
      (r) =>
        r.url === `${environment.baseUrl}/PricingSchema/GetAll` &&
        !r.params.has('pricingSchemeType') &&
        r.params.get('SearchText') === 'car' &&
        r.params.get('PageNumber') === '2',
    );
    reqAll.flush({ currentPage: 2, pageSize: 10, totalItems: 15, totalPages: 2, data: [] });
  });

  // ===== Subscription & Entrance Selection Endpoints (SUB-01, ENT-02) =====
  it('filters GetWithoudPagination to Subscription only and enter-price-schema-for-selection to Entrance only', () => {
    let subs: any[] = [];
    registrationSvc.getAll().subscribe((res) => (subs = res));
    const reqSub = httpMock.expectOne(`${environment.baseUrl}/PricingSchema/GetWithoudPagination`);
    const monthly = {
      name: 'Monthly',
      pricingSchemeType: 2,
      price: 0,
      durationType: 1,
      durationValue: 30,
    };
    reqSub.flush([
      { ...monthly, id: 'sub-1' },
      { ...monthly, id: 'missing-price', price: null },
      { ...monthly, id: 'invalid-duration', durationValue: 0 },
      { ...monthly, id: 'ent-1', pricingSchemeType: 1 },
      { id: 'unk-1', name: 'Broken', pricingSchemeType: null },
    ]);
    expect(subs.length).toBe(1);
    expect(subs[0].id).toBe('sub-1');

    let enters: any[] = [];
    registrationSvc.getEnterPriceSchemasForSelection().subscribe((res) => (enters = res));
    const reqEnt = httpMock.expectOne(
      `${environment.baseUrl}/PricingSchema/enter-price-schema-for-selection`,
    );
    reqEnt.flush([
      { id: 'ent-1', name: 'Private Car', salary: 20, pricingSchemeType: 1 },
      { id: 'sub-1', name: 'Monthly', salary: 500, pricingSchemeType: 2 },
    ]);
    expect(enters.length).toBe(1);
    expect(enters[0].id).toBe('ent-1');
    expect(enters[0].salary).toBe(20);
  });

  // ===== Exit Pricing Order (EXT-01..EXT-10) =====
  it('filters GetRepeated to Exit only and sends only pricingSchemaId & count to AddOrder', () => {
    let repeated: any[] = [];
    visitorSvc.getRepeated().subscribe((res) => (repeated = res));
    const reqRep = httpMock.expectOne(`${environment.baseUrl}/PricingSchema/GetRepeated`);
    reqRep.flush([
      {
        id: 'ex-1',
        name: 'First Hour',
        durationType: 2,
        price: 20,
        totalHours: 1,
        isRepeated: true,
        pricingSchemeType: 3,
      },
      {
        id: 'sub-1',
        name: 'Hourly Sub',
        durationType: 2,
        price: 150,
        totalHours: 8,
        isRepeated: false,
        pricingSchemeType: 2,
      },
    ]);
    expect(repeated.length).toBe(1);
    expect(repeated[0].id).toBe('ex-1');

    let saved = false;
    visitorSvc
      .addOrder([
        { pricingSchemaId: 'ex-1', count: 1 },
        { pricingSchemaId: 'ex-1', count: 2 },
      ])
      .subscribe({ complete: () => (saved = true) });
    const reqOrder = httpMock.expectOne(`${environment.baseUrl}/PricingSchema/AddOrder`);
    expect(reqOrder.request.body).toEqual({
      orderSchema: [
        { pricingSchemaId: 'ex-1', count: 1 },
        { pricingSchemaId: 'ex-1', count: 2 },
      ],
    });
    reqOrder.flush(null, { status: 204, statusText: 'No Content' });
    expect(saved).toBeTrue();
  });

  // ===== Problem Details Error Extraction & Localization =====
  it('extracts Problem Details error codes and localizes pricing errors in AR and EN', () => {
    const err = {
      status: 422,
      error: {
        status: 422,
        detail: 'Select a valid hourly exit pricing scheme for each order position.',
        errors: [
          {
            code: 'PricingScheme.Exit.Required',
            message: 'Select a valid hourly exit pricing scheme for each order position.',
          },
        ],
      },
    };

    expect(errorExtractor.extractErrorCodes(err)).toEqual(['PricingScheme.Exit.Required']);

    langSvc.set('en');
    toastSvc.fromProblem({ ...err });
    expect(toastSvc.toasts()[0]?.message).toContain('hourly exit pricing scheme');

    langSvc.set('ar');
    toastSvc.fromProblem({ ...err });
    expect(toastSvc.toasts()[0]?.message).toContain('تعريفة خروج بالساعة');
  });

  // ===== AltaeriffaComponent Category Switching & Immutability =====
  it('prevents a type change during edit and resets paging on type filter', () => {
    const apiSpy = jasmine.createSpyObj<SubscriptionType>('SubscriptionType', [
      'list', 'listCategories',
      'add',
      'update',
      'createEnterPriceSchema',
      'delete',
    ]);
    apiSpy.listCategories.and.returnValue(of([]));
    apiSpy.list.and.returnValue(
      of({
        currentPage: 1,
        pageSize: 10,
        totalItems: 0,
        totalPages: 1,
        data: [],
        hasPreviousPage: false,
        hasNextPage: false,
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [AltaeriffaComponent],
      providers: [
        { provide: AuthService, useValue: { hasPermission: () => true } },
        { provide: SubscriptionType, useValue: apiSpy },
        { provide: AltaeriffaTourService, useValue: { startTour: () => {}, cancelTour: () => {} } },
      ],
    });

    const fixture = TestBed.createComponent(AltaeriffaComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    // Switching type on page 2 resets to page 1 and calls backend with pricingSchemeType
    cmp.page.set(2);
    cmp.setTypeFilter(PricingSchemeType.Exit);
    expect(cmp.page()).toBe(1);
    expect(apiSpy.list).toHaveBeenCalledWith(1, 10, '', PricingSchemeType.Exit, '');

    // Editing locks type
    cmp.edit({
      id: 'sub-1',
      name: 'Monthly',
      pricingSchemeType: PricingSchemeType.Subscription,
      durationType: DurationType.Days,
      startTime: '00:00:00',
      endTime: '23:59:59',
      price: 500,
      isRepeated: false,
      totalDays: 30,
      totalHours: null,
      isEnterPriceSchema: false,
    });
    expect(cmp.selectedType()).toBe(PricingSchemeType.Subscription);
    cmp.selectType(PricingSchemeType.Exit);
    expect(cmp.selectedType()).toBe(PricingSchemeType.Subscription);
  });

  // ===== VisitorComponent Duplicate Positions & 409/503 Handling =====
  it('supports duplicate Exit tiers in order and preserves order on 503 failure while refreshing on 409', () => {
    const visitorSpy = jasmine.createSpyObj<VisitorServices>('VisitorServices', [
      'getExitTree',
      'getOrder',
      'addOrder',
    ]);
    const tier: ExitLeaf = {
      id: 'ex-1',
      name: 'First Hour',
      price: 20,
      isRepeated: true,
      totalHours: 1,
      durationType: DurationType.Hours,
      pricingSchemeType: PricingSchemeType.Exit,
    };
    visitorSpy.getExitTree.and.returnValue(of(indexPricingTree<ExitLeaf>({
      pricingSchemeType: 3, categories: [], standaloneSchemes: [tier],
    }, 3)));
    visitorSpy.getOrder.and.returnValue(of([tier]));

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [VisitorComponent],
      providers: [
        { provide: AuthService, useValue: { hasPermission: () => true } },
        { provide: VisitorServices, useValue: visitorSpy },
        { provide: VisitorTourService, useValue: { startTour: () => {}, cancelTour: () => {} } },
      ],
    });

    const fixture = TestBed.createComponent(VisitorComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    // Add same tier a second time at position 2 (EXT-04)
    cmp.addToPicked(tier.id);
    expect(cmp.picked().length).toBe(2);

    // 503 OrderSaveFailed preserves current picked list and re-enables save (EXT-08)
    visitorSpy.addOrder.and.returnValue(
      throwError(() => ({
        status: 503,
        error: { errors: [{ code: 'PricingScheme.Exit.OrderSaveFailed' }] },
      })),
    );
    cmp.submitOrder();
    expect(cmp.saving()).toBeFalse();
    expect(cmp.picked().length).toBe(2);

    // 409 OrderBusy refreshes authoritative order (EXT-07)
    visitorSpy.getOrder.calls.reset();
    visitorSpy.addOrder.and.returnValue(
      throwError(() => ({
        status: 409,
        error: { errors: [{ code: 'PricingScheme.Exit.OrderBusy' }] },
      })),
    );
    cmp.submitOrder();
    expect(visitorSpy.getOrder).toHaveBeenCalledTimes(1);
  });
});
