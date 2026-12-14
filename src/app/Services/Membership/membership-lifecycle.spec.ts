import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';

import { environment } from '../../Shared/environment/environment';
import { AuthService } from '../Auth/auth-service';
import { authGuard } from '../../interceptors/Guard/auth.guard';
import { Registrationservice } from '../registration/registrationservice';
import { MembershipFinanceService } from './membership-finance.service';
import { MembershipRecoveryService } from './membership-recovery.service';
import { OverviewServices } from '../OverView/overview-services';
import { ToastServices } from '../Toster/toast-services';
import { LanguageService } from '../i18n/language-service';
import {
  computeIndicativeRenewalPreview,
  formatCairoWallClock,
  formatSubscriptionDuration,
} from './membership-date.util';
import { RegistrationComponent } from '../../Feature/Registration-component/registration-component';
import { MembershipRenewModalComponent } from '../../Feature/Registration-component/components/membership-renew-modal.component';
import { MembershipHistoryModalComponent } from '../../Feature/Registration-component/components/membership-history-modal.component';
import { SupervisorWorkspaceSelectionComponent } from '../../Feature/supervisor-workspace-selection/supervisor-workspace-selection';
import {
  MAX_SETTLEMENT_BATCH_SIZE,
  SupervisorMembershipCollectionComponent,
} from '../../Feature/supervisor-membership-collection/supervisor-membership-collection';
import { MembershipReportsSectionComponent } from '../../Feature/reports-component/components/membership-reports-section/membership-reports-section';
import { LoginComponent } from '../../Feature/login-component/login-component';
import { RegistrationTourService } from '../registration/registration-tour.service';
import { NfcReaderService } from '../registration/nfc-reader.service';
import { ScanHubService } from '../Gate/scan-hub.service';
import { UsersServices } from '../Users/users-services';
import {
  MembershipPaymentLine,
  MembershipReceipt,
  SubscriptionPlan,
} from '../../Domain/Membership/membership-finance.models';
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

describe('NPark Membership Lifecycle, Revenue & Supervisor Settlement Integration', () => {
  let httpMock: HttpTestingController;
  let registrationSvc: Registrationservice;
  let financeSvc: MembershipFinanceService;
  let overviewSvc: OverviewServices;
  let authSvc: AuthService;
  let toastSvc: ToastServices;
  let langSvc: LanguageService;
  let recoverySvc: MembershipRecoveryService;

  const samplePlans: SubscriptionPlan[] = [
    {
      id: 'plan-annual',
      name: 'Annual VIP',
      pricingSchemeType: 2,
      price: 3000,
      durationType: 3,
      durationValue: 1,
    },
    {
      id: 'plan-monthly',
      name: 'Monthly 30D',
      pricingSchemeType: 2,
      price: 500,
      durationType: 1,
      durationValue: 30,
    },
    {
      id: 'plan-free',
      name: 'Staff Complimentary',
      pricingSchemeType: 2,
      price: 0,
      durationType: 1,
      durationValue: 30,
    },
  ];

  const sampleMember: ParkingMembershipDto = {
    id: 'mem-1',
    name: 'Ahmed Hassan',
    phone: '01012345678',
    nationalId: '29801011234567',
    vehicleNumber: '1234 أ ب ج',
    cardNumber: 'AABBCC11',
    pricingSchemeId: 'plan-annual',
    pricingSchemeName: 'Annual VIP',
    startTime: null,
    endTime: null,
    createdAt: '2026-01-01T09:00:00',
    endDate: '2026-12-31T12:00:00.1234567',
  };

  const sampleReceipt: MembershipReceipt = {
    membershipId: 'mem-1',
    historyId: 'hist-1',
    transactionId: 'tx-1',
    requestId: 'req-1',
    pricingSchemeId: 'plan-annual',
    previousEndDate: null,
    periodStartDate: '2026-12-14T12:00:00',
    newEndDate: '2027-12-14T12:00:00',
    amount: 3000,
    paymentConfirmed: true,
    settlementStatus: 'Unsettled',
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });

    httpMock = TestBed.inject(HttpTestingController);
    registrationSvc = TestBed.inject(Registrationservice);
    financeSvc = TestBed.inject(MembershipFinanceService);
    overviewSvc = TestBed.inject(OverviewServices);
    authSvc = TestBed.inject(AuthService);
    toastSvc = TestBed.inject(ToastServices);
    langSvc = TestBed.inject(LanguageService);
    recoverySvc = TestBed.inject(MembershipRecoveryService);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
    sessionStorage.clear();
  });

  // ==================== 1. SUBSCRIPTION PLAN MAPPING & CAIRO DATE UTILS ====================

  it('preserves price, durationType, and durationValue from GetWithoudPagination (FE-MEM-001)', () => {
    let plans: SubscriptionPlan[] = [];
    registrationSvc.getAll().subscribe((res) => (plans = res));

    const req = httpMock.expectOne(`${environment.baseUrl}/PricingSchema/GetWithoudPagination`);
    req.flush([
      {
        id: 'p-1',
        name: 'Annual',
        pricingSchemeType: 2,
        price: 3000,
        durationType: 3,
        durationValue: 1,
      },
      {
        id: 'p-2',
        name: 'Entrance Car',
        pricingSchemeType: 1,
        price: 20,
        durationType: 2,
        durationValue: 1,
      },
    ]);

    expect(plans.length).toBe(1);
    expect(plans[0].price).toBe(3000);
    expect(plans[0].durationType).toBe(3);
    expect(plans[0].durationValue).toBe(1);
  });

  it('calculates calendar-year renewal previews without 365-day shift and preserves Cairo wall-clock display', () => {
    const fixedNow = new Date('2026-12-14T10:00:00Z'); // 12:00 Cairo

    // Active early renewal: preserves remaining validity up to 2026-12-31, adds 1 calendar year -> 2027-12-31
    const activePreview = computeIndicativeRenewalPreview(
      '2026-12-31T12:00:00',
      3,
      1,
      fixedNow,
    );
    expect(activePreview?.isExpired).toBeFalse();
    expect(activePreview?.startDisplay).toBe('2026-12-31 12:00');
    expect(activePreview?.endDisplay).toBe('2027-12-31 12:00');

    // Expired renewal: starts from current Cairo time -> +1 calendar year
    const expiredPreview = computeIndicativeRenewalPreview(
      '2026-12-10T12:00:00',
      3,
      1,
      fixedNow,
    );
    expect(expiredPreview?.isExpired).toBeTrue();
    expect(expiredPreview?.startDisplay).toBe('2026-12-14 12:00');
    expect(expiredPreview?.endDisplay).toBe('2027-12-14 12:00');

    // Wall-clock formatting does not shift timezone
    expect(formatCairoWallClock('2026-12-31T12:00:00.1234567', true)).toBe('2026-12-31 12:00');
    expect(formatSubscriptionDuration(3, 1, 'en')).toBe('1 calendar year');
    expect(formatSubscriptionDuration(3, 1, 'ar')).toBe('سنة ميلادية');
  });

  // ==================== 2. MEMBERSHIP CREATION & PROFILE-ONLY EDIT ====================

  it('enforces payment confirmation, resets on plan change, submits full FormData, and replays same UUID on OutcomeUnknown (FE-MEM-002..012)', () => {
    const regSpy = jasmine.createSpyObj<Registrationservice>('Registrationservice', [
      'getAll',
      'getMemberships',
      'addMembership',
      'updateMembership',
    ]);
    regSpy.getAll.and.returnValue(of(samplePlans));
    regSpy.getMemberships.and.returnValue(
      of({
        currentPage: 1,
        pageSize: 10,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
        data: [sampleMember],
      }),
    );

    const token = createFakeJwt({
      role: 'Admin',
      sub: 'admin-1',
      permission: ['Read', 'Create', 'Update', 'RenewMemberships', 'ReadMembershipHistory'],
    });
    localStorage.setItem('auth_token', token);
    localStorage.setItem(
      'auth_user',
      JSON.stringify({
        role: 'Admin',
        permissions: ['Read', 'Create', 'Update', 'RenewMemberships', 'ReadMembershipHistory'],
        gateId: null,
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [RegistrationComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Registrationservice, useValue: regSpy },
        { provide: RegistrationTourService, useValue: { startTour: () => {}, cancelTour: () => {} } },
        { provide: NfcReaderService, useValue: { readUID: async () => 'AABBCC11' } },
        {
          provide: ScanHubService,
          useValue: { start: async () => {}, joinStation: () => {}, scan$: new Subject() },
        },
      ],
    });

    const fixture = TestBed.createComponent(RegistrationComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    // Fill valid member fields & select paid plan
    cmp.form.patchValue({
      subscriberName: 'Sara Ali',
      phone: '01012345678',
      nationalId: '29801011234567',
      cardNo: 'AABB1122',
      pricingSchemaId: 'plan-annual',
      plate: { p1: '', p2: 'أ ب ج', p3: '', p4: '1234' },
    });

    // Unchecked by default -> submission blocked
    expect(cmp.paymentConfirmed()).toBeFalse();
    expect(cmp.canSubmitCreate()).toBeFalse();
    cmp.save();
    expect(regSpy.addMembership).not.toHaveBeenCalled();

    // Check confirmation -> switching plan resets checkbox!
    cmp.onPaymentConfirmChange(true);
    expect(cmp.paymentConfirmed()).toBeTrue();
    cmp.form.get('pricingSchemaId')!.setValue('plan-monthly');
    expect(cmp.paymentConfirmed()).toBeFalse();

    // Switch back to annual, confirm, simulate network failure (status 0) -> OutcomeUnknown
    cmp.form.get('pricingSchemaId')!.setValue('plan-annual');
    cmp.onPaymentConfirmChange(true);

    const submittedFormDatas: FormData[] = [];
    regSpy.addMembership.and.callFake((fd: FormData) => {
      submittedFormDatas.push(fd);
      if (submittedFormDatas.length === 1) {
        return throwError(() => ({ status: 0 }));
      }
      return of(sampleReceipt);
    });

    cmp.save();
    expect(cmp.createOpState()).toBe('OutcomeUnknown');
    expect(submittedFormDatas.length).toBe(1);

    const firstFd = submittedFormDatas[0];
    const firstRequestId = firstFd.get('requestId');
    expect(firstRequestId).toBeTruthy();
    expect(firstFd.get('expectedAmount')).toBe('3000');
    expect(firstFd.get('expectedDurationType')).toBe('3');
    expect(firstFd.get('expectedDurationValue')).toBe('1');
    expect(firstFd.get('paymentConfirmed')).toBe('true');

    // Replay preserves exact same requestId and displays receipt on 200
    cmp.replayFrozenCreation();
    expect(submittedFormDatas.length).toBe(2);
    expect(submittedFormDatas[1].get('requestId')).toBe(firstRequestId);
    expect(cmp.activeReceipt()?.mode).toBe('create');
    expect(cmp.activeReceipt()?.receipt.membershipId).toBe('mem-1');

    // Free plan submits expectedAmount = 0 and paymentConfirmed = false without checkbox
    cmp.closeReceiptModal();
    cmp.form.patchValue({
      subscriberName: 'Free User',
      phone: '01112345678',
      nationalId: '29801011234568',
      cardNo: 'CCDD1122',
      pricingSchemaId: 'plan-free',
      plate: { p1: '', p2: 'د ه و', p3: '', p4: '5678' },
    });
    expect(cmp.isFreeSelectedPlan()).toBeTrue();
    expect(cmp.canSubmitCreate()).toBeTrue();
    cmp.save();
    const freeFd = submittedFormDatas[2];
    expect(freeFd.get('expectedAmount')).toBe('0');
    expect(freeFd.get('paymentConfirmed')).toBe('false');
  });

  it('edits legacy membership profiles without plan selector, omitting pricingSchemeId and handling HTTP 204 (FE-EDIT-001..009)', () => {
    const regSpy = jasmine.createSpyObj<Registrationservice>('Registrationservice', [
      'getAll',
      'getMemberships',
      'addMembership',
      'updateMembership',
    ]);
    regSpy.getAll.and.returnValue(of(samplePlans));
    const legacyMember: ParkingMembershipDto = {
      ...sampleMember,
      id: 'mem-legacy',
      pricingSchemeId: 'retired-legacy-plan-id',
      pricingSchemeName: 'Legacy 2024 Plan',
      endDate: '2025-01-01T12:00:00', // Expired
    };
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

    let capturedUpdateFd: FormData | null = null;
    regSpy.updateMembership.and.callFake((_id: string, fd: FormData) => {
      capturedUpdateFd = fd;
      return of(void 0);
    });

    const token = createFakeJwt({
      role: 'Admin',
      sub: 'admin-1',
      permission: ['Read', 'Update'],
    });
    localStorage.setItem('auth_token', token);
    localStorage.setItem(
      'auth_user',
      JSON.stringify({ role: 'Admin', permissions: ['Read', 'Update'], gateId: null }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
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
    });

    const fixture = TestBed.createComponent(RegistrationComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    cmp.editMembership(legacyMember);
    expect(cmp.isEditing()).toBeTrue();
    expect(cmp.form.valid).toBeTrue(); // Legacy plan does NOT block profile editing!

    cmp.form.get('phone')!.setValue('01299998888');
    cmp.save();

    expect(regSpy.updateMembership).toHaveBeenCalledTimes(1);
    expect(capturedUpdateFd!.get('id')).toBe('mem-legacy');
    expect(capturedUpdateFd!.get('phone')).toBe('01299998888');
    expect(capturedUpdateFd!.has('pricingSchemeId')).toBeFalse();
    expect(cmp.activeReceipt()).toBeNull(); // No renewal receipt shown on profile edit!
  });

  // ==================== 3. RENEWAL MODAL (RAW EXPIRE STRING & REPLAY) ====================

  it('preserves exact raw endDate string with fractional precision and retains UUID across network errors (FE-REN-006..011)', () => {
    const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
      'renewMembership',
    ]);
    const sentPayloads: any[] = [];
    finSpy.renewMembership.and.callFake((_id: string, payload: any) => {
      sentPayloads.push(payload);
      if (sentPayloads.length === 1) {
        return throwError(() => ({ status: 503 }));
      }
      return of({ ...sampleReceipt, requestId: payload.requestId });
    });

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [MembershipRenewModalComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MembershipFinanceService, useValue: finSpy },
      ],
    });

    const fixture = TestBed.createComponent(MembershipRenewModalComponent);
    const cmp = fixture.componentInstance;
    cmp.membership = sampleMember; // endDate: '2026-12-31T12:00:00.1234567'
    cmp.plans = samplePlans;
    fixture.detectChanges();

    expect(cmp.canSubmit()).toBeFalse(); // Unchecked payment confirmation
    cmp.onPaymentConfirmToggle(true);
    expect(cmp.canSubmit()).toBeTrue();

    let emittedReceipt: MembershipReceipt | null = null;
    cmp.renewed.subscribe((ev) => (emittedReceipt = ev.receipt));

    // First attempt -> 503 -> OutcomeUnknown
    cmp.submitRenewal();
    expect(cmp.opState()).toBe('OutcomeUnknown');
    expect(sentPayloads[0].expectedEndDate).toBe('2026-12-31T12:00:00.1234567');
    const originalUuid = sentPayloads[0].requestId;
    expect(originalUuid).toBeTruthy();

    // Replay -> exact same UUID & payload -> Succeeded
    cmp.replayPendingRenewal();
    expect(sentPayloads.length).toBe(2);
    expect(sentPayloads[1].requestId).toBe(originalUuid);
    expect(sentPayloads[1].expectedEndDate).toBe('2026-12-31T12:00:00.1234567');
    expect(emittedReceipt).toBeTruthy();
  });

  // ==================== 4. MEMBERSHIP HISTORY (LEGACY EMPTY STATE & PAGINATION) ====================

  it('loads paginated history and renders legacy empty state cleanly (FE-HIS-001..007)', () => {
    const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
      'getMembershipHistory',
    ]);
    finSpy.getMembershipHistory.and.returnValue(
      of({
        from: null,
        to: null,
        pageNumber: 1,
        pageSize: 25,
        totalItems: 0,
        data: [],
      }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [MembershipHistoryModalComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MembershipFinanceService, useValue: finSpy },
      ],
    });

    const fixture = TestBed.createComponent(MembershipHistoryModalComponent);
    const localLang = TestBed.inject(LanguageService);
    fixture.componentInstance.membership = sampleMember;

    // Arabic legacy empty state
    localLang.set('ar');
    fixture.detectChanges();
    expect(finSpy.getMembershipHistory).toHaveBeenCalledWith('mem-1', {
      from: undefined,
      to: undefined,
      pageNumber: 1,
      pageSize: 25,
    });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('لا يوجد سجل اشتراك مسجل');

    // English legacy empty state
    localLang.set('en');
    fixture.detectChanges();
    expect(el.textContent).toContain('financial history');
  });

  it('controls SupervisorWorkspaceSelectionComponent access based on SettleMemberships and gate scope (FE-AUTH-004..010)', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SupervisorWorkspaceSelectionComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });

    const router = TestBed.inject(Router);
    const navSpy = spyOn(router, 'navigate');

    // 1. Gateless Supervisor WITH SettleMemberships -> both workspaces accessible
    localStorage.setItem(
      'auth_token',
      createFakeJwt({ role: 'Supervisor', sub: 'sup-1', permission: ['SettleMemberships'] }),
    );
    localStorage.setItem(
      'auth_user',
      JSON.stringify({ role: 'Supervisor', permissions: ['SettleMemberships'], gateId: null }),
    );

    const fixture = TestBed.createComponent(SupervisorWorkspaceSelectionComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    expect(cmp.hasSettlePermission).toBeTrue();
    expect(cmp.hasGateScope).toBeFalse();
    expect(cmp.canEnterMembershipCollection).toBeTrue();

    cmp.selectGateOperations();
    expect(navSpy).toHaveBeenCalledWith(['/gate-selection']);

    navSpy.calls.reset();
    cmp.selectMembershipCollection();
    expect(navSpy).toHaveBeenCalledWith(['/supervisor/membership-collection']);

    // 2. Supervisor WITHOUT SettleMemberships -> membership workspace inaccessible
    localStorage.setItem(
      'auth_token',
      createFakeJwt({ role: 'Supervisor', sub: 'sup-2', permission: ['CollectTickets'] }),
    );
    localStorage.setItem(
      'auth_user',
      JSON.stringify({ role: 'Supervisor', permissions: ['CollectTickets'], gateId: null }),
    );
    expect(cmp.hasSettlePermission).toBeFalse();
    expect(cmp.canEnterMembershipCollection).toBeFalse();

    // 3. Gate-scoped Supervisor WITH SettleMemberships -> cannot enter office workspace without reauth
    localStorage.setItem(
      'auth_token',
      createFakeJwt({
        role: 'Supervisor',
        sub: 'sup-1',
        permission: ['SettleMemberships'],
        gateId: 'gate-1',
      }),
    );
    localStorage.setItem(
      'auth_user',
      JSON.stringify({ role: 'Supervisor', permissions: ['SettleMemberships'], gateId: 'gate-1' }),
    );
    expect(cmp.hasGateScope).toBeTrue();
    expect(cmp.canEnterMembershipCollection).toBeFalse();
  });

  it('denies MembershipReportsSectionComponent when ViewMembershipFinance permission is absent (FE-REV-013)', () => {
    const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
      'getMembershipRevenueReport',
    ]);
    const usersSpy = jasmine.createSpyObj<UsersServices>('UsersServices', ['getAll']);
    usersSpy.getAll.and.returnValue(of([]));

    localStorage.setItem('auth_token', createFakeJwt({ role: 'Admin', permission: ['Read'] }));
    localStorage.setItem(
      'auth_user',
      JSON.stringify({ role: 'Admin', permissions: ['Read'], gateId: null }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [MembershipReportsSectionComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MembershipFinanceService, useValue: finSpy },
        { provide: UsersServices, useValue: usersSpy },
      ],
    });

    const fixture = TestBed.createComponent(MembershipReportsSectionComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.hasFinancePermission).toBeFalse();
    expect(finSpy.getMembershipRevenueReport).not.toHaveBeenCalled();
  });

  // ==================== 5. SUPERVISOR AUTH, SESSION SCOPE & GUARDS ====================

  it('redirects Supervisor to workspace selection, prevents stale gate inheritance, and guards office collection (FE-AUTH-001..012)', () => {
    // Pre-seed stale gate state from previous gate session
    localStorage.setItem('auth_token', createFakeJwt({ role: 'Supervisor', gateId: 'gate-old' }));
    localStorage.setItem(
      'auth_user',
      JSON.stringify({ role: 'Supervisor', permissions: ['SettleMemberships'], gateId: 'gate-old' }),
    );

    // Fresh gateless login must clear stale gate state completely
    const freshToken = createFakeJwt({
      role: 'Supervisor',
      sub: 'sup-1',
      permission: ['SettleMemberships'],
    });
    authSvc.login({ userName: 'sup1', password: 'pw', remember: true }).subscribe();
    const loginReq = httpMock.expectOne(`${environment.baseUrl}/auth/login`);
    loginReq.flush({
      token: freshToken,
      roleName: 'Supervisor',
      permissions: ['SettleMemberships'],
      gateId: null,
      gateDevicePeripheral: null,
    });

    expect(authSvc.getGateId()).toBeNull();
    expect(authSvc.hasGateScope()).toBeFalse();
    expect(authSvc.isGatelessSession()).toBeTrue();
    expect(authSvc.hasPermission('SettleMemberships')).toBeTrue();

    // authGuard allows gateless Supervisor with SettleMemberships
    const router = TestBed.inject(Router);
    spyOn(router, 'navigate');
    const allowed = TestBed.runInInjectionContext(() =>
      authGuard(
        {
          data: {
            roles: ['Supervisor'],
            permissions: ['SettleMemberships'],
            sessionScope: 'gateless',
          },
        } as any,
        { url: '/supervisor/membership-collection' } as any,
      ),
    );
    expect(allowed).toBeTrue();

    // Gate-scoped Supervisor JWT is blocked from office membership collection and redirected for reauth
    authSvc.updateToken(
      createFakeJwt({
        role: 'Supervisor',
        sub: 'sup-1',
        permission: ['SettleMemberships'],
        gateId: 'gate-99',
      }),
    );
    expect(authSvc.hasGateScope()).toBeTrue();

    const blockedGateScoped = TestBed.runInInjectionContext(() =>
      authGuard(
        {
          data: {
            roles: ['Supervisor'],
            permissions: ['SettleMemberships'],
            sessionScope: 'gateless',
          },
        } as any,
        { url: '/supervisor/membership-collection' } as any,
      ),
    );
    expect(blockedGateScoped).toBeFalse();
    expect(router.navigate).toHaveBeenCalledWith(['/supervisor/workspace-selection'], {
      queryParams: { reauthRequired: 'true' },
    });

    // Updating to a gateless token must NOT inherit stale gate-99
    authSvc.updateToken(freshToken);
    expect(authSvc.getGateId()).toBeNull();
  });

  it('routes roles accurately after login (Admin -> overview, Cashiers -> gate-selection, Supervisor -> workspace-selection)', () => {
    const router = TestBed.inject(Router);
    const navSpy = spyOn(router, 'navigate');

    const fixture = TestBed.createComponent(LoginComponent);
    const loginCmp = fixture.componentInstance;

    // Supervisor -> workspace selection
    localStorage.setItem(
      'auth_user',
      JSON.stringify({ role: 'Supervisor', permissions: ['SettleMemberships'], gateId: null }),
    );
    loginCmp.navigateAfterLogin();
    expect(navSpy).toHaveBeenCalledWith(['/supervisor/workspace-selection']);

    // EntranceCashier -> gate selection (unchanged)
    navSpy.calls.reset();
    localStorage.setItem(
      'auth_user',
      JSON.stringify({ role: 'EntranceCashier', permissions: [], gateId: null }),
    );
    loginCmp.navigateAfterLogin();
    expect(navSpy).toHaveBeenCalledWith(['/gate-selection']);

    // Admin -> overview (unchanged)
    navSpy.calls.reset();
    localStorage.setItem(
      'auth_user',
      JSON.stringify({ role: 'Admin', permissions: ['ViewMembershipFinance'], gateId: null }),
    );
    loginCmp.navigateAfterLogin();
    expect(navSpy).toHaveBeenCalledWith(['/overview']);
  });

  // ==================== 6. SUPERVISOR SETTLEMENT SELECTION, PREVIEW & CONFIRM ====================

  it('enforces single-employee & max-100 rules, preview invalidation, ineligible block, and exact preview total on confirm (FE-SET-001..020)', () => {
    const makeTx = (idx: number, empId = 'emp-1', empName = 'Emp One'): MembershipPaymentLine => ({
      transactionId: `tx-${idx}`,
      membershipId: `mem-${idx}`,
      historyId: `hist-${idx}`,
      requestId: `req-${idx}`,
      memberName: `Member ${idx}`,
      transactionType: 1,
      pricingSchemeId: 'plan-annual',
      pricingSchemeName: 'Annual VIP',
      durationType: 3,
      durationValue: 1,
      amount: 1000,
      receivedByUserId: empId,
      receivedByName: empName,
      gateId: null,
      paymentConfirmedAtUtc: '2026-12-10T10:00:00Z',
      businessDate: '2026-12-10',
      settlementId: null,
      settledAtUtc: null,
      settlementStatus: 'Unsettled',
    });

    const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
      'getUnsettledTransactions',
      'previewSettlement',
      'confirmSettlement',
      'getSettlements',
      'getSettlementById',
    ]);

    const txEmp1A = makeTx(1, 'emp-1', 'Emp One');
    const txEmp1B = makeTx(2, 'emp-1', 'Emp One');
    const txEmp2 = makeTx(3, 'emp-2', 'Emp Two');

    finSpy.getUnsettledTransactions.and.returnValue(
      of({
        from: null,
        to: null,
        pageNumber: 1,
        pageSize: 25,
        totalItems: 3,
        data: [txEmp1A, txEmp1B, txEmp2],
      }),
    );
    finSpy.getSettlements.and.returnValue(
      of({ from: null, to: null, pageNumber: 1, pageSize: 25, totalItems: 0, data: [] }),
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [SupervisorMembershipCollectionComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: MembershipFinanceService, useValue: finSpy },
      ],
    });

    const fixture = TestBed.createComponent(SupervisorMembershipCollectionComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    // Unsettled query does NOT default to today's date
    expect(finSpy.getUnsettledTransactions).toHaveBeenCalledWith({
      from: undefined,
      to: undefined,
      employeeUserId: undefined,
      transactionType: undefined,
      pageNumber: 1,
      pageSize: 25,
    });

    // Single employee batch enforcement (mixing blocked)
    cmp.toggleRowSelection(txEmp1A);
    cmp.toggleRowSelection(txEmp1B);
    cmp.toggleRowSelection(txEmp2); // Should be rejected!
    expect(cmp.selectedCount()).toBe(2);
    expect(cmp.selectedEmployeeId()).toBe('emp-1');

    // Ineligible preview disables confirmation
    finSpy.previewSettlement.and.returnValue(
      of({
        employeeUserId: 'emp-1',
        employeeName: 'Emp One',
        transactions: [txEmp1A],
        totalAmount: 1000,
        transactionCount: 1,
        eligible: false,
        unavailableIds: [],
        alreadySettledIds: ['tx-2'],
      }),
    );
    cmp.requestPreview();
    expect(cmp.activePreview()?.eligible).toBeFalse();
    cmp.supervisorConfirmed.set(true);
    expect(cmp.canConfirmSettlement()).toBeFalse();

    // Changing selection invalidates preview
    cmp.toggleRowSelection(txEmp1B);
    expect(cmp.activePreview()).toBeNull();

    // Valid eligible preview & confirm uses exact preview totalAmount
    finSpy.previewSettlement.and.returnValue(
      of({
        employeeUserId: 'emp-1',
        employeeName: 'Emp One',
        transactions: [txEmp1A],
        totalAmount: 1000,
        transactionCount: 1,
        eligible: true,
        unavailableIds: [],
        alreadySettledIds: [],
      }),
    );

    let confirmPayload: any = null;
    finSpy.confirmSettlement.and.callFake((req: any) => {
      confirmPayload = req;
      return of({
        settlementId: 'set-1',
        requestId: req.requestId,
        supervisorUserId: 'sup-1',
        supervisorName: 'Supervisor One',
        employeeUserId: 'emp-1',
        employeeName: 'Emp One',
        gateId: null,
        totalAmount: 1000,
        transactionCount: 1,
        settledAtUtc: '2026-12-15T09:00:00Z',
        businessDate: '2026-12-15',
        transactions: [txEmp1A],
      });
    });

    cmp.requestPreview();
    expect(cmp.activePreview()?.eligible).toBeTrue();
    cmp.supervisorConfirmed.set(true);
    expect(cmp.canConfirmSettlement()).toBeTrue();
    cmp.confirmSettlement();

    expect(confirmPayload.employeeUserId).toBe('emp-1');
    expect(confirmPayload.expectedTotalAmount).toBe(1000);
    expect(confirmPayload.transactionIds).toEqual(['tx-1']);
    expect(cmp.settlementReceipt()?.settlementId).toBe('set-1');
    expect(cmp.selectedCount()).toBe(0);

    // Max 100 transactions enforcement
    for (let i = 1; i <= MAX_SETTLEMENT_BATCH_SIZE + 2; i++) {
      cmp.toggleRowSelection(makeTx(100 + i, 'emp-1', 'Emp One'));
    }
    expect(cmp.selectedCount()).toBe(MAX_SETTLEMENT_BATCH_SIZE);
  });

  // ==================== 7. DASHBOARD REVENUE RECONCILIATION & 4 REPORTS ====================

  it('maps all 9 membership revenue totals on Dashboard without double-counting totalRevenue (FE-REV-001..006)', () => {
    let dto: any = null;
    overviewSvc.getDashboard('2026-12-01', '2026-12-14').subscribe((res) => (dto = res));

    const req = httpMock.expectOne(
      (r) =>
        r.url === `${environment.baseUrl}/dashboard` &&
        r.params.get('from') === '2026-12-01' &&
        r.params.get('to') === '2026-12-14',
    );
    req.flush({
      totalRevenue: 45000, // 15,000 tickets + 5,000 sanctions + 25,000 memberships
      collectedRevenue: 30000,
      pendingRevenue: 15000,
      ticketBaseRevenue: 15000,
      totalExceedRevenue: 5000,
      membershipRelatedRevenue: 4000, // subscriber parking/sanction revenue (distinct!)
      totalMembershipRevenue: 25000,
      newMembershipRevenue: 15000,
      membershipRenewalRevenue: 10000,
      settledMembershipRevenue: 12000,
      unsettledMembershipRevenue: 13000,
      newMembershipTransactionsCount: 5,
      renewalTransactionsCount: 4,
      settledMembershipTransactionsCount: 4,
      unsettledMembershipTransactionsCount: 5,
    });

    expect(dto.totalRevenue).toBe(45000); // NOT 70000!
    expect(dto.totalMembershipRevenue).toBe(25000);
    expect(dto.newMembershipRevenue).toBe(15000);
    expect(dto.membershipRenewalRevenue).toBe(10000);
    expect(dto.settledMembershipRevenue).toBe(12000);
    expect(dto.unsettledMembershipRevenue).toBe(13000);
    expect(dto.membershipRelatedRevenue).toBe(4000);
  });

  it('calls all four membership report endpoints with server pagination and authoritative totals (FE-REV-007..013)', () => {
    financeSvc
      .getMembershipRevenueReport({ from: '2026-12-01', to: '2026-12-14', pageNumber: 1, pageSize: 25 })
      .subscribe((rep) => {
        expect(rep.totalItems).toBe(40);
        expect(rep.totals.totalMembershipRevenue).toBe(120000);
      });
    const revReq = httpMock.expectOne(
      (r) => r.url === `${environment.baseUrl}/reports/membership-revenue`,
    );
    revReq.flush({
      from: '2026-12-01',
      to: '2026-12-14',
      pageNumber: 1,
      pageSize: 25,
      totalItems: 40,
      data: [],
      totals: {
        totalMembershipRevenue: 120000,
        newMembershipRevenue: 70000,
        membershipRenewalRevenue: 50000,
        settledMembershipRevenue: 90000,
        unsettledMembershipRevenue: 30000,
        newMembershipTransactionsCount: 25,
        renewalTransactionsCount: 15,
        settledMembershipTransactionsCount: 30,
        unsettledMembershipTransactionsCount: 10,
        transactionCount: 40,
      },
    });

    financeSvc.getMembershipHistoryReport({ pageNumber: 1, pageSize: 25 }).subscribe((rep) => {
      expect(rep.totalItems).toBe(12);
    });
    const histReq = httpMock.expectOne(
      (r) => r.url === `${environment.baseUrl}/reports/membership-history`,
    );
    histReq.flush({ from: null, to: null, pageNumber: 1, pageSize: 25, totalItems: 12, data: [] });

    financeSvc
      .getEmployeeCollectionReport('emp-1', { from: '2026-12-14', to: '2026-12-14' })
      .subscribe((rep) => {
        expect(rep.totals.totalMembershipRevenue).toBe(3000);
      });
    const empReq = httpMock.expectOne(
      (r) => r.url === `${environment.baseUrl}/reports/membership-employees/emp-1/collections`,
    );
    empReq.flush({
      from: '2026-12-14',
      to: '2026-12-14',
      pageNumber: 1,
      pageSize: 25,
      totalItems: 1,
      employeeUserId: 'emp-1',
      employeeName: 'Emp One',
      data: [],
      totals: { totalMembershipRevenue: 3000, transactionCount: 1 },
    });

    financeSvc
      .getSupervisorSettlementReport('sup-1', { from: '2026-12-15', to: '2026-12-15' })
      .subscribe((rep) => {
        expect(rep.totalAmount).toBe(3000);
        expect(rep.transactionCount).toBe(1);
      });
    const supReq = httpMock.expectOne(
      (r) => r.url === `${environment.baseUrl}/reports/membership-supervisors/sup-1/settlements`,
    );
    supReq.flush({
      from: '2026-12-15',
      to: '2026-12-15',
      pageNumber: 1,
      pageSize: 25,
      totalItems: 1,
      totalAmount: 3000,
      transactionCount: 1,
      data: [],
    });
  });

  // ==================== 8. PROBLEM DETAILS ERROR MAPPING ====================

  it('localizes membership ProblemDetails error codes in Arabic and English', () => {
    const codes = [
      'Membership.PriceMismatch',
      'Membership.DurationMismatch',
      'Membership.RenewalConflict',
      'Membership.PlanChangeRequiresRenewal',
      'Membership.RequestIdConflict',
      'Membership.TransactionAlreadySettled',
      'Membership.SettlementAmountMismatch',
      'Membership.Forbidden',
    ];

    for (const code of codes) {
      langSvc.set('en');
      const enMsg = toastSvc.getReasonMessage(code, '');
      expect(enMsg).toBeTruthy();
      expect(enMsg).not.toBe(code);

      langSvc.set('ar');
      const arMsg = toastSvc.getReasonMessage(code, '');
      expect(arMsg).toBeTruthy();
      expect(arMsg).not.toBe(code);
    }
  });
});
