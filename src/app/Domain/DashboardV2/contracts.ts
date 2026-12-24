import type {
  PaymentCategory,
  PaymentSourceRepresentation,
  FinancePricingMode,
} from '../finance/finance.models';

// Wire contracts from NPARK-BE-DASHBOARD-04 (6ede308).
export type SettlementState = 'Settled' | 'Unsettled' | 'Unresolved';
export type Resource =
  | 'Overview'
  | 'ParkingConfiguration'
  | 'Tickets'
  | 'Ticket'
  | 'Timeline'
  | 'Gate'
  | 'GateOperations'
  | 'GateOperation'
  | 'EntryRequests'
  | 'EntryRequest'
  | 'Memberships'
  | 'Membership'
  | 'Payments'
  | 'Settlements'
  | 'Employee'
  | 'EmployeeBalances'
  | 'Gates';
export interface DrillDown {
  resource: Resource;
  id?: string | null;
  scope: DashboardMetadata['scope'];
  dateBasis: string;
  filters: Filters;
}
export interface DashboardResponse<T> {
  metadata: DashboardMetadata;
  data: T;
  appliedFilters: Filters;
  navigation: Record<string, DrillDown>;
  pagination: Pagination | null;
  totalAmount: number | null;
  totals: FinancialTotals | null;
  quality: FinancialQuality | null;
}
export interface Filters {
  from?: string | null;
  to?: string | null;
  fromUtc?: string | null;
  toUtc?: string | null;
  asOfUtc?: string | null;
  granularity?: string | null;
  movementType?: string | null;
  customerType?: string | null;
  view?: string | null;
  enteredBeforeUtc?: string | null;
  gateId?: string | null;
  gateRole?: string | null;
  paymentGateId?: string | null;
  cashierId?: string | null;
  supervisorId?: string | null;
  paymentCategory?: PaymentCategory | null;
  basePaymentStatus?: string | null;
  settlementStatus?: SettlementState | null;
  settlementId?: string | null;
  sourceRecordId?: string | null;
  missingSupervisor?: boolean | null;
  missingCashier?: boolean | null;
  missingPaymentGate?: boolean | null;
  ambiguous?: boolean | null;
  undated?: boolean | null;
  invalidDuration?: boolean | null;
  legacyDuration?: boolean | null;
  missingIssuance?: boolean | null;
  unattributed?: boolean | null;
  office?: boolean | null;
  parkingOnly?: boolean | null;
  action?: string | null;
  pricingSchemeId?: string | null;
  membershipId?: string | null;
  ticketId?: string | null;
  entryRequestId?: string | null;
  userId?: string | null;
  status?: string | null;
  operationType?: string | null;
  completionMode?: string | null;
  controllerId?: number | null;
  errorCode?: string | null;
  dateBasis?: string | null;
  paymentConfirmed?: boolean | null;
  resourcesReserved?: boolean | null;
  weekday?: string | null;
  hourOfDay?: number | null;
  minimumDurationMinutes?: number | null;
  maximumDurationMinutes?: number | null;
  search?: string | null;
  pageNumber?: number | null;
  pageSize?: number | null;
  sortBy?: string | null;
  sortDirection?: string | null;
}
export interface OverviewData {
  capacity: Capacity;
  occupancy: OccupancySplit;
  tickets: LiveTickets;
  operations: LiveOperations;
}
export interface OccupancySplit {
  visitors: number;
  subscribers: number;
  unknown: number;
  vehiclesInside: number;
}
export interface LiveTickets {
  activeTickets: number;
  overnightVehicles: number;
  expiredExitValidity: number;
  longStayVehicles: number;
  longStayMinutes: number;
  duration: DurationSummary;
  unconfirmedTickets: number;
}
export interface LiveOperations {
  pendingEntries: number;
  entriesAwaitingHardware: number;
  entriesAwaitingCompletion: number;
  paidUnissuedEntries: number;
  failedEntries: number;
  pendingExits: number;
  exitsAwaitingArchive: number;
  awaitingPersistence: number;
}
export interface DurationBand {
  minimumDurationMinutes: number;
  maximumDurationMinutes: number | null;
  count: number;
  drillDown: DrillDown;
}
export interface DurationSummary {
  sampleCount: number;
  invalidCount: number;
  legacyFallbackCount: number;
  averageMinutes: number | null;
  medianMinutes: number | null;
  p90Minutes: number | null;
  maximumMinutes: number | null;
  distribution: DurationBand[];
}
export interface Comparison {
  current: number;
  previous: number;
  change: number;
  changePercentage: number | null;
}
export interface TrafficComparison {
  fromUtc: string;
  toUtc: string;
  issuedTickets: Comparison;
  confirmedEntries: Comparison;
  completedExits: Comparison;
  totalMovements: Comparison;
}
export interface CustomerTraffic {
  customerType: string;
  entries: number;
  exits: number;
  entryDrillDown: DrillDown;
  exitDrillDown: DrillDown;
}
export interface TrafficSummary {
  issuedTickets: number;
  missingIssuanceTimes: number;
  confirmedEntries: number;
  completedExits: number;
  totalMovements: number;
  byCustomer: CustomerTraffic[];
  duration: DurationSummary;
  comparison: TrafficComparison;
  insideBeforePeriod: number;
}
export interface TrafficSeries {
  granularity: string;
  points: TrafficPoint[];
}
export interface TrafficPoint {
  fromUtc: string;
  toUtc: string;
  confirmedEntries: number;
  completedExits: number;
  totalMovements: number;
  entryDrillDown: DrillDown;
  exitDrillDown: DrillDown;
}
export interface HeatmapData {
  hourly: HeatCell[];
  weekdays: HeatCell[];
  cells: HeatCell[];
  peakEntryHour: HeatCell | null;
  peakExitHour: HeatCell | null;
  peakTotalHour: HeatCell | null;
  peakTrafficDay: PeakDay | null;
}
export interface HeatCell {
  weekday: string | null;
  hourOfDay: number | null;
  observationCount: number;
  entries: number;
  exits: number;
  total: number;
  average: number | null;
  maximumSpecificHour: number | null;
  entryDrillDown: DrillDown | null;
  exitDrillDown: DrillDown | null;
}
export interface PeakDay {
  date: string;
  total: number;
  entries: DrillDown | null;
  exits: DrillDown | null;
}
export interface OccupancyPoint {
  fromUtc: string;
  toUtc: string;
  opening: number;
  closing: number;
  peak: number;
  average: number;
  openingDrillDown: DrillDown;
  closingDrillDown: DrillDown;
  peakDrillDown: DrillDown;
}
export interface OccupancyHistory {
  granularity: string;
  opening: number | null;
  closing: number | null;
  peak: number | null;
  points: OccupancyPoint[];
  average: number | null;
  historicalCapacity: number | null;
  peakPercentage: number | null;
  minutesFull: number | null;
  minutesAboveWarning: number | null;
}
export interface HistoricalVehicle {
  ticketId: string;
  recordType: string;
  entryRequestId: string | null;
  vehicleNumber: string | null;
  customerType: string;
  membershipId: string | null;
  entryGateId: string;
  entryConfirmedAtUtc: string | null;
  legacyEntry: boolean;
  durationMinutes: number | null;
  inside: boolean;
  drillDown: DrillDown;
}
export interface RelatedOperation {
  id: string;
  status: string;
  type: string;
  completionMode: string;
  errorCode: string | null;
  createdAtUtc: string;
}
export interface TicketDetail {
  ticket: TicketSession;
  hasCard: boolean;
  payments: Money[];
  operations: RelatedOperation[];
  attachmentIds: string[];
  captureIds: string[];
}
export interface EntryRequestRow {
  id: string;
  ticketId: string;
  vehicleNumber: string | null;
  membershipId: string | null;
  gateId: string;
  userId: string;
  controllerId: number;
  status: string;
  pricingMode: string;
  pricingSchemeId: string | null;
  baseAmount: number;
  paymentConfirmedAtUtc: string | null;
  settledBy: string | null;
  settlementId: string | null;
  resourcesReserved: boolean;
  currentOperationId: string | null;
  createdAtUtc: string;
  completedAtUtc: string | null;
  lprCaptureId: string | null;
}
export interface GateSummary {
  mqttAckSubscriptionReady: boolean;
  enableExitGateMqtt: boolean;
  ackTimeoutSeconds: number;
  dispatchWaitTimeoutSeconds: number;
  staleMinutes: number;
  gates: GateData[];
  busiestGate: BusiestGate | null;
}
export interface BusiestGate {
  gateId: string;
  gateNumber: number;
  movementCount: number;
  entries: DrillDown;
  exits: DrillDown;
}
export interface GateData {
  gateId: string;
  gateNumber: number;
  gateType: string;
  parkingSystemConfigurationId: number;
  hasScanner: boolean | null;
  isAssigned: boolean;
  isOccupied: boolean | null;
  controllerId: number | null;
  controllerStatus: string;
  lastEvidenceUtc: string | null;
  operations: DrillDown;
  ackEvidence: DrillDown | null;
  lastAckUtc: string | null;
  lastSuccessfulAckUtc: string | null;
  currentOperation: CurrentOperation | null;
  reservations: number;
  controllerReserved: boolean;
  reservedOperations: DrillDown;
  confirmedEntries: number;
  completedExits: number;
  entryDrillDown: DrillDown;
  exitDrillDown: DrillDown;
  outcomes: GateOutcome[];
  hardware: HardwareSummary;
  latency: LatencySummary;
  revenue: GateRevenue[];
  drillDown: DrillDown;
}
export interface CurrentOperation {
  id: string;
  status: string;
  type: string;
  createdAtUtc: string;
}
export interface GateOutcome {
  status: string;
  count: number;
  drillDown: DrillDown;
}
export interface HardwareSummary {
  successes: number;
  denominator: number;
  successRate: number | null;
  drillDown: DrillDown;
}
export interface LatencySummary {
  samples: number;
  averageMs: number | null;
  maximumMs: number | null;
  drillDown: DrillDown;
}
export interface GateRevenue {
  paymentCategory: PaymentCategory;
  amount: number;
  drillDown: DrillDown;
  count: number;
  bySettlementState: PaymentCohort[];
  supervisors: EmployeePerformance[];
}
export interface OperationRow {
  id: string;
  commandId: string;
  operationType: string;
  completionMode: string;
  status: string;
  gateId: string;
  controllerId: number;
  ticketId: string | null;
  entryRequestId: string | null;
  userId: string | null;
  errorCode: string | null;
  ackStatusCode: number | null;
  createdAtUtc: string;
  dispatchStartedAtUtc: string | null;
  publishedAtUtc: string | null;
  acknowledgedAtUtc: string | null;
  completedAtUtc: string | null;
  reservedControllerId: number | null;
  reservedTicketId: string | null;
  reconciledAtUtc: string | null;
  reconciledBy: string | null;
  retryCount: number;
  source: string | null;
  ackLatencyMs: number | null;
  durationSeconds: number | null;
}
export interface MembershipSummaryData {
  live: LiveMemberships;
  period: MembershipPeriodData;
}
export interface LiveMemberships {
  memberships: Record<string, number>;
  subscriberVehiclesInside: number;
}
export interface MembershipPeriodData {
  lifecycle: MembershipActivity[];
  membershipRevenue: number;
  expirationEvents: number | null;
}
export interface MembershipActivity {
  action: string;
  count: number;
  revenue: number;
  drillDown: DrillDown;
  payments: DrillDown;
  paymentCount: number;
}
export interface MembershipEvent {
  id: string;
  membershipId: string;
  action: string;
  pricingSchemeId: string;
  pricingSchemeName: string;
  performedAtUtc: string;
  performedByUserId: string;
  periodStart: string;
  endDate: string;
  paymentId: string | null;
  amount: number | null;
}
export interface MemberRow {
  id: string;
  name: string;
  pricingSchemeId: string;
  plan: string;
  vehicleNumber: string;
  createdAt: string;
  endDate: string;
  status: string;
}
export interface MemberDetail {
  membership: MemberRow;
  vehiclesInside: number;
}
export interface MembershipAnalyticsData {
  granularity: string;
  breakdown: PlanActivity[];
  points: MembershipPoint[];
  subscriberEntries: number;
  subscriberExits: number;
  subscribersInside: number;
  expirationTrend: number | null;
}
export interface PlanActivity {
  pricingSchemeId: string;
  name: string;
  active: number;
  activeDrillDown: DrillDown;
  lifecycle: LifecycleCount[];
  confirmedRevenue: number;
  payments: DrillDown;
}
export interface MembershipPoint {
  fromUtc: string;
  toUtc: string;
  lifecycle: LifecycleCount[];
}
export interface LifecycleCount {
  action: string;
  count: number;
  drillDown: DrillDown;
}
export interface FinanceSeries {
  granularity: string;
  points: FinancePoint[];
  comparison: RevenueComparison;
}
export interface RevenueComparison {
  baseRevenue: Comparison;
  sanctionRevenue: Comparison;
  membershipRevenue: Comparison;
  totalConfirmedRevenue: Comparison;
  settlements: Comparison;
}
export interface FinancePoint {
  fromUtc: string;
  toUtc: string;
  values: RevenueSeries;
  payments: DrillDown;
  settlements: DrillDown;
  categories: CategoryLink[];
}
export interface CategoryLink {
  category: PaymentCategory;
  drillDown: DrillDown;
}
export interface RevenueSeries {
  baseRevenue: number;
  sanctionRevenue: number;
  membershipRevenue: number;
  settlements: number;
  totalConfirmedRevenue: number;
}
export interface DashboardAlert {
  alertId: string;
  alertType: string;
  title: string;
  severity: string;
  reasonCode: string;
  occurredAtUtc: string | null;
  detectedAtUtc: string;
  relatedEntityType: string;
  relatedEntityId: string | null;
  classification: string;
  drillDown: DrillDown;
}
export interface DashboardEvent {
  eventId: string;
  eventType: string;
  occurredAtUtc: string | null;
  entityType: string;
  entityId: string;
  gateId: string | null;
  userId: string | null;
  status: string | null;
  evidence: string;
  amount: number | null;
  currency: string | null;
  drillDown: DrillDown;
}
export interface FinancialTotals {
  baseCount: number;
  baseAmount: number;
  sanctionCount: number;
  sanctionAmount: number;
  membershipCount: number;
  membershipAmount: number;
  settledCount: number;
  settledAmount: number;
  unsettledCount: number;
  unsettledAmount: number;
  unresolvedCount: number;
  unresolvedAmount: number;
  groupCount: number | null;
  isSettlementActivity: boolean;
  totalAmount: number;
  transactionCount: number;
  confirmedRevenue: number | null;
  receiptAmount: number | null;
}
export interface SanctionTicketRow {
  ticketId: string;
  transactionCount: number;
  amount: number;
  lastConfirmedAtUtc: string | null;
  payments: DrillDown;
  ticket: DrillDown | null;
}
export interface SanctionAnalytics {
  ticketsWithConfirmedSanctionsCount: number;
  confirmedSanctionTransactionsCount: number;
  totalConfirmedSanctionRevenue: number;
  averageSanctionRevenuePerTicket: number | null;
  averageSanctionRevenuePerTransaction: number | null;
  tickets: DrillDown;
  transactions: DrillDown;
  bySettlementState: PaymentCohort[];
}
export interface EmployeePerformance {
  employeeId: string;
  name: string | null;
  transactionCount: number;
  amount: number;
  drillDown: DrillDown;
}
export interface MembershipPayments {
  creationCount: number;
  renewalCount: number;
  bySettlementState: PaymentCohort[];
}
export interface ReceiptRow {
  settlementId: string | null;
  gateSettlementId?: string | null;
  componentSettlementId?: string | null;
  componentSettlementIds?: string[];
  office?: boolean;
  settledAtUtc: string | null;
  supervisorId: string | null;
  lineCount: number;
  amount: number;
  drillDown: DrillDown;
  supervisor: DrillDown | null;
  includedPayments: DrillDown | null;
  fullReceipt: DrillDown;
  includedPaymentCount: number;
  includedPaymentAmount: number;
}
export interface BalanceRow {
  cashierId: string | null;
  paymentGateId: string | null;
  baseCount: number;
  baseAmount: number;
  sanctionCount: number;
  sanctionAmount: number;
  membershipCount: number;
  membershipAmount: number;
  drillDown: DrillDown;
  settledCount: number;
  settledAmount: number;
  unsettledCount: number;
  unsettledAmount: number;
  unresolvedCount: number;
  unresolvedAmount: number;
  cashierName: string | null;
  gateNumber: number | null;
  totalAmount: number;
  transactionCount: number;
}
export interface FinancialProfile {
  id: string;
  name: string;
  roleId: string;
  role: string;
  transactionCount: number;
  confirmedRevenue: number;
  outstandingCount: number;
  outstandingAmount: number;
  settledAmount: number;
  unresolvedAmount: number;
  supervisorReceipts: number;
}
export interface FinanceGroup<T> {
  key: T;
  count: number;
  amount: number;
  drillDown: DrillDown;
}
export interface FinanceBreakdown {
  byCategory: FinanceGroup<PaymentCategory>[];
  byCustomer: FinanceGroup<string>[];
  byCashier: FinanceGroup<string | null>[];
  byPaymentGate: FinanceGroup<string | null>[];
  byOffice: FinanceGroup<boolean>[];
  bySupervisor: FinanceGroup<string | null>[];
  bySettlementState: FinanceGroup<SettlementState>[];
}
export interface PaymentCohort {
  state: SettlementState;
  amount: number;
  transactionCount: number;
  drillDown: DrillDown;
}
export interface SettlementActivity {
  amount: number;
  settlementCount: number;
  lineCount: number;
  breakdown: FinanceBreakdown;
}
export interface FinanceSummary {
  baseRevenue: number;
  sanctionRevenue: number;
  membershipRevenue: number;
  totalConfirmedRevenue: number;
  transactionCount: number;
  ambiguousCount: number;
  excludedUndatedAllDates: number;
  excludedUndatedAmount: number;
  visitorRevenue: number;
  subscriberParkingRevenue: number;
  officePayments: number;
  newMembershipPayments: number;
  renewalPayments: number;
  unattributedRevenue: number;
  paymentCohort: PaymentCohort[];
  breakdown: FinanceBreakdown;
  settlementActivity: SettlementActivity;
  outstandingCount: number;
  outstandingAmount: number;
  sanctions: SanctionAnalytics | null;
  membershipPayments: MembershipPayments | null;
  topCashier: EmployeePerformance | null;
  topSupervisor: EmployeePerformance | null;
  topSanctionSupervisor: EmployeePerformance | null;
}
export interface DashboardRange {
  fromUtc: string;
  toUtc: string;
}
export interface DashboardMetadata {
  generatedAtUtc: string;
  businessTimeZone: string;
  scope: 'Live' | 'Period' | 'Mixed' | 'AsOf' | 'AllDates';
  dateBasis: string;
  accessScope: 'Global' | 'Gate' | 'Office';
  scopeGateId: string | null;
  range: DashboardRange | null;
  dataStatus: 'Complete' | 'Partial' | 'Unavailable';
  warnings: string[];
  legacyFallbackCount: number;
}
export interface Pagination {
  pageNumber: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}
export interface FinancialQuality {
  undatedCount: number;
  undatedAmount: number;
  ambiguousCount: number;
  ambiguousAmount: number;
}
export interface TicketSession {
  ticketId: string;
  recordType: string;
  ticketCode: string | null;
  entryRequestId: string | null;
  vehicleNumber: string | null;
  customerType: string;
  membershipId: string | null;
  entryGateId: string;
  exitGateId: string | null;
  entryEmployeeId: string;
  exitEmployeeId: string | null;
  entryOperationId: string | null;
  exitOperationId: string | null;
  startDate: string;
  entryConfirmedAtUtc: string | null;
  issuedAtUtc: string | null;
  exitConfirmedAtUtc: string | null;
  archivedAtUtc: string | null;
  legacyEntry: boolean;
  legacyExit: boolean;
  validExitDate: string | null;
  pricingMode: string | null;
  basePrice: number;
  basePaymentStatus: string;
  basePaymentCashierId: string | null;
  basePaymentGateId: string | null;
  basePaymentConfirmedAtUtc: string | null;
  confirmedBaseAmount: number;
  confirmedSanctionAmount: number;
  totalCustomerPayments: number;
  settlementStatus: SettlementState | null;
  baseSettlementId: string | null;
  lifecycleStatus: string;
  inside: boolean;
  durationMinutes: number | null;
  drillDown: DrillDown;
}
export interface Money {
  sourceRecordId: string;
  referenceId: string;
  category: PaymentCategory;
  source: PaymentSourceRepresentation | null;
  cashierId: string | null;
  paymentGateId: string | null;
  supervisorId: string | null;
  settlementId: string | null;
  gateSettlementId?: string | null;
  componentSettlementId?: string | null;
  settlementStatus: SettlementState;
  confirmedAtUtc: string | null;
  settledAtUtc: string | null;
  amount: number;
  ambiguous: boolean;
  unattributed: boolean;
  office: boolean;
  customerType: string;
  action: string | null;
  pricingSchemeId: string | null;
  entryRequestId: string | null;
  pricingMode: FinancePricingMode;
  businessDate: string | null;
  dateQuality: string;
  related: DrillDown | null;
  entryRequest: DrillDown | null;
  payment: DrillDown | null;
  settlement: DrillDown | null;
  cashier: DrillDown | null;
  supervisor: DrillDown | null;
  gate: DrillDown | null;
}

export interface Capacity {
  totalCapacity: number | null;
  vehiclesInside: number;
  reservedEntrySlots: number;
  occupiedAndReservedSlots: number;
  availablePhysicalSpaces: number | null;
  availableAdmissionSlots: number | null;
  occupancyPercentage: number | null;
  isFull: boolean | null;
  isOverCapacity: boolean | null;
  overCapacityCount: number | null;
  isCapacityConfigured: boolean;
  capacityStatus: string;
}
export interface SectionData {
  Overview: OverviewData;
  Traffic: TrafficSummary;
  Finance: FinanceSummary;
  MemberSummary: MembershipSummaryData;
  Gates: GateSummary;
  TrafficTrends: TrafficSeries;
  Heatmap: HeatmapData;
  Occupancy: OccupancyHistory;
  FinanceTrends: FinanceSeries;
  MemberTrends: MembershipAnalyticsData;
  Tickets: (TicketSession | HistoricalVehicle)[];
  EntryRequests: EntryRequestRow[];
  GateOperations: OperationRow[];
  Memberships: MemberRow[] | MembershipEvent[];
  Activity: DashboardEvent[];
  Alerts: DashboardAlert[];
  Ticket: TicketDetail;
  Timeline: DashboardEvent[];
  EntryRequest: EntryRequestRow;
  GateOperation: OperationRow;
  Gate: GateSummary;
  Membership: MemberDetail;
  Employee: FinancialProfile;
  Payments: Money[] | SanctionTicketRow[];
  Settlements: Money[] | ReceiptRow[];
  EmployeeBalances: BalanceRow[];
}
export type Section = keyof SectionData;
export type FinancialPage =
  | { kind: 'transactions'; response: DashboardResponse<Money[]> }
  | { kind: 'sanctionTickets'; response: DashboardResponse<SanctionTicketRow[]> }
  | { kind: 'receipts'; response: DashboardResponse<ReceiptRow[]> }
  | { kind: 'balances'; response: DashboardResponse<BalanceRow[]> };
