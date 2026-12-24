import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../../Services/Auth/auth-service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { LanguageService } from '../../Services/i18n/language-service';

export const authGuard: CanActivateFn = (route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const toast = inject(ToastServices);
  const lang = inject(LanguageService);

  if (!auth.isLoggedIn()) {
    if (auth.consumeDuplicatedSessionNotice()) {
      router.navigate(['/login'], {
        replaceUrl: true,
        queryParams: { duplicatedSession: 'true' },
      });
      return false;
    }
    const token = auth.token;
    if (token) auth.expireSession(token, state.url);
    else router.navigate(['/login'], { queryParams: { returnUrl: state.url } });
    return false;
  }

  const userRole = auth.role;
  const allowedRoles = route.data?.['roles'] as string[] | undefined;
  const requiredPermissions = route.data?.['permissions'] as string[] | undefined;
  const anyPermissions = route.data?.['anyPermissions'] as string[] | undefined;
  const sessionScope = route.data?.['sessionScope'] as
    | 'gateless'
    | 'gate'
    | 'gate-for-non-admin'
    | undefined;

  // 1. Role check
  if (allowedRoles && allowedRoles.length > 0) {
    if (!userRole || !allowedRoles.includes(userRole)) {
      return redirectSafely(router, auth, userRole, state.url);
    }
  }

  // 2. Permission check
  if (requiredPermissions && requiredPermissions.length > 0) {
    const missingPermission = !auth.hasAllPermissions(requiredPermissions);
    if (missingPermission) {
      toast.error(
        lang.isRTL()
          ? 'ليس لديك الصلاحية المطلوبة للوصول إلى هذه الصفحة.'
          : 'You do not have the required permission to access this page.',
      );
      return redirectSafely(router, auth, userRole, state.url);
    }
  }

  if (anyPermissions && anyPermissions.length > 0) {
    const missingAny = !auth.hasAnyPermission(anyPermissions);
    if (missingAny) {
      toast.error(
        lang.isRTL()
          ? 'ليس لديك الصلاحية المطلوبة للوصول إلى هذه الصفحة.'
          : 'You do not have the required permission to access this page.',
      );
      return redirectSafely(router, auth, userRole, state.url);
    }
  }

  // 3. Session scope checks (both gateless office scope and gate-required operational scope)
  if (sessionScope === 'gateless' && auth.hasGateScope()) {
    toast.warn(
      lang.isRTL()
        ? 'جلسة البوابة الحالية لا تدعم تحصيل اشتراكات المكتب. يرجى إعادة تسجيل الدخول للحصول على جلسة بدون بوابة.'
        : 'Your current gate-scoped session cannot access office membership collection. Please sign in again to obtain a gateless session.',
    );
    const target = '/supervisor/workspace-selection';
    if (!state.url.startsWith(target)) {
      router.navigate([target], { queryParams: { reauthRequired: 'true' } });
    }
    return false;
  }

  const requiresGateScope =
    sessionScope === 'gate' || (sessionScope === 'gate-for-non-admin' && userRole !== 'Admin');
  if (requiresGateScope && !auth.hasGateScope()) {
    toast.warn(
      lang.isRTL()
        ? 'تتطلب هذه الصفحة جلسة مرتبطة ببوابة نشطة. يرجى اختيار البوابة أولاً.'
        : 'This screen requires an active gate-scoped session. Please select a gate first.',
    );
    const target = '/gate-selection';
    if (!state.url.startsWith(target)) {
      router.navigate([target], { queryParams: { returnUrl: state.url } });
    }
    return false;
  }

  if (route.data?.['mode'] === 'exit') {
    const session = auth.exitSession();
    if (!session) return router.createUrlTree(['/gate-selection']);
    if (!session.canRead) {
      return router.createUrlTree([
        session.canSettle ? '/finance/settlement' : '/supervisor/workspace-selection',
      ]);
    }
  }
  if (route.data?.['mode'] === 'registration') {
    if (userRole === 'EntranceCashier') {
      if (!auth.hasPermission('GenerateTicket')) {
        toast.error(
          lang.isRTL()
            ? 'ليس لديك صلاحية GenerateTicket المطلوبة لإدارة الاشتراكات من بوابة الدخول.'
            : 'You do not have the GenerateTicket permission required to manage memberships from an entrance gate.',
        );
        return redirectSafely(router, auth, userRole, state.url);
      }
      if (!auth.hasGateScope() || Number(auth.getGateData()?.gateType) !== 1) {
        toast.warn(
          lang.isRTL()
            ? 'يرجى اختيار بوابة دخول نشطة قبل إدارة الاشتراكات.'
            : 'Please select an active entrance gate before managing memberships.',
        );
        return router.createUrlTree(['/gate-selection'], {
          queryParams: { returnUrl: state.url },
        });
      }
    }
  }
  if (route.data?.['mode'] === 'entry') {
    if (auth.hasGateScope() && auth.getGateData()?.gateType !== 1) {
      return router.createUrlTree(['/gate-selection']);
    }
    if (userRole === 'Supervisor' && !auth.hasPermission('GetTickets')) {
      toast.error(
        lang.isRTL()
          ? 'ليس لديك صلاحية GetTickets لمتابعة بوابة الدخول.'
          : 'You do not have the GetTickets permission to monitor entrance gates.',
      );
      if (auth.canAccessUnifiedGateSettlement) {
        return router.createUrlTree(['/finance/settlement']);
      }
      return router.createUrlTree(['/supervisor/workspace-selection']);
    }
  }
  return true;
};

function redirectSafely(
  router: Router,
  auth: AuthService,
  role: string | null,
  currentUrl: string,
): false {
  const defaultRoute = getRoleDefaultRoute(auth, role);
  const normalizedCurrent = currentUrl.split('?')[0];
  if (normalizedCurrent === defaultRoute) {
    router.navigate(['/login']);
  } else {
    router.navigate([defaultRoute]);
  }
  return false;
}

/**
 * Returns the default home route for a given user role.
 */
export function getRoleDefaultRoute(auth: AuthService, role: string | null): string {
  switch (role) {
    case 'Admin':
      return auth.adminHome;
    case 'Supervisor': {
      if (auth.hasGateScope()) {
        if (auth.hasPermission('GetTickets')) {
          const gateType = Number(auth.getGateData()?.gateType ?? 0);
          if (gateType === 1) return '/tickets/entry';
          if (gateType === 2) return '/tickets/exit';
        }
        if (auth.canAccessUnifiedGateSettlement) return '/finance/settlement';
      }
      return '/supervisor/workspace-selection';
    }
    case 'EntranceCashier':
      return '/tickets/entry';
    case 'ExitCashier':
      return '/tickets/exit';
    default:
      return '/login';
  }
}
