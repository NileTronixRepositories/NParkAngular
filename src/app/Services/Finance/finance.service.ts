import type { BalanceRow, DashboardResponse, Money } from '../../Domain/DashboardV2/contracts';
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
import { AuthResponse, GateType } from '../../Domain/Auth/auth.models';
import { mergePermissions, readJwtClaims } from '../../Domain/Auth/jwt-claims';
import {
  ConfirmGateSettlementRequest,
  DEFAULT_FINANCE_PAGE_SIZE,
  EmployeeBalance,
  GateCategoryTotals,
  GateEmployeeBalance,
  GateOutstandingBalance,
  GatePayment,
  GateSettlementHistory,
  GateSettlementItem,
  GateSettlementPaymentLine,
  GateSettlementPreview,
  GateSettlementReceipt,
  FinanceFilter,
  FinancePage,
  FinancePaymentFilter,
  FinancePaymentKey,
  FinancePaymentLine,
  FinancePricingMode,
  MAX_FINANCE_EXPLORER_SPAN_DAYS,
  MAX_FINANCE_PAGE_SIZE,
  MAX_INT32,
  MAX_PARKING_SETTLEMENT_ITEMS,
  MembershipAction,
  ParkingPaymentCategory,
  ParkingSettlementConfirmation,
  ParkingSettlementHistory,
  ParkingSettlementItem,
  ParkingSettlementPreview,
  ParkingSettlementReceipt,
  ParkingSettlementSelection,
  PaymentCategory,
  PaymentSourceRepresentation,
  SettlementExplorerFilter,
  SettlementExplorerLineRow,
  SettlementExplorerPage,
  SettlementExplorerReceiptRow,
  SettlementExplorerView,
  SettlementItemSource,
  TemporarySupervisorSession,
  isPositiveMoney,
  sumMoneyAmounts,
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
    const userName = String(credentials?.userName ?? '').trim();
    const password = String(credentials?.password ?? '');
    const gateNumber = Number(credentials?.gateNumber);
    const gateType = Number(credentials?.gateType) as GateType;

    if (
      !userName ||
      userName.length > 100 ||
      !password ||
      !Number.isFinite(gateNumber) ||
      gateNumber <= 0 ||
      (gateType !== GateType.Entrance && gateType !== GateType.Exit)
    ) {
      return throwError(() => new Error('Invalid temporary supervisor login input.'));
    }

    const body = {
      userName,
      password,
      gateType,
      gateNumber,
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
          const claims = readJwtClaims(token);
          if (!claims?.userId || !claims.gateId || claims.expiresAt <= Date.now()) {
            throw new Error('Invalid supervisor session');
          }
          return {
            token,
            supervisorUserId: claims.userId,
            supervisorName: claims.userName || body.userName || null,
            gateId: String(claims.gateId),
            role: claims.role || res.roleName || '',
            expiresAt: claims.expiresAt,
            permissions: mergePermissions(res.permissions, claims.permissions),
          };
        }),
      );
  }

  // ==================== READ ENDPOINTS ====================

  getGateOutstandingBalance(
    gateId: string,
    pageNumber = 1,
    employeeUserId?: string,
    options: FinanceRequestOptions = { skipErrorToast: true },
  ): Observable<GateOutstandingBalance> {
    let params = new HttpParams()
      .set('gateId', gateId)
      .set('pageNumber', pageNumber)
      .set('pageSize', 25);
    if (employeeUserId) params = params.set('employeeUserId', employeeUserId);
    return this.requestGet<any>(
      `${this.financeBase}/gate-outstanding-balance`,
      params,
      { skipErrorToast: true, ...options },
    ).pipe(
      map((raw) => {
        const resGateId = this.str(raw, 'gateId', 'GateId');
        const employeesRaw = this.pick(raw, 'employees', 'Employees');
        const txRaw = this.pick(raw, 'transactions', 'Transactions');
        const txDataRaw = this.pick(txRaw, 'data', 'Data');
        if (
          resGateId.toLowerCase() !== gateId.toLowerCase() ||
          !Array.isArray(employeesRaw) ||
          !Array.isArray(txDataRaw) ||
          ![
            this.pick(raw, 'totalOutstandingAmount', 'TotalOutstandingAmount'),
            this.pick(raw, 'totalPaymentCount', 'TotalPaymentCount'),
            this.pick(raw, 'reviewAmount', 'ReviewAmount'),
            this.pick(raw, 'settlementEligibleAmount', 'SettlementEligibleAmount'),
            this.pick(txRaw, 'filteredOutstandingAmount', 'FilteredOutstandingAmount'),
            this.pick(txRaw, 'totalItems', 'TotalItems'),
          ].every((v) => typeof v === 'number' && Number.isFinite(v))
        ) {
          throw new Error('Invalid gate balance');
        }
        return this.normalizeGateOutstandingBalance(raw);
      }),
    );
  }

  // ==================== UNIFIED WHOLE-DRAWER GATE SETTLEMENT (WP H, I) ====================

  previewGateSettlement(
    options: FinanceRequestOptions = { skipErrorToast: true },
  ): Observable<GateSettlementPreview> {
    return this.requestPost<any>(
      `${this.financeBase}/gate-settlements/preview`,
      {},
      { skipErrorToast: true, ...options },
    ).pipe(map((res) => this.normalizeGateSettlementPreview(res)));
  }

  confirmGateSettlement(
    confirmation: ConfirmGateSettlementRequest,
    options: FinanceRequestOptions = { skipErrorToast: true },
  ): Observable<GateSettlementReceipt> {
    const requestId = String(confirmation?.requestId ?? '').trim();
    const snapshotToken = String(confirmation?.snapshotToken ?? '').trim();
    const expectedTotalAmount = confirmation?.expectedTotalAmount;

    if (!requestId || !snapshotToken || !isPositiveMoney(expectedTotalAmount)) {
      return throwError(
        () =>
          new Error(
            'Invalid gate settlement confirmation: requestId, snapshotToken, and positive expectedTotalAmount are required.',
          ),
      );
    }

    const body: ConfirmGateSettlementRequest = {
      requestId,
      expectedTotalAmount: Number(expectedTotalAmount.toFixed(2)),
      snapshotToken,
    };

    return this.requestPost<any>(
      `${this.financeBase}/gate-settlements`,
      body,
      { skipErrorToast: true, ...options },
    ).pipe(map((res) => this.normalizeGateSettlementReceipt(res)));
  }

  getGateSettlements(
    filter: Pick<FinanceFilter, 'pageNumber' | 'pageSize' | 'from' | 'to'> = {},
    options: FinanceRequestOptions = {},
  ): Observable<GateSettlementHistory> {
    const validationErr = this.validateFilterError(filter);
    if (validationErr) return throwError(() => validationErr);

    const params = this.buildBaseFilterParams({
      pageNumber: filter.pageNumber,
      pageSize: filter.pageSize,
      from: filter.from,
      to: filter.to,
    });
    return this.requestGet<any>(`${this.financeBase}/gate-settlements`, params, options).pipe(
      map((res) => this.normalizeGateSettlementHistory(res)),
    );
  }

  getGateSettlementById(
    id: string,
    options: FinanceRequestOptions = {},
  ): Observable<GateSettlementReceipt> {
    const trimmed = String(id ?? '').trim();
    if (!trimmed) return throwError(() => new Error('Gate settlement ID is required.'));

    return this.requestGet<any>(
      `${this.financeBase}/gate-settlements/${encodeURIComponent(trimmed)}`,
      new HttpParams(),
      options,
    ).pipe(map((res) => this.normalizeGateSettlementReceipt(res)));
  }

  getGateSettlementByRequestId(
    requestId: string,
    options: FinanceRequestOptions = { skipErrorToast: true },
  ): Observable<GateSettlementReceipt> {
    const trimmed = String(requestId ?? '').trim();
    if (!trimmed) return throwError(() => new Error('Request ID is required.'));

    return this.requestGet<any>(
      `${this.financeBase}/gate-settlements/by-request/${encodeURIComponent(trimmed)}`,
      new HttpParams(),
      { skipErrorToast: true, ...options },
    ).pipe(map((res) => this.normalizeGateSettlementReceipt(res)));
  }

  getUnsettledPayments(
    filter: FinancePaymentFilter = {},
    options: FinanceRequestOptions = {},
  ): Observable<FinancePage<FinancePaymentLine>> {
    return this.parkingPage<Money, FinancePaymentLine>(
      'payments/explorer',
      filter,
      options,
      (row) => ({
        sourceRecordId: row.sourceRecordId,
        category: row.category,
        referenceId: row.referenceId,
        source: row.source,
        amount: row.amount,
        employeeUserId: row.cashierId,
        gateId: row.paymentGateId,
        businessDate: row.businessDate,
        paymentConfirmedAtUtc: row.confirmedAtUtc,
        legacyDate: row.confirmedAtUtc == null,
        pricingMode: row.pricingMode,
        settled: row.settlementStatus !== 'Unsettled',
        settlementId: row.settlementId,
        ambiguous: row.ambiguous || row.unattributed || row.settlementStatus === 'Unresolved',
      }),
    );
  }

  getEmployeeBalances(
    filter: FinancePaymentFilter = {},
    options: FinanceRequestOptions = {},
  ): Observable<FinancePage<EmployeeBalance>> {
    return this.parkingPage<BalanceRow, EmployeeBalance>('balances', filter, options, (row) => ({
      ...row,
      employeeUserId: row.cashierId,
      gateId: row.paymentGateId,
      cashierName: row.cashierName ?? null,
      gateNumber: row.gateNumber ?? null,
    }));
  }

  private parkingPage<T, R>(
    path: 'payments/explorer' | 'balances',
    filter: FinancePaymentFilter,
    options: FinanceRequestOptions,
    adapt: (row: T) => R,
  ): Observable<FinancePage<R>> {
    const error = this.validateFilterError(filter, MAX_FINANCE_EXPLORER_SPAN_DAYS);
    if (error) return throwError(() => error);
    if (filter.category === 'Membership')
      return throwError(() => new Error('Use membership collection'));
    const { employeeUserId, gateId, category, ...page } = filter;
    const dated = !!(page.from || page.to);
    let params = this.buildBaseFilterParams(page).set('parkingOnly', true);
    if (path === 'balances') params = params.set('view', dated ? 'Period' : 'Current');
    if (dated || path === 'payments/explorer') params = params.set('settlementStatus', 'Unsettled');
    if (employeeUserId) params = params.set('cashierId', employeeUserId);
    if (gateId) params = params.set('paymentGateId', gateId);
    if (category) params = params.set('paymentCategory', category);
    return this.requestGet<DashboardResponse<T[]>>(
      `${this.financeBase}/${path}`,
      params,
      options,
    ).pipe(
      map((response) => {
        const { data, pagination, totals, metadata } = response;
        if (
          !pagination ||
          !totals ||
          !metadata ||
          metadata.dataStatus === 'Unavailable' ||
          (gateId &&
            (metadata.accessScope !== 'Gate' ||
              metadata.scopeGateId?.toLowerCase() !== gateId.toLowerCase())) ||
          !Array.isArray(data) ||
          !Number.isFinite(pagination.totalItems) ||
          !Number.isFinite(totals.unsettledAmount)
        )
          throw new Error('Invalid parking collection response');
        return { data: data.map(adapt), pagination, totals, metadata };
      }),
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
    return this.requestPost<any>(`${this.financeBase}/settlements/preview`, body, options).pipe(
      map((res) => this.normalizePreview(res)),
    );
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

  getSettlementExplorer<T = SettlementExplorerReceiptRow | SettlementExplorerLineRow>(
    filter: SettlementExplorerFilter = {},
    options: FinanceRequestOptions = { skipErrorToast: true },
  ): Observable<SettlementExplorerPage<T>> {
    const validationErr = this.validateFilterError(
      {
        from: filter.from,
        to: filter.to,
        pageNumber: filter.pageNumber,
        pageSize: filter.pageSize,
      },
      MAX_FINANCE_EXPLORER_SPAN_DAYS,
    );
    if (validationErr) return throwError(() => validationErr);

    const view: SettlementExplorerView = filter.view === 'Lines' ? 'Lines' : 'Receipts';
    const pageNumber = Math.max(1, Math.trunc(filter.pageNumber ?? 1));
    const pageSize = Math.min(
      MAX_FINANCE_PAGE_SIZE,
      Math.max(1, Math.trunc(filter.pageSize ?? DEFAULT_FINANCE_PAGE_SIZE)),
    );

    let params = new HttpParams()
      .set('view', view)
      .set('pageNumber', String(pageNumber))
      .set('pageSize', String(pageSize));

    if (typeof filter.parkingOnly === 'boolean') {
      params = params.set('parkingOnly', String(filter.parkingOnly));
    }
    if (filter.cashierId?.trim()) params = params.set('cashierId', filter.cashierId.trim());
    if (filter.paymentGateId?.trim()) {
      params = params.set('paymentGateId', filter.paymentGateId.trim());
    }
    if (filter.supervisorId?.trim()) params = params.set('supervisorId', filter.supervisorId.trim());
    if (filter.paymentCategory) params = params.set('paymentCategory', filter.paymentCategory);
    if (filter.settlementId?.trim()) params = params.set('settlementId', filter.settlementId.trim());
    if (filter.sourceRecordId?.trim()) {
      params = params.set('sourceRecordId', filter.sourceRecordId.trim());
    }
    if (filter.ticketId?.trim()) params = params.set('ticketId', filter.ticketId.trim());
    if (filter.from?.trim()) params = params.set('from', filter.from.trim());
    if (filter.to?.trim()) params = params.set('to', filter.to.trim());

    return this.requestGet<any>(`${this.financeBase}/settlements/explorer`, params, options).pipe(
      map((res): SettlementExplorerPage<T> => {
        const rows = this.arr(res, 'data', 'Data');
        const normalizedRows =
          view === 'Receipts'
            ? rows.map(
                (r): SettlementExplorerReceiptRow => ({
                  settlementId: this.str(r, 'settlementId', 'SettlementId'),
                  gateSettlementId: this.nullableStr(r, 'gateSettlementId', 'GateSettlementId'),
                  componentSettlementId: this.nullableStr(
                    r,
                    'componentSettlementId',
                    'ComponentSettlementId',
                  ),
                  settledAtUtc: this.nullableStr(r, 'settledAtUtc', 'SettledAtUtc'),
                  supervisorId: this.nullableStr(r, 'supervisorId', 'SupervisorId'),
                  lineCount: this.num(r, 'lineCount', 'LineCount'),
                  amount: this.num(r, 'amount', 'Amount'),
                  drillDown: r?.drillDown ?? r?.DrillDown ?? null,
                }),
              )
            : rows.map(
                (r): SettlementExplorerLineRow => ({
                  settlementId: this.nullableStr(r, 'settlementId', 'SettlementId'),
                  gateSettlementId: this.nullableStr(r, 'gateSettlementId', 'GateSettlementId'),
                  componentSettlementId: this.nullableStr(
                    r,
                    'componentSettlementId',
                    'ComponentSettlementId',
                  ),
                  settledAtUtc: this.nullableStr(r, 'settledAtUtc', 'SettledAtUtc'),
                  supervisorId: this.nullableStr(r, 'supervisorId', 'SupervisorId'),
                  cashierId: this.nullableStr(r, 'cashierId', 'CashierId'),
                  paymentGateId: this.nullableStr(r, 'paymentGateId', 'PaymentGateId'),
                  category: this.normalizeCategory(this.pick(r, 'category', 'Category')),
                  sourceRecordId: this.str(r, 'sourceRecordId', 'SourceRecordId'),
                  referenceId: this.nullableStr(r, 'referenceId', 'ReferenceId'),
                  amount: this.num(r, 'amount', 'Amount'),
                  businessDate: this.nullableStr(r, 'businessDate', 'BusinessDate'),
                  pricingMode: this.normalizePricingMode(this.pick(r, 'pricingMode', 'PricingMode')),
                }),
              );

        return {
          view,
          pagination: res?.pagination ?? { pageNumber, pageSize, totalItems: rows.length },
          totals: res?.totals ?? {},
          totalAmount: this.num(res, 'totalAmount', 'TotalAmount'),
          data: normalizedRows as T[],
          metadata: res?.metadata ?? {},
        };
      }),
    );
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

  private validateFilterError(filter: FinanceFilter, maxSpanDays?: number): Error | null {
    const range = validateFinanceDateRange(filter.from, filter.to, maxSpanDays);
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

  // ==================== UNIFIED GATE BALANCE & SETTLEMENT NORMALIZERS ====================

  private normalizeGateCategoryTotals(raw: any): GateCategoryTotals {
    const newMembershipAmount = this.num(raw, 'newMembershipAmount', 'NewMembershipAmount');
    const newMembershipCount = this.num(raw, 'newMembershipCount', 'NewMembershipCount');
    const renewalAmount = this.num(raw, 'renewalAmount', 'RenewalAmount');
    const renewalCount = this.num(raw, 'renewalCount', 'RenewalCount');
    const hasExplicitMembershipAmt =
      this.pick(raw, 'membershipAmount', 'MembershipAmount') !== undefined;
    const hasExplicitMembershipCnt =
      this.pick(raw, 'membershipCount', 'MembershipCount') !== undefined;

    return {
      baseAmount: this.num(raw, 'baseAmount', 'BaseAmount'),
      baseCount: this.num(raw, 'baseCount', 'BaseCount'),
      sanctionAmount: this.num(raw, 'sanctionAmount', 'SanctionAmount'),
      sanctionCount: this.num(raw, 'sanctionCount', 'SanctionCount'),
      membershipAmount: hasExplicitMembershipAmt
        ? this.num(raw, 'membershipAmount', 'MembershipAmount')
        : sumMoneyAmounts([newMembershipAmount, renewalAmount]),
      membershipCount: hasExplicitMembershipCnt
        ? this.num(raw, 'membershipCount', 'MembershipCount')
        : newMembershipCount + renewalCount,
      newMembershipAmount,
      newMembershipCount,
      renewalAmount,
      renewalCount,
      settlementEligibleCount: this.num(
        raw,
        'settlementEligibleCount',
        'SettlementEligibleCount',
      ),
      reviewCount: this.num(raw, 'reviewCount', 'ReviewCount'),
    };
  }

  private normalizeGateEmployeeBalance(raw: any): GateEmployeeBalance {
    return {
      ...this.normalizeGateCategoryTotals(raw),
      employeeUserId: this.nullableStr(raw, 'employeeUserId', 'EmployeeUserId'),
      employeeName: this.nullableStr(raw, 'employeeName', 'EmployeeName'),
      paymentCount: this.num(raw, 'paymentCount', 'PaymentCount'),
      outstandingAmount: this.num(raw, 'outstandingAmount', 'OutstandingAmount'),
      settlementEligibleAmount: this.num(
        raw,
        'settlementEligibleAmount',
        'SettlementEligibleAmount',
      ),
      reviewAmount: this.num(raw, 'reviewAmount', 'ReviewAmount'),
    };
  }

  private normalizeMembershipAction(raw: unknown): MembershipAction | null {
    if (raw === null || raw === undefined || raw === '') return null;
    const val = String(raw).trim().toLowerCase();
    if (val === 'creation' || val === 'new' || val === '1') return 'Creation';
    if (val === 'renewal' || val === 'renew' || val === '2') return 'Renewal';
    return null;
  }

  private normalizeGatePayment(raw: any): GatePayment {
    const source = this.normalizePaymentSource(this.pick(raw, 'source', 'Source'));
    const rawCat = this.pick(raw, 'category', 'Category');
    const category: PaymentCategory =
      rawCat !== undefined && rawCat !== null && String(rawCat).trim() !== ''
        ? this.normalizeCategory(rawCat)
        : source === 'Membership'
          ? 'Membership'
          : source === 'Sanction'
            ? 'Sanction'
            : 'Base';

    return {
      sourceRecordId: this.str(raw, 'sourceRecordId', 'SourceRecordId'),
      ticketId: this.nullableStr(raw, 'ticketId', 'TicketId'),
      entryRequestId: this.nullableStr(raw, 'entryRequestId', 'EntryRequestId'),
      ticketNumber: this.nullableStr(raw, 'ticketNumber', 'TicketNumber'),
      vehicleNumber: this.nullableStr(raw, 'vehicleNumber', 'VehicleNumber'),
      cardNumber: this.nullableStr(raw, 'cardNumber', 'CardNumber'),
      employeeUserId: this.nullableStr(raw, 'employeeUserId', 'EmployeeUserId'),
      employeeName: this.nullableStr(raw, 'employeeName', 'EmployeeName'),
      paymentGateId: this.str(raw, 'paymentGateId', 'PaymentGateId'),
      paymentConfirmedAtUtc: this.nullableStr(
        raw,
        'paymentConfirmedAtUtc',
        'PaymentConfirmedAtUtc',
      ),
      businessDate: this.nullableStr(raw, 'businessDate', 'BusinessDate'),
      legacyDate: this.bool(raw, 'legacyDate', 'LegacyDate'),
      amount: this.num(raw, 'amount', 'Amount'),
      pricingMode: this.nullableStr(raw, 'pricingMode', 'PricingMode'),
      category,
      source,
      lifecycleStatus: this.nullableStr(raw, 'lifecycleStatus', 'LifecycleStatus'),
      settled: this.bool(raw, 'settled', 'Settled'),
      ambiguous: this.bool(raw, 'ambiguous', 'Ambiguous'),
      settlementEligible: this.bool(raw, 'settlementEligible', 'SettlementEligible'),
      membershipId: this.nullableStr(raw, 'membershipId', 'MembershipId'),
      membershipTransactionId: this.nullableStr(
        raw,
        'membershipTransactionId',
        'MembershipTransactionId',
      ),
      membershipAction: this.normalizeMembershipAction(
        this.pick(raw, 'membershipAction', 'MembershipAction'),
      ),
      memberName: this.nullableStr(raw, 'memberName', 'MemberName'),
    };
  }

  private normalizeGateOutstandingBalance(raw: any): GateOutstandingBalance {
    const txRaw = this.pick(raw, 'transactions', 'Transactions') ?? {};
    return {
      ...this.normalizeGateCategoryTotals(raw),
      gateId: this.str(raw, 'gateId', 'GateId'),
      currency: this.str(raw, 'currency', 'Currency') || 'EGP',
      totalOutstandingAmount: this.num(raw, 'totalOutstandingAmount', 'TotalOutstandingAmount'),
      totalPaymentCount: this.num(raw, 'totalPaymentCount', 'TotalPaymentCount'),
      settlementEligibleAmount: this.num(
        raw,
        'settlementEligibleAmount',
        'SettlementEligibleAmount',
      ),
      reviewAmount: this.num(raw, 'reviewAmount', 'ReviewAmount'),
      employees: this.arr(raw, 'employees', 'Employees').map((e) =>
        this.normalizeGateEmployeeBalance(e),
      ),
      transactions: {
        pageNumber: this.num(txRaw, 'pageNumber', 'PageNumber') || 1,
        pageSize: this.num(txRaw, 'pageSize', 'PageSize') || DEFAULT_FINANCE_PAGE_SIZE,
        employeeUserId: this.nullableStr(txRaw, 'employeeUserId', 'EmployeeUserId'),
        totalItems: this.num(txRaw, 'totalItems', 'TotalItems'),
        filteredOutstandingAmount: this.num(
          txRaw,
          'filteredOutstandingAmount',
          'FilteredOutstandingAmount',
        ),
        data: this.arr(txRaw, 'data', 'Data').map((p) => this.normalizeGatePayment(p)),
      },
    };
  }

  private normalizeGateSettlementPreview(raw: any): GateSettlementPreview {
    const blockingRaw = this.arr(raw, 'blockingReasons', 'BlockingReasons');
    const blockingReasons = blockingRaw
      .map((item) =>
        typeof item === 'string'
          ? item
          : String(item?.message ?? item?.Message ?? item?.code ?? item?.Code ?? ''),
      )
      .filter((s) => s.trim().length > 0);

    return {
      ...this.normalizeGateCategoryTotals(raw),
      gateId: this.str(raw, 'gateId', 'GateId'),
      currency: this.str(raw, 'currency', 'Currency') || 'EGP',
      totalOutstandingAmount: this.num(raw, 'totalOutstandingAmount', 'TotalOutstandingAmount'),
      totalPaymentCount: this.num(
        raw,
        'totalPaymentCount',
        'TotalPaymentCount',
        'transactionCount',
        'TransactionCount',
      ),
      transactionCount: this.num(
        raw,
        'transactionCount',
        'TransactionCount',
        'totalPaymentCount',
        'TotalPaymentCount',
      ),
      settlementEligibleAmount: this.num(
        raw,
        'settlementEligibleAmount',
        'SettlementEligibleAmount',
      ),
      reviewAmount: this.num(raw, 'reviewAmount', 'ReviewAmount'),
      employees: this.arr(raw, 'employees', 'Employees').map((e) =>
        this.normalizeGateEmployeeBalance(e),
      ),
      canSettle: this.bool(raw, 'canSettle', 'CanSettle'),
      blockingReasons,
      snapshotToken: this.str(raw, 'snapshotToken', 'SnapshotToken'),
    };
  }

  private normalizeGateSettlementPaymentLine(raw: any): GateSettlementPaymentLine {
    const source = this.normalizePaymentSource(this.pick(raw, 'source', 'Source'));
    const rawCat = this.pick(raw, 'category', 'Category');
    const category: PaymentCategory =
      rawCat !== undefined && rawCat !== null && String(rawCat).trim() !== ''
        ? this.normalizeCategory(rawCat)
        : source === 'Membership'
          ? 'Membership'
          : source === 'Sanction'
            ? 'Sanction'
            : 'Base';

    return {
      category,
      sourceRecordId: this.str(raw, 'sourceRecordId', 'SourceRecordId'),
      source,
      ticketId: this.nullableStr(raw, 'ticketId', 'TicketId'),
      entryRequestId: this.nullableStr(raw, 'entryRequestId', 'EntryRequestId'),
      ticketNumber: this.nullableStr(raw, 'ticketNumber', 'TicketNumber'),
      vehicleNumber: this.nullableStr(raw, 'vehicleNumber', 'VehicleNumber'),
      cardNumber: this.nullableStr(raw, 'cardNumber', 'CardNumber'),
      membershipId: this.nullableStr(raw, 'membershipId', 'MembershipId'),
      membershipTransactionId: this.nullableStr(
        raw,
        'membershipTransactionId',
        'MembershipTransactionId',
      ),
      memberName: this.nullableStr(raw, 'memberName', 'MemberName'),
      employeeUserId: this.nullableStr(raw, 'employeeUserId', 'EmployeeUserId'),
      employeeName: this.nullableStr(raw, 'employeeName', 'EmployeeName'),
      paymentGateId: this.str(raw, 'paymentGateId', 'PaymentGateId'),
      paymentConfirmedAtUtc: this.nullableStr(
        raw,
        'paymentConfirmedAtUtc',
        'PaymentConfirmedAtUtc',
      ),
      businessDate: this.nullableStr(raw, 'businessDate', 'BusinessDate'),
      legacyDate: this.bool(raw, 'legacyDate', 'LegacyDate'),
      amount: this.num(raw, 'amount', 'Amount'),
      pricingMode: this.normalizePricingMode(this.pick(raw, 'pricingMode', 'PricingMode')),
      lifecycleStatus: this.nullableStr(raw, 'lifecycleStatus', 'LifecycleStatus'),
    };
  }

  private normalizeGateSettlementItem(raw: any): GateSettlementItem {
    const paymentRaw = this.pick(raw, 'payment', 'Payment') ?? raw ?? {};
    return {
      componentSettlementId: this.str(raw, 'componentSettlementId', 'ComponentSettlementId'),
      membershipAction: this.normalizeMembershipAction(
        this.pick(raw, 'membershipAction', 'MembershipAction') ??
          this.pick(paymentRaw, 'membershipAction', 'MembershipAction'),
      ),
      payment: this.normalizeGateSettlementPaymentLine(paymentRaw),
    };
  }

  private normalizeGateSettlementReceipt(raw: any): GateSettlementReceipt {
    return {
      ...this.normalizeGateCategoryTotals(raw),
      gateSettlementId: this.str(raw, 'gateSettlementId', 'GateSettlementId'),
      requestId: this.str(raw, 'requestId', 'RequestId'),
      gateId: this.str(raw, 'gateId', 'GateId'),
      supervisorUserId: this.str(raw, 'supervisorUserId', 'SupervisorUserId'),
      supervisorName: this.str(raw, 'supervisorName', 'SupervisorName'),
      settledAtUtc: this.str(raw, 'settledAtUtc', 'SettledAtUtc'),
      businessDate: this.str(raw, 'businessDate', 'BusinessDate'),
      currency: this.str(raw, 'currency', 'Currency') || 'EGP',
      totalAmount: this.num(raw, 'totalAmount', 'TotalAmount'),
      transactionCount: this.num(raw, 'transactionCount', 'TransactionCount'),
      employees: this.arr(raw, 'employees', 'Employees').map((e) =>
        this.normalizeGateEmployeeBalance(e),
      ),
      parkingSettlementIds: this.arr(raw, 'parkingSettlementIds', 'ParkingSettlementIds').map(
        (id) => String(id),
      ),
      membershipSettlementIds: this.arr(
        raw,
        'membershipSettlementIds',
        'MembershipSettlementIds',
      ).map((id) => String(id)),
      items: this.arr(raw, 'items', 'Items').map((item) =>
        this.normalizeGateSettlementItem(item),
      ),
    };
  }

  private normalizeGateSettlementHistory(raw: any): GateSettlementHistory {
    return {
      pageNumber: this.num(raw, 'pageNumber', 'PageNumber') || 1,
      pageSize: this.num(raw, 'pageSize', 'PageSize') || DEFAULT_FINANCE_PAGE_SIZE,
      totalItems: this.num(raw, 'totalItems', 'TotalItems'),
      totalAmount: this.num(raw, 'totalAmount', 'TotalAmount'),
      transactionCount: this.num(raw, 'transactionCount', 'TransactionCount'),
      data: this.arr(raw, 'data', 'Data').map((item) =>
        this.normalizeGateSettlementReceipt(item),
      ),
    };
  }

  // ==================== DTO NORMALIZERS ====================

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
    const category =
      this.normalizeParkingCategory(this.pick(raw, 'category', 'Category')) ?? 'Base';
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
    const category =
      this.normalizeParkingCategory(this.pick(raw, 'category', 'Category')) ?? 'Base';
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
    const val = String(raw ?? '')
      .trim()
      .toLowerCase();
    if (val === 'sanction' || val === '2') return 'Sanction';
    if (val === 'membership' || val === '3') return 'Membership';
    return 'Base';
  }

  private normalizeParkingCategory(raw: unknown): ParkingPaymentCategory | null {
    const val = String(raw ?? '')
      .trim()
      .toLowerCase();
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
    const val = String(raw ?? '')
      .trim()
      .toLowerCase();
    if (val === 'pendingentry' || val === 'pendingentrypayment') return 'PendingEntry';
    if (val === 'archive' || val === 'ticketarchive') return 'Archive';
    if (val === 'sanction' || val === 'ticketexceedtransaction') return 'Sanction';
    if (val === 'membership') return 'Membership';
    return 'Ticket';
  }

  private normalizeSettlementItemSource(raw: unknown): SettlementItemSource {
    const val = String(raw ?? '')
      .trim()
      .toLowerCase();
    if (val === 'pendingentrypayment' || val === 'pendingentry') return 'PendingEntryPayment';
    if (val === 'ticketarchive' || val === 'archive') return 'TicketArchive';
    if (val === 'ticketexceedtransaction' || val === 'sanction') return 'TicketExceedTransaction';
    return 'Ticket';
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
