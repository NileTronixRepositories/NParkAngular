import { sumMoneyAmounts } from '../../Domain/finance/finance.models';
import {
  DashboardResponse,
  DrillDown,
  Section,
  SectionData,
  FinancialPage,
  Money,
  SanctionTicketRow,
  ReceiptRow,
  BalanceRow,
} from '../../Domain/DashboardV2/contracts';

export type Snapshot = DashboardResponse<SectionData[Section]>;
export type Value = string | number | boolean | null;
export interface Metric {
  key: string;
  value: Value;
  links: Action[];
}
export interface Action {
  key: string;
  target: DrillDown;
  expected?: number;
  expectedAmount?: number;
}
export interface Group {
  title: string;
  context: string;
  metrics: Metric[];
  actions: Action[];
}
export function entity(resource: DrillDown['resource'], id: string): DrillDown {
  return { resource, id, scope: 'Live', dateBasis: 'State', filters: {} };
}
export function link(value: unknown): value is DrillDown {
  return !!value && typeof value === 'object' && 'resource' in value && 'filters' in value;
}
export function financialPage(section: Section, response: Snapshot): FinancialPage | null {
  switch (section) {
    case 'Payments':
      return response.appliedFilters.view === 'SanctionTickets'
        ? { kind: 'sanctionTickets', response: response as DashboardResponse<SanctionTicketRow[]> }
        : { kind: 'transactions', response: response as DashboardResponse<Money[]> };
    case 'Settlements':
      return response.appliedFilters.view === 'Receipts'
        ? { kind: 'receipts', response: response as DashboardResponse<ReceiptRow[]> }
        : { kind: 'transactions', response: response as DashboardResponse<Money[]> };
    case 'EmployeeBalances':
      return { kind: 'balances', response: response as DashboardResponse<BalanceRow[]> };
    default:
      return null;
  }
}
export const isMoney = (key: string) =>
  /amount|revenue|payments$|basePrice|supervisorReceipts|settlements$/i.test(key);
const rows: Partial<Record<Section, string>> = {
  Tickets:
    'vehicleNumber ticketCode lifecycleStatus customerType entryConfirmedAtUtc exitConfirmedAtUtc durationMinutes totalCustomerPayments',
  EntryRequests:
    'vehicleNumber status paymentConfirmedAtUtc baseAmount resourcesReserved createdAtUtc',
  GateOperations:
    'commandId operationType status completionMode controllerId createdAtUtc ackLatencyMs durationSeconds',
  Memberships: 'name vehicleNumber plan status endDate',
  Alerts: 'severity reasonCode classification detectedAtUtc relatedEntityType relatedEntityId',
  Activity: 'occurredAtUtc eventType entityType status evidence amount',
  Timeline: 'occurredAtUtc eventType entityType status evidence amount',
};
const financialColumns = {
  transactions:
    'category amount confirmedAtUtc settledAtUtc settlementStatus businessDate dateQuality ambiguous unattributed office cashierId paymentGateId supervisorId settlementId gateSettlementId componentSettlementId sourceRecordId source referenceId',
  sanctionTickets: 'ticketId transactionCount amount lastConfirmedAtUtc',
  receipts:
    'settlementId gateSettlementId componentSettlementId supervisorId settledAtUtc lineCount amount includedPaymentCount includedPaymentAmount',
  balances:
    'cashierName cashierId gateNumber paymentGateId transactionCount totalAmount baseAmount sanctionAmount membershipAmount unsettledAmount settledAmount unresolvedAmount',
};
const columnLinks: Record<string, string[]> = {
  cashierName: ['Employee'],
  cashierId: ['cashier', 'Employee'],
  supervisorId: ['supervisor'],
  paymentGateId: ['gate'],
  settlementId: ['settlement', 'fullReceipt'],
  gateSettlementId: ['settlement', 'fullReceipt'],
  componentSettlementId: ['settlement', 'fullReceipt'],
  includedPaymentAmount: ['includedPayments'],
  includedPaymentCount: ['includedPayments'],
  referenceId: ['related'],
  sourceRecordId: ['payment'],
  ticketId: ['ticket'],
  transactionCount: ['payments', 'drillDown'],
  lineCount: ['drillDown'],
  vehicleNumber: ['drillDown', 'EntryRequest', 'Membership'],
  ticketCode: ['drillDown'],
  commandId: ['GateOperation'],
  reasonCode: ['drillDown'],
  eventType: ['drillDown'],
};
/**
 * Groups modern unified gate settlement receipt rows by logical parent `gateSettlementId`
 * while preserving component references for audit, preserving legacy receipts without a parent,
 * and never grouping office settlements with gate settlements.
 */
export function groupReceiptsByLogicalSettlement(rows: readonly ReceiptRow[]): ReceiptRow[] {
  const result: ReceiptRow[] = [];
  const groupedIndex = new Map<string, number>();

  for (const row of rows) {
    const parentId = row.gateSettlementId?.trim() || null;
    // Never group office settlements with gate settlements; keep legacy rows standalone
    if (!parentId || row.office) {
      result.push(row);
      continue;
    }

    const key = parentId.toLowerCase();
    const existingIdx = groupedIndex.get(key);
    const compId = row.componentSettlementId?.trim() || row.settlementId?.trim() || null;

    if (existingIdx === undefined) {
      groupedIndex.set(key, result.length);
      result.push({
        ...row,
        settlementId: row.settlementId ?? parentId,
        gateSettlementId: parentId,
        componentSettlementId: compId,
        componentSettlementIds: compId ? [compId] : [],
      });
      continue;
    }

    const acc = result[existingIdx];
    const nextComponents = [...(acc.componentSettlementIds ?? [])];
    if (compId && !nextComponents.includes(compId)) {
      nextComponents.push(compId);
    }
    result[existingIdx] = {
      ...acc,
      lineCount: acc.lineCount + (row.lineCount ?? 0),
      amount: sumMoneyAmounts([acc.amount, row.amount]),
      includedPaymentCount: acc.includedPaymentCount + (row.includedPaymentCount ?? 0),
      includedPaymentAmount: sumMoneyAmounts([
        acc.includedPaymentAmount,
        row.includedPaymentAmount,
      ]),
      componentSettlementId: nextComponents.join(', ') || acc.componentSettlementId || null,
      componentSettlementIds: nextComponents,
    };
  }

  return result;
}

export function explorer(section: Section, response: Snapshot) {
  const page = financialPage(section, response);
  const fields = page
    ? financialColumns[page.kind]
    : section === 'Memberships' &&
        ['Creation', 'Renewal', 'History'].includes(response.appliedFilters.view ?? '')
      ? 'performedAtUtc action pricingSchemeName periodStart endDate paymentId amount'
      : section === 'Tickets' && response.appliedFilters.asOfUtc
        ? 'vehicleNumber recordType customerType entryConfirmedAtUtc durationMinutes inside'
        : (rows[section] ?? '');
  const columns = fields.split(' ');
  const data: object[] = page
    ? page.kind === 'receipts'
      ? groupReceiptsByLogicalSettlement(page.response.data)
      : page.response.data
    : Array.isArray(response.data)
      ? response.data
      : [];
  return {
    columns,
    records: data.map((item) => {
      const row = item as Record<string, unknown>;
      const actions: Action[] = [];
      for (const [key, target] of Object.entries(row))
        if (link(target)) actions.push({ key, target });
      const id = String(row['id'] ?? '');
      if (section === 'EntryRequests')
        actions.push({ key: 'EntryRequest', target: entity('EntryRequest', id) });
      if (section === 'GateOperations')
        actions.push({ key: 'GateOperation', target: entity('GateOperation', id) });
      if (section === 'Memberships') {
        actions.push({
          key: 'Membership',
          target: entity('Membership', String(row['membershipId'] ?? id)),
        });
        if (typeof row['paymentId'] === 'string')
          actions.push({
            key: 'payment',
            target: {
              resource: 'Payments',
              scope: 'AllDates',
              dateBasis: 'ConfirmedAtUtc',
              filters: { paymentCategory: 'Membership', sourceRecordId: row['paymentId'] },
            },
          });
      }
      if (section === 'EmployeeBalances' && row['cashierId'])
        actions.push({ key: 'Employee', target: entity('Employee', String(row['cashierId'])) });
      const cells = columns.map((key) => {
        const value = row[key] as Value;
        const match =
          columnLinks[key] ?? (isMoney(key) ? ['payment', 'payments', 'drillDown'] : []);
        return {
          key,
          value,
          action: value == null ? undefined : actions.find((a) => match.includes(a.key)),
        };
      });
      return {
        actions,
        cells,
        critical:
          row['severity'] === 'Critical' ||
          !!row['ambiguous'] ||
          row['settlementStatus'] === 'Unresolved' ||
          ['Failed', 'TimedOut', 'Unknown'].includes(String(row['status'])),
      };
    }),
  };
}

const inline: Record<string, string> = {
  entries: 'entryDrillDown',
  confirmedEntries: 'entryDrillDown',
  exits: 'exitDrillDown',
  completedExits: 'exitDrillDown',
  revenue: 'payments',
  paymentCount: 'payments',
  confirmedRevenue: 'payments',
  active: 'activeDrillDown',
  reservations: 'reservedOperations',
  controllerReserved: 'reservedOperations',
  lastAckUtc: 'ackEvidence',
  lastSuccessfulAckUtc: 'ackEvidence',
  lastEvidenceUtc: 'ackEvidence',
};
const counts = new Set(
  'vehiclesInside reservedEntrySlots activeTickets overnightVehicles expiredExitValidity unconfirmedTickets longStayVehicles visitors subscribers unknown pendingEntries entriesAwaitingHardware entriesAwaitingCompletion paidUnissuedEntries failedEntries pendingExits exitsAwaitingArchive awaitingPersistence issuedTickets missingIssuanceTimes confirmedEntries completedExits insideBeforePeriod transactionCount settlementCount lineCount outstandingCount ticketsWithConfirmedSanctionsCount confirmedSanctionTransactionsCount subscriberVehiclesInside All Active Expired Upcoming ExpiringToday ExpiringTomorrow ExpiringWithin7Days ExpiringWithin30Days subscriberEntries subscriberExits subscribersInside'.split(
    ' ',
  ),
);
const omitted = new Set(['points', 'hourly', 'weekdays', 'cells', 'categories']);
const detailFields: Partial<Record<Section, string>> = {
  EntryRequest:
    'id ticketId vehicleNumber membershipId gateId userId controllerId status pricingMode pricingSchemeId baseAmount paymentConfirmedAtUtc settledBy settlementId resourcesReserved currentOperationId createdAtUtc completedAtUtc lprCaptureId',
  GateOperation:
    'id commandId operationType completionMode status gateId controllerId ticketId entryRequestId userId errorCode ackStatusCode createdAtUtc dispatchStartedAtUtc publishedAtUtc acknowledgedAtUtc completedAtUtc reservedControllerId reservedTicketId reconciledAtUtc reconciledBy retryCount source ackLatencyMs durationSeconds',
};

export function groups(section: Section, response: Snapshot) {
  const result: Group[] = [];
  const nav = response.navigation;
  const used = new Set<string>();
  const action = (key: string, target: unknown, expected?: number): Action[] =>
    link(target) ? [{ key, target, expected }] : [];
  function walk(title: string, raw: object, path = '', parent?: DrillDown) {
    const obj = raw as Record<string, unknown>;
    const context = path.startsWith('settlementActivity.')
      ? 'settlementActivity'
      : path.startsWith('sanctions.')
        ? 'sanctions'
        : path.startsWith('membershipPayments.')
          ? 'membershipPayments'
          : path.startsWith('comparison.')
            ? 'comparison'
            : '';
    const group: Group = { title, context, metrics: [], actions: [] };
    const direct = obj['drillDown'];
    const primary = link(direct) && direct.resource !== section ? direct : parent;
    const children: { key: string; data: object }[] = [];
    const prefix = path ? path + '.' : '';
    const local = new Set<string>();
    for (const [key, value] of Object.entries(obj)) {
      if (
        omitted.has(key) ||
        /password|camera|url|payload|credential|secret|token|cardNumber|controlIp/i.test(key)
      )
        continue;
      if (!path && detailFields[section] && !detailFields[section]?.split(' ').includes(key))
        continue;
      if (link(value)) continue;
      if (value !== null && typeof value === 'object') {
        children.push({ key, data: value });
        continue;
      }
      if (
        value === null &&
        [
          'drillDown',
          'payments',
          'settlements',
          'ackEvidence',
          'entryDrillDown',
          'exitDrillDown',
          'supervisor',
          'cashier',
          'related',
          'gate',
          'payment',
          'settlement',
          'entryRequest',
        ].includes(key)
      )
        continue;
      if (
        (key === 'vehiclesInside' && title === 'occupancy') ||
        key === 'capacityStatus' ||
        key === 'occupancyPercentage'
      )
        continue;
      const related = key.endsWith('Id') ? key.slice(0, -2) : '';
      const name = [prefix + key, title + '.' + key, key, related].find((k) =>
        Object.hasOwn(nav, k),
      );
      const localName = inline[key];
      let target = localName ? obj[localName] : null;
      if (link(target)) local.add(localName);
      else if (name && !primary && !path.startsWith('comparison.')) {
        target = nav[name];
        if (!related && value != null) used.add(name);
      } else if (
        title === 'ticket' &&
        ['totalCustomerPayments', 'confirmedBaseAmount', 'basePrice'].includes(key)
      )
        target = nav['payments'];
      else if (title === 'ticket' && key === 'confirmedSanctionAmount') target = nav['sanctions'];
      else if (title === 'ticket' && key === 'baseSettlementId') target = nav['settlements'];
      else if (title === 'busiestGate' && key === 'gateNumber')
        target = entity('Gate', String(obj['gateId']));
      else if (title === 'duration') target = nav['duration'];
      else if (title === 'currentOperation' || (title === 'operations' && section === 'Ticket'))
        target = entity('GateOperation', String(obj['id']));
      else if (title === 'payments' && section === 'Ticket') target = obj['payment'];
      else if (title === 'byCashier' && key === 'key' && value)
        target = entity('Employee', String(value));
      else if (title === 'bySupervisor' && key === 'key' && value)
        target = entity('Employee', String(value));
      else if (title === 'byPaymentGate' && key === 'key' && value)
        target = entity('Gate', String(value));
      else if (key === 'name' && obj['employeeId'])
        target = entity('Employee', String(obj['employeeId']));
      else if (
        !['longStayMinutes', 'controllerStatus', 'isAssigned', 'hasScanner', 'isOccupied'].includes(
          key,
        )
      )
        target = primary;
      const expected =
        ((counts.has(key) && name) || (key === 'count' && primary)) &&
        typeof value === 'number' &&
        link(target) &&
        [
          'Tickets',
          'GateOperations',
          'EntryRequests',
          'Memberships',
          'Payments',
          'Settlements',
        ].includes(target.resource)
          ? value
          : undefined;
      let links = value == null ? [] : action(key, target, expected);
      if (
        !['confirmedBaseAmount', 'basePrice'].includes(key) &&
        typeof value === 'number' &&
        isMoney(key) &&
        !key.startsWith('average') &&
        link(target) &&
        ['Payments', 'Settlements'].includes(target.resource) &&
        links[0]
      )
        links[0].expectedAmount = value;
      if (title.startsWith('peak') && key === 'total' && title !== 'peakTrafficDay')
        links = [
          ...action('entries', obj['entryDrillDown']),
          ...action('exits', obj['exitDrillDown']),
        ];
      if (key === 'movementCount' || (title === 'peakTrafficDay' && key === 'total'))
        links = [...action('entries', obj['entries']), ...action('exits', obj['exits'])];
      if (title === 'duration' && nav['duration']) used.add('duration');
      if (key === 'totalMovements' || key === 'occupiedAndReservedSlots') {
        links = ['entries', 'exits', 'inside', 'reserved'].flatMap((part) => {
          const full = key + '.' + part;
          used.add(full);
          return action(part, nav[full]);
        });
      }
      if (path.startsWith('comparison.')) {
        const category = title.replace('Revenue', '');
        const base =
          title === 'totalConfirmedRevenue'
            ? 'Payments'
            : title === 'settlements'
              ? 'Settlements'
              : null;
        const which =
          key === 'current'
            ? ['current']
            : key === 'previous'
              ? ['previous']
              : ['current', 'previous'];
        links = which.flatMap((part) => {
          const k =
            section === 'Traffic'
              ? part === 'current'
                ? title
                : 'previous.' + title
              : base
                ? part === 'current'
                  ? base.toLowerCase()
                  : 'previous' + base
                : part + '.' + category[0].toUpperCase() + category.slice(1);
          if (title === 'totalMovements')
            return ['confirmedEntries', 'completedExits'].flatMap((m) =>
              action(part + '.' + m, nav[(part === 'previous' ? 'previous.' : '') + m]),
            );
          return action(part, nav[k]);
        });
      }
      group.metrics.push({ key, value: value as Value, links });
    }
    for (const [key, val] of Object.entries(obj)) {
      if (link(val) && !local.has(key) && key !== 'drillDown' && key !== 'activeDrillDown')
        group.actions.push({ key, target: val });
    }
    if (group.metrics.length || group.actions.length) result.push(group);
    for (const { key, data } of children) {
      const next = prefix + key;
      if (Array.isArray(data)) {
        const itemTitle = key === 'gates' ? 'Gate' : key;
        for (const row of data) if (row && typeof row === 'object') walk(itemTitle, row, next);
      } else walk(key, data, next, primary);
    }
  }
  if (section === 'Ticket') {
    const { ticket, hasCard, payments, operations, attachmentIds, captureIds } =
      response.data as SectionData['Ticket'];
    walk('ticket', { ...ticket, hasCard, payments, operations }, 'ticket');
    for (const [title, ids] of Object.entries({ attachmentIds, captureIds })) {
      if (ids?.length)
        result.push({
          title,
          context: '',
          actions: [],
          metrics: ids.map((value, i) => ({ key: String(i + 1), value, links: [] })),
        });
    }
  } else if (!Array.isArray(response.data)) walk(section, response.data);
  if (response.totals) walk('totals', response.totals, 'totals');
  if (response.quality) walk('quality', response.quality, 'quality');
  if (section === 'Overview') {
    used.add('capacityStatus');
    used.add('occupancyPercentage');
  }
  if (section === 'Finance') {
    used.add('settlementCount');
    used.add('settlementActivity');
  }
  const extra = Object.entries(nav)
    .filter(
      ([key]) => !used.has(key) && !key.startsWith('previous.') && !key.startsWith('current.'),
    )
    .map(([key, target]) => ({ key, target }));
  const lists = new Set(
    'distribution byCustomer byCategory byCashier byPaymentGate byOffice bySupervisor bySettlementState paymentCohort outcomes supervisors'.split(
      ' ',
    ),
  );
  const items: { group: Group; rows: Group[] }[] = [];
  for (const group of result) {
    const prev = items.at(-1);
    if (
      lists.has(group.title) &&
      prev?.group.title === group.title &&
      prev.group.context === group.context
    )
      prev.rows.push(group);
    else items.push({ group, rows: lists.has(group.title) ? [group] : [] });
  }
  return { items, extra };
}
