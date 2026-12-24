import { DestroyRef, inject, Injectable, NgZone } from '@angular/core';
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
  AuthResponse,
  GateDevicePeripheral,
  GateType,
  LoginFirstTimeCommand,
  LoginRequest,
} from '../../Domain/Auth/auth.models';
import { mergePermissions, readJwtClaims } from '../../Domain/Auth/jwt-claims';
import { ToastServices } from '../Toster/toast-services';
import { Router } from '@angular/router';
import { LanguageService } from '../i18n/language-service';
import { environment } from '../../Shared/environment/environment';

export const DASHBOARD_PERMISSIONS = [
  'ViewMembershipFinance',
  'GetTickets',
  'ReadMembershipHistory',
];
export const MEMBERSHIP_PERMISSIONS = [
  'ReadMemberships',
  'CreateMemberships',
  'UpdateMemberships',
  'RenewMemberships',
  'ReadMembershipHistory',
] as const;
const TOKEN_KEY = 'auth_token';
export const SESSION_KEY = 'npark_session_revision';
const USER_KEY = 'auth_user';
export const TAB_ID_KEY = 'npark_tab_id';
export const TAB_PRESENCE_CHANNEL = 'npark_tab_presence_v1';
const TAB_LOCK_PREFIX = 'npark-tab-owner:';
const DEFAULT_BROADCAST_CLAIM_TIMEOUT_MS = 120;

interface TabPresenceMessage {
  type: 'CLAIM_CHECK' | 'CLAIM_OCCUPIED';
  tabId: string;
  instanceId: string;
  targetInstanceId?: string;
}

export type TabOwnershipResult = 'claimed' | 'duplicated';

export interface StoredUser {
  role: string;
  userName?: string | null;
  permissions?: string[];
  gateDevicePeripheral?: GateDevicePeripheral | null;
  gateId?: string | number | null;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastServices);
  private readonly router = inject(Router);
  private readonly language = inject(LanguageService);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changed = new Subject<void>();
  readonly sessionChanged$ = this.changed.asObservable();
  private readonly instanceId = this.createId();
  private selecting = false;
  private version = 0;
  private currentTabId: string | null = null;
  private releaseLock?: () => void;
  private presenceChannel?: BroadcastChannel;
  private duplicatedSessionNotice = false;

  constructor() {
    this.destroyRef.onDestroy(() => this.releaseTabOwnership());
  }

  private get apiBase(): string {
    return `${environment.baseUrl}/auth`;
  }

  private get logoutEndpoint(): string {
    return `${this.apiBase}/Logout`;
  }

  private createId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      return Array.from(crypto.getRandomValues(new Uint32Array(4)))
        .map((part) => part.toString(16).padStart(8, '0'))
        .join('-');
    }
    return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
  }

  // ================== TAB-ISOLATED STORAGE HELPERS ==================
  get token(): string | null {
    return sessionStorage.getItem(TOKEN_KEY);
  }

  get tabId(): string | null {
    return this.currentTabId ?? sessionStorage.getItem(TAB_ID_KEY);
  }

  /**
   * Removes legacy shared authentication keys from localStorage on startup without
   * trusting them as active credentials and without invalidating unrelated tabs.
   */
  purgeLegacySharedAuth(): void {
    if (typeof localStorage === 'undefined') return;
    for (const key of [TOKEN_KEY, USER_KEY, SESSION_KEY]) {
      if (localStorage.getItem(key) !== null) {
        localStorage.removeItem(key);
      }
    }
  }

  /**
   * Claims exclusive ownership of this tab's sessionStorage tab ID.
   * - On refresh: the unloaded document released its lock/channel, so this tab reclaims its ID and preserves its session.
   * - On duplicate tab or opener copy: the original live tab still holds ownership, so this tab discards copied
   *   credentials locally WITHOUT calling POST /api/auth/Logout (protecting the original tab's gate occupancy).
   */
  async claimTabOwnership(options?: { broadcastTimeoutMs?: number }): Promise<TabOwnershipResult> {
    if (typeof window === 'undefined' || typeof sessionStorage === 'undefined') {
      return 'claimed';
    }

    const existingTabId = sessionStorage.getItem(TAB_ID_KEY);
    const hasCopiedCredentials =
      sessionStorage.getItem(TOKEN_KEY) !== null || sessionStorage.getItem(USER_KEY) !== null;

    if (!existingTabId) {
      const freshTabId = this.createId();
      this.activateTabOwnership(freshTabId);
      await this.tryAcquireWebLock(freshTabId, false);
      return 'claimed';
    }

    if (this.currentTabId === existingTabId && (this.releaseLock || this.presenceChannel)) {
      return 'claimed';
    }

    const lockResult = await this.tryAcquireWebLock(existingTabId);
    if (lockResult === false) {
      await this.handleDuplicatedTab(hasCopiedCredentials, false);
      return 'duplicated';
    }

    if (lockResult === true) {
      this.activateTabOwnership(existingTabId);
      return 'claimed';
    }

    // Fallback when navigator.locks is unavailable (e.g. non-secure HTTP LAN origin):
    // probe active tabs over BroadcastChannel before accepting copied credentials.
    if (hasCopiedCredentials) {
      const occupied = await this.probeChannelOccupancy(
        existingTabId,
        options?.broadcastTimeoutMs ?? DEFAULT_BROADCAST_CLAIM_TIMEOUT_MS,
      );
      if (occupied) {
        await this.handleDuplicatedTab(true, false);
        return 'duplicated';
      }
      this.activateTabOwnership(existingTabId);
      return 'claimed';
    }

    // No credentials to preserve and Web Locks unavailable: allocate a clean tab ID immediately.
    const freshTabId = this.createId();
    this.activateTabOwnership(freshTabId);
    return 'claimed';
  }

  releaseTabOwnership(): void {
    const release = this.releaseLock;
    this.releaseLock = undefined;
    release?.();
    if (this.presenceChannel) {
      this.presenceChannel.onmessage = null;
      this.presenceChannel.close();
      this.presenceChannel = undefined;
    }
    this.currentTabId = null;
  }

  hasDuplicatedSessionNotice(): boolean {
    return this.duplicatedSessionNotice;
  }

  consumeDuplicatedSessionNotice(): boolean {
    const current = this.duplicatedSessionNotice;
    this.duplicatedSessionNotice = false;
    return current;
  }

  private ensureTabId(): string {
    if (this.currentTabId) {
      if (sessionStorage.getItem(TAB_ID_KEY) !== this.currentTabId) {
        sessionStorage.setItem(TAB_ID_KEY, this.currentTabId);
      }
      return this.currentTabId;
    }
    const existing = sessionStorage.getItem(TAB_ID_KEY);
    if (existing) {
      this.currentTabId = existing;
      return existing;
    }
    const fresh = this.createId();
    this.currentTabId = fresh;
    sessionStorage.setItem(TAB_ID_KEY, fresh);
    return fresh;
  }

  private activateTabOwnership(tabId: string): void {
    this.currentTabId = tabId;
    sessionStorage.setItem(TAB_ID_KEY, tabId);
    this.attachPresenceChannel(tabId);
  }

  private async handleDuplicatedTab(
    hasCopiedCredentials: boolean,
    redirectToLogin: boolean,
  ): Promise<void> {
    this.releaseTabOwnership();
    const freshTabId = this.createId();
    if (hasCopiedCredentials) {
      this.duplicatedSessionNotice = true;
      // Clear copied credentials locally ONLY — never call /api/auth/Logout with copied JWT.
      this.clearUserData();
    }
    this.activateTabOwnership(freshTabId);
    await this.tryAcquireWebLock(freshTabId, false);
    if (redirectToLogin && hasCopiedCredentials) {
      this.zone.run(() => {
        void this.router.navigate(['/login'], {
          replaceUrl: true,
          queryParams: { duplicatedSession: 'true' },
        });
      });
    }
  }

  private tryAcquireWebLock(tabId: string, allowRetry = true): Promise<boolean | null> {
    if (typeof navigator === 'undefined' || typeof navigator.locks?.request !== 'function') {
      return Promise.resolve(null);
    }
    const attempt = () =>
      this.zone.runOutsideAngular(
        () =>
          new Promise<boolean>((resolve) => {
            let settled = false;
            const settle = (acquired: boolean) => {
              if (!settled) {
                settled = true;
                resolve(acquired);
              }
            };
            void navigator.locks
              .request(`${TAB_LOCK_PREFIX}${tabId}`, { ifAvailable: true }, (lock) => {
                if (!lock) {
                  settle(false);
                  return;
                }
                return new Promise<void>((release) => {
                  this.releaseLock = release;
                  settle(true);
                });
              })
              .catch(() => settle(false));
          }),
      );

    return attempt().then((acquired) => {
      if (acquired || !allowRetry) return acquired;
      return this.zone
        .runOutsideAngular(() => new Promise<void>((resolve) => window.setTimeout(resolve, 15)))
        .then(() => attempt());
    });
  }

  private probeChannelOccupancy(tabId: string, timeoutMs: number): Promise<boolean> {
    if (typeof BroadcastChannel === 'undefined') {
      return Promise.resolve(false);
    }
    return this.zone.runOutsideAngular(
      () =>
        new Promise<boolean>((resolve) => {
          let settled = false;
          const channel = new BroadcastChannel(TAB_PRESENCE_CHANNEL);
          const finish = (occupied: boolean) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            channel.onmessage = null;
            channel.close();
            resolve(occupied);
          };
          const timer = window.setTimeout(() => finish(false), Math.max(0, timeoutMs));
          channel.onmessage = (event: MessageEvent<TabPresenceMessage>) => {
            const msg = event.data;
            if (
              msg?.type === 'CLAIM_OCCUPIED' &&
              msg.tabId === tabId &&
              msg.targetInstanceId === this.instanceId
            ) {
              finish(true);
            }
          };
          const probe: TabPresenceMessage = {
            type: 'CLAIM_CHECK',
            tabId,
            instanceId: this.instanceId,
          };
          channel.postMessage(probe);
        }),
    );
  }

  private attachPresenceChannel(tabId: string): void {
    if (typeof BroadcastChannel === 'undefined') return;
    if (this.presenceChannel) {
      this.presenceChannel.onmessage = null;
      this.presenceChannel.close();
    }
    this.zone.runOutsideAngular(() => {
      const channel = new BroadcastChannel(TAB_PRESENCE_CHANNEL);
      channel.onmessage = (event: MessageEvent<TabPresenceMessage>) => {
        const msg = event.data;
        if (!msg || msg.tabId !== tabId || msg.instanceId === this.instanceId) return;
        if (msg.type === 'CLAIM_CHECK') {
          const reply: TabPresenceMessage = {
            type: 'CLAIM_OCCUPIED',
            tabId,
            instanceId: this.instanceId,
            targetInstanceId: msg.instanceId,
          };
          channel.postMessage(reply);
        } else if (msg.type === 'CLAIM_OCCUPIED' && msg.targetInstanceId === this.instanceId) {
          const hasCopied =
            sessionStorage.getItem(TOKEN_KEY) !== null || sessionStorage.getItem(USER_KEY) !== null;
          void this.handleDuplicatedTab(hasCopied, true);
        }
      };
      this.presenceChannel = channel;
    });
  }

  expiresAt(token: string): number {
    return readJwtClaims(token)?.expiresAt ?? 0;
  }

  isLoggedIn(): boolean {
    const token = this.token;
    return !!token && this.expiresAt(token) > Date.now();
  }

  activeToken(): string | null {
    const token = this.token;
    if (!token || this.expiresAt(token) > Date.now()) return token;
    this.expireSession(token);
    return null;
  }

  expireSession(token: string, returnUrl = this.router.url): void {
    if (token !== this.token) return;
    this.clearUserData();
    void this.router.navigate(['/login'], {
      replaceUrl: true,
      queryParams: { returnUrl, sessionExpired: 'true' },
    });
  }

  // ================== LOGIN ==================
  login({ userName, password }: LoginRequest & { remember?: boolean }): Observable<AuthResponse> {
    // Active credentials are stored strictly per tab in sessionStorage.
    // Shared localStorage persistence is disabled to prevent cross-tab session interference.
    return this.authorize({ userName, password }, userName);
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
        { gateId, gateType },
        this.getStoredUser()?.userName ?? this.userName,
      ).pipe(finalize(() => (this.selecting = false)));
    });
  }

  private authorize(
    request: LoginRequest | { gateId: string | number; gateType: GateType },
    userName: string | null,
  ): Observable<AuthResponse> {
    const gate = 'gateId' in request ? request : null;
    const action = gate ? 'CheckGate' : 'login';
    const body = gate ? { gateId: gate.gateId } : request;
    const version = this.version;
    const token = this.token;
    const revision = sessionStorage.getItem(SESSION_KEY);
    const previous = gate ? readJwtClaims(token) : null;
    return this.http
      .post<AuthResponse>(`${this.apiBase}/${action}`, body, {
        context: new HttpContext().set(SKIP_ERROR_TOAST, !!gate),
      })
      .pipe(
        filter(
          () =>
            version === this.version &&
            token === this.token &&
            revision === sessionStorage.getItem(SESSION_KEY),
        ),
        tap((res) => {
          const claims = readJwtClaims(res.token);
          if (!claims?.userId || claims.expiresAt <= Date.now()) {
            throw new Error('Invalid or expired authentication token');
          }
          const { gateId, userId, sessionId } = claims;
          if (
            (!gate && gateId !== null) ||
            (gate &&
              (userId !== previous?.userId ||
                (previous.sessionId && sessionId !== previous.sessionId) ||
                !gateId ||
                String(gateId).toLowerCase() !== String(gate.gateId).toLowerCase() ||
                Number(res.gateDevicePeripheral?.gateType) !== gate.gateType ||
                (res.gateId != null && String(res.gateId) !== String(gateId))))
          ) {
            throw new Error('Invalid authentication context');
          }
          const user: StoredUser = {
            role: res.roleName || claims.role || '',
            userName,
            permissions: mergePermissions(res.permissions, claims.permissions),
            gateDevicePeripheral: gateId ? (res.gateDevicePeripheral ?? null) : null,
            gateId,
          };
          this.removeCredentials();
          this.ensureTabId();
          sessionStorage.setItem(USER_KEY, JSON.stringify(user));
          sessionStorage.setItem(TOKEN_KEY, res.token);
          this.notifyChange();
        }),
      );
  }

  getStoredUser(): StoredUser | null {
    const raw = sessionStorage.getItem(USER_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredUser;
    } catch {
      return null;
    }
  }

  get role(): string | null {
    return this.getStoredUser()?.role || readJwtClaims(this.token)?.role || null;
  }

  get permissions(): string[] {
    return mergePermissions(
      this.getStoredUser()?.permissions,
      readJwtClaims(this.token)?.permissions,
    );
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
    return readJwtClaims(this.token)?.userId ?? null;
  }

  get userName(): string | null {
    return readJwtClaims(this.token)?.userName ?? this.getStoredUser()?.userName ?? null;
  }

  getGateData(): GateDevicePeripheral | null {
    const user = this.getStoredUser();
    const gateId = this.getGateId();
    return gateId && user?.gateId === gateId ? (user.gateDevicePeripheral ?? null) : null;
  }

  getGateId(): string | number | null {
    return readJwtClaims(this.token)?.gateId ?? null;
  }

  exitSession() {
    const claims = readJwtClaims(this.activeToken());
    if (
      !claims?.gateId ||
      !claims.userId ||
      !claims.sessionId ||
      this.getGateData()?.gateType !== GateType.Exit ||
      claims.role !== this.role
    )
      return null;
    const supervisor = claims.role === 'Supervisor';
    if (!supervisor && (claims.role !== 'ExitCashier' || !claims.occupancyId)) return null;
    const hasClaimPermission = (permission: string) =>
      claims.permissions.some((p) => p.toLowerCase() === permission.toLowerCase());
    const canRead = hasClaimPermission('GetTickets');
    const canSettle =
      supervisor &&
      hasClaimPermission('CollectTickets') &&
      hasClaimPermission('SettleMemberships');
    if (!canRead && !canSettle) return null;
    return {
      userId: claims.userId,
      gateId: String(claims.gateId),
      sessionId: claims.sessionId,
      occupancyId: claims.occupancyId,
      supervisor,
      canRead,
      canSettle,
    };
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

  get canAccessOfficeMembershipSettlement(): boolean {
    return this.canAccessMembershipSettlement && !this.hasGateScope();
  }

  get canAccessGateMembershipSettlement(): boolean {
    return false;
  }

  get canAccessUnifiedGateSettlement(): boolean {
    return (
      this.isSupervisor &&
      this.hasGateScope() &&
      this.hasPermission('CollectTickets') &&
      this.hasPermission('SettleMemberships')
    );
  }

  get canAccessGateMonitoring(): boolean {
    return this.isSupervisor && this.hasPermission('GetTickets');
  }

  get canAccessParkingSettlement(): boolean {
    return this.canAccessUnifiedGateSettlement;
  }

  get canAccessSupervisorReports(): boolean {
    return this.isSupervisor && this.hasPermission('CollectTickets') && this.hasGateScope();
  }

  get canReadMemberships(): boolean {
    return this.hasPermission('ReadMemberships');
  }

  get canCreateMemberships(): boolean {
    return this.hasPermission('CreateMemberships');
  }

  get canUpdateMemberships(): boolean {
    return this.hasPermission('UpdateMemberships');
  }

  get canRenewMemberships(): boolean {
    return this.hasPermission('RenewMemberships');
  }

  get canReadMembershipHistory(): boolean {
    return this.hasPermission('ReadMembershipHistory');
  }

  get hasAnyMembershipPermission(): boolean {
    return this.hasAnyPermission([...MEMBERSHIP_PERMISSIONS]);
  }

  hasActiveEntranceGateSession(): boolean {
    return (
      this.hasActiveGateSession() && Number(this.getGateData()?.gateType) === GateType.Entrance
    );
  }

  get canAccessMembershipManagement(): boolean {
    if (this.role === 'Admin') {
      return this.hasAnyMembershipPermission;
    }
    if (this.role === 'EntranceCashier') {
      return this.hasPermission('GenerateTicket') && this.hasAnyMembershipPermission;
    }
    return false;
  }

  get canViewDashboard(): boolean {
    return this.role === 'Admin' && this.hasAllPermissions(DASHBOARD_PERMISSIONS);
  }

  get adminHome(): string {
    return this.canViewDashboard
      ? '/overview'
      : this.canAccessFinanceReconciliation
        ? '/finance/reconciliation'
        : '/users/by-role';
  }

  get canAccessFinanceReconciliation(): boolean {
    return this.role === 'Admin' && this.hasPermission('ViewMembershipFinance');
  }

  hasActiveGateSession(): boolean {
    return this.isLoggedIn() && this.hasGateScope();
  }

  logout(): Observable<void> {
    const token = this.token;
    if (token && !this.activeToken()) return of(void 0);
    // Drop local access immediately in this tab only, even if the user reloads during logout.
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
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
  }

  private notifyChange(): void {
    const revision = this.createId();
    sessionStorage.setItem(SESSION_KEY, revision);
    this.version++;
    this.changed.next();
  }

  clearUserData(): void {
    this.removeCredentials();
    this.notifyChange();
  }

  get isSupervisor(): boolean {
    return this.role === 'Supervisor';
  }
}
