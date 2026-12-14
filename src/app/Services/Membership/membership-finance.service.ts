import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../Shared/environment/environment';
import { SKIP_ERROR_TOAST } from '../../interceptors/Auth/error.interceptor';
import {
  ConfirmMembershipSettlementRequest,
  DurationTypeValue,
  MembershipActionType,
  MembershipHistoryItem,
  MembershipHistoryQuery,
  MembershipPaymentLine,
  MembershipPaymentReport,
  MembershipReceipt,
  MembershipReportPage,
  MembershipRevenueTotals,
  MembershipSettlementPreview,
  MembershipSettlementPreviewRequest,
  MembershipSettlementReport,
  MembershipSettlementResult,
  MembershipSettlementsQuery,
  MembershipTransactionsQuery,
  RenewMembershipRequest,
} from '../../Domain/Membership/membership-finance.models';

@Injectable({
  providedIn: 'root',
})
export class MembershipFinanceService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.baseUrl;
  private readonly membershipsBase = `${this.baseUrl}/ParkingMemberships`;
  private readonly reportsBase = `${this.baseUrl}/reports`;

  // ==================== RENEWAL ====================

  renewMembership(
    membershipId: string,
    payload: RenewMembershipRequest,
    skipErrorToast = true,
  ): Observable<MembershipReceipt> {
    const context = new HttpContext().set(SKIP_ERROR_TOAST, skipErrorToast);
    return this.http
      .post<any>(
        `${this.membershipsBase}/${encodeURIComponent(membershipId)}/Renew`,
        payload,
        { context },
      )
      .pipe(map((res) => this.normalizeReceipt(res)));
  }

  // ==================== INDIVIDUAL HISTORY ====================

  getMembershipHistory(
    membershipId: string,
    query: MembershipHistoryQuery = {},
  ): Observable<MembershipReportPage<MembershipHistoryItem>> {
    const params = this.buildHistoryParams(query);
    return this.http
      .get<any>(`${this.membershipsBase}/${encodeURIComponent(membershipId)}/History`, { params })
      .pipe(map((res) => this.normalizeReportPage(res, (item) => this.normalizeHistoryItem(item))));
  }

  // ==================== PAYMENT TRANSACTIONS LEDGER ====================

  getMembershipTransactions(
    query: MembershipTransactionsQuery = {},
  ): Observable<MembershipReportPage<MembershipPaymentLine>> {
    const params = this.buildTransactionsParams(query);
    return this.http
      .get<any>(`${this.membershipsBase}/transactions`, { params })
      .pipe(map((res) => this.normalizeReportPage(res, (item) => this.normalizePaymentLine(item))));
  }

  // ==================== SUPERVISOR SETTLEMENT ====================

  getUnsettledTransactions(
    query: MembershipTransactionsQuery = {},
  ): Observable<MembershipReportPage<MembershipPaymentLine>> {
    const params = this.buildTransactionsParams(query);
    return this.http
      .get<any>(`${this.membershipsBase}/settlements/unsettled`, { params })
      .pipe(map((res) => this.normalizeReportPage(res, (item) => this.normalizePaymentLine(item))));
  }

  previewSettlement(
    request: MembershipSettlementPreviewRequest,
    skipErrorToast = true,
  ): Observable<MembershipSettlementPreview> {
    const context = new HttpContext().set(SKIP_ERROR_TOAST, skipErrorToast);
    return this.http
      .post<any>(`${this.membershipsBase}/settlements/preview`, request, { context })
      .pipe(map((res) => this.normalizeSettlementPreview(res)));
  }

  confirmSettlement(
    request: ConfirmMembershipSettlementRequest,
    skipErrorToast = true,
  ): Observable<MembershipSettlementResult> {
    const context = new HttpContext().set(SKIP_ERROR_TOAST, skipErrorToast);
    return this.http
      .post<any>(`${this.membershipsBase}/settlements`, request, { context })
      .pipe(map((res) => this.normalizeSettlementResult(res)));
  }

  getSettlements(
    query: MembershipSettlementsQuery = {},
  ): Observable<MembershipReportPage<MembershipSettlementResult>> {
    const params = this.buildSettlementsParams(query);
    return this.http
      .get<any>(`${this.membershipsBase}/settlements`, { params })
      .pipe(
        map((res) =>
          this.normalizeReportPage(res, (item) => this.normalizeSettlementResult(item)),
        ),
      );
  }

  getSettlementById(settlementId: string): Observable<MembershipSettlementResult> {
    return this.http
      .get<any>(`${this.membershipsBase}/settlements/${encodeURIComponent(settlementId)}`)
      .pipe(map((res) => this.normalizeSettlementResult(res)));
  }

  // ==================== MEMBERSHIP FINANCIAL REPORTS ====================

  getMembershipRevenueReport(
    query: MembershipTransactionsQuery = {},
  ): Observable<MembershipPaymentReport> {
    const params = this.buildTransactionsParams(query);
    return this.http
      .get<any>(`${this.reportsBase}/membership-revenue`, { params })
      .pipe(map((res) => this.normalizePaymentReport(res)));
  }

  getMembershipHistoryReport(
    query: MembershipHistoryQuery = {},
  ): Observable<MembershipReportPage<MembershipHistoryItem>> {
    const params = this.buildHistoryParams(query);
    return this.http
      .get<any>(`${this.reportsBase}/membership-history`, { params })
      .pipe(map((res) => this.normalizeReportPage(res, (item) => this.normalizeHistoryItem(item))));
  }

  getEmployeeCollectionReport(
    employeeId: string,
    query: Omit<MembershipTransactionsQuery, 'employeeUserId'> = {},
  ): Observable<MembershipPaymentReport> {
    const params = this.buildTransactionsParams(query);
    return this.http
      .get<any>(
        `${this.reportsBase}/membership-employees/${encodeURIComponent(employeeId)}/collections`,
        { params },
      )
      .pipe(map((res) => this.normalizePaymentReport(res)));
  }

  getSupervisorSettlementReport(
    supervisorId: string,
    query: Omit<MembershipSettlementsQuery, 'supervisorUserId'> = {},
  ): Observable<MembershipSettlementReport> {
    const params = this.buildSettlementsParams(query);
    return this.http
      .get<any>(
        `${this.reportsBase}/membership-supervisors/${encodeURIComponent(supervisorId)}/settlements`,
        { params },
      )
      .pipe(map((res) => this.normalizeSettlementReport(res)));
  }

  // ==================== QUERY PARAM BUILDERS ====================

  private buildHistoryParams(query: MembershipHistoryQuery): HttpParams {
    let params = new HttpParams()
      .set('pageNumber', String(query.pageNumber ?? 1))
      .set('pageSize', String(Math.min(100, Math.max(1, query.pageSize ?? 25))));

    if (query.from?.trim()) params = params.set('from', query.from.trim());
    if (query.to?.trim()) params = params.set('to', query.to.trim());
    if (query.employeeUserId?.trim()) {
      params = params.set('employeeUserId', query.employeeUserId.trim());
    }
    return params;
  }

  private buildTransactionsParams(query: MembershipTransactionsQuery): HttpParams {
    let params = new HttpParams()
      .set('pageNumber', String(query.pageNumber ?? 1))
      .set('pageSize', String(Math.min(100, Math.max(1, query.pageSize ?? 25))));

    if (query.from?.trim()) params = params.set('from', query.from.trim());
    if (query.to?.trim()) params = params.set('to', query.to.trim());
    if (query.employeeUserId?.trim()) {
      params = params.set('employeeUserId', query.employeeUserId.trim());
    }
    if (query.membershipId?.trim()) {
      params = params.set('membershipId', query.membershipId.trim());
    }
    if (query.transactionType === 1 || query.transactionType === 2) {
      params = params.set('transactionType', String(query.transactionType));
    }
    return params;
  }

  private buildSettlementsParams(query: MembershipSettlementsQuery): HttpParams {
    let params = new HttpParams()
      .set('pageNumber', String(query.pageNumber ?? 1))
      .set('pageSize', String(Math.min(100, Math.max(1, query.pageSize ?? 25))));

    if (query.from?.trim()) params = params.set('from', query.from.trim());
    if (query.to?.trim()) params = params.set('to', query.to.trim());
    if (query.employeeUserId?.trim()) {
      params = params.set('employeeUserId', query.employeeUserId.trim());
    }
    if (query.supervisorUserId?.trim()) {
      params = params.set('supervisorUserId', query.supervisorUserId.trim());
    }
    return params;
  }

  // ==================== NORMALIZERS ====================

  normalizeReceipt(raw: any): MembershipReceipt {
    const statusRaw = this.str(raw, 'settlementStatus', 'SettlementStatus');
    return {
      membershipId: this.str(raw, 'membershipId', 'MembershipId'),
      historyId: this.str(raw, 'historyId', 'HistoryId'),
      transactionId: this.nullableStr(raw, 'transactionId', 'TransactionId'),
      requestId: this.str(raw, 'requestId', 'RequestId'),
      pricingSchemeId: this.str(raw, 'pricingSchemeId', 'PricingSchemeId'),
      previousEndDate: this.nullableStr(raw, 'previousEndDate', 'PreviousEndDate'),
      periodStartDate: this.str(raw, 'periodStartDate', 'PeriodStartDate'),
      newEndDate: this.str(raw, 'newEndDate', 'NewEndDate'),
      amount: this.num(raw, 'amount', 'Amount'),
      paymentConfirmed: this.bool(raw, 'paymentConfirmed', 'PaymentConfirmed'),
      settlementStatus: statusRaw === 'NotApplicable' ? 'NotApplicable' : 'Unsettled',
    };
  }

  normalizeHistoryItem(raw: any): MembershipHistoryItem {
    const actionRaw = this.num(raw, 'action', 'Action');
    const action: MembershipActionType = actionRaw === 2 ? 2 : 1;
    return {
      historyId: this.str(raw, 'historyId', 'HistoryId'),
      membershipId: this.str(raw, 'membershipId', 'MembershipId'),
      memberName: this.str(raw, 'memberName', 'MemberName'),
      requestId: this.str(raw, 'requestId', 'RequestId'),
      action,
      previousPricingSchemeId: this.nullableStr(
        raw,
        'previousPricingSchemeId',
        'PreviousPricingSchemeId',
      ),
      previousPricingSchemeName: this.nullableStr(
        raw,
        'previousPricingSchemeName',
        'PreviousPricingSchemeName',
      ),
      pricingSchemeId: this.str(raw, 'pricingSchemeId', 'PricingSchemeId'),
      pricingSchemeName: this.str(raw, 'pricingSchemeName', 'PricingSchemeName'),
      pricingSchemePrice: this.num(raw, 'pricingSchemePrice', 'PricingSchemePrice'),
      durationType: this.durationType(raw?.durationType ?? raw?.DurationType),
      durationValue: this.num(raw, 'durationValue', 'DurationValue'),
      startTime: this.nullableStr(raw, 'startTime', 'StartTime'),
      endTime: this.nullableStr(raw, 'endTime', 'EndTime'),
      previousEndDate: this.nullableStr(raw, 'previousEndDate', 'PreviousEndDate'),
      periodStartDate: this.str(raw, 'periodStartDate', 'PeriodStartDate'),
      newEndDate: this.str(raw, 'newEndDate', 'NewEndDate'),
      performedByUserId: this.str(raw, 'performedByUserId', 'PerformedByUserId'),
      performedByName: this.str(raw, 'performedByName', 'PerformedByName'),
      performedAtUtc: this.str(raw, 'performedAtUtc', 'PerformedAtUtc'),
      businessDate: this.str(raw, 'businessDate', 'BusinessDate'),
      transactionId: this.nullableStr(raw, 'transactionId', 'TransactionId'),
    };
  }

  normalizePaymentLine(raw: any): MembershipPaymentLine {
    const typeRaw = this.num(raw, 'transactionType', 'TransactionType');
    const transactionType: MembershipActionType = typeRaw === 2 ? 2 : 1;
    const statusRaw = this.str(raw, 'settlementStatus', 'SettlementStatus');
    return {
      transactionId: this.str(raw, 'transactionId', 'TransactionId'),
      membershipId: this.str(raw, 'membershipId', 'MembershipId'),
      historyId: this.str(raw, 'historyId', 'HistoryId'),
      requestId: this.str(raw, 'requestId', 'RequestId'),
      memberName: this.str(raw, 'memberName', 'MemberName'),
      transactionType,
      pricingSchemeId: this.str(raw, 'pricingSchemeId', 'PricingSchemeId'),
      pricingSchemeName: this.str(raw, 'pricingSchemeName', 'PricingSchemeName'),
      durationType: this.durationType(raw?.durationType ?? raw?.DurationType),
      durationValue: this.num(raw, 'durationValue', 'DurationValue'),
      amount: this.num(raw, 'amount', 'Amount'),
      receivedByUserId: this.str(raw, 'receivedByUserId', 'ReceivedByUserId'),
      receivedByName: this.str(raw, 'receivedByName', 'ReceivedByName'),
      gateId: this.nullableStr(raw, 'gateId', 'GateId'),
      paymentConfirmedAtUtc: this.str(raw, 'paymentConfirmedAtUtc', 'PaymentConfirmedAtUtc'),
      businessDate: this.str(raw, 'businessDate', 'BusinessDate'),
      settlementId: this.nullableStr(raw, 'settlementId', 'SettlementId'),
      settledAtUtc: this.nullableStr(raw, 'settledAtUtc', 'SettledAtUtc'),
      settlementStatus: statusRaw === 'Settled' ? 'Settled' : 'Unsettled',
    };
  }

  normalizeSettlementPreview(raw: any): MembershipSettlementPreview {
    const transactions = this.arr(raw, 'transactions', 'Transactions').map((item) =>
      this.normalizePaymentLine(item),
    );
    return {
      employeeUserId: this.str(raw, 'employeeUserId', 'EmployeeUserId'),
      employeeName: this.str(raw, 'employeeName', 'EmployeeName'),
      transactions,
      totalAmount: this.num(raw, 'totalAmount', 'TotalAmount'),
      transactionCount: this.num(raw, 'transactionCount', 'TransactionCount'),
      eligible: this.bool(raw, 'eligible', 'Eligible'),
      unavailableIds: this.strArr(raw, 'unavailableIds', 'UnavailableIds'),
      alreadySettledIds: this.strArr(raw, 'alreadySettledIds', 'AlreadySettledIds'),
    };
  }

  normalizeSettlementResult(raw: any): MembershipSettlementResult {
    const transactions = this.arr(raw, 'transactions', 'Transactions').map((item) =>
      this.normalizePaymentLine(item),
    );
    return {
      settlementId: this.str(raw, 'settlementId', 'SettlementId'),
      requestId: this.str(raw, 'requestId', 'RequestId'),
      supervisorUserId: this.str(raw, 'supervisorUserId', 'SupervisorUserId'),
      supervisorName: this.str(raw, 'supervisorName', 'SupervisorName'),
      employeeUserId: this.str(raw, 'employeeUserId', 'EmployeeUserId'),
      employeeName: this.str(raw, 'employeeName', 'EmployeeName'),
      gateId: this.nullableStr(raw, 'gateId', 'GateId'),
      totalAmount: this.num(raw, 'totalAmount', 'TotalAmount'),
      transactionCount: this.num(raw, 'transactionCount', 'TransactionCount'),
      settledAtUtc: this.str(raw, 'settledAtUtc', 'SettledAtUtc'),
      businessDate: this.str(raw, 'businessDate', 'BusinessDate'),
      transactions,
    };
  }

  normalizePaymentReport(raw: any): MembershipPaymentReport {
    const base = this.normalizeReportPage(raw, (item) => this.normalizePaymentLine(item));
    const totalsRaw = raw?.totals ?? raw?.Totals ?? {};
    return {
      ...base,
      employeeUserId: this.nullableStr(raw, 'employeeUserId', 'EmployeeUserId'),
      employeeName: this.nullableStr(raw, 'employeeName', 'EmployeeName'),
      totals: {
        ...this.normalizeRevenueTotals(totalsRaw),
        transactionCount: this.num(totalsRaw, 'transactionCount', 'TransactionCount'),
      },
    };
  }

  normalizeSettlementReport(raw: any): MembershipSettlementReport {
    const base = this.normalizeReportPage(raw, (item) => this.normalizeSettlementResult(item));
    return {
      ...base,
      totalAmount: this.num(raw, 'totalAmount', 'TotalAmount'),
      transactionCount: this.num(raw, 'transactionCount', 'TransactionCount'),
    };
  }

  normalizeRevenueTotals(raw: any): MembershipRevenueTotals {
    return {
      totalMembershipRevenue: this.num(raw, 'totalMembershipRevenue', 'TotalMembershipRevenue'),
      newMembershipRevenue: this.num(raw, 'newMembershipRevenue', 'NewMembershipRevenue'),
      membershipRenewalRevenue: this.num(
        raw,
        'membershipRenewalRevenue',
        'MembershipRenewalRevenue',
      ),
      settledMembershipRevenue: this.num(
        raw,
        'settledMembershipRevenue',
        'SettledMembershipRevenue',
      ),
      unsettledMembershipRevenue: this.num(
        raw,
        'unsettledMembershipRevenue',
        'UnsettledMembershipRevenue',
      ),
      newMembershipTransactionsCount: this.num(
        raw,
        'newMembershipTransactionsCount',
        'NewMembershipTransactionsCount',
      ),
      renewalTransactionsCount: this.num(
        raw,
        'renewalTransactionsCount',
        'RenewalTransactionsCount',
      ),
      settledMembershipTransactionsCount: this.num(
        raw,
        'settledMembershipTransactionsCount',
        'SettledMembershipTransactionsCount',
      ),
      unsettledMembershipTransactionsCount: this.num(
        raw,
        'unsettledMembershipTransactionsCount',
        'UnsettledMembershipTransactionsCount',
      ),
    };
  }

  private normalizeReportPage<T>(raw: any, mapper: (item: any) => T): MembershipReportPage<T> {
    const rows = this.arr(raw, 'data', 'Data');
    return {
      from: this.nullableStr(raw, 'from', 'From'),
      to: this.nullableStr(raw, 'to', 'To'),
      pageNumber: this.num(raw, 'pageNumber', 'PageNumber', 'currentPage', 'CurrentPage') || 1,
      pageSize: this.num(raw, 'pageSize', 'PageSize') || 25,
      totalItems: this.num(raw, 'totalItems', 'TotalItems'),
      data: rows.map(mapper),
    };
  }

  private durationType(raw: any): DurationTypeValue {
    const n = Number(raw);
    if (n === 1 || n === 2 || n === 3) return n;
    const s = String(raw ?? '').toLowerCase();
    if (s === 'days') return 1;
    if (s === 'hours') return 2;
    if (s === 'year' || s === 'years' || s === 'calendaryears') return 3;
    return 1;
  }

  private pick(source: any, ...keys: string[]): any {
    for (const key of keys) {
      if (source?.[key] !== undefined) return source[key];
    }
    return undefined;
  }

  private str(source: any, ...keys: string[]): string {
    const val = this.pick(source, ...keys);
    return val === null || val === undefined ? '' : String(val);
  }

  private nullableStr(source: any, ...keys: string[]): string | null {
    const val = this.pick(source, ...keys);
    if (val === null || val === undefined || val === '') return null;
    return String(val);
  }

  private num(source: any, ...keys: string[]): number {
    const val = this.pick(source, ...keys);
    const parsed = Number(val ?? 0);
    return Number.isNaN(parsed) ? 0 : parsed;
  }

  private bool(source: any, ...keys: string[]): boolean {
    const val = this.pick(source, ...keys);
    return val === true || val === 'true' || val === 1 || val === '1';
  }

  private arr(source: any, ...keys: string[]): any[] {
    const val = this.pick(source, ...keys);
    return Array.isArray(val) ? val : [];
  }

  private strArr(source: any, ...keys: string[]): string[] {
    return this.arr(source, ...keys).map((item) => String(item));
  }
}
