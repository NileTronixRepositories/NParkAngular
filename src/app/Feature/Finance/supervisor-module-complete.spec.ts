import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { environment } from '../../Shared/environment/environment';
import { authGuard } from '../../interceptors/Guard/auth.guard';
import { AuthService } from '../../Services/Auth/auth-service';
import { FinanceService } from '../../Services/Finance/finance.service';
import { GateOperationService } from '../../Services/Gate/gate-operation.service';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { MembershipFinanceService } from '../../Services/Membership/membership-finance.service';
import { MembershipRecoveryService } from '../../Services/Membership/membership-recovery.service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { LanguageService } from '../../Services/i18n/language-service';
import { SupervisorGateOperationsComponent } from '../Shared/supervisor-gate-operations/supervisor-gate-operations';
import { SupervisorReportsPageComponent } from '../supervisor-reports/supervisor-reports';
import { SupervisorMembershipCollectionComponent } from '../supervisor-membership-collection/supervisor-membership-collection';
import { SupervisorFinanceV2ModalComponent } from './supervisor-finance-v2-modal/supervisor-finance-v2-modal';
import { ParkingSettlementPanelComponent } from './parking-settlement-panel/parking-settlement-panel';
import { GateType } from '../../Domain/Auth/auth.models';
import {
  MAX_FINANCE_EXPLORER_SPAN_DAYS,
  validateFinanceDateRange,
} from '../../Domain/finance/finance.models';
import { normalizeGateOperationResponse } from '../../Domain/Gate/gate-operation.models';
import {
  MembershipPaymentLine,
  MembershipPaymentReport,
  MembershipSettlementReport,
} from '../../Domain/Membership/membership-finance.models';

function fakeJwt(payload: Record<string, unknown>): string {
  return `hdr.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, ...payload }))}.sig`;
}

describe('Supervisor Module — Complete Business Logic & API Integration (TC-01..TC-40)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('RBAC, Route Guards & Scope Isolation (TC-04, TC-05, TC-06, TC-24, TC-25)', () => {
    function setupGuard(
      role: string,
      permissions: string[],
      gateId: string | null,
      gateType: number | null = 1,
    ) {
      sessionStorage.setItem(
        'auth_token',
        fakeJwt({
          sub: 'sup-1',
          userId: 'sup-1',
          sessionId: 'sess-1',
          role,
          permission: permissions,
          ...(gateId ? { gateId } : {}),
        }),
      );
      sessionStorage.setItem(
        'auth_user',
        JSON.stringify({
          role,
          userName: 'supervisor.demo',
          permissions,
          gateId,
          gateDevicePeripheral: gateId && gateType ? { gateNumber: 1, gateType } : null,
        }),
      );

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
      });
      const router = TestBed.inject(Router);
      spyOn(router, 'navigate').and.resolveTo(true);
      return { router };
    }

    it('TC-04: blocks Supervisor without CollectTickets + SettleMemberships from /finance/settlement and without CollectTickets from /supervisor/reports', () => {
      setupGuard('Supervisor', ['GetTickets'], 'gate-1', 1);

      const settlement = TestBed.runInInjectionContext(() =>
        authGuard(
          {
            data: {
              roles: ['Supervisor'],
              permissions: ['CollectTickets', 'SettleMemberships'],
              sessionScope: 'gate',
            },
          } as unknown as ActivatedRouteSnapshot,
          { url: '/finance/settlement' } as RouterStateSnapshot,
        ),
      );
      expect(settlement).toBeFalse();

      const reports = TestBed.runInInjectionContext(() =>
        authGuard(
          {
            data: { roles: ['Supervisor'], permissions: ['CollectTickets'], sessionScope: 'gate' },
          } as unknown as ActivatedRouteSnapshot,
          { url: '/supervisor/reports' } as RouterStateSnapshot,
        ),
      );
      expect(reports).toBeFalse();
    });

    it('TC-05: blocks Supervisor without SettleMemberships from office membership collection and unified gate settlement', () => {
      setupGuard('Supervisor', ['GetTickets', 'CollectTickets'], null, null);
      const office = TestBed.runInInjectionContext(() =>
        authGuard(
          {
            data: {
              roles: ['Supervisor'],
              permissions: ['SettleMemberships'],
              sessionScope: 'gateless',
            },
          } as unknown as ActivatedRouteSnapshot,
          { url: '/supervisor/membership-collection' } as RouterStateSnapshot,
        ),
      );
      expect(office).toBeFalse();

      setupGuard('Supervisor', ['GetTickets', 'CollectTickets'], 'gate-1', 1);
      const gateUnified = TestBed.runInInjectionContext(() =>
        authGuard(
          {
            data: {
              roles: ['Supervisor'],
              permissions: ['CollectTickets', 'SettleMemberships'],
              sessionScope: 'gate',
            },
          } as unknown as ActivatedRouteSnapshot,
          { url: '/finance/settlement' } as RouterStateSnapshot,
        ),
      );
      expect(gateUnified).toBeFalse();
    });

    it('TC-06: blocks Supervisor without GetTickets from /tickets/entry and redirects to /finance/settlement when both settlement permissions are present', () => {
      setupGuard('Supervisor', ['CollectTickets', 'SettleMemberships'], 'gate-1', 1);
      const entryResult = TestBed.runInInjectionContext(() =>
        authGuard(
          {
            data: {
              mode: 'entry',
              roles: ['Admin', 'EntranceCashier', 'Supervisor'],
              sessionScope: 'gate-for-non-admin',
            },
          } as unknown as ActivatedRouteSnapshot,
          { url: '/tickets/entry' } as RouterStateSnapshot,
        ),
      );
      expect(entryResult).not.toBeTrue();
      expect(String(entryResult)).toContain('/finance/settlement');
    });

    it('TC-24 & TC-25: enforces strict office (gateless) membership collection vs unified gate settlement scopes', () => {
      setupGuard('Supervisor', ['SettleMemberships'], null, null);
      expect(
        TestBed.runInInjectionContext(() =>
          authGuard(
            {
              data: {
                roles: ['Supervisor'],
                permissions: ['SettleMemberships'],
                sessionScope: 'gateless',
              },
            } as unknown as ActivatedRouteSnapshot,
            { url: '/supervisor/membership-collection' } as RouterStateSnapshot,
          ),
        ),
      ).toBeTrue();

      expect(
        TestBed.runInInjectionContext(() =>
          authGuard(
            {
              data: {
                roles: ['Supervisor'],
                permissions: ['CollectTickets', 'SettleMemberships'],
                sessionScope: 'gate',
              },
            } as unknown as ActivatedRouteSnapshot,
            { url: '/finance/settlement' } as RouterStateSnapshot,
          ),
        ),
      ).toBeFalse();

      setupGuard('Supervisor', ['CollectTickets', 'SettleMemberships'], 'gate-2', 2);
      expect(
        TestBed.runInInjectionContext(() =>
          authGuard(
            {
              data: {
                roles: ['Supervisor'],
                permissions: ['CollectTickets', 'SettleMemberships'],
                sessionScope: 'gate',
              },
            } as unknown as ActivatedRouteSnapshot,
            { url: '/finance/settlement' } as RouterStateSnapshot,
          ),
        ),
      ).toBeTrue();
    });
  });

  describe('Temporary Supervisor Auth & Finance Explorer (TC-03, TC-08, TC-09, TC-10, API 19)', () => {
    it('validates temp supervisor input, rejects non-supervisor credentials, isolates cashier token, and handles expiry without affecting cashier', () => {
      const cashierJwt = fakeJwt({ sub: 'cashier-1', role: 'ExitCashier', gateId: 'gate-2' });
      sessionStorage.setItem('auth_token', cashierJwt);
      sessionStorage.setItem(
        'auth_user',
        JSON.stringify({
          role: 'ExitCashier',
          userName: 'cashier.demo',
          gateId: 'gate-2',
          gateDevicePeripheral: { gateNumber: 2, gateType: 2 },
        }),
      );

      TestBed.configureTestingModule({
        imports: [SupervisorFinanceV2ModalComponent],
        providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
      });

      const http = TestBed.inject(HttpTestingController);
      const auth = TestBed.inject(AuthService);
      const fixture = TestBed.createComponent(SupervisorFinanceV2ModalComponent);
      const cmp = fixture.componentInstance;
      cmp.show = true;
      cmp.gateId = 'gate-2';
      cmp.gateNumber = 2;
      cmp.gateType = GateType.Exit;

      // Username > 100 blocked client-side
      cmp.username = 'a'.repeat(101);
      cmp.password = 'secret';
      cmp.authenticateSupervisor();
      http.expectNone((r) => r.url.endsWith('/SuperVisorLogin'));
      expect(cmp.authError()).toBeTruthy();

      // TC-03: Non-supervisor account rejected inside modal
      cmp.username = 'cashier.other';
      cmp.password = 'secret';
      cmp.authenticateSupervisor();
      const nonSupReq = http.expectOne((r) => r.url.endsWith('/auth/SuperVisorLogin'));
      nonSupReq.flush({
        token: fakeJwt({ sub: 'c-2', role: 'ExitCashier', gateId: 'gate-2', permission: [] }),
        roleName: 'ExitCashier',
        permissions: [],
      });
      expect(cmp.tempSupervisor()).toBeNull();
      expect(cmp.authError()).toBeTruthy();
      expect(auth.token).toBe(cashierJwt);

      // TC-08: Valid temporary supervisor login requires CollectTickets + SettleMemberships and keeps cashier token intact
      cmp.username = 'supervisor.demo';
      cmp.password = 'secret';
      cmp.authenticateSupervisor();
      const supReq = http.expectOne((r) => r.url.endsWith('/auth/SuperVisorLogin'));
      supReq.flush({
        token: fakeJwt({
          sub: 'sup-1',
          role: 'Supervisor',
          gateId: 'gate-2',
          permission: ['CollectTickets', 'SettleMemberships'],
        }),
        roleName: 'Supervisor',
        permissions: ['CollectTickets', 'SettleMemberships'],
      });
      // Optional cashier-name enrichment call uses isolated temp token
      const balReq = http.expectOne((r) => r.url.endsWith('/Finance/gate-outstanding-balance'));
      balReq.flush({
        gateId: 'gate-2',
        currency: 'EGP',
        totalOutstandingAmount: 0,
        totalPaymentCount: 0,
        settlementEligibleAmount: 0,
        reviewAmount: 0,
        employees: [],
        transactions: { pageNumber: 1, pageSize: 25, totalItems: 0, filteredOutstandingAmount: 0, data: [] },
      });

      expect(cmp.tempSupervisor()?.supervisorUserId).toBe('sup-1');
      expect(auth.token).toBe(cashierJwt);

      // TC-10: Temporary token expiry clears only temp supervisor session & shows reauth message
      cmp.onReauthRequested();
      expect(cmp.tempSupervisor()).toBeNull();
      expect(cmp.authError()).toBeTruthy();
      expect(auth.token).toBe(cashierJwt);

      // TC-09: Closing modal leaves cashier untouched
      cmp.closeModal();
      expect(auth.token).toBe(cashierJwt);
      http.verify();
    });

    it('API 19: queries GET /api/Finance/settlements/explorer for both Receipts and Lines views', () => {
      TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting()],
      });
      const finance = TestBed.inject(FinanceService);
      const http = TestBed.inject(HttpTestingController);

      let receiptsCount = 0;
      finance
        .getSettlementExplorer({ view: 'Receipts', parkingOnly: true, paymentGateId: 'g-1' })
        .subscribe((res) => (receiptsCount = res.data.length));

      const r1 = http.expectOne((r) => r.url.endsWith('/Finance/settlements/explorer'));
      expect(r1.request.params.get('view')).toBe('Receipts');
      expect(r1.request.params.get('parkingOnly')).toBe('true');
      r1.flush({
        pagination: { pageNumber: 1, pageSize: 25, totalItems: 1 },
        totals: {},
        totalAmount: 100,
        data: [{ settlementId: 's-1', lineCount: 2, amount: 100, supervisorId: 'sup-1' }],
      });
      expect(receiptsCount).toBe(1);

      let linesCount = 0;
      finance
        .getSettlementExplorer({ view: 'Lines', parkingOnly: true })
        .subscribe((res) => (linesCount = res.data.length));
      const r2 = http.expectOne((r) => r.url.endsWith('/Finance/settlements/explorer'));
      expect(r2.request.params.get('view')).toBe('Lines');
      r2.flush({
        pagination: { pageNumber: 1, pageSize: 25, totalItems: 1 },
        totals: {},
        totalAmount: 55,
        data: [{ category: 'Base', sourceRecordId: 'tx-1', amount: 55 }],
      });
      expect(linesCount).toBe(1);
      http.verify();
    });

    it('enforces 366-day max explorer span and loads unified whole-drawer preview and balance', () => {
      expect(
        validateFinanceDateRange('2025-01-01', '2026-01-01', MAX_FINANCE_EXPLORER_SPAN_DAYS).valid,
      ).toBeTrue();
      expect(
        validateFinanceDateRange('2025-01-01', '2026-01-02', MAX_FINANCE_EXPLORER_SPAN_DAYS),
      ).toEqual({ valid: false, reason: 'rangeTooWide' });

      sessionStorage.setItem(
        'auth_token',
        fakeJwt({
          sub: 'sup-1',
          userId: 'sup-1',
          role: 'Supervisor',
          gateId: 'gate-1',
          permission: ['CollectTickets', 'SettleMemberships'],
        }),
      );
      sessionStorage.setItem(
        'auth_user',
        JSON.stringify({
          role: 'Supervisor',
          userName: 'sup.one',
          permissions: ['CollectTickets', 'SettleMemberships'],
          gateId: 'gate-1',
          gateDevicePeripheral: { gateNumber: 1, gateType: 1 },
        }),
      );

      TestBed.configureTestingModule({
        imports: [ParkingSettlementPanelComponent],
        providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
      });

      const http = TestBed.inject(HttpTestingController);
      const fixture = TestBed.createComponent(ParkingSettlementPanelComponent);
      const cmp = fixture.componentInstance;
      cmp.gateId = 'gate-1';
      cmp.supervisorUserId = 'sup-1';
      fixture.detectChanges();

      http.expectOne((r) => r.url.endsWith('/Finance/gate-settlements/preview')).flush({
        gateId: 'gate-1',
        currency: 'EGP',
        totalOutstandingAmount: 60,
        totalPaymentCount: 2,
        transactionCount: 2,
        baseAmount: 60,
        baseCount: 2,
        sanctionAmount: 0,
        sanctionCount: 0,
        membershipAmount: 0,
        membershipCount: 0,
        newMembershipAmount: 0,
        newMembershipCount: 0,
        renewalAmount: 0,
        renewalCount: 0,
        settlementEligibleAmount: 60,
        settlementEligibleCount: 2,
        reviewAmount: 0,
        reviewCount: 0,
        employees: [
          {
            employeeUserId: 'cashier-from-balance',
            employeeName: 'Mona Cashier',
            paymentCount: 2,
            outstandingAmount: 60,
            settlementEligibleAmount: 60,
            reviewAmount: 0,
            baseAmount: 60,
            baseCount: 2,
          },
        ],
        canSettle: true,
        blockingReasons: [],
        snapshotToken: 'snap-60',
      });
      http.expectOne((r) => r.url.endsWith('/Finance/gate-outstanding-balance')).flush({
        gateId: 'gate-1',
        currency: 'EGP',
        totalOutstandingAmount: 60,
        totalPaymentCount: 2,
        settlementEligibleAmount: 60,
        reviewAmount: 0,
        employees: [],
        transactions: { pageNumber: 1, pageSize: 25, employeeUserId: null, totalItems: 0, filteredOutstandingAmount: 60, data: [] },
      });
      http
        .expectOne((r) => r.url.endsWith('/Finance/gate-settlements') && r.method === 'GET')
        .flush({ pageNumber: 1, pageSize: 25, totalItems: 0, totalAmount: 0, transactionCount: 0, data: [] });

      expect(cmp.previewResult()?.employees[0]?.employeeName).toBe('Mona Cashier');

      // > 366 days blocked in legacy explorer without HTTP request
      cmp.historyMode.set('legacyReceipts');
      cmp.historyFrom.set('2025-01-01');
      cmp.historyTo.set('2026-01-02');
      cmp.applyHistoryFilters();
      http.expectNone((r) => r.url.endsWith('/Finance/settlements/explorer'));
      http.verify();
    });
  });

  describe('Membership Multi-Page Recovery & Preview Exclusion Guard (TC-26, AC-48, AC-50)', () => {
    it('TC-26: paginates beyond page 1 in settlement history to recover matching RequestId and blocks preview when alreadySettledIds is non-empty', () => {
      const tx1: MembershipPaymentLine = {
        transactionId: 'tx-m-1',
        membershipId: 'mem-1',
        historyId: 'hist-1',
        requestId: 'orig-tx-req',
        memberName: 'Omar',
        transactionType: 1,
        pricingSchemeId: 'plan-1',
        pricingSchemeName: 'Annual',
        durationType: 3,
        durationValue: 1,
        amount: 3000,
        receivedByUserId: 'emp-1',
        receivedByName: 'Emp One',
        gateId: null,
        paymentConfirmedAtUtc: '2026-12-10T10:00:00Z',
        businessDate: '2026-12-10',
        settlementId: null,
        settledAtUtc: null,
        settlementStatus: 'Unsettled',
      };

      const emptyReport: MembershipPaymentReport = {
        from: null,
        to: null,
        pageNumber: 1,
        pageSize: 25,
        totalItems: 1,
        employeeUserId: null,
        employeeName: null,
        data: [tx1],
        totals: {
          totalMembershipRevenue: 3000,
          newMembershipRevenue: 3000,
          membershipRenewalRevenue: 0,
          settledMembershipRevenue: 0,
          unsettledMembershipRevenue: 3000,
          newMembershipTransactionsCount: 1,
          renewalTransactionsCount: 0,
          settledMembershipTransactionsCount: 0,
          unsettledMembershipTransactionsCount: 1,
          transactionCount: 1,
        },
      };

      const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
        'getUnsettledTransactions',
        'previewSettlement',
        'confirmSettlement',
        'getSettlements',
        'getSettlementById',
      ]);
      finSpy.getUnsettledTransactions.and.returnValue(of(emptyReport));

      const targetRequestId = '77777777-7777-4777-8777-777777777777';
      const page1Data = Array.from({ length: 100 }, (_, i) => ({
        settlementId: `set-p1-${i}`,
        requestId: `other-req-${i}`,
        supervisorUserId: 'sup-1',
        supervisorName: 'Sup One',
        employeeUserId: 'emp-1',
        employeeName: 'Emp One',
        gateId: null,
        totalAmount: 1000,
        transactionCount: 1,
        settledAtUtc: '2026-12-15T09:00:00Z',
        businessDate: '2026-12-15',
        transactions: [],
      }));

      const page2Match = {
        settlementId: 'set-p2-match',
        requestId: targetRequestId,
        supervisorUserId: 'sup-1',
        supervisorName: 'Sup One',
        employeeUserId: 'emp-1',
        employeeName: 'Emp One',
        gateId: null,
        totalAmount: 3000,
        transactionCount: 1,
        settledAtUtc: '2026-12-15T09:30:00Z',
        businessDate: '2026-12-15',
        transactions: [{ ...tx1, settlementStatus: 'Settled' as const }],
      };

      finSpy.getSettlements.and.callFake((q: any) => {
        const res: MembershipSettlementReport =
          q.pageNumber === 1
            ? {
                from: null,
                to: null,
                pageNumber: 1,
                pageSize: 100,
                totalItems: 101,
                totalAmount: 103000,
                transactionCount: 101,
                data: page1Data,
              }
            : {
                from: null,
                to: null,
                pageNumber: 2,
                pageSize: 100,
                totalItems: 101,
                totalAmount: 103000,
                transactionCount: 101,
                data: [page2Match],
              };
        return of(res);
      });

      sessionStorage.setItem(
        'auth_token',
        fakeJwt({ sub: 'sup-1', userId: 'sup-1', role: 'Supervisor', permission: ['SettleMemberships'] }),
      );
      sessionStorage.setItem(
        'auth_user',
        JSON.stringify({ role: 'Supervisor', permissions: ['SettleMemberships'], gateId: null }),
      );

      TestBed.configureTestingModule({
        imports: [SupervisorMembershipCollectionComponent],
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          provideRouter([]),
          { provide: MembershipFinanceService, useValue: finSpy },
        ],
      });

      const recovery = TestBed.inject(MembershipRecoveryService);
      recovery.savePending({
        kind: 'settlement',
        requestId: targetRequestId,
        targetId: 'emp-1',
        summaryLabel: 'Emp One (1)',
        amount: 3000,
        replayPayload: {
          requestId: targetRequestId,
          employeeUserId: 'emp-1',
          transactionIds: ['tx-m-1'],
          expectedTotalAmount: 3000,
        },
        canReplayFromStorage: true,
      });

      const fixture = TestBed.createComponent(SupervisorMembershipCollectionComponent);
      const cmp = fixture.componentInstance;
      fixture.detectChanges();

      expect(cmp.isSettlementUnknown()).toBeTrue();
      cmp.verifyPendingSettlementInHistory();

      expect(finSpy.getSettlements).toHaveBeenCalledWith(
        jasmine.objectContaining({ pageNumber: 1, pageSize: 100, employeeUserId: 'emp-1' }),
      );
      expect(finSpy.getSettlements).toHaveBeenCalledWith(
        jasmine.objectContaining({ pageNumber: 2, pageSize: 100, employeeUserId: 'emp-1' }),
      );
      expect(cmp.settlementOpState()).toBe('Succeeded');
      expect(cmp.settlementReceipt()?.settlementId).toBe('set-p2-match');
      expect(cmp.pendingSettlementRequest()).toBeNull();

      // AC-48: Even if backend sets eligible=true while alreadySettledIds is non-empty, confirm MUST stay disabled!
      cmp.toggleRowSelection(tx1);
      cmp.activePreview.set({
        employeeUserId: 'emp-1',
        employeeName: 'Emp One',
        transactions: [tx1],
        totalAmount: 3000,
        transactionCount: 1,
        eligible: true,
        unavailableIds: [],
        alreadySettledIds: ['tx-m-1'],
      });
      cmp.supervisorConfirmed.set(true);
      expect(cmp.canConfirmSettlement()).toBeFalse();
    });

    it('isolates Membership.RequestIdConflict with dismissible recovery while keeping generic OutcomeUnknown non-dismissible', () => {
      const tx1: MembershipPaymentLine = {
        transactionId: 'tx-m-2',
        membershipId: 'mem-2',
        historyId: 'hist-2',
        requestId: 'orig-tx-req-2',
        memberName: 'Salma',
        transactionType: 1,
        pricingSchemeId: 'plan-1',
        pricingSchemeName: 'Annual',
        durationType: 3,
        durationValue: 1,
        amount: 1500,
        receivedByUserId: 'emp-2',
        receivedByName: 'Emp Two',
        gateId: null,
        paymentConfirmedAtUtc: '2026-12-10T10:00:00Z',
        businessDate: '2026-12-10',
        settlementId: null,
        settledAtUtc: null,
        settlementStatus: 'Unsettled',
      };

      const emptyReport: MembershipPaymentReport = {
        from: null,
        to: null,
        pageNumber: 1,
        pageSize: 25,
        totalItems: 1,
        employeeUserId: null,
        employeeName: null,
        data: [tx1],
        totals: {
          totalMembershipRevenue: 1500,
          newMembershipRevenue: 1500,
          membershipRenewalRevenue: 0,
          settledMembershipRevenue: 0,
          unsettledMembershipRevenue: 1500,
          newMembershipTransactionsCount: 1,
          renewalTransactionsCount: 0,
          settledMembershipTransactionsCount: 0,
          unsettledMembershipTransactionsCount: 1,
          transactionCount: 1,
        },
      };

      const finSpy = jasmine.createSpyObj<MembershipFinanceService>('MembershipFinanceService', [
        'getUnsettledTransactions',
        'previewSettlement',
        'confirmSettlement',
        'getSettlements',
        'getSettlementById',
      ]);
      finSpy.getUnsettledTransactions.and.returnValue(of(emptyReport));
      finSpy.getSettlements.and.returnValue(
        of({
          from: null,
          to: null,
          pageNumber: 1,
          pageSize: 25,
          totalItems: 0,
          totalAmount: 0,
          transactionCount: 0,
          data: [],
        }),
      );

      sessionStorage.setItem(
        'auth_token',
        fakeJwt({ sub: 'sup-2', userId: 'sup-2', role: 'Supervisor', permission: ['SettleMemberships'] }),
      );
      sessionStorage.setItem(
        'auth_user',
        JSON.stringify({ role: 'Supervisor', permissions: ['SettleMemberships'], gateId: null }),
      );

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

      // 1. Generic 500 error -> OutcomeUnknown, NOT conflict, dismissal blocked
      finSpy.confirmSettlement.and.returnValue(throwError(() => ({ status: 500, error: {} })));
      cmp.toggleRowSelection(tx1);
      cmp.activePreview.set({
        employeeUserId: 'emp-2',
        employeeName: 'Emp Two',
        transactions: [tx1],
        totalAmount: 1500,
        transactionCount: 1,
        eligible: true,
        unavailableIds: [],
        alreadySettledIds: [],
      });
      cmp.supervisorConfirmed.set(true);
      cmp.confirmSettlement();
      expect(cmp.isSettlementUnknown()).toBeTrue();
      expect(cmp.settlementRequestConflict()).toBeFalse();
      cmp.dismissConflictAfterInvestigation();
      expect(cmp.pendingSettlementRequest()).not.toBeNull();

      // 2. Replay hits 409 Membership.RequestIdConflict -> conflict flag set and dismissal allowed
      finSpy.confirmSettlement.and.returnValue(
        throwError(() => ({
          status: 409,
          error: { errors: [{ code: 'Membership.RequestIdConflict', message: 'Conflict' }] },
        })),
      );
      cmp.replayPendingSettlement();
      expect(cmp.isSettlementUnknown()).toBeTrue();
      expect(cmp.settlementRequestConflict()).toBeTrue();
      cmp.dismissConflictAfterInvestigation();
      expect(cmp.pendingSettlementRequest()).toBeNull();
      expect(cmp.settlementRequestConflict()).toBeFalse();
      expect(cmp.isSettlementUnknown()).toBeFalse();
    });
  });

  describe('Supervisor Financial Reports (TC-28, TC-29, API 25-27)', () => {
    it('enforces self-only supervisorId, rejects invalid date range, uses exact query params, and loads API 27 cashier report', () => {
      sessionStorage.setItem(
        'auth_token',
        fakeJwt({
          sub: 'sup-self-guid',
          userId: 'sup-self-guid',
          role: 'Supervisor',
          gateId: 'gate-1',
          permission: ['CollectTickets'],
        }),
      );
      sessionStorage.setItem(
        'auth_user',
        JSON.stringify({
          role: 'Supervisor',
          userName: 'supervisor.self',
          permissions: ['CollectTickets'],
          gateId: 'gate-1',
          gateDevicePeripheral: { gateNumber: 1, gateType: 1 },
        }),
      );

      TestBed.configureTestingModule({
        imports: [SupervisorReportsPageComponent],
        providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
      });

      const http = TestBed.inject(HttpTestingController);
      const fixture = TestBed.createComponent(SupervisorReportsPageComponent);
      const cmp = fixture.componentInstance;
      cmp.fromDate = '2026-12-01';
      cmp.toDate = '2026-12-07';
      fixture.detectChanges();

      // API 25 uses from / to and strictly self supervisorId
      const req25 = http.expectOne(
        (r) =>
          r.url.endsWith('/reports/supervisors/sup-self-guid/collections') &&
          r.params.get('from') === '2026-12-01' &&
          r.params.get('to') === '2026-12-07',
      );
      // API 26 uses fromDate / toDate and strictly self supervisorId
      const req26 = http.expectOne(
        (r) =>
          r.url.endsWith('/reports/supervisors/sup-self-guid/collection-report') &&
          r.params.get('fromDate') === '2026-12-01' &&
          r.params.get('toDate') === '2026-12-07',
      );

      req25.flush({
        supervisor: { supervisorId: 'sup-self-guid', supervisorName: 'Sup' },
        period: { from: '2026-12-01', to: '2026-12-07' },
        summary: {
          ticketCollectionsCount: 2,
          ticketCollectionsAmount: 60,
          activeTicketCollectionsCount: 1,
          archivedTicketCollectionsCount: 1,
          activeTicketCollectionsAmount: 30,
          archivedTicketCollectionsAmount: 30,
          supervisorExceedCollectionsCount: 1,
          supervisorExceedCollectionsAmount: 25,
          pendingExceedCollectionsCount: 1,
          pendingExceedCollectionsAmount: 40,
          pendingEntryPaymentsCount: 1,
          pendingEntryPaymentsAmount: 15,
          settledPendingEntryPaymentsCount: 1,
          settledPendingEntryPaymentsAmount: 20,
          grandTotalCollectionsAmount: 105,
        },
        // Real backend API 25 TicketCollectorSummaryResponse shape (grouped by supervisor CollectedBy)
        ticketCollectorsSummary: [
          {
            collectorId: 'sup-self-guid',
            collectorName: 'Sup',
            activeTicketsCount: 1,
            archivedTicketsCount: 1,
            totalTicketsCount: 2,
            activeTicketsAmount: 30,
            archivedTicketsAmount: 30,
            totalAmount: 60,
          },
        ],
        activeTicketCollections: [
          {
            ticketId: 'tk-1',
            uniqueCode: 'T-001',
            startDate: '2026-12-01T08:00:00Z',
            collectedDate: '2026-12-01T10:00:00Z',
            collectorName: 'Sup',
            responsibleCashierId: 'cashier-guid-1',
            collectionAmount: 30,
            vehicleNumber: 'ABC-123',
            isSubscriber: false,
            cardNumber: null,
            gateNumber: 1,
          },
        ],
        archivedTicketCollections: [],
        supervisorExceedCollections: [],
        pendingExceedCollections: [],
        pendingEntryPayments: [],
        settledPendingEntryPayments: [],
      });

      // Real backend API 26 response including Finance V2 ParkingBatch (type 4)
      req26.flush({
        supervisorId: 'sup-self-guid',
        supervisorName: 'Sup',
        fromDate: '2026-12-01',
        toDate: '2026-12-07',
        totalEnterTicketsCollected: 1,
        totalEnterTicketsAmount: 30,
        totalExitTicketsCollected: 1,
        totalExitTicketsAmount: 40,
        totalExceedTransactionsCollected: 1,
        totalExceedAmount: 25,
        transactions: [
          {
            transactionId: 'batch-v2-1',
            transactionTypeId: 4,
            transactionType: 'ParkingBatch',
            gateId: 'gate-1',
            gateName: '1',
            collectedBy: 'sup-self-guid',
            collectedByName: 'Sup',
            collectedAt: '2026-12-01T10:00:00Z',
            totalItemsCollected: 2,
            totalAmountCollected: 55,
            lines: [
              {
                responsibleUserId: 'cashier-guid-1',
                responsibleUserName: 'Cashier Ali',
                itemsCount: 2,
                totalAmount: 55,
              },
            ],
            tickets: [
              {
                itemId: 'item-1',
                sourceRecordId: 'tk-1',
                financialItemType: 'BaseTicketPayment',
                responsibleUserId: 'cashier-guid-1',
                responsibleUserName: 'Cashier Ali',
                source: 'Ticket',
                ticketIdSnapshot: 'tk-1',
                ticketUniqueCode: 'T-001',
                ticketStartDate: '2026-12-01T08:00:00Z',
                amountCollected: 30,
                ticketGateId: 'gate-1',
                ticketExitGateId: null,
              },
              {
                itemId: 'item-2',
                sourceRecordId: 'exc-1',
                financialItemType: 'ExceedPayment',
                responsibleUserId: 'cashier-guid-1',
                responsibleUserName: 'Cashier Ali',
                source: 'TicketExceedTransaction',
                ticketIdSnapshot: 'tk-1',
                ticketUniqueCode: 'T-001',
                ticketStartDate: '2026-12-01T08:00:00Z',
                amountCollected: 25,
                ticketGateId: 'gate-1',
                ticketExitGateId: null,
              },
            ],
          },
          {
            transactionId: 'batch-v2-exit',
            transactionTypeId: 4,
            transactionType: 'ParkingBatch',
            gateId: 'gate-exit-2',
            gateName: '2',
            collectedBy: 'sup-self-guid',
            collectedByName: 'Sup',
            collectedAt: '2026-12-01T11:00:00Z',
            totalItemsCollected: 1,
            totalAmountCollected: 40,
            lines: [
              {
                responsibleUserId: 'exit-cashier-2',
                responsibleUserName: 'Cashier Mona',
                itemsCount: 1,
                totalAmount: 40,
              },
            ],
            tickets: [
              {
                itemId: 'item-3',
                sourceRecordId: 'tk-2',
                financialItemType: 'BaseTicketPayment',
                responsibleUserId: 'exit-cashier-2',
                responsibleUserName: 'Cashier Mona',
                source: 'TicketArchive',
                ticketIdSnapshot: 'tk-2',
                ticketUniqueCode: 'T-002',
                ticketStartDate: '2026-12-01T07:00:00Z',
                ticketEndDate: '2026-12-01T10:30:00Z',
                amountCollected: 40,
                ticketGateId: 'gate-1',
                ticketExitGateId: 'gate-exit-2',
              },
            ],
          },
        ],
      });

      expect(cmp.collectionsSummary()?.summary.grandTotalCollectionsAmount).toBe(105);
      expect(cmp.collectionsSummary()?.summary.pendingExceedCollectionsAmount).toBe(40);
      expect(cmp.collectionsSummary()?.supervisorCollectorTotals?.length).toBe(1);
      expect(cmp.collectionsSummary()?.ticketCollectorsSummary?.length).toBe(0);

      // Cashier summary comes from API 26 and splits ParkingBatch (4) accurately
      const rows = cmp.cashierSummaryRows();
      expect(rows.length).toBe(2);
      const ali = rows.find((r) => r.responsibleUserId === 'cashier-guid-1')!;
      expect(ali.responsibleUserName).toBe('Cashier Ali');
      expect(ali.enterTicketsCount).toBe(1);
      expect(ali.enterTicketsAmount).toBe(30);
      expect(ali.exceedTransactionsCount).toBe(1);
      expect(ali.exceedAmount).toBe(25);
      expect(ali.totalItemsCount).toBe(2);
      expect(ali.totalAmount).toBe(55);

      const mona = rows.find((r) => r.responsibleUserId === 'exit-cashier-2')!;
      expect(mona.exitTicketsCount).toBe(1);
      expect(mona.exitTicketsAmount).toBe(40);
      expect(mona.enterTicketsCount).toBe(0);
      expect(cmp.resolveCashierName('cashier-guid-1')).toBe('Cashier Ali');
      expect(cmp.canOpenEntranceCashierReport(ali)).toBeTrue();

      // TC-28: Invalid date range (to < from) blocked without HTTP call
      cmp.fromDate = '2026-12-10';
      cmp.toDate = '2026-12-05';
      cmp.loadReports();
      http.expectNone(() => true);
      expect(cmp.errorMessage()).toBeTruthy();

      // API 27: Entrance Cashier Tickets Report uses from / to
      cmp.fromDate = '2026-12-01';
      cmp.toDate = '2026-12-07';
      cmp.openCashierTicketsReport('cashier-guid-1', 'Cashier Ali');
      const req27 = http.expectOne(
        (r) =>
          r.url.endsWith('/reports/entrance-cashiers/cashier-guid-1/tickets') &&
          r.params.get('from') === '2026-12-01' &&
          r.params.get('to') === '2026-12-07',
      );
      req27.flush({
        userId: 'cashier-guid-1',
        cashierName: 'Cashier Ali',
        username: 'ali',
        roleId: 'r1',
        roleNameEn: 'EntranceCashier',
        roleNameAr: 'كاشير دخول',
        from: '2026-12-01',
        to: '2026-12-07',
        summary: {
          totalEnteredTicketsCount: 10,
          pendingEntryTicketsCount: 1,
          acknowledgedExitPendingArchiveCount: 2,
          confirmedBasePaidToCashier: 200,
          insideParkTicketsCount: 4,
          outsideParkTicketsCount: 6,
          totalBasePrice: 250,
          totalExceedPrice: 50,
          totalAmount: 300,
        },
        insideParkTickets: [],
        outsideParkTickets: [],
      });

      expect(cmp.cashierReport()?.summary.confirmedBasePaidToCashier).toBe(200);
      expect(cmp.cashierReport()?.summary.pendingEntryTicketsCount).toBe(1);
      expect(cmp.cashierReport()?.summary.acknowledgedExitPendingArchiveCount).toBe(2);
      http.verify();
    });
  });

  describe('Gate Operations, Manual Open, Retry Completion & Reconciliation (TC-30..TC-38)', () => {
    const gateId = '55555555-5555-4555-8555-555555555555';
    const otherGateId = '66666666-6666-4666-8666-666666666666';

    function setupOps() {
      const opChanged$ = new Subject<any>();
      const reconnected$ = new Subject<void>();
      const toastSpy = jasmine.createSpyObj<ToastServices>('ToastServices', [
        'success',
        'info',
        'warn',
        'error',
        'fromProblem',
      ]);

      TestBed.configureTestingModule({
        imports: [SupervisorGateOperationsComponent],
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          {
            provide: AuthService,
            useValue: {
              userId: 'sup-1',
              hasGateScope: () => true,
              getGateId: () => gateId,
              activeToken: () => 'jwt',
            },
          },
          {
            provide: DashboardHubService,
            useValue: {
              gateOperationStatusChanged$: opChanged$,
              reconnected$,
            },
          },
          { provide: ToastServices, useValue: toastSpy },
          LanguageService,
        ],
      });

      const http = TestBed.inject(HttpTestingController);
      const fixture = TestBed.createComponent(SupervisorGateOperationsComponent);
      const cmp = fixture.componentInstance;
      cmp.gateId = gateId;
      cmp.gateName = 'Entrance Gate 1';
      cmp.controllerId = '12';
      cmp.canManualOpen = true;
      cmp.canReconcile = true;
      fixture.detectChanges();

      http.expectOne((r) => r.url.endsWith('/Gate/operations')).flush([]);
      return { fixture, cmp, http, opChanged$, reconnected$, toastSpy };
    }

    it('TC-30..TC-33 & TC-38: distinguishes Pending (202), Completed, Failed, TimedOut/Unknown and ignores cross-gate SignalR updates', () => {
      const { cmp, http, opChanged$, toastSpy } = setupOps();

      // TC-30: HTTP 202 Pending -> info toast, NEVER success, omits ticketId
      cmp.openManualConfirmDialog();
      cmp.confirmManualOpen();
      const open1 = http.expectOne((r) => r.url.endsWith('/Gate/open'));
      expect(open1.request.body.operationType).toBe('Manual');
      expect(open1.request.body.controllerId).toBe('12');
      expect('ticketId' in open1.request.body).toBeFalse();
      const reqId1 = open1.request.body.requestId;
      open1.flush(
        {
          operationId: reqId1,
          gateId,
          controllerId: 12,
          operationType: 'Manual',
          status: 'Pending',
          commandId: '12345678901234567',
          completionMode: 'Hardware',
          createdAtUtc: '2026-12-22T10:00:00Z',
        },
        { status: 202, statusText: 'Accepted' },
      );
      expect(toastSpy.success).not.toHaveBeenCalled();
      expect(toastSpy.info).toHaveBeenCalled();
      expect(cmp.isManualOpenBlocked()).toBeTrue();

      // TC-38: SignalR event for a DIFFERENT gate is ignored
      opChanged$.next(
        normalizeGateOperationResponse({
          operationId: reqId1,
          gateId: otherGateId,
          controllerId: 12,
          operationType: 'Manual',
          status: 'Completed',
          commandId: '12345678901234567',
          completionMode: 'Hardware',
          createdAtUtc: '2026-12-22T10:00:00Z',
        }),
      );
      expect(cmp.activeManualOp()?.status).toBe('Pending');
      expect(toastSpy.success).not.toHaveBeenCalled();

      // TC-31: Matching gate SignalR transitions to Completed -> success shown
      opChanged$.next(
        normalizeGateOperationResponse({
          operationId: reqId1,
          gateId,
          controllerId: 12,
          operationType: 'Manual',
          status: 'Completed',
          commandId: '12345678901234567',
          completionMode: 'Hardware',
          createdAtUtc: '2026-12-22T10:00:00Z',
        }),
      );
      expect(cmp.activeManualOp()?.status).toBe('Completed');
      expect(toastSpy.success).toHaveBeenCalledTimes(1);

      // TC-32: HTTP 200 Failed -> error shown, NOT success
      toastSpy.success.calls.reset();
      cmp.openManualConfirmDialog();
      cmp.confirmManualOpen();
      const open2 = http.expectOne((r) => r.url.endsWith('/Gate/open'));
      open2.flush(
        {
          operationId: open2.request.body.requestId,
          gateId,
          controllerId: 12,
          operationType: 'Manual',
          status: 'Failed',
          commandId: '2',
          completionMode: 'Hardware',
          createdAtUtc: '2026-12-22T10:01:00Z',
        },
        { status: 200, statusText: 'OK' },
      );
      expect(toastSpy.success).not.toHaveBeenCalled();
      expect(toastSpy.error).toHaveBeenCalled();

      // TC-33: TimedOut -> warning shown, NO automatic resend, reconcilable
      cmp.openManualConfirmDialog();
      cmp.confirmManualOpen();
      const open3 = http.expectOne((r) => r.url.endsWith('/Gate/open'));
      open3.flush(
        {
          operationId: open3.request.body.requestId,
          gateId,
          controllerId: 12,
          operationType: 'Manual',
          status: 'TimedOut',
          commandId: '3',
          completionMode: 'Hardware',
          createdAtUtc: '2026-12-22T10:02:00Z',
        },
        { status: 200, statusText: 'OK' },
      );
      expect(toastSpy.warn).toHaveBeenCalled();
      expect(cmp.canReconcileOperation(cmp.activeManualOp()!)).toBeTrue();
      http.expectNone((r) => r.url.endsWith('/Gate/open'));
      http.verify();
    });

    it('TC-34, TC-35, TC-36 & API 31: enforces evidence bounds (1..500), checkbox confirmation, duplicate lock, and Acknowledged+retryAllowed gate', () => {
      const { cmp, http } = setupOps();

      const ackOp = normalizeGateOperationResponse({
        operationId: 'op-ack-1',
        gateId,
        controllerId: 12,
        operationType: 'Exit',
        status: 'Acknowledged',
        retryAllowed: true,
        commandId: '10',
        completionMode: 'Hardware',
        createdAtUtc: '2026-12-22T10:00:00Z',
      });
      const unknownHwOp = normalizeGateOperationResponse({
        operationId: 'op-unk-1',
        gateId,
        controllerId: 12,
        operationType: 'Manual',
        status: 'Unknown',
        retryAllowed: false,
        commandId: '11',
        completionMode: 'Hardware',
        createdAtUtc: '2026-12-22T10:01:00Z',
      });
      const unknownSwOp = normalizeGateOperationResponse({
        operationId: 'op-unk-sw',
        gateId,
        controllerId: 12,
        operationType: 'Manual',
        status: 'Unknown',
        retryAllowed: false,
        commandId: '12',
        completionMode: 'Software',
        createdAtUtc: '2026-12-22T10:02:00Z',
      });

      // Retry completion allowed ONLY on Acknowledged + retryAllowed=true
      expect(cmp.canRetryCompletion(ackOp)).toBeTrue();
      expect(cmp.canRetryCompletion(unknownHwOp)).toBeFalse();

      // Reconciliation allowed ONLY on Hardware + (TimedOut | Unknown)
      expect(cmp.canReconcileOperation(unknownHwOp)).toBeTrue();
      expect(cmp.canReconcileOperation(unknownSwOp)).toBeFalse();
      expect(cmp.canReconcileOperation(ackOp)).toBeFalse();

      cmp.openReconcileModal(unknownHwOp);

      // TC-34: Empty/whitespace evidence blocked
      cmp.reconcileEvidence = '    ';
      cmp.reconcileConfirmed.set(true);
      expect(cmp.canSubmitReconciliation()).toBeFalse();
      cmp.submitReconciliation();
      http.expectNone((r) => r.url.includes('reconcile-non-execution'));

      // TC-35: > 500 chars blocked
      cmp.reconcileEvidence = 'x'.repeat(501);
      expect(cmp.canSubmitReconciliation()).toBeFalse();
      cmp.submitReconciliation();
      http.expectNone((r) => r.url.includes('reconcile-non-execution'));

      // Missing checkbox blocked
      cmp.reconcileEvidence = 'Verified physically that barrier did not open.';
      cmp.reconcileConfirmed.set(false);
      expect(cmp.canSubmitReconciliation()).toBeFalse();

      // Valid submission succeeds and locks out duplicate reconciliation (TC-36)
      cmp.reconcileConfirmed.set(true);
      expect(cmp.canSubmitReconciliation()).toBeTrue();
      cmp.submitReconciliation();
      const recReq = http.expectOne((r) =>
        r.url.endsWith('/Gate/operations/op-unk-1/reconcile-non-execution'),
      );
      expect(recReq.request.body).toEqual({
        evidence: 'Verified physically that barrier did not open.',
      });
      recReq.flush(unknownHwOp);

      expect(cmp.isReconciled('op-unk-1')).toBeTrue();
      expect(cmp.canReconcileOperation(unknownHwOp)).toBeFalse();

      // Persists reconciled state across component recreation (simulated page reload)
      const reloadedFixture = TestBed.createComponent(SupervisorGateOperationsComponent);
      const reloadedCmp = reloadedFixture.componentInstance;
      reloadedCmp.gateId = gateId;
      reloadedCmp.controllerId = '12';
      reloadedCmp.canManualOpen = true;
      reloadedCmp.canReconcile = true;
      reloadedFixture.detectChanges();
      http.expectOne((r) => r.url.endsWith('/Gate/operations')).flush([unknownHwOp]);
      expect(reloadedCmp.isReconciled('op-unk-1')).toBeTrue();
      expect(reloadedCmp.canReconcileOperation(unknownHwOp)).toBeFalse();
      http.verify();
    });

    it('rejects out-of-range controllerId in GateOperationService.openGate', () => {
      TestBed.configureTestingModule({
        providers: [provideHttpClient(), provideHttpClientTesting()],
      });
      const svc = TestBed.inject(GateOperationService);
      let errMsg = '';
      svc.openGate({ controllerId: '70000', operationType: 'Manual' }).subscribe({
        error: (e) => (errMsg = e.message),
      });
      expect(errMsg).toContain('65535');
    });

    it('reactively updates manual open availability and reconciliation submit state when inputs or evidence change', () => {
      const gateId = '55555555-5555-4555-8555-555555555555';
      const hubStub = {
        gateOperationStatusChanged$: new Subject<any>(),
        reconnected$: new Subject<void>(),
      };

      TestBed.configureTestingModule({
        imports: [SupervisorGateOperationsComponent],
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: DashboardHubService, useValue: hubStub },
        ],
      });

      const http = TestBed.inject(HttpTestingController);
      const fixture = TestBed.createComponent(SupervisorGateOperationsComponent);
      const cmp = fixture.componentInstance;
      // Start with async connection-info not loaded yet (Entrance Gate initial state)
      cmp.gateId = gateId;
      cmp.controllerId = null;
      cmp.canManualOpen = false;
      cmp.canReconcile = true;
      fixture.detectChanges();

      http.expectOne((r) => r.url.endsWith('/Gate/operations')).flush([]);
      expect(cmp.validControllerId()).toBeNull();
      expect(cmp.isManualOpenBlocked()).toBeTrue();

      // Async connection-info resolves later with valid controllerId
      cmp.controllerId = '12';
      cmp.canManualOpen = true;
      expect(cmp.validControllerId()).toBe('12');
      expect(cmp.isManualOpenBlocked()).toBeFalse();

      // Checking confirmation box FIRST, then typing evidence SECOND must unlock submit reactively
      const op = normalizeGateOperationResponse({
        operationId: 'op-reactive-1',
        gateId,
        controllerId: 12,
        operationType: 'Manual',
        status: 'TimedOut',
        retryAllowed: false,
        commandId: '777',
        completionMode: 'Hardware',
        createdAtUtc: '2026-12-22T10:05:00Z',
      });
      cmp.openReconcileModal(op);
      cmp.reconcileConfirmed.set(true);
      expect(cmp.canSubmitReconciliation()).toBeFalse();
      cmp.reconcileEvidence = 'Verified controller log; barrier did not open.';
      expect(cmp.canSubmitReconciliation()).toBeTrue();
      http.verify();
    });
  });
});
