import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthService } from './Services/Auth/auth-service';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('expires a stale session restored at startup before the next API call', fakeAsync(() => {
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    sessionStorage.setItem(
      'auth_token',
      'test.' + btoa(JSON.stringify({ userId: 'test', exp: 1 })) + '.sig',
    );
    TestBed.createComponent(App).detectChanges();
    tick();
    expect(TestBed.inject(AuthService).token).toBeNull();
    expect(navigate).toHaveBeenCalledTimes(1);
  }));

  it('purges legacy localStorage auth keys on startup without activating them', () => {
    localStorage.setItem(
      'auth_token',
      'test.' + btoa(JSON.stringify({ userId: 'legacy', exp: Math.floor(Date.now() / 1000) + 3600 })) + '.sig',
    );
    localStorage.setItem('auth_user', JSON.stringify({ role: 'Admin' }));
    localStorage.setItem('npark_session_revision', 'legacy-rev');
    TestBed.createComponent(App).detectChanges();
    expect(TestBed.inject(AuthService).token).toBeNull();
    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(localStorage.getItem('auth_user')).toBeNull();
    expect(localStorage.getItem('npark_session_revision')).toBeNull();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
});
