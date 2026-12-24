import { indexPricingTree } from '../../Domain/Pricing/pricing-tree';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Validators } from '@angular/forms';
import { of, Subject } from 'rxjs';

import { RegistrationComponent } from './registration-component';
import { Registrationservice } from '../../Services/registration/registrationservice';
import { RegistrationTourService } from '../../Services/registration/registration-tour.service';
import { NfcReaderService } from '../../Services/registration/nfc-reader.service';
import { AuthService } from '../../Services/Auth/auth-service';
import { ScanFileMessage, ScanHubService } from '../../Services/Gate/scan-hub.service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { environment } from '../../Shared/environment/environment';
import { SubscriptionPlan } from '../../Domain/Membership/membership-finance.models';
import { ParkingMembershipDto } from '../../Domain/registration/registration-model';

function createFakeJwt(payload: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = btoa(
    JSON.stringify({
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...payload,
    }),
  );
  return `${header}.${body}.sig`;
}

function subscriptionCatalog(plans: SubscriptionPlan[]) {
  return indexPricingTree<SubscriptionPlan>({
    pricingSchemeType: 2,
    categories: [{ id: 'civilian', name: 'Civilian', children: plans.slice(0, 1) }],
    standaloneSchemes: plans.slice(1),
  }, 2);
}

describe('RegistrationComponent (FE-01 Reactive Form Submission State)', () => {
  let component: RegistrationComponent;
  let fixture: ComponentFixture<RegistrationComponent>;
  let regSpy: jasmine.SpyObj<Registrationservice>;

  const plans: SubscriptionPlan[] = [
    {
      id: 'plan-paid',
      name: 'Annual VIP',
      pricingSchemeType: 2,
      price: 3000,
      durationType: 3,
      durationValue: 1,
    },
    {
      id: 'plan-free',
      name: 'Staff Free',
      pricingSchemeType: 2,
      price: 0,
      durationType: 1,
      durationValue: 30,
    },
  ];

  const legacyMember: ParkingMembershipDto = {
    id: 'mem-legacy',
    name: 'Karim Adel',
    phone: '01012345678',
    nationalId: '29801011234567',
    vehicleNumber: '1234 أ ب ج',
    cardNumber: 'AABBCC11',
    pricingSchemeId: 'retired-plan-id',
    pricingSchemeName: 'Retired 2024 Plan',
    startTime: null,
    endTime: null,
    createdAt: '2024-01-01T09:00:00',
    endDate: '2025-01-01T12:00:00',
  };

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();

    const token = createFakeJwt({
      role: 'Admin',
      sub: 'admin-1',
      permission: [
        'ReadMemberships',
        'CreateMemberships',
        'UpdateMemberships',
        'RenewMemberships',
        'ReadMembershipHistory',
      ],
    });
    sessionStorage.setItem('auth_token', token);
    sessionStorage.setItem(
      'auth_user',
      JSON.stringify({
        role: 'Admin',
        permissions: [
          'ReadMemberships',
          'CreateMemberships',
          'UpdateMemberships',
          'RenewMemberships',
          'ReadMembershipHistory',
        ],
        gateId: null,
      }),
    );

    regSpy = jasmine.createSpyObj<Registrationservice>('Registrationservice', [
      'getSubscriptionTree',
      'getMemberships',
      'addMembership',
      'updateMembership',
    ]);
    regSpy.getSubscriptionTree.and.returnValue(of(subscriptionCatalog(plans)));
    regSpy.getMemberships.and.returnValue(
      of({
        currentPage: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
        data: [legacyMember],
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

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  function submitButton(): HTMLButtonElement {
    return fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;
  }

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('reactively enables and disables Save button as form validity changes without touching other signals (FIX-001, FIX-002, FIX-003)', () => {
    // Select plan & confirm payment BEFORE completing fields (classic stale computed repro!)
    component.form.get('pricingSchemaId')!.setValue('plan-paid');
    component.onPaymentConfirmChange(true);
    fixture.detectChanges();
    expect(component.canSubmitCreate()).toBeFalse();
    expect(submitButton().disabled).toBeTrue();

    // Now complete fields -> Save MUST enable immediately without toggling paymentConfirmed again!
    component.form.patchValue({
      subscriberName: 'Sara Ali',
      phone: '01012345678',
      nationalId: '29801011234567',
      cardNo: 'AABB1122',
      plate: { p1: '', p2: 'أ ب ج', p3: '', p4: '1234' },
    });
    fixture.detectChanges();
    expect(component.formValid()).toBeTrue();
    expect(component.canSubmitCreate()).toBeTrue();
    expect(submitButton().disabled).toBeFalse();

    // Uncheck payment confirmation -> paid plan blocked (FIX-003)
    component.onPaymentConfirmChange(false);
    fixture.detectChanges();
    expect(component.canSubmitCreate()).toBeFalse();
    expect(submitButton().disabled).toBeTrue();

    // Re-confirm, then invalidate a single field -> Save MUST disable immediately (FIX-002)
    component.onPaymentConfirmChange(true);
    fixture.detectChanges();
    expect(submitButton().disabled).toBeFalse();

    component.form.get('phone')!.setValue('0201234'); // invalid Egyptian phone
    fixture.detectChanges();
    expect(component.formValid()).toBeFalse();
    expect(component.canSubmitCreate()).toBeFalse();
    expect(submitButton().disabled).toBeTrue();
  });

  it('allows free plan submission without payment confirmation and resets submission state on reset (FIX-004, FIX-006)', () => {
    component.form.patchValue({
      subscriberName: 'Free Member',
      phone: '01112345678',
      nationalId: '29801011234568',
      cardNo: 'CCDD1122',
      pricingSchemaId: 'plan-free',
      plate: { p1: '', p2: 'د ه و', p3: '', p4: '5678' },
    });
    fixture.detectChanges();
    expect(component.paymentConfirmed()).toBeFalse();
    expect(component.canSubmitCreate()).toBeTrue();
    expect(submitButton().disabled).toBeFalse();

    component.reset();
    fixture.detectChanges();
    expect(component.formValid()).toBeFalse();
    expect(component.canSubmitCreate()).toBeFalse();
    expect(submitButton().disabled).toBeTrue();
  });

  it('reactively updates edit submission state for legacy profiles and programmatic validator changes (FIX-005, FIX-007)', () => {
    component.editMembership(legacyMember);
    fixture.detectChanges();
    expect(component.isEditing()).toBeTrue();
    expect(component.canSubmitEdit()).toBeTrue();
    expect(submitButton().disabled).toBeFalse();

    // Change valid field to invalid -> Update button disables immediately
    component.form.get('nationalId')!.setValue('123');
    fixture.detectChanges();
    expect(component.canSubmitEdit()).toBeFalse();
    expect(submitButton().disabled).toBeTrue();

    // Fix field -> Update button re-enables immediately
    component.form.get('nationalId')!.setValue('29801011234567');
    fixture.detectChanges();
    expect(component.canSubmitEdit()).toBeTrue();
    expect(submitButton().disabled).toBeFalse();

    // Programmatic validator change updates reactive submission state (FIX-007)
    component.form.get('subscriberName')!.setValidators([Validators.required, Validators.minLength(50)]);
    component.form.get('subscriberName')!.updateValueAndValidity();
    fixture.detectChanges();
    expect(component.formValid()).toBeFalse();
    expect(component.canSubmitEdit()).toBeFalse();
  });

  it('reuses loaded subscription tree for renewal modal, expands locally without HTTP, and formats current plan labels (HPR-FE-T41/T45/T46/T60/T62/T64)', () => {
    expect(regSpy.getSubscriptionTree).toHaveBeenCalledTimes(1);

    // Expanding parent category in registration form makes zero extra tree requests
    const header = fixture.nativeElement.querySelector(
      'app-pricing-tree button[aria-expanded]',
    ) as HTMLButtonElement;
    expect(header).toBeTruthy();
    header.click();
    fixture.detectChanges();
    expect(regSpy.getSubscriptionTree).toHaveBeenCalledTimes(1);

    // Selecting categorized plan displays Category / Plan label
    component.selectPlan('plan-paid');
    fixture.detectChanges();
    expect(component.selectedPlanLabel()).toBe('Civilian / Annual VIP');

    // Opening renewal modal reuses existing catalog with ZERO additional tree requests and auto-expands parent
    const categorizedMember: ParkingMembershipDto = {
      ...legacyMember,
      pricingSchemeId: 'plan-paid',
      pricingSchemeName: 'Monthly',
      pricingCategoryId: 'civilian',
      pricingCategoryName: 'Civilian',
    };
    component.openRenewModal(categorizedMember);
    fixture.detectChanges();
    expect(regSpy.getSubscriptionTree).toHaveBeenCalledTimes(1);
    const modalHeader = fixture.nativeElement.querySelector(
      'app-membership-renew-modal app-pricing-tree button[aria-expanded]',
    ) as HTMLButtonElement;
    expect(modalHeader?.getAttribute('aria-expanded')).toBe('true');

    // Current membership row labels: categorized, standalone (null), and legacy fallback (undefined)
    expect(component.planNameForRow(categorizedMember)).toBe('Civilian / Monthly');
    expect(
      component.planNameForRow({
        ...legacyMember,
        pricingSchemeId: 'plan-free',
        pricingSchemeName: 'Free Pass',
        pricingCategoryId: null,
        pricingCategoryName: null,
      }),
    ).toBe('Free Pass');
    expect(component.planNameForRow(legacyMember)).toBe('Retired 2024 Plan');
  });

  it('supports optional NFC cards, cardless display, omit-on-retain edit, and server-side search (M05-M10, C2)', () => {
    // Cardless creation allowed without cardNo (M05)
    component.form.patchValue({
      subscriberName: 'Cardless Member',
      phone: '01012345679',
      nationalId: '29801011234569',
      cardNo: '   ',
      pricingSchemaId: 'plan-free',
      plate: { p1: '', p2: 'س ص ع', p3: '', p4: '9012' },
    });
    fixture.detectChanges();
    expect(component.formValid()).toBeTrue();
    expect(component.canSubmitCreate()).toBeTrue();
    expect(component.formatCardDisplay(null)).toBeTruthy();

    // Editing member without changing card omits cardNumber (M10)
    regSpy.updateMembership.and.returnValue(of(void 0));
    component.editMembership(legacyMember);
    fixture.detectChanges();
    component.save();
    expect(regSpy.updateMembership).toHaveBeenCalledWith(
      jasmine.objectContaining({ id: legacyMember.id, cardNumber: null }),
      true,
    );

    // Assigning a new card with leading zeros & mixed case during edit sends exact trimmed value (M08)
    regSpy.updateMembership.calls.reset();
    component.editMembership({ ...legacyMember, cardNumber: null });
    component.form.get('cardNo')!.setValue('  000017aB  ');
    fixture.detectChanges();
    component.save();
    expect(regSpy.updateMembership).toHaveBeenCalledWith(
      jasmine.objectContaining({ id: legacyMember.id, cardNumber: '000017aB' }),
      true,
    );

    // Server-side search resets page to 1 and passes searchText (C2)
    regSpy.getMemberships.calls.reset();
    component.pageNumber.set(3);
    component.searchText.set('000017');
    component.submitSearch();
    expect(component.pageNumber()).toBe(1);
    expect(regSpy.getMemberships).toHaveBeenCalledWith(1, 10, '000017');
  });
});

describe('RegistrationComponent direct Ambir scanner integration', () => {
  const validPngBase64 = btoa('fake-reg-ambir-png');
  const validJpegBase64 = btoa('fake-reg-signalr-jpg');
  let envSnapshot: typeof environment;

  const plans: SubscriptionPlan[] = [
    {
      id: 'plan-free',
      name: 'Staff Free',
      pricingSchemeType: 2,
      price: 0,
      durationType: 1,
      durationValue: 30,
    },
  ];

  const existingMember: ParkingMembershipDto = {
    id: 'mem-1',
    name: 'Karim Adel',
    phone: '01012345678',
    nationalId: '29801011234567',
    vehicleNumber: '1234 أ ب ج',
    cardNumber: 'AABBCC11',
    pricingSchemeId: 'plan-free',
    pricingSchemeName: 'Staff Free',
    startTime: null,
    endTime: null,
    createdAt: '2024-01-01T09:00:00',
    endDate: '2026-12-31T12:00:00',
  };

  async function setupRegistration(options: {
    ambirEnabled?: boolean;
    rejectSignalR?: boolean;
  } = {}) {
    localStorage.clear();
    sessionStorage.clear();
    environment.ambirScannerEnabled = options.ambirEnabled ?? true;
    environment.ambirScannerBaseUrl = 'https://localhost:53052';

    const token = createFakeJwt({
      role: 'Admin',
      sub: 'admin-1',
      permission: [
        'ReadMemberships',
        'CreateMemberships',
        'UpdateMemberships',
        'RenewMemberships',
        'ReadMembershipHistory',
      ],
    });
    sessionStorage.setItem('auth_token', token);
    sessionStorage.setItem(
      'auth_user',
      JSON.stringify({
        role: 'Admin',
        permissions: [
          'ReadMemberships',
          'CreateMemberships',
          'UpdateMemberships',
          'RenewMemberships',
          'ReadMembershipHistory',
        ],
        gateId: null,
      }),
    );

    const scan$ = new Subject<ScanFileMessage>();
    const regSpy = jasmine.createSpyObj<Registrationservice>('Registrationservice', [
      'getSubscriptionTree',
      'getMemberships',
      'addMembership',
      'updateMembership',
    ]);
    regSpy.getSubscriptionTree.and.returnValue(of(subscriptionCatalog(plans)));
    regSpy.getMemberships.and.returnValue(
      of({
        currentPage: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
        data: [existingMember],
      }),
    );
    regSpy.addMembership.and.returnValue(
      of({
        membershipId: 'new-mem-1',
        requestId: 'req-1',
        receiptNumber: 'R-1',
        amountPaid: 0,
        issuedAt: '2026-12-22T12:00:00Z',
        startDate: '2026-12-22T12:00:00Z',
        endDate: '2027-01-21T12:00:00Z',
        pricingSchemeId: 'plan-free',
        pricingSchemeName: 'Staff Free',
        durationType: 1,
        durationValue: 30,
      } as any),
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
          useValue: {
            start: options.rejectSignalR
              ? () => Promise.reject(new Error('ReadNfc offline'))
              : async () => {},
            joinStation: () => {},
            scan$,
          },
        },
      ],
    }).compileComponents();

    const http = TestBed.inject(HttpTestingController);
    const toast = TestBed.inject(ToastServices);
    const errorSpy = spyOn(toast, 'error');
    const auth = TestBed.inject(AuthService);

    const fixture = TestBed.createComponent(RegistrationComponent);
    fixture.detectChanges();

    return {
      fixture,
      component: fixture.componentInstance,
      http,
      regSpy,
      scan$,
      errorSpy,
      auth,
    };
  }

  beforeEach(() => {
    envSnapshot = { ...environment };
  });

  afterEach(() => {
    Object.assign(environment, envSnapshot);
    localStorage.clear();
    sessionStorage.clear();
  });

  it('hides Start Scan when ambirScannerEnabled is false while preserving camera upload', async () => {
    const { fixture } = await setupRegistration({ ambirEnabled: false });

    expect(fixture.nativeElement.querySelector('.btn-cam-scan')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.btn-ambir-scan')).toBeNull();
    fixture.destroy();
  });

  it('scans duplex pages directly, guards double-clicks, coexists with SignalR, submits all files, and revokes removed blob URLs', async () => {
    const { fixture, component, http, regSpy, scan$ } = await setupRegistration({
      ambirEnabled: true,
    });

    const scanBtn = fixture.nativeElement.querySelector('.btn-ambir-scan') as HTMLButtonElement;
    expect(scanBtn).not.toBeNull();

    // Double-click emits only one POST /api/twain request.
    scanBtn.click();
    fixture.detectChanges();
    expect(scanBtn.disabled).toBeTrue();
    scanBtn.click();
    component.startAmbirScan();

    const revokeSpy = spyOn(URL, 'revokeObjectURL').and.callThrough();

    const req = http.expectOne('https://localhost:53052/api/twain');
    expect(req.request.method).toBe('POST');
    req.flush({
      commandId: 'cmd-reg-duplex',
      method: 'scan',
      results: {},
      data: {
        images: [
          {
            imageId: 'reg-front',
            pageNumber: 1,
            sheetNumber: 1,
            side: 0,
            base64Data: validPngBase64,
            format: 'png',
            mimeType: 'image/png',
          },
          {
            imageId: 'reg-back',
            pageNumber: 2,
            sheetNumber: 1,
            side: 1,
            base64Data: validPngBase64,
            format: 'png',
            mimeType: 'image/png',
          },
        ],
      },
    });
    fixture.detectChanges();

    expect(component.ambirScanLoading()).toBeFalse();
    expect(component.documents().length).toBe(2);
    expect(component.documents().every((d) => d.file instanceof File)).toBeTrue();
    expect(component.documents().every((d) => d.dataUrl.startsWith('blob:'))).toBeTrue();
    // Duplex page 2 must NOT revoke page 1's still-attached blob URL.
    expect(revokeSpy).not.toHaveBeenCalled();
    // Does not auto-submit the membership form.
    expect(regSpy.addMembership).not.toHaveBeenCalled();

    // SignalR image coexists alongside Ambir images in the same documents list.
    scan$.next({
      fileName: 'legacy-reg.jpg',
      contentType: 'image/jpeg',
      bytes: validJpegBase64,
    });
    expect(component.documents().length).toBe(3);

    // Removing a scanned document revokes its blob URL.
    const removedUrl = component.documents()[2].dataUrl;
    component.removeDocument(2);
    expect(component.documents().length).toBe(2);
    expect(revokeSpy).toHaveBeenCalledWith(removedUrl);

    // Submitting membership includes both duplex Ambir File attachments.
    component.form.patchValue({
      subscriberName: 'Sara Ali',
      phone: '01012345678',
      nationalId: '29801011234567',
      cardNo: 'AABB1122',
      pricingSchemaId: 'plan-free',
      plate: { p1: '', p2: 'أ ب ج', p3: '', p4: '1234' },
    });
    component.save();

    expect(regSpy.addMembership).toHaveBeenCalledTimes(1);
    const submitted = regSpy.addMembership.calls.mostRecent().args[0];
    expect(submitted.files.length).toBe(2);
    expect(submitted.files[0].name).toContain('p1-front');
    expect(submitted.files[1].name).toContain('p2-back');

    fixture.destroy();
    http.verify();
  });

  it('works when ReadNfc fails, handles Ambir errors, and cancels in-flight scans on logout or mode switch', async () => {
    const { fixture, component, http, errorSpy, auth } = await setupRegistration({
      ambirEnabled: true,
      rejectSignalR: true,
    });
    await Promise.resolve();

    // Ambir error shows localized error without crashing.
    component.startAmbirScan();
    http
      .expectOne('https://localhost:53052/api/twain')
      .error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    expect(errorSpy).toHaveBeenCalled();
    expect(component.ambirScanLoading()).toBeFalse();

    // Switching to edit mode cancels an in-flight scan.
    component.startAmbirScan();
    const editCancelledReq = http.expectOne('https://localhost:53052/api/twain');
    component.editMembership(existingMember);
    expect(editCancelledReq.cancelled).toBeTrue();
    expect(component.ambirScanLoading()).toBeFalse();

    // Logout / session change cancels an in-flight scan.
    component.startAmbirScan();
    const logoutCancelledReq = http.expectOne('https://localhost:53052/api/twain');
    auth.clearUserData();
    expect(logoutCancelledReq.cancelled).toBeTrue();
    expect(component.ambirScanLoading()).toBeFalse();
    expect(component.documents().length).toBe(0);

    fixture.destroy();
    http.verify();
  });
});
