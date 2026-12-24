import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { errorInterceptor } from '../../interceptors/Auth/error.interceptor';
import { tokenInterceptor } from '../../interceptors/Auth/token.interceptor';
import { authGuard } from '../../interceptors/Guard/auth.guard';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { environment } from '../../Shared/environment/environment';
import {
  AuthService,
  SESSION_KEY,
  TAB_ID_KEY,
  TAB_PRESENCE_CHANNEL,
} from './auth-service';
import { GateSessionLifecycleService } from './gate-session-lifecycle.service';
import { DashboardHubService } from '../OverView/dashboard-hub.service';
import { ScanHubService } from '../Gate/scan-hub.service';
import { LprSignalRService } from '../Gate/lpr-signalr.service';
import { TicketPrintService } from '../Print/ticket-print.service';
import { GateOperationStoreService } from '../Gate/gate-operation-store.service';
import { LocalHealthService } from '../Gate/local-health.service';

describe('AuthService (AUTH-FE-001 Tab-Isolated Authentication)', () => {
  let service: AuthService;
  let http: HttpTestingController;
  let expires: number;

  const jwt = (gateId?: string, claims: Record<string, unknown> = {}) =>
    'test.' +
    btoa(
      JSON.stringify({
        userId: 'cashier-id',
        sessionId: 'session-1',
        exp: expires,
        gateId,
        ...claims,
      }),
    ) +
    '.test';

  const response = (gateId?: string, overrides: Record<string, unknown> = {}) => ({
    roleName: 'EntranceCashier',
    token: jwt(gateId),
    permissions: ['GenerateTicket'],
    gateDevicePeripheral: gateId ? { gateNumber: 1, gateType: 1 } : null,
    ...overrides,
  });

  it('guards exit by JWT role, occupancy, gate type and permission', () => {
    const select = (
      role: string,
      gateType: number,
      permission: string | string[],
      occupancyId?: string,
    ) => {
      sessionStorage.setItem('auth_token', jwt('g1', { role, permission, occupancyId }));
      sessionStorage.setItem(
        'auth_user',
        JSON.stringify({ role, gateId: 'g1', gateDevicePeripheral: { gateType } }),
      );
      return TestBed.runInInjectionContext(() =>
        authGuard(
          { data: { mode: 'exit', sessionScope: 'gate' } } as any,
          { url: '/tickets/exit' } as any,
        ),
      );
    };
    expect(select('ExitCashier', 2, 'GetTickets', 'grant')).toBeTrue();
    expect(service.exitSession()?.occupancyId).toBe('grant');
    expect(select('ExitCashier', 1, 'GetTickets', 'grant')).not.toBeTrue();
    expect(select('ExitCashier', 2, 'GetTickets')).not.toBeTrue();
    expect(select('Supervisor', 2, 'GetTickets')).toBeTrue();
    expect(service.exitSession()?.canSettle).toBeFalse();
    // Missing SettleMemberships cannot settle whole drawer (WP G3)
    expect(select('Supervisor', 2, 'CollectTickets')).not.toBeTrue();
    expect(service.exitSession()).toBeNull();
    // Both CollectTickets and SettleMemberships enable whole-drawer exit settlement
    expect(select('Supervisor', 2, ['CollectTickets', 'SettleMemberships'])).not.toBeTrue();
    expect(service.exitSession()?.canSettle).toBeTrue();
    expect(select('ExitCashier', 2, 'gettickets', 'grant')).toBeTrue();
    expect(select('Supervisor', 2, ['collecttickets', 'settlememberships'])).not.toBeTrue();
    expect(service.exitSession()?.canSettle).toBeTrue();

    sessionStorage.setItem('auth_token', jwt('g2', { role: 'EntranceCashier', permission: 'GenerateTicket', occupancyId: 'grant' }));
    sessionStorage.setItem('auth_user', JSON.stringify({ role: 'EntranceCashier', gateId: 'g2', gateDevicePeripheral: { gateType: 2 } }));
    const wrongEntryGate = TestBed.runInInjectionContext(() =>
      authGuard({ data: { mode: 'entry', sessionScope: 'gate' } } as any, { url: '/tickets/entry' } as any),
    );
    expect(wrongEntryGate).not.toBeTrue();
  });

  it('clears cached operational session on 403 for exit operational endpoints for non-admin users', () => {
    sessionStorage.setItem('auth_token', jwt('g1', { role: 'ExitCashier', permission: 'GetTickets', occupancyId: 'grant' }));
    sessionStorage.setItem('auth_user', JSON.stringify({ role: 'ExitCashier', gateId: 'g1', gateDevicePeripheral: { gateType: 2 } }));
    const client = TestBed.inject(HttpClient);
    client.get(`${environment.baseUrl}/Ticket/TicketsInsideParkV2`).subscribe();
    http
      .expectOne(`${environment.baseUrl}/Ticket/TicketsInsideParkV2`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    expect(service.token).toBeNull();
    expect(TestBed.inject(Router).navigate).toHaveBeenCalled();
  });

  function login(remember = false, userName = 'operator', resOverrides: Record<string, unknown> = {}) {
    service.login({ userName, password: 'test-only', remember }).subscribe();
    const req = http.expectOne(`${environment.baseUrl}/auth/login`);
    expect(req.request.headers.has('Authorization')).toBeFalse();
    expect(req.request.body).toEqual({ userName, password: 'test-only' });
    req.flush(response(undefined, resOverrides));
  }

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    expires = Math.floor(Date.now() / 1000) + 3600;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([tokenInterceptor, errorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
  });

  afterEach(() => {
    service.releaseTabOwnership();
    http.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  for (const remember of [true, false]) {
    it(`stores credentials strictly in sessionStorage, selects once, reselects and logs out with current JWT (remember=${remember})`, () => {
      // Seed unrelated localStorage key to prove login/selectGate/logout never pollute or wipe localStorage
      localStorage.setItem('npark_fin_v2_base_payment_recovery_v1', JSON.stringify([{ ticketId: 't-1' }]));

      login(remember);
      // Remember Me must NEVER write active auth tokens or session revision to localStorage
      expect(sessionStorage.getItem('auth_token')).toBe(jwt());
      expect(localStorage.getItem('auth_token')).toBeNull();
      expect(localStorage.getItem('auth_user')).toBeNull();
      expect(localStorage.getItem(SESSION_KEY)).toBeNull();
      expect(sessionStorage.getItem(SESSION_KEY)).toBeTruthy();

      for (let n = 0; n < 2; n++) {
        service.selectGate('g1', 1).subscribe();
        service.selectGate('g2', 1).subscribe();
        const req = http.expectOne((r) => r.url.endsWith('/CheckGate'));
        expect(req.request.body).toEqual({ gateId: 'g1' });
        expect(req.request.headers.get('Authorization')).toBe('Bearer ' + service.token);
        req.flush(response('g1'));
        expect(sessionStorage.getItem('auth_token')).toBe(jwt('g1'));
        expect(localStorage.getItem('auth_token')).toBeNull();
        expect(service.getGateId()).toBe('g1');
        expect(service.getGateData()?.gateNumber).toBe(1);
        expect(service.userName).toBe('operator');
        expect(service.userId).toBe('cashier-id');
      }

      // Preserve authorized scoped recovery keys & preferences across logout
      sessionStorage.setItem('preference', 'keep');
      sessionStorage.setItem('npark_entry_v2:g1::cashier-id', JSON.stringify({ clientRequestId: 'cr-1' }));
      sessionStorage.setItem('npark_pending_exit_request_v1', JSON.stringify([{ requestId: 'ex-1' }]));
      // Pre-upgrade legacy keys are still cleaned up
      sessionStorage.setItem('npark_active_entry_request_v1', 'legacy');

      const stopDash = spyOn(TestBed.inject(DashboardHubService), 'stop').and.resolveTo();
      const stopScan = spyOn(TestBed.inject(ScanHubService), 'stop').and.resolveTo();
      const stopLpr = spyOn(TestBed.inject(LprSignalRService), 'stop').and.resolveTo();
      const clearPrint = spyOn(TestBed.inject(TicketPrintService), 'clearSession').and.callThrough();
      const resetOps = spyOn(TestBed.inject(GateOperationStoreService), 'resetSession').and.callThrough();
      void TestBed.inject(GateSessionLifecycleService).init();

      service.logout().subscribe();
      const logout = http.expectOne((r) => r.url.endsWith('/Logout'));
      expect(logout.request.body).toEqual({});
      expect(logout.request.headers.get('Authorization')).toBe('Bearer ' + jwt('g1'));
      if (remember) logout.flush(null, { status: 204, statusText: 'No Content' });
      else logout.error(new ProgressEvent('offline'));

      expect(sessionStorage.getItem('auth_token')).toBeNull();
      expect(sessionStorage.getItem('auth_user')).toBeNull();
      expect(sessionStorage.getItem('npark_active_entry_request_v1')).toBeNull();
      expect(sessionStorage.getItem('preference')).toBe('keep');
      expect(sessionStorage.getItem('npark_entry_v2:g1::cashier-id')).toContain('cr-1');
      expect(sessionStorage.getItem('npark_pending_exit_request_v1')).toContain('ex-1');
      expect(localStorage.getItem('npark_fin_v2_base_payment_recovery_v1')).toContain('t-1');
      expect(localStorage.getItem(SESSION_KEY)).toBeNull();
      expect(service.getGateData()).toBeNull();
      expect(service.isLoggedIn()).toBeFalse();
      expect(stopDash).toHaveBeenCalled();
      expect(stopScan).toHaveBeenCalled();
      expect(stopLpr).toHaveBeenCalled();
      expect(clearPrint).toHaveBeenCalled();
      expect(resetOps).toHaveBeenCalled();
    });
  }

  it('ignores shared localStorage auth keys and purges legacy keys safely on startup', () => {
    localStorage.setItem('auth_token', jwt('legacy-gate'));
    localStorage.setItem('auth_user', JSON.stringify({ role: 'Admin', userName: 'legacy' }));
    localStorage.setItem(SESSION_KEY, 'legacy-rev');

    // Without sessionStorage, AuthService must never fall back to localStorage
    expect(service.token).toBeNull();
    expect(service.getStoredUser()).toBeNull();
    expect(service.isLoggedIn()).toBeFalse();
    expect(service.activeToken()).toBeNull();

    // Migration removes legacy shared localStorage keys without touching an active sessionStorage tab
    login(false);
    service.purgeLegacySharedAuth();
    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(localStorage.getItem('auth_user')).toBeNull();
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(service.token).toBe(jwt());
    expect(service.isLoggedIn()).toBeTrue();
  });

  it('does not invalidate or disrupt this tab when localStorage changes from another tab', () => {
    login(false);
    void TestBed.inject(GateSessionLifecycleService).init();

    // Simulate another tab writing legacy/unrelated values to localStorage and firing storage events
    localStorage.setItem(SESSION_KEY, 'other-tab-revision');
    localStorage.setItem('auth_token', jwt('other-gate', { userId: 'other-cashier' }));
    window.dispatchEvent(new StorageEvent('storage', { key: SESSION_KEY, newValue: 'other-tab-revision' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'auth_token', newValue: 'other' }));
    window.dispatchEvent(new StorageEvent('storage', { key: null }));

    // Current tab session stays completely intact and sends its own JWT
    expect(service.token).toBe(jwt());
    expect(service.isLoggedIn()).toBeTrue();
    TestBed.inject(HttpClient).get(environment.baseUrl + '/Gate/GetAll').subscribe();
    const req = http.expectOne(environment.baseUrl + '/Gate/GetAll');
    expect(req.request.headers.get('Authorization')).toBe('Bearer ' + jwt());
    req.flush([]);
  });

  it('preserves authenticated session on refresh when reclaiming tab ownership', async () => {
    login(false);
    expect(await service.claimTabOwnership()).toBe('claimed');
    const originalTabId = service.tabId;
    expect(originalTabId).toBeTruthy();

    // Simulate document unload during page refresh (lock/channel released, sessionStorage preserved)
    service.releaseTabOwnership();
    expect(sessionStorage.getItem('auth_token')).toBe(jwt());
    expect(sessionStorage.getItem(TAB_ID_KEY)).toBe(originalTabId);

    // Reloaded document reclaims the same tabId cleanly and preserves its session
    expect(await service.claimTabOwnership()).toBe('claimed');
    expect(service.tabId).toBe(originalTabId);
    expect(service.token).toBe(jwt());
    expect(service.isLoggedIn()).toBeTrue();
    expect(service.hasDuplicatedSessionNotice()).toBeFalse();
  });

  it('discards copied credentials on duplicated tab via Web Locks WITHOUT calling /Logout', async () => {
    if (typeof navigator === 'undefined' || typeof navigator.locks?.request !== 'function') {
      pending('Web Locks API not available in this test runner');
      return;
    }

    const sharedTabId = 'tab-original-live';
    sessionStorage.setItem(TAB_ID_KEY, sharedTabId);
    sessionStorage.setItem('auth_token', jwt('g1'));
    sessionStorage.setItem(
      'auth_user',
      JSON.stringify({
        role: 'EntranceCashier',
        userName: 'operator',
        permissions: ['GenerateTicket'],
        gateId: 'g1',
        gateDevicePeripheral: { gateNumber: 1, gateType: 1 },
      }),
    );

    // Simulate Tab A holding the Web Lock while Tab B boots with copied sessionStorage
    let releaseOriginalTabLock!: () => void;
    const originalLockHeld = new Promise<void>((resolve) => {
      void navigator.locks.request(
        `npark-tab-owner:${sharedTabId}`,
        { ifAvailable: true },
        (lock) => {
          expect(lock).not.toBeNull();
          resolve();
          return new Promise<void>((release) => {
            releaseOriginalTabLock = release;
          });
        },
      );
    });
    await originalLockHeld;

    try {
      const outcome = await service.claimTabOwnership();
      expect(outcome).toBe('duplicated');
      // Must clear copied credentials locally and rotate tabId
      expect(service.token).toBeNull();
      expect(service.getStoredUser()).toBeNull();
      expect(service.isLoggedIn()).toBeFalse();
      expect(service.tabId).not.toBe(sharedTabId);
      expect(service.hasDuplicatedSessionNotice()).toBeTrue();

      // CRITICAL: MUST NOT call POST /api/auth/Logout (would release Tab A's backend gate occupancy!)
      http.expectNone((r) => r.url.endsWith('/Logout'));

      // authGuard redirects duplicated tab cleanly to /login?duplicatedSession=true
      const allowed = TestBed.runInInjectionContext(() =>
        authGuard({ data: { roles: ['EntranceCashier'] } } as any, { url: '/tickets/entry' } as any),
      );
      expect(allowed).toBeFalse();
      expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/login'], {
        replaceUrl: true,
        queryParams: { duplicatedSession: 'true' },
      });
    } finally {
      releaseOriginalTabLock();
    }
  });

  it('discards copied credentials on duplicated tab via BroadcastChannel fallback when Web Locks are unavailable', async () => {
    if (typeof BroadcastChannel === 'undefined') {
      pending('BroadcastChannel not available in this test runner');
      return;
    }

    const sharedTabId = 'tab-lan-http-original';
    sessionStorage.setItem(TAB_ID_KEY, sharedTabId);
    sessionStorage.setItem('auth_token', jwt('g1'));
    sessionStorage.setItem('auth_user', JSON.stringify({ role: 'EntranceCashier', gateId: 'g1' }));

    // Simulate non-secure HTTP LAN environment where Web Locks API returns null (unavailable)
    spyOn<any>(service, 'tryAcquireWebLock').and.resolveTo(null);

    // Simulate Tab A actively listening on BroadcastChannel
    const originalTabChannel = new BroadcastChannel(TAB_PRESENCE_CHANNEL);
    originalTabChannel.onmessage = (event) => {
      if (event.data?.type === 'CLAIM_CHECK' && event.data?.tabId === sharedTabId) {
        originalTabChannel.postMessage({
          type: 'CLAIM_OCCUPIED',
          tabId: sharedTabId,
          instanceId: 'tab-a-instance',
          targetInstanceId: event.data.instanceId,
        });
      }
    };

    try {
      const outcome = await service.claimTabOwnership({ broadcastTimeoutMs: 100 });
      expect(outcome).toBe('duplicated');
      expect(service.token).toBeNull();
      expect(service.tabId).not.toBe(sharedTabId);
      expect(service.hasDuplicatedSessionNotice()).toBeTrue();
      http.expectNone((r) => r.url.endsWith('/Logout'));
    } finally {
      originalTabChannel.close();
    }
  });

  it('keeps the original session if gate selection changes cashier identity', () => {
    login();
    const error = jasmine.createSpy('invalid user');
    service.selectGate('g1', 1).subscribe({ error });
    http
      .expectOne((r) => r.url.endsWith('/CheckGate'))
      .flush({
        ...response('g1'),
        token: jwt('g1', { userId: 'other' }),
      });
    expect(error).toHaveBeenCalled();
    expect(service.token).toBe(jwt());
    expect(service.getGateId()).toBeNull();
  });

  it('rejects mismatched gate claims and ignores delayed CheckGate or login responses after logout', () => {
    login();
    service.selectGate('g1', 1).subscribe({ error: () => {} });
    http.expectOne((r) => r.url.endsWith('/CheckGate')).flush(response('g2'));
    expect(service.token).toBe(jwt());

    // Delayed CheckGate after logout
    service.selectGate('g1', 1).subscribe();
    const lateGate = http.expectOne((r) => r.url.endsWith('/CheckGate'));
    service.logout().subscribe();
    http.expectOne((r) => r.url.endsWith('/Logout')).flush(null);
    lateGate.flush(response('g1'));
    expect(service.token).toBeNull();

    // Delayed login after clearUserData / logout
    service.login({ userName: 'operator', password: 'test-only', remember: false }).subscribe();
    const lateLogin = http.expectOne((r) => r.url.endsWith('/auth/login'));
    service.clearUserData();
    lateLogin.flush(response());
    expect(service.token).toBeNull();
  });

  it('rejects a different session for the same user during gate selection', () => {
    login();
    const error = jasmine.createSpy();
    service.selectGate('g1', 1).subscribe({ error });
    http
      .expectOne((r) => r.url.endsWith('/CheckGate'))
      .flush({
        ...response('g1'),
        token: jwt('g1', { sessionId: 'different' }),
      });
    expect(error).toHaveBeenCalled();
    expect(service.token).toBe(jwt());
  });

  it('isolates local, anonymous and supervisor 401 responses from the cashier', () => {
    login(true);
    const client = TestBed.inject(HttpClient);
    for (const url of [
      environment.printBaseUrl + '/Print/html',
      environment.nfcBaseUrl + '/Cards/read',
      environment.baseUrl + '-other/path',
      environment.baseUrl + '/auth/login?from=test',
      environment.baseUrl + '/auth/loginfirsttime',
      environment.baseUrl + '/auth/SuperVisorLogin',
    ]) {
      const error = jasmine.createSpy();
      client.post(url, {}).subscribe({ error });
      const req = http.expectOne(url);
      expect(req.request.headers.has('Authorization')).toBeFalse();
      req.flush(null, { status: 401, statusText: 'Unauthorized' });
      expect(error).toHaveBeenCalled();
      expect(service.token).toBe(jwt());
    }
    const url = environment.baseUrl + '/Finance/settlements';
    client
      .get(url, { headers: { Authorization: 'Bearer temporary' } })
      .subscribe({ error: () => {} });
    const req = http.expectOne(url);
    expect(req.request.headers.get('Authorization')).toBe('Bearer temporary');
    req.flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(service.token).toBe(jwt());
    expect(TestBed.inject(Router).navigate).not.toHaveBeenCalled();
  });

  it('keeps the session on 403 and cancels outstanding work once on a current API 401', () => {
    login();
    const client = TestBed.inject(HttpClient);
    const url = environment.baseUrl + '/Gate/GetAll';
    client.get(url).subscribe({ error: () => {} });
    http.expectOne(url).flush(null, { status: 403, statusText: 'Forbidden' });
    expect(service.token).toBe(jwt());
    client.get(url).subscribe();
    const pending = http.expectOne(url);
    client.get(url).subscribe();
    const req = http.expectOne(url);
    expect(req.request.headers.get('Authorization')).toBe('Bearer ' + jwt());
    req.flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(pending.cancelled).toBeTrue();
    expect(service.token).toBeNull();
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledOnceWith(['/login'], {
      replaceUrl: true,
      queryParams: { returnUrl: '/', sessionExpired: 'true' },
    });
  });

  it('ignores an old CheckGate 401 after a new login', () => {
    login();
    service.selectGate('g1', 1).subscribe();
    const stale = http.expectOne((r) => r.url.endsWith('/CheckGate'));
    expires++;
    login(true);
    stale.flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(service.token).toBe(jwt());
    expect(TestBed.inject(Router).navigate).not.toHaveBeenCalled();
  });

  it('reports an unhealthy station without sending or invalidating the cashier token', () => {
    login();
    const health = jasmine.createSpy();
    TestBed.inject(LocalHealthService).checkPcHealth().subscribe(health);
    const req = http.expectOne(environment.baseUrl + '/Health');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(health).toHaveBeenCalledWith(false);
    expect(service.token).toBe(jwt());
  });

  for (const [reason, invalid] of [
    ['malformed', 'broken'],
    ['expired', jwt(undefined, { exp: 1 })],
    ['missing expiry', jwt(undefined, { exp: null })],
  ]) {
    it('blocks a session before transmission when ' + reason, () => {
      sessionStorage.setItem('auth_token', invalid);
      TestBed.inject(HttpClient)
        .get(environment.baseUrl + '/Gate/GetAll')
        .subscribe();
      expect(service.token).toBeNull();
      expect(TestBed.inject(Router).navigate).toHaveBeenCalledTimes(1);
    });
  }

  it('replaces the idle deadline on CheckGate and stops hubs when it expires', fakeAsync(() => {
    expires = Math.floor(Date.now() / 1000) + 2;
    login(true);
    const stop = spyOn(TestBed.inject(DashboardHubService), 'stop').and.resolveTo();
    void TestBed.inject(GateSessionLifecycleService).init();
    expires += 5;
    service.selectGate('g1', 1).subscribe();
    http.expectOne((r) => r.url.endsWith('/CheckGate')).flush(response('g1'));
    tick(2500);
    expect(service.getGateId()).toBe('g1');
    expect(TestBed.inject(Router).navigate).not.toHaveBeenCalled();
    stop.calls.reset();
    tick(5000);
    expect(service.token).toBeNull();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledTimes(1);
  }));

  it('supports independent Admin and Supervisor sessions strictly in sessionStorage', () => {
    login(true, 'adminUser', {
      roleName: 'Admin',
      token: jwt(undefined, { userId: 'admin-1', role: 'Admin' }),
      permissions: ['ViewMembershipFinance'],
    });
    expect(service.role).toBe('Admin');
    expect(service.canAccessFinanceReconciliation).toBeTrue();
    expect(localStorage.getItem('auth_token')).toBeNull();

    service.clearUserData();
    login(true, 'supUser', {
      roleName: 'Supervisor',
      token: jwt(undefined, { userId: 'sup-1', role: 'Supervisor' }),
      permissions: ['SettleMemberships', 'CollectTickets'],
    });
    expect(service.isSupervisor).toBeTrue();
    expect(service.canAccessMembershipSettlement).toBeTrue();
    expect(service.canAccessParkingSettlement).toBeFalse();
    expect(localStorage.getItem('auth_token')).toBeNull();
  });
});
