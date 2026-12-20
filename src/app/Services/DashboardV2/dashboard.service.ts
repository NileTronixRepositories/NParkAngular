import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { map, throwError } from 'rxjs';
import {
  DashboardResponse,
  DrillDown,
  Filters,
  Section,
  SectionData,
} from '../../Domain/DashboardV2/contracts';
import { environment } from '../../Shared/environment/environment';
import { SKIP_ERROR_TOAST } from '../../interceptors/Auth/error.interceptor';
import { AuthService } from '../Auth/auth-service';

const api = 'Dashboard/v2/';
export const paths: Record<Section, string> = {
  Overview: api + 'overview',
  Traffic: api + 'traffic/summary',
  Finance: api + 'finance/summary',
  MemberSummary: api + 'memberships/summary',
  Gates: api + 'gates/summary',
  TrafficTrends: api + 'traffic/trends',
  Heatmap: api + 'traffic/heatmap',
  Occupancy: api + 'occupancy/history',
  FinanceTrends: api + 'finance/trends',
  MemberTrends: api + 'memberships/analytics',
  Tickets: api + 'tickets',
  EntryRequests: api + 'entry-requests',
  GateOperations: api + 'gate-operations',
  Memberships: api + 'memberships',
  Alerts: api + 'alerts',
  Activity: api + 'activity',
  Ticket: api + 'tickets/:id',
  Timeline: api + 'tickets/:id/timeline',
  EntryRequest: api + 'entry-requests/:id',
  GateOperation: api + 'gate-operations/:id',
  Gate: api + 'gates/:id',
  Membership: api + 'memberships/:id',
  Payments: 'Finance/payments/explorer',
  Settlements: 'Finance/settlements/explorer',
  EmployeeBalances: 'Finance/balances',
  Employee: 'User/:id/financial-profile',
};
export const financeOnly = (s: Section) => s === 'Payments' || s === 'EmployeeBalances';
export const guid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const date = 'from to fromUtc toUtc';
const money =
  date +
  ' paymentGateId cashierId supervisorId paymentCategory customerType missingCashier missingPaymentGate missingSupervisor';
const cohort =
  money + ' view settlementStatus office parkingOnly action pricingSchemeId unattributed';
const lines = cohort + ' ticketId membershipId settlementId sourceRecordId';
const traffic = date + ' gateId customerType';
const fields: Partial<Record<Section, string>> = {
  Traffic: traffic,
  TrafficTrends: traffic + ' granularity',
  Heatmap: traffic + ' movementType',
  Finance: money,
  FinanceTrends: money + ' granularity',
  MemberSummary: date,
  Gates: date,
  Gate: date,
  MemberTrends: date + ' granularity',
  Occupancy: date + ' granularity',
  Alerts: date,
  Activity: date,
  Tickets:
    traffic +
    ' view asOfUtc enteredBeforeUtc gateRole cashierId basePaymentStatus settlementStatus weekday hourOfDay minimumDurationMinutes maximumDurationMinutes search membershipId ticketId missingIssuance invalidDuration legacyDuration',
  EntryRequests:
    traffic +
    ' view status cashierId ticketId membershipId paymentConfirmed resourcesReserved search',
  GateOperations:
    date +
    ' view status operationType completionMode gateId controllerId ticketId entryRequestId userId errorCode dateBasis resourcesReserved',
  Memberships: date + ' view pricingSchemeId search membershipId',
  Payments: lines + ' ambiguous undated',
  Settlements: lines,
  EmployeeBalances: cohort + ' ambiguous',
};
export function sortFields(s: Section, view?: string) {
  switch (s) {
    case 'Tickets':
      return ['eventTime', 'durationMinutes', 'ticketId'];
    case 'EntryRequests':
      return ['createdAtUtc', 'completedAtUtc', 'baseAmount'];
    case 'GateOperations':
      return ['createdAtUtc', 'commandId'];
    case 'Memberships':
      return ['History', 'Creation', 'Renewal'].includes(view ?? '')
        ? ['date']
        : ['endDate', 'name', 'createdAt'];
    case 'Timeline':
    case 'Activity':
    case 'Alerts':
      return ['occurredAtUtc'];
    case 'Payments':
    case 'Settlements':
      return ['date', 'amount'];
    case 'EmployeeBalances':
      return ['amount', 'cashierId'];
    default:
      return [];
  }
}
export function filterKeys(s: Section) {
  return (fields[s] ?? '').split(' ').filter(Boolean);
}
export type Query = Record<string, string>;
export function queryFor(s: Section, input: Filters | Query, reset = false): Query {
  const keys = filterKeys(s);
  if (!reset && sortFields(s).length)
    keys.push('pageNumber', 'pageSize', 'sortBy', 'sortDirection');
  const q: Query = {};
  for (const [key, val] of Object.entries(input)) {
    if (
      keys.includes(key) &&
      val != null &&
      val !== '' &&
      ['string', 'number', 'boolean'].includes(typeof val)
    )
      q[key] = String(val);
  }
  if (s === 'EmployeeBalances' && q['view'] !== 'Period') {
    q['view'] = 'Current';
    for (const key of date.split(' ')) delete q[key];
  }
  return q;
}
// A comparison must describe the entire filtered population, independent of page and sort.
export function reconciliationQuery(section: Section, params: Query) {
  if (!financeOnly(section)) return null;
  const filters = queryFor(section, params, true);
  if (section === 'EmployeeBalances') delete filters['view'];
  const summary = queryFor('Finance', filters);
  if (Object.keys(filters).some((key) => !(key in summary))) return null;
  if (section === 'Payments' && !summary['from'] && !summary['to'] && !summary['fromUtc'])
    return null;
  return summary;
}
export function validRange(q: Query) {
  const { fromUtc, toUtc, from: start, to: end } = q;
  if (fromUtc || toUtc) {
    if (!fromUtc || !toUtc || start || end) return false;
    const elapsed = Date.parse(toUtc) - Date.parse(fromUtc);
    // The backend compares seven fractional digits. Keep sub-millisecond buckets intact.
    const fraction = (time: string) => (time.match(/\.(\d+)/)?.[1] ?? '').padEnd(7, '0');
    return elapsed > 0 || (elapsed === 0 && fraction(fromUtc) < fraction(toUtc));
  }
  const from = q['from'] || q['to'],
    to = q['to'] || from;
  if (!from) return true;
  const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  return (
    from >= '1901-01-01' &&
    to <= '9998-12-31' &&
    days >= 1 &&
    days <= (q['granularity'] === 'Hourly' ? 31 : 366)
  );
}

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private http = inject(HttpClient);
  private router = inject(Router);
  private auth = inject(AuthService);
  allowed(s: Section) {
    return (
      Object.hasOwn(paths, s) &&
      (financeOnly(s)
        ? this.auth.canAccessFinanceReconciliation
        : this.auth.canViewDashboard && (s !== 'Employee' || this.auth.hasPermission('Read')))
    );
  }
  destination(link: DrillDown | undefined, expected?: number, expectedAmount?: number) {
    if (!link) return null;
    const { resource: s, id, filters } = link;
    if (s === 'ParkingConfiguration')
      return this.auth.canViewDashboard && this.auth.hasPermission('Read')
        ? this.router.createUrlTree(['/configuration'])
        : null;
    if (!this.allowed(s) || !filters || paths[s].includes(':id') !== !!id || (id && !guid.test(id)))
      return null;
    const path = financeOnly(s) ? '/finance/reconciliation' : '/overview';
    const commands = s === 'Overview' ? [path] : [path, s, ...(id ? [id] : [])];
    return this.router.createUrlTree(commands, {
      queryParams: { ...queryFor(s, filters, true), expected, expectedAmount },
    });
  }
  read<S extends Section>(section: S, query: Query, id?: string) {
    if (!this.allowed(section)) return throwError(() => ({ status: 403 }));
    if (paths[section].includes(':id') && !guid.test(id ?? ''))
      return throwError(() => ({ status: 404 }));
    const params = queryFor(section, query);
    if (
      (params['pageNumber'] &&
        (!/^\d+$/.test(params['pageNumber']) || +params['pageNumber'] < 1)) ||
      (params['pageSize'] &&
        (!/^\d+$/.test(params['pageSize']) ||
          +params['pageSize'] < 1 ||
          +params['pageSize'] > 100)) ||
      !validRange(params)
    )
      return throwError(() => ({ status: 400 }));
    return this.http
      .get<DashboardResponse<SectionData[S]>>(
        environment.baseUrl + '/' + paths[section].replace(':id', id ?? ''),
        {
          params,
          context: new HttpContext().set(SKIP_ERROR_TOAST, true),
        },
      )
      .pipe(
        map((r) => {
          if (
            !r?.metadata ||
            !r.navigation ||
            (r.metadata.dataStatus !== 'Unavailable' &&
              (r.data == null ||
                (sortFields(section).length && (!r.pagination || !Array.isArray(r.data)))))
          )
            throw new Error('Invalid dashboard response');
          return r;
        }),
      );
  }
}
