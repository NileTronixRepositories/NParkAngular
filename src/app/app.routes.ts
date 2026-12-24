import { dashboardRoutes } from './Feature/DashboardV2/routes';
import { Routes } from '@angular/router';
import { authGuard } from './interceptors/Guard/auth.guard';

export const routes: Routes = [
  { path: '', redirectTo: 'login', pathMatch: 'full' },

  {
    path: 'login',
    loadComponent: () =>
      import('./Feature/login-component/login-component').then((m) => m.LoginComponent),
  },

  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./Feature/shell-component/shell-component').then((m) => m.ShellComponent),
    children: [
      ...dashboardRoutes,

      // Users
      {
        path: 'users/by-role',
        canActivate: [authGuard],
        data: { roles: ['Admin'] },
        loadComponent: () =>
          import('./Feature/users-by-role-report/users-by-role-report').then(
            (m) => m.UsersByRoleReport,
          ),
      },
      {
        path: 'users/by-role/:roleId',
        canActivate: [authGuard],
        data: { roles: ['Admin'] },
        loadComponent: () =>
          import('./Feature/users-by-role-report/users-by-role-report').then(
            (m) => m.UsersByRoleReport,
          ),
      },
      {
        path: 'users',
        canActivate: [authGuard],
        data: { roles: ['Admin'] },
        loadComponent: () => import('./Feature/users/users').then((m) => m.Users),
      },

      // Tickets (Entry / Exit)
      {
        path: 'tickets',
        canActivate: [authGuard],
        children: [
          {
            path: '',
            pathMatch: 'full',
            redirectTo: 'entry',
          },
          {
            path: 'entry',
            data: {
              mode: 'entry',
              roles: ['Admin', 'EntranceCashier', 'Supervisor'],
              sessionScope: 'gate-for-non-admin',
            },
            canActivate: [authGuard],
            loadComponent: () =>
              import('./Feature/Entry-Component/ticket-component').then((m) => m.TicketComponent),
          },
          {
            path: 'exit',
            data: {
              mode: 'exit',
              roles: ['ExitCashier', 'Supervisor'],
              sessionScope: 'gate',
            },
            canActivate: [authGuard],
            loadComponent: () =>
              import('./Feature/exitgate-component/exitgate-component').then(
                (m) => m.ExitgateComponent,
              ),
          },
        ],
      },

      // Altaeriffa
      {
        path: 'Altaeriffa',
        canActivate: [authGuard],
        data: { roles: ['Admin'], permissions:['Read'] },
        loadComponent: () =>
          import('./Feature/Altaeriffa-component/Altaeriffa-component').then(
            (m) => m.AltaeriffaComponent,
          ),
      },

      // Parking Guidance Diagram
      // {
      //   path: 'parking-guidance-diagram',
      //   canActivate: [authGuard],
      //   data: { roles: ['Admin'] },
      //   loadComponent: () =>
      //     import(
      //       './Feature/parking-guidance-diagram-component/parking-guidance-diagram-component'
      //     ).then((m) => m.ParkingGuidanceDiagramComponent),
      // },

      // Configuration
      {
        path: 'configuration',
        canActivate: [authGuard],
        data: { roles: ['Admin'], permissions:['Read'] },
        loadComponent: () =>
          import('./Feature/configuration-component/configuration-component').then(
            (m) => m.ConfigurationComponent,
          ),
      },

      // Registration (Membership Management — Admin & EntranceCashier)
      {
        path: 'registration',
        canActivate: [authGuard],
        data: {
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
        },
        loadComponent: () =>
          import('./Feature/Registration-component/registration-component').then(
            (m) => m.RegistrationComponent,
          ),
      },

      // Visitor
      {
        path: 'visitor',
        canActivate: [authGuard],
        data: { roles: ['Admin'] },
        loadComponent: () =>
          import('./Feature/visitor-component/visitor-component').then((m) => m.VisitorComponent),
      },

      // Sanction
      {
        path: 'sanction',
        canActivate: [authGuard],
        data: { roles: ['Admin'] },
        loadComponent: () =>
          import('./Feature/sanction-component/sanction-component').then(
            (m) => m.SanctionComponent,
          ),
      },

      // Supervisor Workspaces
      {
        path: 'supervisor/workspace-selection',
        canActivate: [authGuard],
        data: { roles: ['Supervisor'] },
        loadComponent: () =>
          import('./Feature/supervisor-workspace-selection/supervisor-workspace-selection').then(
            (m) => m.SupervisorWorkspaceSelectionComponent,
          ),
      },
      {
        path: 'supervisor/membership-collection',
        canActivate: [authGuard],
        data: {
          roles: ['Supervisor'],
          permissions: ['SettleMemberships'],
          sessionScope: 'gateless',
        },
        loadComponent: () =>
          import(
            './Feature/supervisor-membership-collection/supervisor-membership-collection'
          ).then((m) => m.SupervisorMembershipCollectionComponent),
      },
      {
        path: 'supervisor/gate-membership-collection',
        pathMatch: 'full',
        redirectTo: '/finance/settlement',
      },
      {
        path: 'supervisor/reports',
        canActivate: [authGuard],
        data: {
          roles: ['Supervisor'],
          permissions: ['CollectTickets'],
          sessionScope: 'gate',
        },
        loadComponent: () =>
          import('./Feature/supervisor-reports/supervisor-reports').then(
            (m) => m.SupervisorReportsPageComponent,
          ),
      },

      // Finance V2: Unified Gate-scoped Supervisor Whole-Drawer Settlement
      {
        path: 'finance/settlement',
        canActivate: [authGuard],
        data: {
          roles: ['Supervisor'],
          permissions: ['CollectTickets', 'SettleMemberships'],
          sessionScope: 'gate',
        },
        loadComponent: () =>
          import('./Feature/Finance/financial-collection-center/financial-collection-center').then(
            (m) => m.FinancialCollectionCenterComponent,
          ),
      },

      // Add the Gate Component route here
      {
        path: 'gate-selection',
        canActivate: [authGuard],
        data: { roles: ['EntranceCashier', 'ExitCashier', 'Supervisor'] },
        loadComponent: () =>
          import('./Feature/gate-component/gate-component').then((m) => m.GateComponent),
      },
      // Reports
      {
        path: 'reports',
        canActivate: [authGuard],
        data: { roles: ['Admin'] },
        loadComponent: () =>
          import('./Feature/reports-component/reports-component').then((m) => m.ReportsComponent),
      },
    ],
  },

  { path: '**', redirectTo: 'login' },
];
