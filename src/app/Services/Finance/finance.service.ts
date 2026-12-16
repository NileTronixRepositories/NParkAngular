import {
  HttpBackend,
  HttpClient,
  HttpContext,
  HttpHeaders,
  HttpParams,
} from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, throwError } from 'rxjs';
import { environment } from '../../Shared/environment/environment';
import { SKIP_ERROR_TOAST } from '../../interceptors/Auth/error.interceptor';
import { LanguageService } from '../i18n/language-service';
import { GateType } from '../../Domain/Auth/auth.models';
import { AuthResponse } from '../Auth/auth-service';
import {
  DEFAULT_FINANCE_PAGE_SIZE,
  EmployeeBalance,
  GateOutstandingBalance,
  FinanceBreakdown,
  FinanceFilter,
  FinancePage,
  FinancePaymentFilter,
  FinancePaymentKey,
  FinancePaymentLine,
  FinancePricingMode,
  FinanceRevenue,
  MAX_FINANCE_PAGE_SIZE,
  MAX_INT32,
  MAX_PARKING_SETTLEMENT_ITEMS,
  ParkingPaymentCategory,
  ParkingSettlementConfirmation,
  ParkingSettlementHistory,
  ParkingSettlementItem,
  ParkingSettlementPreview,
  ParkingSettlementReceipt,
  ParkingSettlementSelection,
  PaymentCategory,
  PaymentSourceRepresentation,
  SettlementItemSource,
  TemporarySupervisorSession,
  isPositiveMoney,
  validateFinanceDateRange,
} from '../../Domain/finance/finance.models';

export interface FinanceRequestOptions {
  /**
   * Optional temporary supervisor JWT. When supplied, requests bypass the global
   * interceptor via HttpBackend and send Authorization: Bearer <token> directly
   * so the active cashier session is never mutated.
   */
  token?: string | null;
  skipErrorToast?: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class FinanceService {
  private readonly http = inject(HttpClient);
  private readonly httpBackend = inject(HttpBackend);
  private readonly i18n = inject(LanguageService);

  private readonly financeBase = `${environment.baseUrl}/Finance`;
  private readonly authBase = `${environment.baseUrl}/auth`;

  private _rawHttp?: HttpClient;
  private get rawHttp(): HttpClient {
    if (!this._rawHttp) {
      this._rawHttp = new HttpClient(this.httpBackend);
    }
    return this._rawHttp;
  }

  // ==================== TEMPORARY SUPERVISOR AUTH (ISOLATED FROM CASHIER SESSION) ====================

  authenticateSupervisorForGate(credentials: {
    userName: string;
    password: string;
    gateType: GateType;
    gateNumber: number;
  }): Observable<TemporarySupervisorSession> {
    const body = {
      userName: credentials.userName.trim(),
      password: credentials.password,
      gateType: credentials.gateType,
      gateNumber: credentials.gateNumber,
    };

    return this.rawHttp
      .post<AuthResponse>(`${this.authBase}/SuperVisorLogin`, body, {
        headers: this.languageHeaders(),
      })
      .pipe(
        map((res) => {
          const token = String(res?.token ?? '').trim();
          if (!token) {
            throw new Error('No token returned from supervisor login.');
          }
          const payload = this.decodeJwtPayload(token);
          const supervisorUserId = this.extractUserIdFromPayload(payload) || '';
          const supervisorName =
            this.extractUserNameFromPayload(payload) || body.userName || null;
          const role =
            String(res?.roleName ?? '').trim() || this.extractRoleFromPayload(payload);
          const gateId = String(
            res?.gateId ?? this.extractGateIdFromPayload(payload) ?? '',
          ).trim();
          const permissions = this.mergePermissions(
            res?.permissions,
            this.extractPermissionsFromPayload(payload),
          );

          return {
            token,
            supervisorUserId,
            supervisorName,
            gateId,
            role,
            permissions,
          };
        }),
      );
  }

  // ==================== READ ENDPOINTS ====================

  getGateOutstandingBalance(
    gateId: string, pageNumber = 1, employeeUserId?: string,
  ): Observable<GateOutstandingBalance> {
    let params = new HttpParams().set('gateId', gateId).set('pageNumber', pageNumber).set('pageSize', 25);
    if (employeeUserId) params = params.set('employeeUserId', employeeUserId);
    return this.requestGet<GateOutstandingBalance>(
      `${this.financeBase}/gate-outstanding-balance`, params, { skipErrorToast: true },
    ).pipe(map(balance => {
      if (balance?.gateId?.toLowerCase() !== gateId.toLowerCase() ||
          !Array.isArray(balance.employees) || !Array.isArray(balance.transactions?.data) ||
          ![balance.totalOutstandingAmount, balance.totalPaymentCount, balance.reviewAmount,
            balance.settlementEligibleAmount, balance.transactions.filteredOutstandingAmount,
            balance.transactions.totalItems].every(Number.isFinite)) {
        throw new Error('Invalid gate balance');
      }
      return balance;
    }));
  }

  getPayments(
    filter: FinancePaymentFilter = {},
    options: FinanceRequestOptions = {},
  ): Observable<FinancePage<FinancePaymentLine>> {
    const validationErr = this.validateFilterError(filter);
    if (validationErr) return throwError(() => validationErr);

    const params = this.buildPaymentFilterParams(filter);
    return this.requestGet<any>(`${this.financeBase}/payments`, params, options).pipe(
      map((res) => this.normalizePage(res, (item) => this.normalizePaymentLine(item))),
    );
  }

  getUnsettledPayments(
    filter: FinancePaymentFilter = {},
    options: FinanceRequestOptions = {},
  ): Observable<FinancePage<FinancePaymentLine>> {
    const validationErr = this.validateFilterError(filter);
    if (validationErr) return throwError(() => validationErr);

    const params = this.buildPaymentFilterParams(filter);
    return this.requestGet<any>(`${this.financeBase}/unsettled`, params, options).pipe(
      map((res) => this.normalizePage(res, (item) => this.normalizePaymentLine(item))),
    );
  }

  getEmployeeBalances(
    filter: FinancePaymentFilter = {},
    options: FinanceRequestOptions = {},
  ): Observable<FinancePage<EmployeeBalance>> {
    const validationErr = this.validateFilterError(filter);
    if (validationErr) return throwError(() => validationErr);

    const params = this.buildPaymentFilterParams(filter);
    return this.requestGet<any>(`${this.financeBase}/employees`, params, options).pipe(
      map((res) => this.normalizePage(res, (item) => this.normalizeEmployeeBalance(item))),
    );
  }

  // ==================== SETTLEMENT PREVIEW & CONFIRMATION ====================

  previewSettlement(
    selection: ParkingSettlementSelection,
    options: FinanceRequestOptions = { skipErrorToast: true },
  ): Observable<ParkingSettlementPreview> {
    const employeeUserId = String(selection?.employeeUserId ?? '').trim();
    const items = this.deduplicateParkingKeys(selection?.items ?? []);

    if (!employeeUserId || items.length === 0 || items.length > MAX_PARKING_SETTLEMENT_ITEMS) {
      return throwError(
        () =>
          new Error(
            'Invalid parking settlement selection: choose 1 to 100 distinct items for one employee.',
          ),
      );
    }

    const body: ParkingSettlementSelection = { employeeUserId, items };
    return this.requestPost<any>(
      `${this.financeBase}/settlements/preview`,
      body,
      options,
    ).pipe(map((res) => this.normalizePreview(res)));
  }

  confirmSettlement(
    confirmation: ParkingSettlementConfirmation,
    options: FinanceRequestOptions = { skipErrorToast: true },
  ): Observable<ParkingSettlementReceipt> {
    const requestId = String(confirmation?.requestId ?? '').trim();
    const employeeUserId = String(confirmation?.employeeUserId ?? '').trim();
    const items = this.deduplicateParkingKeys(confirmation?.items ?? []);
    const expectedTotalAmount = confirmation?.expectedTotalAmount;

    if (
      !requestId ||
      !employeeUserId ||
      items.length === 0 ||
      items.length > MAX_PARKING_SETTLEMENT_ITEMS ||
      !isPositiveMoney(expectedTotalAmount)
    ) {
      return throwError(
        () =>
          new Error(
            'Invalid parking settlement confirmation payload: nonempty requestId, employeeUserId, 1-100 items, and positive decimal(18,2) expectedTotalAmount are required.',
          ),
      );
    }

    const body: ParkingSettlementConfirmation = {
      requestId,
      employeeUserId,
      items,
      expectedTotalAmount: Number(expectedTotalAmount.toFixed(2)),
    };

    return this.requestPost<any>(`${this.financeBase}/settlements`, body, options).pipe(
      map((res) => this.normalizeReceipt(res)),
    );
  }

  // ==================== SETTLEMENT HISTORY & RECOVERY ====================

  getSettlements(
    filter: FinanceFilter = {},
    options: FinanceRequestOptions = {},
  ): Observable<ParkingSettlementHistory> {
    const validationErr = this.validateFilterError(filter);
    if (validationErr) return throwError(() => validationErr);

    const params = this.buildBaseFilterParams(filter);
    return this.requestGet<any>(`${this.financeBase}/settlements`, params, options).pipe(
      map((res) => this.normalizeHistory(res)),
    );
  }

  getSettlementById(
    settlementId: string,
    options: FinanceRequestOptions = {},
  ): Observable<ParkingSettlementReceipt> {
    const id = String(settlementId ?? '').trim();
    if (!id) return throwError(() => new Error('Settlement ID is required.'));

    return this.requestGet<any>(
      `${this.financeBase}/settlements/${encodeURIComponent(id)}`,
      new HttpParams(),
      options,
    ).pipe(map((res) => this.normalizeReceipt(res)));
  }

  getSettlementByRequestId(
    requestId: string,
    options: FinanceRequestOptions = { skipErrorToast: true },
  ): Observable<ParkingSettlementReceipt> {
    const id = String(requestId ?? '').trim();
    if (!id) return throwError(() => new Error('Request ID is required.'));

    return this.requestGet<any>(
      `${this.financeBase}/settlements/by-request/${encodeURIComponent(id)}`,
      new HttpParams(),
      options,
    ).pipe(map((res) => this.normalizeReceipt(res)));
  }

  // ==================== HTTP TRANSPORT HELPERS ====================

  private requestGet<T>(
    url: string,
    params: HttpParams,
    options: FinanceRequestOptions,
  ): Observable<T> {
    const explicitToken = options.token?.trim();
    if (explicitToken) {
      return this.rawHttp.get<T>(url, {
        params,
        headers: this.authHeaders(explicitToken),
      });
    }

    const context = options.skipErrorToast
      ? new HttpContext().set(SKIP_ERROR_TOAST, true)
      : undefined;
    return this.http.get<T>(url, { params, context });
  }

  private requestPost<T>(
    url: string,
    body: unknown,
    options: FinanceRequestOptions,
  ): Observable<T> {
    const explicitToken = options.token?.trim();
    if (explicitToken) {
      return this.rawHttp.post<T>(url, body, {
        headers: this.authHeaders(explicitToken),
      });
    }

    const context = options.skipErrorToast
      ? new HttpContext().set(SKIP_ERROR_TOAST, true)
      : undefined;
    return this.http.post<T>(url, body, { context });
  }

  private languageHeaders(): HttpHeaders {
    return new HttpHeaders().set('Accept-Language', this.i18n.current ?? 'ar');
  }

  private authHeaders(token: string): HttpHeaders {
    return this.languageHeaders().set('Authorization', `Bearer ${token}`);
  }

  // ==================== QUERY VALIDATION & PARAM BUILDERS ====================

  private validateFilterError(filter: FinanceFilter): Error | null {
    const range = validateFinanceDateRange(filter.from, filter.to);
    if (!range.valid) {
      return new Error(`Invalid finance date filter (${range.reason}).`);
    }

    const pageNumber = filter.pageNumber ?? 1;
    const pageSize = filter.pageSize ?? DEFAULT_FINANCE_PAGE_SIZE;

    if (!Number.isInteger(pageNumber) || pageNumber < 1) {
      return new Error('Page number must be an integer >= 1.');
    }
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_FINANCE_PAGE_SIZE) {
      return new Error(`Page size must be an integer between 1 and ${MAX_FINANCE_PAGE_SIZE}.`);
    }
    if (pageNumber * pageSize > MAX_INT32) {
      return new Error('Pagination offset exceeds 32-bit integer bounds.');
    }
    return null;
  }

  private buildBaseFilterParams(filter: FinanceFilter): HttpParams {
    const pageNumber = Math.max(1, Math.trunc(filter.pageNumber ?? 1));
    const pageSize = Math.min(
      MAX_FINANCE_PAGE_SIZE,
      Math.max(1, Math.trunc(filter.pageSize ?? DEFAULT_FINANCE_PAGE_SIZE)),
    );

    let params = new HttpParams()
      .set('pageNumber', String(pageNumber))
      .set('pageSize', String(pageSize));

    if (filter.employeeUserId?.trim()) {
      params = params.set('employeeUserId', filter.employeeUserId.trim());
    }
    if (filter.gateId?.trim()) {
      params = params.set('gateId', filter.gateId.trim());
    }
    if (filter.from?.trim()) {
      params = params.set('from', filter.from.trim());
    }
    if (filter.to?.trim()) {
      params = params.set('to', filter.to.trim());
    }
    return params;
  }

  private buildPaymentFilterParams(filter: FinancePaymentFilter): HttpParams {
    let params = this.buildBaseFilterParams(filter);
    if (filter.category) {
      params = params.set('category', filter.category);
    }
    return params;
  }

  private deduplicateParkingKeys(keys: FinancePaymentKey[]): FinancePaymentKey[] {
    const seen = new Set<string>();
    const result: FinancePaymentKey[] = [];
    for (const item of keys) {
      const category = this.normalizeParkingCategory(item?.category);
      const sourceRecordId = String(item?.sourceRecordId ?? '').trim();
      if (!category || !sourceRecordId) continue;
      const composite = `${category}:${sourceRecordId.toLowerCase()}`;
      if (seen.has(composite)) continue;
      seen.add(composite);
      result.push({ category, sourceRecordId });
    }
    return result;
  }

  // ==================== DTO NORMALIZERS ====================

  private normalizePage<T>(raw: any, mapItem: (item: any) => T): FinancePage<T> {
    const rows = this.arr(raw, 'data', 'Data');
    return {
      pageNumber: this.num(raw, 'pageNumber', 'PageNumber') || 1,
      pageSize: this.num(raw, 'pageSize', 'PageSize') || DEFAULT_FINANCE_PAGE_SIZE,
      totalItems: this.num(raw, 'totalItems', 'TotalItems'),
      totals: this.normalizeRevenue(raw?.totals ?? raw?.Totals ?? {}),
      data: rows.map(mapItem),
    };
  }

  private normalizeBreakdown(raw: any): FinanceBreakdown {
    return {
      baseCount: this.num(raw, 'baseCount', 'BaseCount'),
      baseAmount: this.num(raw, 'baseAmount', 'BaseAmount'),
      sanctionCount: this.num(raw, 'sanctionCount', 'SanctionCount'),
      sanctionAmount: this.num(raw, 'sanctionAmount', 'SanctionAmount'),
      membershipCount: this.num(raw, 'membershipCount', 'MembershipCount'),
      membershipAmount: this.num(raw, 'membershipAmount', 'MembershipAmount'),
      transactionCount: this.num(raw, 'transactionCount', 'TransactionCount'),
    };
  }

  private normalizeRevenue(raw: any): FinanceRevenue {
    return {
      ...this.normalizeBreakdown(raw),
      confirmedRevenue: this.num(raw, 'confirmedRevenue', 'ConfirmedRevenue'),
      settledRevenue: this.num(raw, 'settledRevenue', 'SettledRevenue'),
      unsettledRevenue: this.num(raw, 'unsettledRevenue', 'UnsettledRevenue'),
    };
  }

  private normalizeEmployeeBalance(raw: any): EmployeeBalance {
    return {
      ...this.normalizeBreakdown(raw),
      employeeUserId: this.nullableStr(raw, 'employeeUserId', 'EmployeeUserId'),
      gateId: this.nullableStr(raw, 'gateId', 'GateId'),
      totalAmount: this.num(raw, 'totalAmount', 'TotalAmount'),
    };
  }

  private normalizePaymentLine(raw: any): FinancePaymentLine {
    return {
      category: this.normalizeCategory(this.pick(raw, 'category', 'Category')),
      sourceRecordId: this.str(raw, 'sourceRecordId', 'SourceRecordId'),
      source: this.normalizePaymentSource(this.pick(raw, 'source', 'Source')),
      referenceId: this.str(raw, 'referenceId', 'ReferenceId'),
      amount: this.num(raw, 'amount', 'Amount'),
      employeeUserId: this.nullableStr(raw, 'employeeUserId', 'EmployeeUserId'),
      gateId: this.nullableStr(raw, 'gateId', 'GateId'),
      paymentConfirmedAtUtc: this.nullableStr(
        raw,
        'paymentConfirmedAtUtc',
        'PaymentConfirmedAtUtc',
      ),
      businessDate: this.nullableStr(raw, 'businessDate', 'BusinessDate'),
      legacyDate: this.bool(raw, 'legacyDate', 'LegacyDate'),
      pricingMode: this.normalizePricingMode(this.pick(raw, 'pricingMode', 'PricingMode')),
      settled: this.bool(raw, 'settled', 'Settled'),
      settlementId: this.nullableStr(raw, 'settlementId', 'SettlementId'),
      ambiguous: this.bool(raw, 'ambiguous', 'Ambiguous'),
    };
  }

  private normalizePaymentKey(raw: any): FinancePaymentKey {
    const category = this.normalizeParkingCategory(this.pick(raw, 'category', 'Category')) ?? 'Base';
    return {
      category,
      sourceRecordId: this.str(raw, 'sourceRecordId', 'SourceRecordId'),
    };
  }

  private normalizePreview(raw: any): ParkingSettlementPreview {
    return {
      employeeUserId: this.str(raw, 'employeeUserId', 'EmployeeUserId'),
      gateId: this.str(raw, 'gateId', 'GateId'),
      eligible: this.bool(raw, 'eligible', 'Eligible'),
      transactionCount: this.num(raw, 'transactionCount', 'TransactionCount'),
      totalAmount: this.num(raw, 'totalAmount', 'TotalAmount'),
      items: this.arr(raw, 'items', 'Items').map((item) => this.normalizePaymentLine(item)),
      unavailable: this.arr(raw, 'unavailable', 'Unavailable').map((k) =>
        this.normalizePaymentKey(k),
      ),
      alreadySettled: this.arr(raw, 'alreadySettled', 'AlreadySettled').map((k) =>
        this.normalizePaymentKey(k),
      ),
    };
  }

  private normalizeSettlementItem(raw: any): ParkingSettlementItem {
    const category = this.normalizeParkingCategory(this.pick(raw, 'category', 'Category')) ?? 'Base';
    return {
      category,
      sourceRecordId: this.str(raw, 'sourceRecordId', 'SourceRecordId'),
      ticketId: this.str(raw, 'ticketId', 'TicketId'),
      source: this.normalizeSettlementItemSource(this.pick(raw, 'source', 'Source')),
      amount: this.num(raw, 'amount', 'Amount'),
      paymentConfirmedAtUtc: this.nullableStr(
        raw,
        'paymentConfirmedAtUtc',
        'PaymentConfirmedAtUtc',
      ),
      pricingMode: this.normalizePricingMode(this.pick(raw, 'pricingMode', 'PricingMode')),
    };
  }

  private normalizeReceipt(raw: any): ParkingSettlementReceipt {
    return {
      settlementId: this.str(raw, 'settlementId', 'SettlementId'),
      requestId: this.str(raw, 'requestId', 'RequestId'),
      supervisorUserId: this.str(raw, 'supervisorUserId', 'SupervisorUserId'),
      employeeUserId: this.str(raw, 'employeeUserId', 'EmployeeUserId'),
      gateId: this.str(raw, 'gateId', 'GateId'),
      settledAtUtc: this.str(raw, 'settledAtUtc', 'SettledAtUtc'),
      businessDate: this.str(raw, 'businessDate', 'BusinessDate'),
      transactionCount: this.num(raw, 'transactionCount', 'TransactionCount'),
      totalAmount: this.num(raw, 'totalAmount', 'TotalAmount'),
      items: this.arr(raw, 'items', 'Items').map((item) => this.normalizeSettlementItem(item)),
    };
  }

  private normalizeHistory(raw: any): ParkingSettlementHistory {
    return {
      pageNumber: this.num(raw, 'pageNumber', 'PageNumber') || 1,
      pageSize: this.num(raw, 'pageSize', 'PageSize') || DEFAULT_FINANCE_PAGE_SIZE,
      totalItems: this.num(raw, 'totalItems', 'TotalItems'),
      totalAmount: this.num(raw, 'totalAmount', 'TotalAmount'),
      transactionCount: this.num(raw, 'transactionCount', 'TransactionCount'),
      data: this.arr(raw, 'data', 'Data').map((item) => this.normalizeReceipt(item)),
    };
  }

  private normalizeCategory(raw: unknown): PaymentCategory {
    const val = String(raw ?? '').trim().toLowerCase();
    if (val === 'sanction' || val === '2') return 'Sanction';
    if (val === 'membership' || val === '3') return 'Membership';
    return 'Base';
  }

  private normalizeParkingCategory(raw: unknown): ParkingPaymentCategory | null {
    const val = String(raw ?? '').trim().toLowerCase();
    if (val === 'base' || val === '1') return 'Base';
    if (val === 'sanction' || val === '2') return 'Sanction';
    return null;
  }

  private normalizePricingMode(raw: unknown): FinancePricingMode {
    if (raw === null || raw === undefined || raw === '') return null;
    const val = String(raw).trim().toLowerCase();
    if (val === 'enter' || val === 'entrance' || val === '0') return 'Enter';
    if (val === 'exit' || val === '1') return 'Exit';
    return null;
  }

  private normalizePaymentSource(raw: unknown): PaymentSourceRepresentation {
    const val = String(raw ?? '').trim().toLowerCase();
    if (val === 'pendingentry' || val === 'pendingentrypayment') return 'PendingEntry';
    if (val === 'archive' || val === 'ticketarchive') return 'Archive';
    if (val === 'sanction' || val === 'ticketexceedtransaction') return 'Sanction';
    if (val === 'membership') return 'Membership';
    return 'Ticket';
  }

  private normalizeSettlementItemSource(raw: unknown): SettlementItemSource {
    const val = String(raw ?? '').trim().toLowerCase();
    if (val === 'pendingentrypayment' || val === 'pendingentry') return 'PendingEntryPayment';
    if (val === 'ticketarchive' || val === 'archive') return 'TicketArchive';
    if (val === 'ticketexceedtransaction' || val === 'sanction') return 'TicketExceedTransaction';
    return 'Ticket';
  }

  // ==================== JWT HELPERS (ISOLATED FROM AUTH STORAGE) ====================

  private decodeJwtPayload(token: string): Record<string, any> | null {
    try {
      const payload = token.split('.')[1];
      if (!payload) return null;
      const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized.padEnd(
        normalized.length + ((4 - (normalized.length % 4)) % 4),
        '=',
      );
      return JSON.parse(atob(padded));
    } catch {
      return null;
    }
  }

  private extractUserIdFromPayload(payload: Record<string, any> | null): string | null {
    if (!payload) return null;
    const id =
      payload['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'] ??
      payload['nameid'] ??
      payload['sub'] ??
      payload['userId'] ??
      payload['UserId'] ??
      payload['id'] ??
      null;
    return id !== null && id !== undefined && String(id).trim() ? String(id).trim() : null;
  }

  private extractUserNameFromPayload(payload: Record<string, any> | null): string | null {
    if (!payload) return null;
    const explicitName =
      payload['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'] ??
      payload['unique_name'] ??
      payload['preferred_username'] ??
      payload['userName'] ??
      payload['UserName'] ??
      payload['name'] ??
      payload['Name'] ??
      null;
    if (explicitName && String(explicitName).trim()) {
      return String(explicitName).trim();
    }
    const sub = payload['sub'];
    if (sub && String(sub).trim() && !this.isUuidLike(String(sub).trim())) {
      return String(sub).trim();
    }
    return null;
  }

  private isUuidLike(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  }

  private extractRoleFromPayload(payload: Record<string, any> | null): string {
    if (!payload) return '';
    return String(
      payload['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'] ??
        payload['role'] ??
        payload['Role'] ??
        '',
    ).trim();
  }

  private extractGateIdFromPayload(payload: Record<string, any> | null): string | null {
    if (!payload) return null;
    const raw = payload['gateId'] ?? payload['GateId'] ?? payload['gate_id'] ?? null;
    if (raw === null || raw === undefined) return null;
    const str = String(raw).trim();
    return str.length > 0 ? str : null;
  }

  private extractPermissionsFromPayload(payload: Record<string, any> | null): string[] {
    if (!payload) return [];
    const raw =
      payload['permission'] ??
      payload['permissions'] ??
      payload['Permissions'] ??
      payload['http://schemas.microsoft.com/ws/2008/06/identity/claims/permission'] ??
      [];
    if (Array.isArray(raw)) {
      return raw.map((item) => String(item).trim()).filter(Boolean);
    }
    if (typeof raw === 'string' && raw.trim()) {
      return [raw.trim()];
    }
    return [];
  }

  private mergePermissions(primary?: string[] | null, secondary?: string[] | null): string[] {
    const merged = new Set<string>();
    for (const list of [primary ?? [], secondary ?? []]) {
      for (const perm of list) {
        const trimmed = String(perm ?? '').trim();
        if (trimmed) merged.add(trimmed);
      }
    }
    return Array.from(merged);
  }

  // ==================== PRIMITIVE FIELD EXTRACTORS ====================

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
    if (val === null || val === undefined || String(val).trim() === '') return null;
    return String(val).trim();
  }

  private num(source: any, ...keys: string[]): number {
    const val = this.pick(source, ...keys);
    const parsed = Number(val ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private bool(source: any, ...keys: string[]): boolean {
    const val = this.pick(source, ...keys);
    return val === true || val === 'true' || val === 1 || val === '1';
  }

  private arr(source: any, ...keys: string[]): any[] {
    const val = this.pick(source, ...keys);
    return Array.isArray(val) ? val : [];
  }
}
