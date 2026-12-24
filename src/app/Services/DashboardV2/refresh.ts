import { inject, Injectable } from '@angular/core';
import {
  EMPTY,
  auditTime,
  distinctUntilChanged,
  filter,
  fromEvent,
  interval,
  map,
  merge,
  share,
  startWith,
  Subject,
} from 'rxjs';
import { Section } from '../../Domain/DashboardV2/contracts';
import { DashboardHubService } from '../OverView/dashboard-hub.service';
import { CAIRO_TIMEZONE } from '../Membership/membership-date.util';

const businessDay = new Intl.DateTimeFormat('sv-SE', { timeZone: CAIRO_TIMEZONE });
export function cairoDay(now = new Date()) {
  return businessDay.format(now);
}
export function period(name: string, to = cairoDay()) {
  const shift = (n: number) => new Date(Date.parse(to) - 86400000 * n).toISOString().slice(0, 10);
  if (name === 'yesterday') return { from: shift(1), to: shift(1) };
  return {
    from:
      name === 'month'
        ? to.slice(0, 8) + '01'
        : shift(name === 'week' ? 6 : name === 'last30' ? 29 : 0),
    to,
  };
}
export function affected(s: Section, sections: string[]) {
  const groups: Partial<Record<Section, string>> = {
    Ticket: 'Traffic Finance Gates Overview',
    Timeline: 'Activity',
    Tickets: 'Traffic Overview Finance',
    EntryRequest: 'Overview Gates Finance',
    EntryRequests: 'Overview Gates',
    GateOperation: 'Gates',
    GateOperations: 'Gates',
    Gate: 'Gates Finance Traffic',
    TrafficTrends: 'Traffic',
    Heatmap: 'Traffic',
    Occupancy: 'Traffic Overview',
    MemberSummary: 'Memberships',
    MemberTrends: 'Memberships',
    Membership: 'Memberships Finance',
    FinanceTrends: 'Finance',
    Payments: 'Finance',
    Settlements: 'Finance',
    EmployeeBalances: 'CashierBalances Finance',
    Employee: 'Finance',
  };
  return (groups[s] ?? s).split(' ').some((key) => sections.includes(key));
}

@Injectable()
export class Refresh {
  readonly hub = inject(DashboardHubService);
  readonly manual = new Subject<void>();
  private readonly minute = interval(60000).pipe(share());
  readonly day = this.minute.pipe(
    filter(() => !document.hidden),
    startWith(0),
    map(() => cairoDay()),
    distinctUntilChanged(),
  );
  readonly resumed = fromEvent(document, 'visibilitychange').pipe(filter(() => !document.hidden));
  updates(section: Section) {
    const hints = this.hub.invalidated$.pipe(
      filter((e) => affected(section, e.affectedSections)),
      auditTime(350),
    );
    const gateBalanceHints = (this.hub.gateBalanceChanged$ ?? EMPTY).pipe(
      filter(() =>
        [
          'Overview',
          'Finance',
          'FinanceTrends',
          'Payments',
          'Settlements',
          'EmployeeBalances',
          'Gates',
          'Gate',
          'MemberSummary',
          'Memberships',
          'Membership',
        ].includes(section),
      ),
      auditTime(350),
    );
    const threshold = this.minute.pipe(
      filter(() =>
        [
          'Overview',
          'Alerts',
          'MemberSummary',
          'Gates',
          'Gate',
          'Tickets',
          'GateOperations',
          'EntryRequests',
          'Memberships',
        ].includes(section),
      ),
    );
    return merge(
      this.manual,
      this.hub.reconnected$,
      this.resumed,
      hints,
      gateBalanceHints,
      threshold,
    ).pipe(filter(() => !document.hidden));
  }
}
