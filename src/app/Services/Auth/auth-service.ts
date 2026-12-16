import { inject, Injectable, Injector } from '@angular/core';
import { HttpClient, HttpContext, HttpHeaders, HttpResponse } from '@angular/common/http';
import { SKIP_ERROR_TOAST } from '../../interceptors/Auth/error.interceptor';
import { Observable, catchError, of, tap } from 'rxjs';
import {
  GateDevicePeripheral,
  GateType,
  LoginFirstTimeCommand,
} from '../../Domain/Auth/auth.models';
import { ToastServices } from '../Toster/toast-services';
import { TicketsServices } from '../Tickets/tickets-services';
import { environment } from '../../Shared/environment/environment';

const TOKEN_KEY = 'auth_token';
const USER_KEY = 'auth_user';

export interface StoredUser {
  role: string;
  userName?: string | null;
  permissions?: string[];
  gateDevicePeripheral?: GateDevicePeripheral | null;
  gateId?: string | number | null;
}

export interface AuthResponse {
  token: string;
  roleName: string;
  permissions: string[];
  gateDevicePeripheral?: GateDevicePeripheral | null;
  gateId?: string | number | null;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private toast = inject(ToastServices);
  private injector = inject(Injector);
  // private ticketsService = inject(TicketsServices);
  private gateData: GateDevicePeripheral | null = null;
  private collectLoading = false;
  private unloadLogoutStarted = false;

  private get apiBase(): string {
    return `${environment.baseUrl}/auth`;
  }

  private get logoutEndpoint(): string {
    return `${this.apiBase}/Logout`;
  }

  // ================== STORAGE HELPERS ==================
  private storage(remember: boolean): Storage {
    return remember ? localStorage : sessionStorage;
  }

  private detectStorage(): Storage {
    if (localStorage.getItem(TOKEN_KEY)) return localStorage;
    if (sessionStorage.getItem(TOKEN_KEY)) return sessionStorage;
    return localStorage;
  }

  get token(): string | null {
    return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);
  }

  isLoggedIn(): boolean {
    const token = this.token;
    if (!token) return false;

    const payload = this.decodeJwtPayload(token);
    if (payload && typeof payload.exp === 'number') {
      const nowSeconds = Math.floor(Date.now() / 1000);
      if (payload.exp <= nowSeconds) {
        this.clearUserData();
        return false;
      }
    }

    return true;
  }

  // ================== LOGIN ==================
  login(body: any): Observable<AuthResponse> {
    const remember = !!body.remember;

    return this.http.post<AuthResponse>(`${this.apiBase}/login`, body).pipe(
      tap((res) => {
        // Clear any stale tokens or gate state from both storages before saving fresh session
        this.clearUserData();

        const store = this.storage(remember);
        store.setItem(TOKEN_KEY, res.token);

        const payload = this.decodeJwtPayload(res.token);
        const tokenGateId = this.extractGateIdFromPayload(payload);
        const resolvedGateId = res.gateId ?? tokenGateId ?? null;
        const resolvedPermissions = this.mergePermissions(
          res.permissions,
          this.extractPermissionsFromPayload(payload),
        );

        const loginUserName =
          String(body?.userName ?? body?.username ?? '').trim() || null;

        const user: StoredUser = {
          role: res.roleName || this.extractRoleFromPayload(payload) || '',
          userName: loginUserName,
          permissions: resolvedPermissions,
          gateDevicePeripheral: resolvedGateId ? (res.gateDevicePeripheral ?? null) : null,
          gateId: resolvedGateId,
        };
        store.setItem(USER_KEY, JSON.stringify(user));

        this.gateData = user.gateDevicePeripheral ?? null;
      }),
    );
  }

  // ================== LOGIN FIRST TIME ==================
  loginFirstTime(body: LoginFirstTimeCommand): Observable<HttpResponse<void>> {
    return this.http.post<void>(`${this.apiBase}/loginfirsttime`, body, {
      observe: 'response',
    });
  }

  // ================== CHECK GATE ==================
  checkGate(): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiBase}/CheckGate`, {}).pipe(
      tap((res) => {
        this.updateToken(res.token);

        const store = this.detectStorage();
        const current = this.getStoredUser();

        const updated: StoredUser = {
          role: res.roleName ?? current?.role ?? '',
          userName: current?.userName ?? null,
          permissions: res.permissions ?? current?.permissions ?? [],
          gateDevicePeripheral: res.gateDevicePeripheral ?? null,
          gateId: res.gateId ?? current?.gateId ?? null,
        };

        store.setItem(USER_KEY, JSON.stringify(updated));
        this.gateData = updated.gateDevicePeripheral ?? null;
      }),
    );
  }

  // ================== SELECT GATE ==================
  selectGate(gateId: string | number, gateType: GateType): Observable<AuthResponse> {
    const body = { gateId };

    return this.http.post<AuthResponse>(`${this.apiBase}/CheckGate`, body).pipe(
      tap((res) => {
        this.updateToken(res.token);

        const store = this.detectStorage();
        const current = this.getStoredUser();

        const updated: StoredUser = {
          role: res.roleName ?? current?.role ?? '',
          userName: current?.userName ?? null,
          permissions: res.permissions ?? current?.permissions ?? [],
          gateDevicePeripheral: res.gateDevicePeripheral ?? null,
          gateId: gateId,
        };

        store.setItem(USER_KEY, JSON.stringify(updated));
        this.gateData = updated.gateDevicePeripheral ?? null;
      }),
    );
  }

  // ================== TOKEN & USER ==================
  updateToken(token: string) {
    if (!token) return;
    const store = this.detectStorage();
    store.setItem(TOKEN_KEY, token);

    const payload = this.decodeJwtPayload(token);
    if (!payload) return;

    const current = this.getStoredUser();
    const role = this.extractRoleFromPayload(payload) || current?.role || '';
    const tokenPermissions = this.extractPermissionsFromPayload(payload);
    const permissions =
      tokenPermissions.length > 0 ? tokenPermissions : (current?.permissions ?? []);
    // Never inherit stale cached gateId into a token that carries no gateId claim
    const gateId = this.extractGateIdFromPayload(payload);

    const updated: StoredUser = {
      role: String(role),
      userName: current?.userName ?? null,
      permissions,
      gateDevicePeripheral: gateId ? (current?.gateDevicePeripheral ?? this.gateData ?? null) : null,
      gateId,
    };

    if (!gateId) {
      this.gateData = null;
    }

    store.setItem(USER_KEY, JSON.stringify(updated));
  }

  private extractRoleFromPayload(payload: any): string {
    if (!payload || typeof payload !== 'object') return '';
    return String(
      payload['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'] ??
        payload.role ??
        payload.Role ??
        '',
    ).trim();
  }

  private extractPermissionsFromPayload(payload: any): string[] {
    if (!payload || typeof payload !== 'object') return [];
    const raw =
      payload.permission ??
      payload.permissions ??
      payload.Permissions ??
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

  private extractGateIdFromPayload(payload: any): string | number | null {
    if (!payload || typeof payload !== 'object') return null;
    const raw = payload.gateId ?? payload.GateId ?? payload.gate_id ?? null;
    if (raw === null || raw === undefined) return null;
    const str = String(raw).trim();
    return str.length > 0 ? raw : null;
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

  private decodeJwtPayload(token: string): any | null {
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

  getStoredUser(): StoredUser | null {
    const raw = localStorage.getItem(USER_KEY) ?? sessionStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredUser;
    } catch {
      return null;
    }
  }

  get role(): string | null {
    const user = this.getStoredUser();
    if (user?.role) return user.role;
    const token = this.token;
    if (!token) return null;
    const roleFromToken = this.extractRoleFromPayload(this.decodeJwtPayload(token));
    return roleFromToken || null;
  }

  get permissions(): string[] {
    const userPerms = this.getStoredUser()?.permissions ?? [];
    const token = this.token;
    const tokenPerms = token ? this.extractPermissionsFromPayload(this.decodeJwtPayload(token)) : [];
    return this.mergePermissions(userPerms, tokenPerms);
  }

  hasPermission(permission: string): boolean {
    const target = String(permission ?? '').trim().toLowerCase();
    if (!target) return false;
    return this.permissions.some((p) => p.toLowerCase() === target);
  }

  hasAnyPermission(permissions: string[]): boolean {
    return permissions.some((p) => this.hasPermission(p));
  }

  hasAllPermissions(permissions: string[]): boolean {
    return permissions.every((p) => this.hasPermission(p));
  }

  get userId(): string | null {
    const token = this.token;
    if (!token) return null;
    const payload = this.decodeJwtPayload(token);
    if (!payload) return null;
    const id =
      payload['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier'] ??
      payload.nameid ??
      payload.sub ??
      payload.userId ??
      payload.UserId ??
      payload.id ??
      null;
    return id !== null && id !== undefined && String(id).trim() ? String(id).trim() : null;
  }

  get userName(): string | null {
    const token = this.token;
    const payload = token ? this.decodeJwtPayload(token) : null;
    const claimName =
      payload?.['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'] ||
      payload?.unique_name ||
      payload?.preferred_username ||
      payload?.userName ||
      payload?.UserName ||
      payload?.name ||
      payload?.Name ||
      null;
    if (claimName && String(claimName).trim()) {
      return String(claimName).trim();
    }

    const storedName = String(this.getStoredUser()?.userName ?? '').trim();
    if (storedName) {
      return storedName;
    }

    const sub = payload?.sub ? String(payload.sub).trim() : '';
    if (sub && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sub)) {
      return sub;
    }
    return null;
  }

  getTokenGateId(): string | number | null {
    const token = this.token;
    if (!token) return null;
    return this.extractGateIdFromPayload(this.decodeJwtPayload(token));
  }

  getGateData(): GateDevicePeripheral | null {
    if (this.gateData) return this.gateData;

    const user = this.getStoredUser();
    this.gateData = user?.gateDevicePeripheral ?? null;
    return this.gateData;
  }

  getGateId(): string | number | null {
    const tokenGateId = this.getTokenGateId();
    if (tokenGateId !== null) return tokenGateId;
    const user = this.getStoredUser();
    return user?.gateId ?? null;
  }

  hasGateScope(): boolean {
    const gateId = this.getGateId();
    return gateId !== null && gateId !== undefined && String(gateId).trim() !== '';
  }

  isGatelessSession(): boolean {
    return this.isLoggedIn() && !this.hasGateScope();
  }

  get canAccessMembershipSettlement(): boolean {
    return this.isSupervisor && this.hasPermission('SettleMemberships');
  }

  get canAccessParkingSettlement(): boolean {
    return this.isSupervisor && this.hasPermission('CollectTickets') && this.hasGateScope();
  }

  get canAccessFinanceReconciliation(): boolean {
    return this.role === 'Admin' && this.hasPermission('ViewMembershipFinance');
  }

  hasActiveGateSession(): boolean {
    return this.isLoggedIn() && this.hasGateScope();
  }

  updateGateData(gp: GateDevicePeripheral | null, gateId?: string | number | null) {
    this.gateData = gp;

    const store = this.detectStorage();
    const current = this.getStoredUser();

    const updated: StoredUser = {
      role: current?.role ?? '',
      userName: current?.userName ?? null,
      permissions: current?.permissions ?? [],
      gateDevicePeripheral: gp,
      gateId: gateId ?? current?.gateId ?? null,
    };

    store.setItem(USER_KEY, JSON.stringify(updated));
  }

  // Clear gate data (used when cashier needs to explicitly select a gate)
  clearGateData(): void {
    const store = this.detectStorage();
    const user = this.getStoredUser();
    if (!user) return;

    const updated = {
      ...user,
      gateId: null,
      gateDevicePeripheral: null,
    };

    this.gateData = null;
    store.setItem(USER_KEY, JSON.stringify(updated));
  }

  // ================== LOGOUT ==================
  logout(): Observable<void> {
    const token = this.token;
    const isAdmin = this.role === 'Admin';
    const hasGate = !!this.getGateId();

    if (!token || (!isAdmin && !hasGate)) {
      this.clearUserData();
      return of(void 0);
    }

    const headers = new HttpHeaders().set('Authorization', `Bearer ${token}`);
    const context = new HttpContext().set(SKIP_ERROR_TOAST, true);

    return this.http.post<void>(this.logoutEndpoint, {}, { headers, context }).pipe(
      catchError(() => of(void 0)),
      tap(() => this.clearUserData()),
    );
  }

  logoutOnPageExit(): void {
    if (this.unloadLogoutStarted || !this.hasActiveGateSession()) return;

    this.unloadLogoutStarted = true;
    const token = this.token;
    this.clearUserData();

    if (!token || typeof fetch !== 'function') return;

    void fetch(this.logoutEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
      keepalive: true,
    }).catch(() => void 0);
  }

  clearUserData() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);

    this.gateData = null;
  }

  get isSupervisor(): boolean {
    return this.role === 'Supervisor';
  }

  // ================== HELPER: GET MESSAGE FROM BACKEND ==================
  private getBackendMessage(response: any, fallback: string): string {
    if (!response || typeof response !== 'object') {
      return fallback;
    }

    const possibleKeys = ['message', 'Message', 'msg', 'detail', 'title', 'error'];

    for (const key of possibleKeys) {
      const value = (response as any)[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        return value;
      }
    }

    const errors = (response as any).errors;
    if (Array.isArray(errors) && errors.length > 0) {
      const first = errors[0];

      if (typeof first === 'string' && first.trim().length > 0) {
        return first;
      }

      if (first && typeof first === 'object') {
        if (typeof (first as any).description === 'string' && first.description.trim()) {
          return first.description;
        }
        if (typeof (first as any).message === 'string' && first.message.trim()) {
          return first.message;
        }
      }
    }

    return fallback;
  }

  // ================== COLLECT DAILY FOR GATE ==================
  collectDailyForGate() {
    if (this.collectLoading) return;
    this.collectLoading = true;

    // ✅ نحقن TicketsServices هنا بس → ما فيش Circular DI
    const ticketsService = this.injector.get(TicketsServices);

    ticketsService.collectEnterTickets().subscribe({
      next: (res: any) => {
        const total = res?.totalAmount ?? res?.total ?? res?.amount ?? null;

        const defaultMessage =
          total != null
            ? `تم تحصيل ${total} من هذه البوابة لليوم.`
            : 'تم تحصيل كل التذاكر لليوم لهذه البوابة.';

        const messageFromApi = this.getBackendMessage(res, defaultMessage);

        this.toast.success(messageFromApi);

        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);

        ticketsService.getTicketsForEntry(startOfDay.toISOString()).subscribe();
      },
      error: (err: any) => {
        console.error('collectDailyTickets error', err);
        this.collectLoading = false;
        this.toast.fromProblem(err);
      },
      complete: () => {
        this.collectLoading = false;
      },
    });
  }
}
