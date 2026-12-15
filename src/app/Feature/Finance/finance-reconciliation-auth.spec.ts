import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, provideRouter } from '@angular/router';
import { FinancialOverviewReconciliationComponent } from './financial-overview-reconciliation/financial-overview-reconciliation';
import { authGuard } from '../../interceptors/Guard/auth.guard';
import { AuthService } from '../../Services/Auth/auth-service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { LanguageService } from '../../Services/i18n/language-service';
import { formatUtcInCairo } from '../../Services/Membership/membership-date.util';
import { environment } from '../../Shared/environment/environment';
import { FinanceRevenue } from '../../Domain/finance/finance.models';

describe('Finance V2 — Financial Overview Reconciliation & Authorization Guards (WP L/M)', () => {
  const financeBase = `${environment.baseUrl}/Finance`;

  describe('FinancialOverviewReconciliationComponent (Admin read-only finance scope)', () => {
    let fixture: ComponentFixture<FinancialOverviewReconciliationComponent>;
    let component: FinancialOverviewReconciliationComponent;
    let httpMock: HttpTestingController;
    let toastSpy: jasmine.SpyObj<ToastServices>;

    const balancedTotals: FinanceRevenue = {
      confirmedRevenue: 255,
      settledRevenue: 155,
      unsettledRevenue: 100,
      baseAmount: 130,
      sanctionAmount: 25,
      membershipAmount: 100,
      transactionCount: 4,
      baseCount: 2,
      sanctionCount: 1,
      membershipCount: 1,
    };

    beforeEach(() => {
      toastSpy = jasmine.createSpyObj<ToastServices>('ToastServices', [
        'success',
        'error',
        'warn',
        'info',
      ]);

      const adminAuthStub = {
        role: 'Admin',
        userId: 'admin-1',
        userName: 'admin',
        isLoggedIn: () => true,
        hasPermission: (p: string) => p === 'ViewMembershipFinance',
        hasAllPermissions: (perms: string[]) => perms.every((p) => p === 'ViewMembershipFinance'),
        hasGateScope: () => false,
        getGateData: () => null,
      };

      TestBed.configureTestingModule({
        imports: [FinancialOverviewReconciliationComponent],
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          provideRouter([]),
          { provide: AuthService, useValue: adminAuthStub },
          { provide: ToastServices, useValue: toastSpy },
          LanguageService,
        ],
      });

      httpMock = TestBed.inject(HttpTestingController);
      fixture = TestBed.createComponent(FinancialOverviewReconciliationComponent);
      component = fixture.componentInstance;
    });

    afterEach(() => {
      httpMock.verify();
    });

    function flushLookupsAndDashboard(): void {
      httpMock.expectOne((r) => r.url.toLowerCase().includes('/user/')).flush([]);
      httpMock.expectOne((r) => r.url.toLowerCase().includes('/gate/')).flush([]);
      httpMock.expectOne((r) => r.url.toLowerCase().includes('/dashboard')).flush({
        totalTickets: 10,
        activeTickets: 2,
        totalRevenue: 255,
        totalGates: 2,
        activeGates: 2,
        membershipSummary: {
          activeCount: 1,
          collectedAmount: 100,
          pendingSettlementAmount: 0,
        },
        exitGates: [],
      });
    }

    it('reconciles Confirmed = Settled + Unsettled on the same filtered population and never calls supervisor-only /settlements endpoints', () => {
      fixture.detectChanges();
      flushLookupsAndDashboard();

      httpMock.expectOne((r) => r.url === `${financeBase}/payments`).flush({
        data: [
          {
            category: 'Base',
            sourceRecordId: 't-1',
            source: 'Archive',
            referenceId: 't-1',
            amount: 30,
            employeeUserId: null,
            gateId: null,
            pricingMode: 'Exit',
            paymentConfirmedAtUtc: '2026-12-14T22:00:00Z',
            businessDate: '2026-12-15',
            legacyDate: true,
            ambiguous: false,
            settled: true,
            settlementId: 's-1',
          },
        ],
        pageNumber: 1,
        pageSize: 25,
        totalItems: 4,
        totals: balancedTotals,
      });

      httpMock.expectOne((r) => r.url === `${financeBase}/employees`).flush({
        data: [],
        pageNumber: 1,
        pageSize: 25,
        totalItems: 0,
        totals: balancedTotals,
      });

      httpMock.expectOne((r) => r.url === `${financeBase}/unsettled`).flush({
        data: [],
        pageNumber: 1,
        pageSize: 25,
        totalItems: 0,
        totals: balancedTotals,
      });

      // Supervisor-only /api/Finance/settlements must NEVER be called by Admin
      httpMock.expectNone((r) => r.url.startsWith(`${financeBase}/settlements`));

      const check = component.reconciliationCheck();
      expect(check.available).toBeTrue();
      expect(check.balanced).toBeTrue();
      expect(check.confirmed).toBe(255);
      expect(check.settled).toBe(155);
      expect(check.unsettled).toBe(100);
      expect(check.discrepancy).toBe(0);

      // Visible page subtotal (30) is distinct from server filtered total (255)
      expect(component.paymentsVisibleSubtotal()).toBe(30);
      expect(component.paymentsTotals()?.confirmedRevenue).toBe(255);

      // Unknown attribution is never fabricated as a fake name
      expect(component.employeeLabel(null)).toBe(component.t('unknownAttribution'));
      // Membership with null gateId renders Office Scope, not Unknown Gate
      expect(component.gateLabel(null, 'Membership')).toBe(component.t('officeScope'));
      expect(component.gateLabel(null, 'Base')).toBe(component.t('unknownGate'));
    });

    it('surfaces reconciliation discrepancy when backend totals do not satisfy Confirmed = Settled + Unsettled', () => {
      fixture.detectChanges();
      flushLookupsAndDashboard();

      httpMock.expectOne((r) => r.url === `${financeBase}/payments`).flush({
        data: [],
        pageNumber: 1,
        pageSize: 25,
        totalItems: 0,
        totals: {
          ...balancedTotals,
          confirmedRevenue: 260,
          settledRevenue: 155,
          unsettledRevenue: 100,
        },
      });
      httpMock.expectOne((r) => r.url === `${financeBase}/employees`).flush({
        data: [],
        pageNumber: 1,
        pageSize: 25,
        totalItems: 0,
        totals: balancedTotals,
      });
      httpMock.expectOne((r) => r.url === `${financeBase}/unsettled`).flush({
        data: [],
        pageNumber: 1,
        pageSize: 25,
        totalItems: 0,
        totals: balancedTotals,
      });

      const check = component.reconciliationCheck();
      expect(check.available).toBeTrue();
      expect(check.balanced).toBeFalse();
      expect(check.discrepancy).toBe(5);
    });

    it('never displays failed API reads as confirmed zero revenue', () => {
      fixture.detectChanges();
      flushLookupsAndDashboard();

      httpMock
        .expectOne((r) => r.url === `${financeBase}/payments`)
        .flush({ message: 'Server error' }, { status: 500, statusText: 'Internal Server Error' });
      httpMock
        .expectOne((r) => r.url === `${financeBase}/employees`)
        .flush({ message: 'Server error' }, { status: 500, statusText: 'Internal Server Error' });
      httpMock
        .expectOne((r) => r.url === `${financeBase}/unsettled`)
        .flush({ message: 'Server error' }, { status: 500, statusText: 'Internal Server Error' });

      expect(component.paymentsError()).toBeTruthy();
      expect(component.paymentsTotals()).toBeNull();
      expect(component.reconciliationCheck().available).toBeFalse();
      expect(component.employeesTotals()).toBeNull();
      expect(component.unsettledTotals()).toBeNull();
    });

    it('formats Cairo midnight boundary (2026-12-14T22:00:00Z) as Cairo next business day 2026-12-15', () => {
      const formatted = formatUtcInCairo('2026-12-14T22:00:00Z', true);
      expect(formatted).toContain('2026');
      expect(formatted).toContain('15');
    });
  });

  describe('authGuard — Route Permissions & Gate/Gateless Session Scope Enforcement (WP M)', () => {
    let routerSpy: jasmine.SpyObj<Router>;
    let toastSpy: jasmine.SpyObj<ToastServices>;
    let authState: {
      loggedIn: boolean;
      role: string | null;
      permissions: string[];
      gateScope: boolean;
      gateType: number;
    };

    beforeEach(() => {
      authState = {
        loggedIn: true,
        role: 'Supervisor',
        permissions: ['CollectTickets'],
        gateScope: true,
        gateType: 2,
      };

      routerSpy = jasmine.createSpyObj<Router>('Router', ['navigate']);
      toastSpy = jasmine.createSpyObj<ToastServices>('ToastServices', [
        'success',
        'error',
        'warn',
        'info',
      ]);

      const authStub = {
        isLoggedIn: () => authState.loggedIn,
        get role() {
          return authState.role;
        },
        hasAllPermissions: (perms: string[]) =>
          perms.every((p) => authState.permissions.includes(p)),
        hasGateScope: () => authState.gateScope,
        getGateData: () => (authState.gateScope ? { gateType: authState.gateType } : null),
      };

      TestBed.configureTestingModule({
        providers: [
          { provide: AuthService, useValue: authStub },
          { provide: Router, useValue: routerSpy },
          { provide: ToastServices, useValue: toastSpy },
          LanguageService,
        ],
      });
    });

    function runGuard(
      data: Record<string, unknown>,
      url: string,
    ): boolean | ReturnType<typeof authGuard> {
      const route = { data } as unknown as ActivatedRouteSnapshot;
      const state = { url } as RouterStateSnapshot;
      return TestBed.runInInjectionContext(() => authGuard(route, state));
    }

    it('allows gate-scoped Supervisor with CollectTickets onto /finance/settlement', () => {
      const result = runGuard(
        { roles: ['Supervisor'], permissions: ['CollectTickets'], sessionScope: 'gate' },
        '/finance/settlement',
      );
      expect(result).toBeTrue();
    });

    it('blocks gateless Supervisor from gate-required /finance/settlement and redirects to /gate-selection', () => {
      authState.gateScope = false;
      const result = runGuard(
        { roles: ['Supervisor'], permissions: ['CollectTickets'], sessionScope: 'gate' },
        '/finance/settlement',
      );
      expect(result).toBeFalse();
      expect(routerSpy.navigate).toHaveBeenCalledWith(['/gate-selection'], {
        queryParams: { returnUrl: '/finance/settlement' },
      });
    });

    it('allows gateless Supervisor with SettleMemberships onto /memberships/collection and blocks gate-scoped Supervisor', () => {
      authState.permissions = ['SettleMemberships'];
      authState.gateScope = false;
      expect(
        runGuard(
          { roles: ['Supervisor'], permissions: ['SettleMemberships'], sessionScope: 'gateless' },
          '/memberships/collection',
        ),
      ).toBeTrue();

      authState.gateScope = true;
      expect(
        runGuard(
          { roles: ['Supervisor'], permissions: ['SettleMemberships'], sessionScope: 'gateless' },
          '/memberships/collection',
        ),
      ).toBeFalse();
      expect(routerSpy.navigate).toHaveBeenCalledWith(['/supervisor/workspace-selection'], {
        queryParams: { reauthRequired: 'true' },
      });
    });

    it('blocks Admin from supervisor-only /finance/settlement and allows Admin with ViewMembershipFinance onto /finance/reconciliation', () => {
      authState.role = 'Admin';
      authState.gateScope = false;
      authState.permissions = ['ViewMembershipFinance'];

      expect(
        runGuard(
          { roles: ['Supervisor'], permissions: ['CollectTickets'], sessionScope: 'gate' },
          '/finance/settlement',
        ),
      ).toBeFalse();

      expect(
        runGuard(
          { roles: ['Admin'], permissions: ['ViewMembershipFinance'] },
          '/finance/reconciliation',
        ),
      ).toBeTrue();
    });

    it('enforces gate-for-non-admin scope: blocks Cashier without gate on /tickets/entry, but allows Admin without gate', () => {
      authState.role = 'EntranceCashier';
      authState.gateScope = false;
      authState.permissions = [];

      expect(
        runGuard(
          { roles: ['Admin', 'Supervisor', 'EntranceCashier'], sessionScope: 'gate-for-non-admin' },
          '/tickets/entry',
        ),
      ).toBeFalse();
      expect(routerSpy.navigate).toHaveBeenCalledWith(['/gate-selection'], {
        queryParams: { returnUrl: '/tickets/entry' },
      });

      authState.role = 'Admin';
      expect(
        runGuard(
          { roles: ['Admin', 'Supervisor', 'EntranceCashier'], sessionScope: 'gate-for-non-admin' },
          '/tickets/entry',
        ),
      ).toBeTrue();
    });

    it('blocks Cashiers from both /finance/settlement and /finance/reconciliation', () => {
      authState.role = 'ExitCashier';
      authState.gateScope = true;
      authState.permissions = [];

      expect(
        runGuard(
          { roles: ['Supervisor'], permissions: ['CollectTickets'], sessionScope: 'gate' },
          '/finance/settlement',
        ),
      ).toBeFalse();
      expect(
        runGuard(
          { roles: ['Admin'], permissions: ['ViewMembershipFinance'] },
          '/finance/reconciliation',
        ),
      ).toBeFalse();
    });
  });
});
