import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  provideRouter,
} from '@angular/router';
import { authGuard } from '../../interceptors/Guard/auth.guard';
import { AuthService } from '../../Services/Auth/auth-service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { LanguageService } from '../../Services/i18n/language-service';

describe('Finance authorization', () => {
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

      routerSpy = jasmine.createSpyObj<Router>('Router', ['navigate', 'createUrlTree']);
      routerSpy.createUrlTree.and.callFake((commands: any[], extras?: any) => ({ commands, extras }) as any);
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
        hasPermission: (p: string) => authState.permissions.includes(p),
        hasAnyPermission: (perms: string[]) => perms.some((p) => authState.permissions.includes(p)),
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
          {
            roles: ['Supervisor'],
            permissions: ['CollectTickets', 'SettleMemberships'],
            sessionScope: 'gate',
          },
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

    it('enforces dual permissions on /finance/settlement and Membership Management access for Admin & EntranceCashier (M01-M04, F16)', () => {
      const regRouteData = {
        mode: 'registration',
        roles: ['Admin', 'EntranceCashier'],
        anyPermissions: [
          'ReadMemberships',
          'CreateMemberships',
          'UpdateMemberships',
          'RenewMemberships',
          'ReadMembershipHistory',
        ],
        sessionScope: 'gate-for-non-admin',
      };

      // M01: Admin opens memberships without gate session
      authState.role = 'Admin';
      authState.gateScope = false;
      authState.permissions = ['ReadMemberships'];
      expect(runGuard(regRouteData, '/registration')).toBeTrue();

      // M02: EntranceCashier with active entrance gate + GenerateTicket + membership permission
      authState.role = 'EntranceCashier';
      authState.gateScope = true;
      authState.gateType = 1;
      authState.permissions = ['GenerateTicket', 'ReadMemberships', 'CreateMemberships'];
      expect(runGuard(regRouteData, '/registration')).toBeTrue();

      // M03: EntranceCashier without selected gate is denied
      authState.gateScope = false;
      expect(runGuard(regRouteData, '/registration')).toBeFalse();

      // M04: ExitCashier and Supervisor cannot access /registration
      authState.role = 'ExitCashier';
      authState.gateScope = true;
      authState.gateType = 2;
      authState.permissions = ['ReadMemberships'];
      expect(runGuard(regRouteData, '/registration')).toBeFalse();

      authState.role = 'Supervisor';
      authState.permissions = ['ReadMemberships', 'CollectTickets', 'SettleMemberships'];
      expect(runGuard(regRouteData, '/registration')).toBeFalse();

      // F16: Supervisor lacking SettleMemberships cannot access unified /finance/settlement
      authState.role = 'Supervisor';
      authState.gateScope = true;
      authState.permissions = ['CollectTickets'];
      expect(
        runGuard(
          {
            roles: ['Supervisor'],
            permissions: ['CollectTickets', 'SettleMemberships'],
            sessionScope: 'gate',
          },
          '/finance/settlement',
        ),
      ).toBeFalse();

      authState.permissions = ['CollectTickets', 'SettleMemberships'];
      expect(
        runGuard(
          {
            roles: ['Supervisor'],
            permissions: ['CollectTickets', 'SettleMemberships'],
            sessionScope: 'gate',
          },
          '/finance/settlement',
        ),
      ).toBeTrue();
    });
  });
});
