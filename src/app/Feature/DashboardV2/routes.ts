import { Routes } from '@angular/router';
import { DASHBOARD_PERMISSIONS } from '../../Services/Auth/auth-service';
import { authGuard } from '../../interceptors/Guard/auth.guard';
import { Section } from '../../Domain/DashboardV2/contracts';
import { paths, financeOnly } from '../../Services/DashboardV2/dashboard.service';

export const dashboardRoutes: Routes = (Object.keys(paths) as Section[]).map((section) => {
  const base = financeOnly(section) ? 'finance/reconciliation' : 'overview';
  const path =
    base +
    (section === 'Overview' ? '' : '/' + section) +
    (paths[section].includes(':id') ? '/:id' : '');
  const permissions = financeOnly(section)
    ? ['ViewMembershipFinance']
    : section === 'Employee'
      ? [...DASHBOARD_PERMISSIONS, 'Read']
      : DASHBOARD_PERMISSIONS;
  return {
    path,
    canActivate: [authGuard],
    data: { roles: ['Admin'], permissions, section },
    loadComponent: () => import('./dashboard').then((m) => m.Dashboard),
  };
});
dashboardRoutes.push({
  path: 'finance/reconciliation',
  pathMatch: 'full',
  redirectTo: 'finance/reconciliation/Payments',
});
