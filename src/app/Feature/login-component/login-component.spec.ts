import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';

import { LoginComponent } from './login-component';
import { ToastServices } from '../../Services/Toster/toast-services';
import { environment } from '../../Shared/environment/environment';

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;
  let http: HttpTestingController;

  beforeEach(async () => {
    sessionStorage.clear();
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('should create and disable shared Remember Me persistence in favor of tab-isolated session notice', () => {
    expect(component).toBeTruthy();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#remember')).toBeNull();
    expect(el.querySelector('.tab-session-note')).not.toBeNull();
  });

  it('stores authenticated session strictly in sessionStorage on login submit', () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const token =
      'test.' +
      btoa(
        JSON.stringify({
          userId: 'cashier-1',
          sessionId: 'sess-1',
          exp: Math.floor(Date.now() / 1000) + 3600,
        }),
      ) +
      '.sig';

    component.form.setValue({ username: 'entrance1', password: 'secret' });
    component.submit();

    const req = http.expectOne(`${environment.baseUrl}/auth/login`);
    expect(req.request.body).toEqual({ userName: 'entrance1', password: 'secret' });
    req.flush({
      token,
      roleName: 'EntranceCashier',
      permissions: ['GenerateTicket'],
      gateDevicePeripheral: null,
    });

    expect(sessionStorage.getItem('auth_token')).toBe(token);
    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/gate-selection']);
  });

  it('warns the operator when redirected from a duplicated tab', fakeAsync(() => {
    const warn = spyOn(TestBed.inject(ToastServices), 'warn');
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap({ duplicatedSession: 'true' }) },
          },
        },
      ],
    });
    const dupWarn = spyOn(TestBed.inject(ToastServices), 'warn');
    const dupFixture = TestBed.createComponent(LoginComponent);
    dupFixture.detectChanges();
    tick(150);
    expect(dupWarn).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  }));
});
