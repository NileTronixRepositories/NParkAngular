import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { tokenInterceptor } from '../../interceptors/Auth/token.interceptor';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';

import { AuthService, SESSION_KEY } from './auth-service';

describe('AuthService', () => {
  let service: AuthService;

  let http: HttpTestingController;
  const jwt = (gateId?: string) =>
    'test.' + btoa(JSON.stringify({ sub: 'cashier-id', gateId })) + '.test';
  const response = (gateId?: string) => ({
    roleName: 'EntranceCashier',
    token: jwt(gateId),
    permissions: ['GenerateTicket'],
    gateDevicePeripheral: gateId ? { gateNumber: 1, gateType: 1 } : null,
  });
  function login(remember = false) {
    service.login({ userName: 'operator', remember }).subscribe();
    http.expectOne((r) => r.url.endsWith('/auth/login')).flush(response());
  }

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([tokenInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  for (const remember of [true, false]) {
    it(`selects once, reselects and logs out with the current JWT (remember=${remember})`, () => {
      login(remember);
      const store = remember ? localStorage : sessionStorage;
      for (let n = 0; n < 2; n++) {
        service.selectGate('g1', 1).subscribe();
        service.selectGate('g2', 1).subscribe();
        const req = http.expectOne((r) => r.url.endsWith('/CheckGate'));
        expect(req.request.body).toEqual({ gateId: 'g1' });
        expect(req.request.headers.get('Authorization')).toBe('Bearer ' + service.token);
        req.flush(response('g1'));
        expect(store.getItem('auth_token')).toBe(jwt('g1'));
        expect(service.getGateId()).toBe('g1');
        expect(service.getGateData()?.gateNumber).toBe(1);
        expect(service.userName).toBe('operator');
        expect(service.userId).toBe('cashier-id');
      }
      sessionStorage.setItem('preference', 'keep');
      service.logout().subscribe();
      const logout = http.expectOne((r) => r.url.endsWith('/Logout'));
      expect(logout.request.body).toEqual({});
      expect(logout.request.headers.get('Authorization')).toBe('Bearer ' + jwt('g1'));
      if (remember) logout.flush(null, { status: 204, statusText: 'No Content' });
      else logout.error(new ProgressEvent('offline'));
      for (const storage of [sessionStorage, localStorage]) {
        expect(storage.getItem('auth_token')).toBeNull();
        expect(storage.getItem('auth_user')).toBeNull();
      }
      expect(service.getGateData()).toBeNull();
      expect(sessionStorage.getItem('preference')).toBe('keep');
      expect(service.isLoggedIn()).toBeFalse();
    });
  }

  it('keeps the original session if gate selection changes cashier identity', () => {
    login();
    const error = jasmine.createSpy('invalid user');
    service.selectGate('g1', 1).subscribe({ error });
    http
      .expectOne((r) => r.url.endsWith('/CheckGate'))
      .flush({
        ...response('g1'),
        token: 'test.' + btoa(JSON.stringify({ sub: 'other', gateId: 'g1' })) + '.test',
      });
    expect(error).toHaveBeenCalled();
    expect(service.token).toBe(jwt());
    expect(service.getGateId()).toBeNull();
  });

  it('rejects mismatched gate claims and ignores delayed success after logout', () => {
    login();
    service.selectGate('g1', 1).subscribe({ error: () => {} });
    http.expectOne((r) => r.url.endsWith('/CheckGate')).flush(response('g2'));
    expect(service.token).toBe(jwt());
    service.selectGate('g1', 1).subscribe();
    const late = http.expectOne((r) => r.url.endsWith('/CheckGate'));
    service.logout().subscribe();
    http.expectOne((r) => r.url.endsWith('/Logout')).flush(null);
    late.flush(response('g1'));
    expect(service.token).toBeNull();
  });

  it('invalidates the tab on another session revision, but preserves plain reload', () => {
    login();
    expect(service.syncOtherTab()).toBeFalse();
    expect(service.token).toBe(jwt());
    localStorage.setItem(SESSION_KEY, 'other-tab');
    expect(service.syncOtherTab()).toBeTrue();
    expect(service.token).toBeNull();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
