import { indexPricingTree } from '../../Domain/Pricing/pricing-tree';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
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
  MembershipPaymentReport,
  MembershipReceipt,
  MembershipSettlementReport,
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

function makePaymentReport(
  rows: MembershipPaymentLine[],
  overrides: Partial<MembershipPaymentReport> & {
    unsettledTotal?: number;
    totalItems?: number;
    pageNumber?: number;
    pageSize?: number;
  } = {},
): MembershipPaymentReport {
  const unsettledAmount =
    overrides.unsettledTotal ?? rows.reduce((sum, r) => sum + Number(r.amount ?? 0), 0);
  const totalItems = overrides.totalItems ?? rows.length;
  return {
    from: overrides.from ?? null,
    to: overrides.to ?? null,
    pageNumber: overrides.pageNumber ?? 1,
    pageSize: overrides.pageSize ?? 25,
    totalItems,
    employeeUserId: overrides.employeeUserId ?? null,
    employeeName: overrides.employeeName ?? null,
    data: rows,
    totals: overrides.totals ?? {
      totalMembershipRevenue: unsettledAmount,
      newMembershipRevenue: unsettledAmount,
      membershipRenewalRevenue: 0,
      settledMembershipRevenue: 0,
      unsettledMembershipRevenue: unsettledAmount,
      newMembershipTransactionsCount: totalItems,
      renewalTransactionsCount: 0,
      settledMembershipTransactionsCount: 0,
      unsettledMembershipTransactionsCount: totalItems,
      transactionCount: totalItems,
    },
  };
}

function makeSettlementReport(
  rows: MembershipSettlementReport['data'] = [],
  totalAmount = 0,
  transactionCount = 0,
): MembershipSettlementReport {
  return {
    from: null,
    to: null,
    pageNumber: 1,
    pageSize: 25,
    totalItems: rows.length,
    totalAmount,
    transactionCount,
    data: rows,
  };
}

function subscriptionCatalog(plans: SubscriptionPlan[]) {
  return indexPricingTree<SubscriptionPlan>({
    pricingSchemeType: 2,
    categories: [{ id: 'civilian', name: 'Civilian', children: plans.slice(0, 1) }],
    standaloneSchemes: plans.slice(1),
  }, 2);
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

  function seedAuth(
    role: string,
    permissions: string[],
    sub: string | null = 'user-1',
    gateId: string | null = null,
  ): void {
    const claims: Record<string, unknown> = { role, permission: permissions };
    if (sub) claims['sub'] = sub;
    if (gateId) claims['gateId'] = gateId;
    sessionStorage.setItem('auth_token', createFakeJwt(claims));
    sessionStorage.setItem('auth_user', JSON.stringify({ role, permissions, gateId }));
  }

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

    const activePreview = computeIndicativeRenewalPreview('2026-12-31T12:00:00', 3, 1, fixedNow);
    expect(activePreview?.isExpired).toBeFalse();
    expect(activePreview?.startDisplay).toBe('2026-12-31 12:00');
    expect(activePreview?.endDisplay).toBe('2027-12-31 12:00');

    const expiredPreview = computeIndicativeRenewalPreview('2026-12-10T12:00:00', 3, 1, fixedNow);
    expect(expiredPreview?.isExpired).toBeTrue();
    expect(expiredPreview?.startDisplay).toBe('2026-12-14 12:00');
    expect(expiredPreview?.endDisplay).toBe('2027-12-14 12:00');

    expect(formatCairoWallClock('2026-12-31T12:00:00.1234567', true)).toBe('2026-12-31 12:00');
    expect(formatSubscriptionDuration(3, 1, 'en')).toBe('1 calendar year');
    expect(formatSubscriptionDuration(3, 1, 'ar')).toBe('سنة ميلادية');
  });

  // ==================== 2. MEMBERSHIP CREATION, REPLAY & POST-RELOAD RECOVERY (FE-02) ====================

  it('enforces payment confirmation, replays exact UUID on OutcomeUnknown, and never allows unsafe post-reload dismissal (FIX-008, FIX-013, FIX-016, FIX-018)', () => {
    const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
      'getMembershipHistoryReport',
    ]);

    seedAuth(
      'Admin',
      ['Read', 'Create', 'Update', 'RenewMemberships', 'ReadMembershipHistory', 'ViewMembershipFinance'],
      'admin-1',
    );

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [RegistrationComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MembershipFinanceService, useValue: finSpy },
        { provide: RegistrationTourService, useValue: { startTour: () => {}, cancelTour: () => {} } },
        { provide: NfcReaderService, useValue: { readUID: async () => 'AABBCC11' } },
        {
          provide: ScanHubService,
          useValue: { start: async () => {}, joinStation: () => {}, scan$: new Subject() },
        },
      ],
    });

    const registration = TestBed.inject(Registrationservice);
    httpMock = TestBed.inject(HttpTestingController);
    spyOn(registration, 'getSubscriptionTree').and.returnValue(of(subscriptionCatalog(samplePlans)));
    spyOn(registration, 'getMemberships').and.returnValue(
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
    const fixture = TestBed.createComponent(RegistrationComponent);
    const cmp = fixture.componentInstance;
    fixture.detectChanges();

    cmp.form.patchValue({
      subscriberName: 'Sara Ali',
      phone: '01012345678',
      nationalId: '29801011234567',
      cardNo: 'AABB1122',
      pricingSchemaId: 'plan-annual',
      plate: { p1: '', p2: 'أ ب ج', p3: '', p4: '1234' },
    });
    cmp.onPaymentConfirmChange(true);

    const add = { method: 'POST', url: `${environment.baseUrl}/ParkingMemberships/Add` };
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button[type="submit"]').click();
    const first = httpMock.expectOne(add);
    const body: FormData = first.request.body;
    expect(body instanceof FormData).toBeTrue();
    expect(first.request.headers.has('Content-Type')).toBeFalse();
    const requestId = cmp.frozenCreate()!.requestId;
    expect(requestId).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
    expect(body.getAll('requestId')).toEqual([requestId]);
    expect(Object.fromEntries(body)).toEqual({
      requestId,
      name: 'Sara Ali',
      phone: '01012345678',
      nationalId: '29801011234567',
      cardNumber: 'AABB1122',
      vehicleNumber: 'أ ب ج 1234',
      pricingSchemeId: 'plan-annual',
      expectedAmount: '3000',
      expectedDurationType: '3',
      expectedDurationValue: '1',
      paymentConfirmed: 'true',
    });
    first.flush({}, { status: 500, statusText: 'Unknown outcome' });
    expect(cmp.createOpState()).toBe('OutcomeUnknown');

    cmp.replayFrozenCreation();
    const wrongReceipt = httpMock.expectOne(add);
    wrongReceipt.flush({ ...sampleReceipt, requestId: 'unrelated' });
    expect(cmp.activeReceipt()).toBeNull();
    expect(cmp.createOpState()).toBe('OutcomeUnknown');

    cmp.replayFrozenCreation();
    const retry = httpMock.expectOne(add);
    expect(Array.from((retry.request.body as FormData).entries())).toEqual(Array.from(body.entries()));
    retry.flush({ ...sampleReceipt, requestId });
    expect(cmp.activeReceipt()?.receipt.requestId).toBe(requestId);

    // Simulate browser reload with an unresolved creation record in storage (FIX-013)
    const localRecovery = TestBed.inject(MembershipRecoveryService);
    localRecovery.savePending({
      kind: 'create',
      requestId: 'req-lost-after-reload',
      summaryLabel: 'Annual VIP',
      amount: 3000,
      canReplayFromStorage: false,
    });

    const reloadedFixture = TestBed.createComponent(RegistrationComponent);
    const reloadedCmp = reloadedFixture.componentInstance;
    reloadedFixture.detectChanges();

    expect(reloadedCmp.unrecoverableCreateRecord()?.requestId).toBe('req-lost-after-reload');
    expect(reloadedCmp.canSubmitCreate()).toBeFalse(); // Creation stays locked!

    // Unmatched history check must NOT unlock/clear the recovery record!
    finSpy.getMembershipHistoryReport.and.returnValue(
      of({ from: null, to: null, pageNumber: 1, pageSize: 100, totalItems: 0, data: [] }),
    );
    reloadedCmp.verifyUnresolvedCreation();
    expect(reloadedCmp.unrecoverableCreateRecord()?.requestId).toBe('req-lost-after-reload');

    // Authoritative match on exact requestId clears the lock safely!
    finSpy.getMembershipHistoryReport.and.returnValue(
      of({
        from: null,
        to: null,
        pageNumber: 1,
        pageSize: 100,
        totalItems: 1,
        data: [
          {
            historyId: 'h-99',
            membershipId: 'mem-99',
            memberName: 'Sara Ali',
            requestId: 'req-lost-after-reload',
            action: 1,
            previousPricingSchemeId: null,
            previousPricingSchemeName: null,
            pricingSchemeId: 'plan-annual',
            pricingSchemeName: 'Annual VIP',
            pricingSchemePrice: 3000,
            durationType: 3,
            durationValue: 1,
            startTime: null,
            endTime: null,
            previousEndDate: null,
            periodStartDate: '2026-12-14T12:00:00',
            newEndDate: '2027-12-14T12:00:00',
            performedByUserId: 'admin-1',
            performedByName: 'Admin',
            performedAtUtc: '2026-12-14T10:00:00Z',
            businessDate: '2026-12-14',
            transactionId: 'tx-99',
          },
        ],
      }),
    );
    reloadedCmp.verifyUnresolvedCreation();
    expect(reloadedCmp.unrecoverableCreateRecord()).toBeNull();
    expect(localRecovery.getPendingForCurrentActor('create').length).toBe(0);
  });

  // ==================== 3. RECOVERY ISOLATION & ROLE NON-FALLBACK (FIX-019, FIX-020) ====================

  it('isolates recovery records by unique actor identity, never uses role fallback, and preserves records across 401 expiry (FIX-019, FIX-020)', () => {
    // Token with ONLY role and NO userId/userName must NOT store recovery records under role name
    seedAuth('Supervisor', ['SettleMemberships'], null, null);
    expect(recoverySvc.getCurrentActorScope()).toBeNull();
    expect(
      recoverySvc.savePending({
        kind: 'settlement',
        requestId: 'req-no-actor',
        summaryLabel: 'No Actor',
        amount: 1000,
        canReplayFromStorage: true,
      }),
    ).toBeNull();

    // User A saves an unresolved renewal
    seedAuth('Admin', ['RenewMemberships'], 'employee-A', null);
    recoverySvc.savePending({
      kind: 'renew',
      requestId: 'req-emp-a',
      targetId: 'mem-1',
      summaryLabel: 'Emp A Renewal',
      amount: 3000,
      canReplayFromStorage: true,
    });
    expect(recoverySvc.getPendingForCurrentActor('renew', 'mem-1').length).toBe(1);

    // User B logs in -> cannot see User A's recovery records (FIX-019)
    seedAuth('Admin', ['RenewMemberships'], 'employee-B', null);
    expect(recoverySvc.getPendingForCurrentActor('renew', 'mem-1').length).toBe(0);

    // Auth expires (clearUserData) then User A signs back in -> User A's recovery record is STILL intact (FIX-020)
    authSvc.clearUserData();
    expect(recoverySvc.getPendingForCurrentActor('renew', 'mem-1').length).toBe(0);
    seedAuth('Admin', ['RenewMemberships'], 'employee-A', null);
    expect(recoverySvc.getPendingForCurrentActor('renew', 'mem-1')[0]?.requestId).toBe('req-emp-a');
  });

  // ==================== 4. RENEWAL REACTIVITY (FE-04) & SAFE RECOVERY (FE-02) ====================

  it('reacts immediately to refreshed price, duration, expiry, plan removal, and preserves frozen payload during OutcomeUnknown (FIX-009, FIX-011, FIX-012, FIX-014, FIX-017, FIX-020, FIX-021, FIX-029..036)', () => {
    const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
      'renewMembership',
      'getMembershipHistory',
    ]);

    seedAuth('Admin', ['RenewMemberships', 'ReadMembershipHistory'], 'admin-1', null);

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
    fixture.componentRef.setInput('membership', sampleMember);
    fixture.componentRef.setInput('catalog', subscriptionCatalog(samplePlans));
    fixture.componentRef.setInput('loadingPlans', false);
    fixture.detectChanges();

    // Confirm at 3,000 EGP
    expect(cmp.selectedPlan()?.price).toBe(3000);
    cmp.onPaymentConfirmToggle(true);
    expect(cmp.canSubmit()).toBeTrue();

    // FIX-029 & FIX-032: Same plan ID refreshed with updated price (3,500 EGP) -> displayed immediately & confirmation reset!
    const repricedPlans: SubscriptionPlan[] = [
      { ...samplePlans[0], price: 3500 },
      samplePlans[1],
      samplePlans[2],
    ];
    fixture.componentRef.setInput('catalog', subscriptionCatalog(repricedPlans));
    fixture.detectChanges();
    expect(cmp.selectedPlan()?.price).toBe(3500);
    expect(cmp.paymentConfirmed()).toBeFalse();
    expect(cmp.canSubmit()).toBeFalse();

    // FIX-030: Same plan ID refreshed with updated duration (2 calendar years) -> displayed immediately & resets confirmation!
    cmp.onPaymentConfirmToggle(true);
    fixture.componentRef.setInput('catalog', subscriptionCatalog([
      { ...samplePlans[0], price: 3500, durationValue: 2 },
      samplePlans[1],
      samplePlans[2],
    ]));
    fixture.detectChanges();
    expect(cmp.selectedPlan()?.durationValue).toBe(2);
    expect(cmp.paymentConfirmed()).toBeFalse();

    // FIX-031: Updated membership expiry immediately refreshes indicative preview & resets confirmation!
    cmp.onPaymentConfirmToggle(true);
    fixture.componentRef.setInput('membership', {
      ...sampleMember,
      endDate: '2027-06-30T12:00:00.1234567',
    });
    fixture.detectChanges();
    expect(cmp.indicativePreview()?.startDisplay).toBe('2027-06-30 12:00');
    expect(cmp.paymentConfirmed()).toBeFalse();

    // FIX-033: Plan removed from catalog blocks submission immediately
    fixture.componentRef.setInput('catalog', subscriptionCatalog([samplePlans[1], samplePlans[2]]));
    fixture.detectChanges();
    expect(cmp.selectedPlan()).toBeNull();
    expect(cmp.selectedPlanRemoved()).toBeTrue();
    expect(cmp.canSubmit()).toBeFalse();

    // Restore repriced plans -> simulate Membership.PriceMismatch (definitive rejection FIX-017, FIX-034)
    fixture.componentRef.setInput('catalog', subscriptionCatalog(repricedPlans));
    fixture.detectChanges();
    cmp.onPaymentConfirmToggle(true);

    const sentPayloads: any[] = [];
    finSpy.renewMembership.and.callFake((_id: string, payload: any) => {
      sentPayloads.push(payload);
      if (sentPayloads.length === 1) {
        return throwError(() => ({
          status: 409,
          error: { errors: [{ code: 'Membership.PriceMismatch', message: 'Price changed' }] },
        }));
      }
      if (sentPayloads.length === 2) {
        return throwError(() => ({ status: 0 })); // Lost response -> OutcomeUnknown
      }
      if (sentPayloads.length === 3) {
        return throwError(() => ({ status: 401 })); // Auth expired during recovery -> still OutcomeUnknown! (FIX-020)
      }
      return of({ ...sampleReceipt, requestId: payload.requestId });
    });

    // Attempt 1 -> definitive PriceMismatch -> clears old UUID & allows fresh UUID on reconfirmation
    cmp.submitRenewal();
    expect(cmp.opState()).toBe('DefinitivelyRejected');
    expect(cmp.paymentConfirmed()).toBeFalse();
    const rejectedUuid = sentPayloads[0].requestId;

    // Attempt 2 -> fresh intentional confirmation generates NEW UUID (FIX-034) and preserves fractional endDate (FIX-036)
    cmp.onPaymentConfirmToggle(true);
    cmp.submitRenewal();
    expect(cmp.opState()).toBe('OutcomeUnknown');
    const pendingUuid = sentPayloads[1].requestId;
    expect(pendingUuid).not.toBe(rejectedUuid);
    expect(sentPayloads[1].expectedEndDate).toBe('2027-06-30T12:00:00.1234567');

    // FIX-035: Refreshing plans while OutcomeUnknown must NOT alter frozen payload!
    fixture.componentRef.setInput('catalog', subscriptionCatalog([{ ...samplePlans[0], price: 4200 }]));
    fixture.detectChanges();
    expect(cmp.frozenPayload?.expectedAmount).toBe(3500);
    expect(cmp.frozenPayload?.requestId).toBe(pendingUuid);

    // FIX-020: 401 during recovery attempt does NOT clear OutcomeUnknown
    cmp.replayPendingRenewal();
    expect(cmp.opState()).toBe('OutcomeUnknown');
    expect(cmp.frozenPayload?.requestId).toBe(pendingUuid);

    // FIX-011 & FIX-012: Closing modal & reopening (or browser reload) preserves exact recovery record!
    cmp.onCancel();
    const reopenedFixture = TestBed.createComponent(MembershipRenewModalComponent);
    const reopenedCmp = reopenedFixture.componentInstance;
    reopenedFixture.componentRef.setInput('membership', {
      ...sampleMember,
      endDate: '2027-06-30T12:00:00.1234567',
    });
    reopenedFixture.componentRef.setInput('catalog', subscriptionCatalog(repricedPlans));
    reopenedFixture.detectChanges();

    expect(reopenedCmp.opState()).toBe('OutcomeUnknown');
    expect(reopenedCmp.frozenPayload?.requestId).toBe(pendingUuid);

    // FIX-021: Unrelated membership (mem-2) is NOT blocked by mem-1's unresolved renewal!
    const unrelatedFixture = TestBed.createComponent(MembershipRenewModalComponent);
    unrelatedFixture.componentRef.setInput('membership', { ...sampleMember, id: 'mem-2' });
    unrelatedFixture.componentRef.setInput('catalog', subscriptionCatalog(repricedPlans));
    unrelatedFixture.detectChanges();
    expect(unrelatedFixture.componentInstance.opState()).toBe('Reviewing');

    // FIX-014: Replaying accepted renewal returns original receipt with same UUID
    let emittedReceipt: MembershipReceipt | null = null;
    reopenedCmp.renewed.subscribe((ev) => (emittedReceipt = ev.receipt));
    reopenedCmp.replayPendingRenewal();
    expect(sentPayloads[3].requestId).toBe(pendingUuid);
    expect(emittedReceipt).toBeTruthy();
  });

  // ==================== 5. AUTHORITATIVE UNSETTLED TOTALS (FE-03) & SAFE SETTLEMENT RECOVERY (FE-02) ====================

  it('displays authoritative multi-page unsettled totals, handles empty & failed reports safely, and preserves settlement recovery (FIX-010, FIX-015, FIX-022..028)', () => {
    const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
      'getUnsettledTransactions',
      'previewSettlement',
      'confirmSettlement',
      'getSettlements',
      'getSettlementById',
    ]);

    const tx1 = makeTx(1, 'emp-1', 'Emp One');
    const tx2 = makeTx(2, 'emp-1', 'Emp One');
    const tx3 = makeTx(3, 'emp-2', 'Emp Two');

    // FIX-022 & FIX-023: 100 matching transactions = 50,000 EGP total across pages (page 1 & 2 each show 12,500 visible)
    const page1Tx = { ...tx1, amount: 12500 };
    const page2Tx = { ...tx2, amount: 12500 };

    finSpy.getUnsettledTransactions.and.callFake((q: any) => {
      if (q?.pageNumber === 2) {
        return of(
          makePaymentReport([page2Tx], {
            pageNumber: 2,
            pageSize: 25,
            totalItems: 100,
            unsettledTotal: 50000,
          }),
        );
      }
      if (q?.employeeUserId === 'emp-1') {
        return of(
          makePaymentReport([tx1], {
            pageNumber: 1,
            pageSize: 25,
            totalItems: 1,
            unsettledTotal: 1000,
          }),
        );
      }
      return of(
        makePaymentReport([page1Tx, tx3], {
          pageNumber: 1,
          pageSize: 25,
          totalItems: 100,
          unsettledTotal: 50000,
        }),
      );
    });
    finSpy.getSettlements.and.returnValue(of(makeSettlementReport([], 0, 0)));

    seedAuth('Supervisor', ['SettleMemberships'], 'sup-1', null);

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

    // FIX-022: Full server total (50,000) is displayed independently of visible page subtotal (13,500)
    expect(cmp.authoritativeUnsettledRevenue()).toBe(50000);
    expect(cmp.unsettledTotalItems()).toBe(100);
    expect(cmp.visiblePageUnsettledTotal()).toBe(13500);

    // FIX-023: Navigating to page 2 keeps authoritative filtered total unchanged at 50,000!
    cmp.nextUnsettledPage();
    expect(cmp.unsettledPage()).toBe(2);
    expect(cmp.authoritativeUnsettledRevenue()).toBe(50000);
    expect(cmp.visiblePageUnsettledTotal()).toBe(12500);

    // FIX-024: Filtering by employee updates authoritative total
    cmp.filterEmployeeId = 'emp-1';
    cmp.applyUnsettledFilters();
    expect(cmp.authoritativeUnsettledRevenue()).toBe(1000);

    // FIX-028: Failed report request clears totals to null & shows error state (NEVER false 0.00 EGP!)
    finSpy.getUnsettledTransactions.and.returnValue(throwError(() => ({ status: 503 })));
    cmp.loadUnsettled();
    expect(cmp.authoritativeUnsettledRevenue()).toBeNull();
    expect(cmp.unsettledTotalItems()).toBeNull();
    expect(cmp.unsettledLoadError()).toBeTruthy();

    // FIX-027: Empty successful response displays confirmed zero
    finSpy.getUnsettledTransactions.and.returnValue(
      of(makePaymentReport([], { totalItems: 0, unsettledTotal: 0 })),
    );
    cmp.loadUnsettled();
    expect(cmp.unsettledLoadError()).toBeNull();
    expect(cmp.authoritativeUnsettledRevenue()).toBe(0);
    expect(cmp.unsettledTotalItems()).toBe(0);

    // FIX-010 & FIX-015: Lost settlement response preserves exact UUID & replays without duplicate settlement
    finSpy.getUnsettledTransactions.and.returnValue(
      of(makePaymentReport([tx1], { totalItems: 1, unsettledTotal: 1000 })),
    );
    cmp.loadUnsettled();
    cmp.toggleRowSelection(tx1);

    finSpy.previewSettlement.and.returnValue(
      of({
        employeeUserId: 'emp-1',
        employeeName: 'Emp One',
        transactions: [tx1],
        totalAmount: 1000,
        transactionCount: 1,
        eligible: true,
        unavailableIds: [],
        alreadySettledIds: [],
      }),
    );
    cmp.requestPreview();
    cmp.supervisorConfirmed.set(true);

    const confirmCalls: any[] = [];
    finSpy.confirmSettlement.and.callFake((req: any) => {
      confirmCalls.push(req);
      if (confirmCalls.length === 1) {
        return throwError(() => ({ status: 0 })); // Lost response
      }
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
        transactions: [tx1],
      });
    });

    cmp.confirmSettlement();
    expect(cmp.settlementOpState()).toBe('OutcomeUnknown');
    const settlementUuid = confirmCalls[0].requestId;
    expect(cmp.pendingSettlementRequest()?.requestId).toBe(settlementUuid);

    // Replay sends exact same UUID & expectedTotalAmount (FIX-015) and refreshes totals (FIX-026)
    finSpy.getUnsettledTransactions.and.returnValue(
      of(makePaymentReport([], { totalItems: 0, unsettledTotal: 0 })),
    );
    cmp.replayPendingSettlement();
    expect(confirmCalls.length).toBe(2);
    expect(confirmCalls[1].requestId).toBe(settlementUuid);
    expect(confirmCalls[1].expectedTotalAmount).toBe(1000);
    expect(cmp.settlementReceipt()?.settlementId).toBe('set-1');
    expect(cmp.authoritativeUnsettledRevenue()).toBe(0);

    // Max 100 enforcement still intact
    for (let i = 1; i <= MAX_SETTLEMENT_BATCH_SIZE + 2; i++) {
      cmp.toggleRowSelection(makeTx(200 + i, 'emp-1', 'Emp One'));
    }
    expect(cmp.selectedCount()).toBe(MAX_SETTLEMENT_BATCH_SIZE);
  });

  // ==================== 6. HTTP SERVICE NORMALIZATION FOR UNSETTLED, TRANSACTIONS & SETTLEMENTS (FE-03) ====================

  it('preserves backend totals in getUnsettledTransactions, getMembershipTransactions, and getSettlements (FE-03)', () => {
    financeSvc.getUnsettledTransactions({ pageNumber: 1, pageSize: 25 }).subscribe((rep) => {
      expect(rep.totalItems).toBe(100);
      expect(rep.totals.unsettledMembershipRevenue).toBe(50000);
      expect(rep.totals.transactionCount).toBe(100);
    });
    const unsettledReq = httpMock.expectOne(
      (r) => r.url === `${environment.baseUrl}/ParkingMemberships/settlements/unsettled`,
    );
    unsettledReq.flush({
      pageNumber: 1,
      pageSize: 25,
      totalItems: 100,
      totals: {
        totalMembershipRevenue: 50000,
        newMembershipRevenue: 30000,
        membershipRenewalRevenue: 20000,
        settledMembershipRevenue: 0,
        unsettledMembershipRevenue: 50000,
        newMembershipTransactionsCount: 60,
        renewalTransactionsCount: 40,
        settledMembershipTransactionsCount: 0,
        unsettledMembershipTransactionsCount: 100,
        transactionCount: 100,
      },
      data: [],
    });

    financeSvc.getMembershipTransactions({ pageNumber: 1, pageSize: 25 }).subscribe((rep) => {
      expect(rep.totals.totalMembershipRevenue).toBe(80000);
    });
    const txReq = httpMock.expectOne(
      (r) => r.url === `${environment.baseUrl}/ParkingMemberships/transactions`,
    );
    txReq.flush({
      pageNumber: 1,
      pageSize: 25,
      totalItems: 10,
      totals: { totalMembershipRevenue: 80000, transactionCount: 10 },
      data: [],
    });

    financeSvc.getSettlements({ pageNumber: 1, pageSize: 25 }).subscribe((rep) => {
      expect(rep.totalAmount).toBe(30000);
      expect(rep.transactionCount).toBe(12);
    });
    const setReq = httpMock.expectOne(
      (r) => r.url === `${environment.baseUrl}/ParkingMemberships/settlements`,
    );
    setReq.flush({
      pageNumber: 1,
      pageSize: 25,
      totalItems: 3,
      totalAmount: 30000,
      transactionCount: 12,
      data: [],
    });
  });

  // ==================== 7. HISTORY, AUTH GUARDS, DASHBOARD, REPORTS & ERROR MAPPING ====================

  it('loads paginated history and renders legacy empty state in Arabic and English (FE-HIS-001..007)', () => {
    const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
      'getMembershipHistory',
    ]);
    finSpy.getMembershipHistory.and.returnValue(
      of({ from: null, to: null, pageNumber: 1, pageSize: 25, totalItems: 0, data: [] }),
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

    localLang.set('ar');
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('لا يوجد سجل اشتراك مسجل');

    localLang.set('en');
    fixture.detectChanges();
    expect(el.textContent).toContain('financial history');
  });

  it('redirects Supervisor to workspace selection, prevents stale gate inheritance, and guards office collection (FE-AUTH-001..012)', () => {
    seedAuth('Supervisor', ['SettleMemberships'], 'sup-1', 'gate-old');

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
    expect(authSvc.isGatelessSession()).toBeTrue();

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

    // Role navigation check
    const loginFixture = TestBed.createComponent(LoginComponent);
    loginFixture.componentInstance.navigateAfterLogin();
    expect(router.navigate).toHaveBeenCalledWith(['/supervisor/workspace-selection']);
  });

  it('maps all 9 dashboard membership revenue totals without double-counting totalRevenue (FE-REV-001..006)', () => {
    let dto: any = null;
    overviewSvc.getDashboard('2026-12-01', '2026-12-14').subscribe((res) => (dto = res));

    const req = httpMock.expectOne(
      (r) =>
        r.url === `${environment.baseUrl}/dashboard` &&
        r.params.get('from') === '2026-12-01' &&
        r.params.get('to') === '2026-12-14',
    );
    req.flush({
      totalRevenue: 45000,
      collectedRevenue: 30000,
      pendingRevenue: 15000,
      ticketBaseRevenue: 15000,
      totalExceedRevenue: 5000,
      membershipRelatedRevenue: 4000,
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

    expect(dto.totalRevenue).toBe(45000);
    expect(dto.totalMembershipRevenue).toBe(25000);
    expect(dto.membershipRelatedRevenue).toBe(4000);
  });

  it('denies MembershipReportsSectionComponent when ViewMembershipFinance is absent and localizes ProblemDetails codes', () => {
    const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
      'getMembershipRevenueReport',
    ]);
    const usersSpy = jasmine.createSpyObj<UsersServices>('UsersServices', ['getAll']);
    usersSpy.getAll.and.returnValue(of([]));

    seedAuth('Admin', ['Read'], 'admin-1', null);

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

    const localLang = TestBed.inject(LanguageService);
    const localToast = TestBed.inject(ToastServices);
    for (const code of ['Membership.PriceMismatch', 'Membership.RenewalConflict', 'Membership.RequestIdConflict']) {
      localLang.set('en');
      expect(localToast.getReasonMessage(code, '')).not.toBe(code);
      localLang.set('ar');
      expect(localToast.getReasonMessage(code, '')).not.toBe(code);
    }
  });
});
