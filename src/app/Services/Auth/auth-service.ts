import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpContext, HttpHeaders, HttpResponse } from '@angular/common/http';
import { SKIP_ERROR_TOAST } from '../../interceptors/Auth/error.interceptor';
import {
  EMPTY,
  Observable,
  Subject,
  catchError,
  defer,
  filter,
  finalize,
  of,
  tap,
  timeout,
} from 'rxjs';
import {
  GateDevicePeripheral,
  GateType,
  LoginFirstTimeCommand,
} from '../../Domain/Auth/auth.models';
import { ToastServices } from '../Toster/toast-services';
import { Router } from '@angular/router';
import { LanguageService } from '../i18n/language-service';
import { environment } from '../../Shared/environment/environment';

const TOKEN_KEY = 'auth_token';
export const SESSION_KEY = 'npark_session_revision';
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
  private readonly router = inject(Router);
  private readonly language = inject(LanguageService);
  private readonly changed = new Subject<void>();
  readonly sessionChanged$ = this.changed.asObservable();
  private selecting = false;
  private version = 0;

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
    if (!payload) return false;
    if (typeof payload.exp === 'number') {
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

    return this.authorize(
      'login',
      body,
      this.storage(remember),
      String(body.userName ?? body.username ?? '').trim() || null,
    );
  }

  // ================== LOGIN FIRST TIME ==================
  loginFirstTime(body: LoginFirstTimeCommand): Observable<HttpResponse<void>> {
    return this.http.post<void>(`${this.apiBase}/loginfirsttime`, body, {
      observe: 'response',
    });
  }

  selectGate(gateId: string | number, gateType: GateType): Observable<AuthResponse> {
    return defer(() => {
      if (this.selecting || !this.token || !String(gateId).trim()) return EMPTY;
      this.selecting = true;
      return this.authorize(
        'CheckGate',
        { gateId },
        this.detectStorage(),
        this.getStoredUser()?.userName ?? this.userName,
        gateType,
      ).pipe(finalize(() => (this.selecting = false)));
    });
  }

  private authorize(
    action: 'login' | 'CheckGate',
    body: { gateId?: string | number },
    store: Storage,
    userName: string | null,
    gateType?: GateType,
  ): Observable<AuthResponse> {
    const version = this.version;
    const token = this.token;
    const revision = localStorage.getItem(SESSION_KEY);
    const userId = this.userId;
    return this.http
      .post<AuthResponse>(`${this.apiBase}/${action}`, body, {
        context: new HttpContext().set(SKIP_ERROR_TOAST, action === 'CheckGate'),
      })
      .pipe(
        filter(
          () =>
            version === this.version &&
            token === this.token &&
            revision === localStorage.getItem(SESSION_KEY),
        ),
        tap((res) => {
          const payload = this.decodeJwtPayload(res.token);
          const gateId = this.extractGateIdFromPayload(payload);
          if (
            !payload ||
            (payload.exp != null && payload.exp <= Date.now() / 1000) ||
            (action === 'CheckGate' &&
              (!gateId ||
                !userId ||
                this.extractUserId(payload) !== userId ||
                String(gateId).toLowerCase() !== String(body.gateId).toLowerCase() ||
                Number(res.gateDevicePeripheral?.gateType) !== gateType ||
                (res.gateId != null && String(res.gateId) !== String(gateId))))
          ) {
            throw new Error('Invalid authentication context');
          }
          const user: StoredUser = {
            role: res.roleName || this.extractRoleFromPayload(payload),
            userName,
            permissions: this.mergePermissions(
              res.permissions,
              this.extractPermissionsFromPayload(payload),
            ),
            gateDevicePeripheral: gateId ? (res.gateDevicePeripheral ?? null) : null,
            gateId,
          };
          this.removeCredentials();
          store.setItem(USER_KEY, JSON.stringify(user));
          store.setItem(TOKEN_KEY, res.token);
          this.notifyChange();
        }),
      );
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
      const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  }

  getStoredUser(): StoredUser | null {
    const raw = this.detectStorage().getItem(USER_KEY);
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
    const tokenPerms = token
      ? this.extractPermissionsFromPayload(this.decodeJwtPayload(token))
      : [];
    return this.mergePermissions(userPerms, tokenPerms);
  }

  hasPermission(permission: string): boolean {
    const target = String(permission ?? '')
      .trim()
      .toLowerCase();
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
    return this.extractUserId(this.decodeJwtPayload(token));
  }

  private extractUserId(payload: any): string | null {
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
    const user = this.getStoredUser();
    const gateId = this.getGateId();
    return gateId && user?.gateId === gateId ? (user.gateDevicePeripheral ?? null) : null;
  }

  getGateId(): string | number | null {
    return this.getTokenGateId();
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

  logout(): Observable<void> {
    const token = this.token;
    // Drop local access immediately, even if the user reloads during logout.
    this.clearUserData();
    void this.router.navigate(['/login'], { replaceUrl: true });
    if (!token) return of(void 0);
    return this.http
      .post<void>(
        this.logoutEndpoint,
        {},
        {
          headers: new HttpHeaders().set('Authorization', `Bearer ${token}`),
          context: new HttpContext().set(SKIP_ERROR_TOAST, true),
        },
      )
      .pipe(
        timeout(10000),
        catchError(() => {
          this.toast.warn(
            this.language.isRTL()
              ? 'تم تسجيل الخروج محلياً. تعذر تأكيد تحرير البوابة.'
              : 'Signed out locally. Gate release could not be confirmed.',
          );
          return of(void 0);
        }),
      );
  }

  private removeCredentials(): void {
    // Pre-upgrade records contained plate and card details and only a username as owner.
    sessionStorage.removeItem('npark_active_entry_request_v1');
    sessionStorage.removeItem('npark_unresolved_entry_submission_v1');
    sessionStorage.removeItem('npark_entry_print_recovery_v1');
    for (const store of [sessionStorage, localStorage]) {
      store.removeItem(TOKEN_KEY);
      store.removeItem(USER_KEY);
    }
  }

  private notifyChange(): void {
    const revision = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    sessionStorage.setItem(SESSION_KEY, revision);
    localStorage.setItem(SESSION_KEY, revision);
    this.version++;
    this.changed.next();
  }

  clearUserData(): void {
    this.removeCredentials();
    this.notifyChange();
  }

  syncOtherTab(): boolean {
    const revision = localStorage.getItem(SESSION_KEY);
    if (revision === sessionStorage.getItem(SESSION_KEY)) return false;
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
    if (revision) sessionStorage.setItem(SESSION_KEY, revision);
    else sessionStorage.removeItem(SESSION_KEY);
    this.version++;
    this.changed.next();
    return true;
  }

  get isSupervisor(): boolean {
    return this.role === 'Supervisor';
  }
}
