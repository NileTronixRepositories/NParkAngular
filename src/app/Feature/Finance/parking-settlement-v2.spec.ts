import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { SimpleChange } from '@angular/core';
import { ParkingSettlementPanelComponent } from './parking-settlement-panel/parking-settlement-panel';
import { FinanceRecoveryService } from '../../Services/Finance/finance-recovery.service';
import { AuthService } from '../../Services/Auth/auth-service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { LanguageService } from '../../Services/i18n/language-service';
import { environment } from '../../Shared/environment/environment';
import {
  GateOutstandingBalance,
  GateSettlementPreview,
  GateSettlementReceipt,
} from '../../Domain/finance/finance.models';

describe('Finance V2 — Unified Whole-Drawer Gate Settlement, Preview & Recovery (WP G/H/I/J/K)', () => {
  const baseUrl = `${environment.baseUrl}/Finance`;
  const gateId = '11111111-1111-1111-1111-111111111111';
  const otherGateId = '22222222-2222-2222-2222-222222222222';
  const supA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const supB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

  let fixture: ComponentFixture<ParkingSettlementPanelComponent>;
  let component: ParkingSettlementPanelComponent;
  let httpMock: HttpTestingController;
  let recoverySvc: FinanceRecoveryService;
  let toastSpy: jasmine.SpyObj<ToastServices>;
  let authStub: {
    userId: string;
    userName: string;
    role: string;
    isSupervisor: boolean;
    canAccessUnifiedGateSettlement: boolean;
    hasPermission: jasmine.Spy;
    getGateId: jasmine.Spy;
  };

  function makePreview(overrides: Partial<GateSettlementPreview> = {}): GateSettlementPreview {
    return {
      gateId,
      currency: 'EGP',
      totalOutstandingAmount: 5000,
      totalPaymentCount: 6,
      transactionCount: 6,
      baseAmount: 2300,
      baseCount: 2,
      sanctionAmount: 0,
      sanctionCount: 0,
      membershipAmount: 2700,
      membershipCount: 4,
      newMembershipAmount: 1800,
      newMembershipCount: 2,
      renewalAmount: 900,
      renewalCount: 2,
      settlementEligibleAmount: 5000,
      settlementEligibleCount: 6,
      reviewAmount: 0,
      reviewCount: 0,
      employees: [
        {
          employeeUserId: 'louay',
          employeeName: 'Louay',
          paymentCount: 3,
          outstandingAmount: 2000,
          settlementEligibleAmount: 2000,
          reviewAmount: 0,
          baseAmount: 1000,
          baseCount: 1,
          sanctionAmount: 0,
          sanctionCount: 0,
          membershipAmount: 1000,
          membershipCount: 2,
          newMembershipAmount: 700,
          newMembershipCount: 1,
          renewalAmount: 300,
          renewalCount: 1,
          settlementEligibleCount: 3,
          reviewCount: 0,
        },
        {
          employeeUserId: 'mohamed',
          employeeName: 'Mohamed',
          paymentCount: 3,
          outstandingAmount: 3000,
          settlementEligibleAmount: 3000,
          reviewAmount: 0,
          baseAmount: 1300,
          baseCount: 1,
          sanctionAmount: 0,
          sanctionCount: 0,
          membershipAmount: 1700,
          membershipCount: 2,
          newMembershipAmount: 1100,
          newMembershipCount: 1,
          renewalAmount: 600,
          renewalCount: 1,
          settlementEligibleCount: 3,
          reviewCount: 0,
        },
      ],
      canSettle: true,
      blockingReasons: [],
      snapshotToken: 'snap-5000',
      ...overrides,
    };
  }

  function makeBalance(overrides: Partial<GateOutstandingBalance> = {}): GateOutstandingBalance {
    const preview = makePreview();
    return {
      ...preview,
      transactions: {
        pageNumber: 1,
        pageSize: 25,
        employeeUserId: null,
        totalItems: 0,
        filteredOutstandingAmount: 5000,
        data: [],
      },
      ...overrides,
    };
  }

  function makeUnifiedReceipt(
    requestId: string,
    overrides: Partial<GateSettlementReceipt> = {},
  ): GateSettlementReceipt {
    const preview = makePreview();
    return {
      gateSettlementId: 'gs-99999999-9999-9999-9999-999999999999',
      requestId,
      gateId,
      supervisorUserId: supA,
      supervisorName: 'Ahmed',
      settledAtUtc: '2026-12-23T10:00:00Z',
      businessDate: '2026-12-23',
      currency: 'EGP',
      totalAmount: 5000,
      transactionCount: 6,
      baseAmount: preview.baseAmount,
      baseCount: preview.baseCount,
      sanctionAmount: preview.sanctionAmount,
      sanctionCount: preview.sanctionCount,
      membershipAmount: preview.membershipAmount,
      membershipCount: preview.membershipCount,
      newMembershipAmount: preview.newMembershipAmount,
      newMembershipCount: preview.newMembershipCount,
      renewalAmount: preview.renewalAmount,
      renewalCount: preview.renewalCount,
      settlementEligibleCount: 6,
      reviewCount: 0,
      employees: preview.employees,
      parkingSettlementIds: ['ps-1'],
      membershipSettlementIds: ['ms-1'],
      items: [],
      ...overrides,
    };
  }

  function flushInitialLoads(preview = makePreview(), balance = makeBalance()): void {
    httpMock.expectOne(`${baseUrl}/gate-settlements/preview`).flush(preview);
    httpMock.expectOne((r) => r.url === `${baseUrl}/gate-outstanding-balance`).flush(balance);
    httpMock
      .expectOne((r) => r.url === `${baseUrl}/gate-settlements` && r.method === 'GET')
      .flush({ pageNumber: 1, pageSize: 25, totalItems: 0, totalAmount: 0, transactionCount: 0, data: [] });
  }

  beforeEach(() => {
    localStorage.clear();

    toastSpy = jasmine.createSpyObj<ToastServices>('ToastServices', [
      'success',
      'error',
      'warn',
      'info',
      'getReasonMessage',
    ]);
    toastSpy.getReasonMessage.and.returnValue('');

    authStub = {
      userId: supA,
      userName: 'Ahmed',
      role: 'Supervisor',
      isSupervisor: true,
      canAccessUnifiedGateSettlement: true,
      hasPermission: jasmine
        .createSpy('hasPermission')
        .and.callFake((p: string) => p === 'CollectTickets' || p === 'SettleMemberships'),
      getGateId: jasmine.createSpy('getGateId').and.returnValue(gateId),
    };

    TestBed.configureTestingModule({
      imports: [ParkingSettlementPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: authStub },
        { provide: ToastServices, useValue: toastSpy },
        LanguageService,
      ],
    });

    httpMock = TestBed.inject(HttpTestingController);
    recoverySvc = TestBed.inject(FinanceRecoveryService);
    fixture = TestBed.createComponent(ParkingSettlementPanelComponent);
    component = fixture.componentInstance;
    component.gateId = gateId;
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('executes the full Entrance Gate 01 5,000 EGP unified handover -> single parent receipt -> 0 EGP balance (F03, F04, F21, E2E)', () => {
    const confirmedSpy = jasmine.createSpy('confirmed');
    component.receiptConfirmed.subscribe(confirmedSpy);

    fixture.detectChanges();
    flushInitialLoads();

    expect(component.previewResult()?.totalOutstandingAmount).toBe(5000);
    expect(component.canConfirmPreview).toBeFalse();

    component.physicalHandoverConfirmed.set(true);
    expect(component.canConfirmPreview).toBeTrue();

    // Confirm once; second click while submitting is ignored (F12)
    component.confirmWholeDrawerSettlement();
    component.confirmWholeDrawerSettlement();

    const postReq = httpMock.expectOne(
      (r) => r.url === `${baseUrl}/gate-settlements` && r.method === 'POST',
    );
    const body = postReq.request.body;
    expect(Object.keys(body).sort()).toEqual([
      'expectedTotalAmount',
      'requestId',
      'snapshotToken',
    ]);
    expect(body.expectedTotalAmount).toBe(5000);
    expect(body.snapshotToken).toBe('snap-5000');

    const receipt = makeUnifiedReceipt(body.requestId);
    postReq.flush(receipt);

    // Post-settlement refreshes show 0 EGP drawer
    flushInitialLoads(
      makePreview({
        totalOutstandingAmount: 0,
        totalPaymentCount: 0,
        transactionCount: 0,
        baseAmount: 0,
        baseCount: 0,
        membershipAmount: 0,
        membershipCount: 0,
        newMembershipAmount: 0,
        newMembershipCount: 0,
        renewalAmount: 0,
        renewalCount: 0,
        settlementEligibleAmount: 0,
        settlementEligibleCount: 0,
        employees: [],
        canSettle: false,
      }),
      makeBalance({ totalOutstandingAmount: 0, totalPaymentCount: 0, employees: [] }),
    );

    expect(confirmedSpy).toHaveBeenCalledWith(receipt);
    expect(component.confirmedReceipt()?.gateSettlementId).toBe(receipt.gateSettlementId);
    expect(component.previewResult()?.totalOutstandingAmount).toBe(0);
    expect(recoverySvc.getPendingGateSettlementsForScope({ actorId: supA, gateId }).length).toBe(0);
  });

  it('blocks whole-drawer confirmation when drawer is empty, has reviewable money, or preview belongs to another gate (F08, F09, F17)', () => {
    fixture.detectChanges();
    flushInitialLoads(
      makePreview({
        canSettle: false,
        reviewCount: 1,
        reviewAmount: 200,
        blockingReasons: ['Unattributed payment requires review'],
      }),
    );

    component.physicalHandoverConfirmed.set(true);
    expect(component.canConfirmPreview).toBeFalse();

    // Even if backend returns canSettle: true with reviewCount > 0, frontend still blocks
    component.previewResult.set(makePreview({ canSettle: true, reviewCount: 1, reviewAmount: 100 }));
    expect(component.canConfirmPreview).toBeFalse();

    // Empty drawer blocks confirmation
    component.previewResult.set(
      makePreview({ canSettle: true, totalOutstandingAmount: 0, transactionCount: 0, totalPaymentCount: 0 }),
    );
    expect(component.canConfirmPreview).toBeFalse();

    // Cross-gate preview blocks confirmation
    component.previewResult.set(makePreview({ gateId: otherGateId }));
    expect(component.canConfirmPreview).toBeFalse();
  });

  it('handles Finance.DrawerSnapshotChanged / DrawerAmountChanged by refreshing preview (5,000 -> 5,500) and never silently confirming (F10, F11)', () => {
    fixture.detectChanges();
    flushInitialLoads();

    component.physicalHandoverConfirmed.set(true);
    component.confirmWholeDrawerSettlement();

    const postReq = httpMock.expectOne(
      (r) => r.url === `${baseUrl}/gate-settlements` && r.method === 'POST',
    );
    postReq.flush(
      { errors: [{ code: 'Finance.DrawerAmountChanged', message: 'Drawer amount changed' }] },
      { status: 409, statusText: 'Conflict' },
    );

    // Refreshes preview with new 5,500 EGP total
    httpMock
      .expectOne(`${baseUrl}/gate-settlements/preview`)
      .flush(makePreview({ totalOutstandingAmount: 5500, snapshotToken: 'snap-5500' }));
    httpMock
      .expectOne((r) => r.url === `${baseUrl}/gate-outstanding-balance`)
      .flush(makeBalance({ totalOutstandingAmount: 5500 }));

    expect(component.previewResult()?.totalOutstandingAmount).toBe(5500);
    expect(component.physicalHandoverConfirmed()).toBeFalse();
    expect(component.canConfirmPreview).toBeFalse();
    expect(component.pendingRecovery()).toBeNull();
  });

  it('persists recovery on uncertain 503/timeout, recovers via by-request/{requestId}, replays identical request, and isolates across Supervisors (F13, F14, F15)', () => {
    fixture.detectChanges();
    flushInitialLoads();

    component.physicalHandoverConfirmed.set(true);
    component.confirmWholeDrawerSettlement();

    const postReq = httpMock.expectOne(
      (r) => r.url === `${baseUrl}/gate-settlements` && r.method === 'POST',
    );
    const originalRequestId = postReq.request.body.requestId;
    postReq.flush(null, { status: 503, statusText: 'Service Unavailable' });

    expect(component.operationState()).toBe('OutcomeUnknown');
    expect(component.pendingRecovery()?.requestId).toBe(originalRequestId);
    expect(component.canConfirmPreview).toBeFalse();

    // Another Supervisor cannot see Sup A's recovery record
    expect(recoverySvc.getPendingGateSettlementsForScope({ actorId: supB, gateId }).length).toBe(0);

    // Lookup returns 404 -> does NOT clear recovery or assume failure
    component.checkPendingSettlementByRequestId();
    httpMock
      .expectOne(`${baseUrl}/gate-settlements/by-request/${originalRequestId}`)
      .flush(null, { status: 404, statusText: 'Not Found' });
    expect(component.pendingRecovery()?.requestId).toBe(originalRequestId);

    // Replay sends EXACT original requestId, expectedTotalAmount, snapshotToken
    component.replayPendingSettlement();
    const replayReq = httpMock.expectOne(
      (r) => r.url === `${baseUrl}/gate-settlements` && r.method === 'POST',
    );
    expect(replayReq.request.body).toEqual({
      requestId: originalRequestId,
      expectedTotalAmount: 5000,
      snapshotToken: 'snap-5000',
    });
    replayReq.flush(makeUnifiedReceipt(originalRequestId));
    flushInitialLoads(makePreview({ totalOutstandingAmount: 0, transactionCount: 0, totalPaymentCount: 0, canSettle: false }));

    expect(component.confirmedReceipt()?.requestId).toBe(originalRequestId);
    expect(component.pendingRecovery()).toBeNull();
  });

  it('restores pending recovery after scope reload for the same Supervisor and gate', () => {
    recoverySvc.savePendingGateSettlement({
      requestId: 'persisted-req-1',
      supervisorUserId: supA,
      gateId,
      expectedTotalAmount: 5000,
      snapshotToken: 'snap-5000',
      status: 'OutcomeUnknown',
    });

    fixture.detectChanges();
    flushInitialLoads();

    expect(component.pendingRecovery()?.requestId).toBe('persisted-req-1');
    expect(component.operationState()).toBe('OutcomeUnknown');

    // Switching to another supervisor clears visible recovery
    component.supervisorToken = 'temp-b';
    component.supervisorUserId = supB;
    component.ngOnChanges({
      supervisorToken: new SimpleChange(null, 'temp-b', false),
      supervisorUserId: new SimpleChange(supA, supB, false),
    });
    flushInitialLoads();
    expect(component.pendingRecovery()).toBeNull();
  });
});
