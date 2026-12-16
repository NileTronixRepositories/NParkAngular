import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import {
  DurationType,
  PricingCategoryDto,
  PricingSchemaRow,
  PricingSchemeType,
} from '../../Domain/Subscription-type/subscription-type.models';
import { AuthService } from '../../Services/Auth/auth-service';
import { AltaeriffaTourService } from '../../Services/AltaeriffaTour/Altaeriffa-tour.service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { AltaeriffaComponent } from './Altaeriffa-component';

describe('AltaeriffaComponent', () => {
  let component: AltaeriffaComponent;
  let fixture: ComponentFixture<AltaeriffaComponent>;
  let http: HttpTestingController;
  let toastSpy: jasmine.SpyObj<ToastServices>;

  const entranceCat: PricingCategoryDto = {
    id: '10000000-0000-4000-8000-000000000001',
    name: 'Civilian',
    pricingSchemeType: PricingSchemeType.Entrance,
    childrenCount: 1,
  };
  const entranceCat2: PricingCategoryDto = {
    id: '10000000-0000-4000-8000-000000000002',
    name: 'Military',
    pricingSchemeType: PricingSchemeType.Entrance,
    childrenCount: 0,
  };
  const subCat: PricingCategoryDto = {
    id: '20000000-0000-4000-8000-000000000001',
    name: 'Civilian Sub',
    pricingSchemeType: PricingSchemeType.Subscription,
    childrenCount: 0,
  };
  const exitCat: PricingCategoryDto = {
    id: '30000000-0000-4000-8000-000000000001',
    name: 'Civilian Exit',
    pricingSchemeType: PricingSchemeType.Exit,
    childrenCount: 0,
  };

  function flushInitialLoad(
    categories: PricingCategoryDto[] = [entranceCat, entranceCat2, subCat, exitCat],
    rows: PricingSchemaRow[] = [],
  ) {
    http.expectOne((r) => r.url.endsWith('/PricingSchemeCategory/GetAll')).flush(categories);
    http.expectOne((r) => r.url.endsWith('/PricingSchema/GetAll')).flush({
      currentPage: 1,
      pageSize: 10,
      totalPages: 1,
      totalItems: rows.length,
      data: rows,
      hasPreviousPage: false,
      hasNextPage: false,
    });
    fixture.detectChanges();
  }

  beforeEach(async () => {
    toastSpy = jasmine.createSpyObj<ToastServices>('ToastServices', [
      'fromSuccess',
      'fromProblem',
      'warn',
      'success',
      'error',
      'info',
    ]);

    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { hasPermission: () => true } },
        { provide: ToastServices, useValue: toastSpy },
        { provide: AltaeriffaTourService, useValue: { startTour: () => {}, cancelTour: () => {} } },
      ],
      imports: [AltaeriffaComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(AltaeriffaComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
  });

  it('should create and load categories and paginated schemes', () => {
    flushInitialLoad();
    expect(component).toBeTruthy();
    expect(component.categories().length).toBe(4);
  });

  it('creates, renames, deletes empty category, blocks nonempty delete, and handles 409 conflicts (HPR-FE-T01..T07)', () => {
    flushInitialLoad();

    // Create category for Subscription
    component.managerType.set(PricingSchemeType.Subscription);
    component.categoryName.setValue('  VIP Members  ');
    component.saveCategory();

    const addReq = http.expectOne((r) => r.url.endsWith('/PricingSchemeCategory/Add'));
    expect(addReq.request.method).toBe('POST');
    expect(addReq.request.body).toEqual({
      name: 'VIP Members',
      pricingSchemeType: PricingSchemeType.Subscription,
    });
    addReq.flush({
      id: '20000000-0000-4000-8000-000000000099',
      name: 'VIP Members',
      pricingSchemeType: PricingSchemeType.Subscription,
      childrenCount: 0,
    });
    flushInitialLoad();

    // Rename category (pricingSchemeType is not sent)
    component.managerType.set(PricingSchemeType.Entrance);
    component.editCategory(entranceCat);
    component.categoryName.setValue('Civilian Vehicles');
    component.saveCategory();

    const renameReq = http.expectOne((r) => r.url.endsWith('/PricingSchemeCategory/Update'));
    expect(renameReq.request.method).toBe('PUT');
    expect(renameReq.request.body).toEqual({ id: entranceCat.id, name: 'Civilian Vehicles' });
    renameReq.flush(null);
    flushInitialLoad();

    // Nonempty category delete is blocked client-side
    const confirmSpy = spyOn(window, 'confirm').and.returnValue(true);
    component.removeCategory(entranceCat);
    http.expectNone((r) => r.url.endsWith('/PricingSchemeCategory/Delete'));

    // Empty category delete sends DELETE ?Id=... and refreshes on 409 conflict
    component.removeCategory(entranceCat2);
    expect(confirmSpy).toHaveBeenCalled();
    const delReq = http.expectOne(
      (r) => r.method === 'DELETE' && r.urlWithParams.endsWith(`/PricingSchemeCategory/Delete?Id=${entranceCat2.id}`),
    );
    delReq.flush(
      {
        status: 409,
        errors: [{ code: 'PricingCategory.Delete.HasChildren', message: 'Has children' }],
      },
      { status: 409, statusText: 'Conflict' },
    );
    expect(toastSpy.fromProblem).toHaveBeenCalled();
    flushInitialLoad();
  });

  it('forwards categoryId on create, clears category on type switch, and sends omitted/move/null on update (HPR-FE-T10..T17)', () => {
    flushInitialLoad();

    // Create categorized Entrance scheme
    component.selectType(PricingSchemeType.Entrance);
    component.form.patchValue({
      categoryId: entranceCat.id,
      name: 'Passenger Car',
      price: 20,
    });

    // Switching creation pricing type clears incompatible parent category (HPR-FE-T17)
    component.selectType(PricingSchemeType.Subscription);
    expect(component.form.controls.categoryId.value).toBeNull();

    // Switch back and create categorized Entrance leaf (HPR-FE-T10)
    component.selectType(PricingSchemeType.Entrance);
    component.form.patchValue({ categoryId: entranceCat.id, name: 'Passenger Car', price: 20 });
    component.save();
    const createEnt = http.expectOne((r) => r.url.endsWith('/create-enter-pricing-schema'));
    expect(createEnt.request.body).toEqual({
      name: 'Passenger Car',
      salary: 20,
      categoryId: entranceCat.id,
    });
    createEnt.flush({
      id: 'leaf-1',
      name: 'Passenger Car',
      salary: 20,
      pricingSchemeType: 1,
      isEnterPriceSchema: true,
      categoryId: entranceCat.id,
      categoryName: entranceCat.name,
    });
    flushInitialLoad();

    const row: PricingSchemaRow = {
      id: 'leaf-1',
      name: 'Passenger Car',
      pricingSchemeType: PricingSchemeType.Entrance,
      durationType: DurationType.Days,
      startTime: null,
      endTime: null,
      price: 20,
      isRepeated: false,
      totalDays: null,
      totalHours: null,
      isEnterPriceSchema: true,
      categoryId: entranceCat.id,
      categoryName: entranceCat.name,
    };

    // Update without changing category -> categoryId OMITTED (HPR-FE-T14)
    component.edit(row);
    component.form.patchValue({ price: 25 });
    component.save();
    const updKeep = http.expectOne((r) => r.url.endsWith('/PricingSchema/Update'));
    expect('categoryId' in updKeep.request.body).toBeFalse();
    expect(updKeep.request.body.price).toBe(25);
    updKeep.flush(null);
    flushInitialLoad();

    // Move to another same-type category -> valid UUID sent (HPR-FE-T15)
    component.edit(row);
    component.form.patchValue({ categoryId: entranceCat2.id });
    component.save();
    const updMove = http.expectOne((r) => r.url.endsWith('/PricingSchema/Update'));
    expect(updMove.request.body.categoryId).toBe(entranceCat2.id);
    updMove.flush(null);
    flushInitialLoad();

    // Detach to standalone -> explicit categoryId: null sent (HPR-FE-T16)
    component.edit(row);
    component.form.patchValue({ categoryId: null });
    component.save();
    const updClear = http.expectOne((r) => r.url.endsWith('/PricingSchema/Update'));
    expect('categoryId' in updClear.request.body).toBeTrue();
    expect(updClear.request.body.categoryId).toBeNull();
    updClear.flush(null);
    flushInitialLoad();
  });

  it('sends mutually exclusive categoryId or standaloneOnly filter and resets page to 1 (HPR-FE-T20/T21)', () => {
    flushInitialLoad();

    component.page.set(3);
    component.setParentFilter(entranceCat.id);
    expect(component.page()).toBe(1);
    const catReq = http.expectOne((r) => r.url.endsWith('/PricingSchema/GetAll'));
    expect(catReq.request.params.get('PageNumber')).toBe('1');
    expect(catReq.request.params.get('categoryId')).toBe(entranceCat.id);
    expect(catReq.request.params.get('standaloneOnly')).toBeNull();
    catReq.flush({ data: [], totalItems: 0, totalPages: 1 });

    component.page.set(2);
    component.setParentFilter('standalone');
    expect(component.page()).toBe(1);
    const standaloneReq = http.expectOne((r) => r.url.endsWith('/PricingSchema/GetAll'));
    expect(standaloneReq.request.params.get('PageNumber')).toBe('1');
    expect(standaloneReq.request.params.get('standaloneOnly')).toBe('true');
    expect(standaloneReq.request.params.get('categoryId')).toBeNull();
    standaloneReq.flush({ data: [], totalItems: 0, totalPages: 1 });
  });

  it('hides management workspace when Read permission is missing (HPR-FE-T08)', async () => {
    flushInitialLoad();

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { hasPermission: () => false } },
        { provide: AltaeriffaTourService, useValue: { startTour: () => {}, cancelTour: () => {} } },
      ],
      imports: [AltaeriffaComponent],
    }).compileComponents();

    const deniedFixture = TestBed.createComponent(AltaeriffaComponent);
    const deniedHttp = TestBed.inject(HttpTestingController);
    deniedFixture.detectChanges();

    deniedHttp.expectNone((r) => r.url.endsWith('/PricingSchemeCategory/GetAll'));
    deniedHttp.expectNone((r) => r.url.endsWith('/PricingSchema/GetAll'));
    expect(deniedFixture.nativeElement.querySelector('[role="alert"]')).toBeTruthy();
    deniedHttp.verify();
  });
});
