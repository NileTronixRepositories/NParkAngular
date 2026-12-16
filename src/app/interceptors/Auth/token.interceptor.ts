import { HttpInterceptorFn } from '@angular/common/http';
import { EMPTY, catchError, takeUntil, throwError } from 'rxjs';
import { inject } from '@angular/core';
import { AuthService } from '../../Services/Auth/auth-service';
import { environment } from '../../Shared/environment/environment';

export const tokenInterceptor: HttpInterceptorFn = (req, next) => {
  const base = environment.baseUrl.replace(/\/+$/, '') + '/';
  if (!req.url.startsWith(base) || req.headers.has('Authorization')) return next(req);
  const path = req.url.slice(base.length).split(/[?#]/, 1)[0].replace(/\/+$/, '').toLowerCase();
  if (path === 'health' || /^auth\/(login|loginfirsttime|supervisorlogin|logout)$/.test(path)) {
    return next(req);
  }

  const auth = inject(AuthService);
  if (!auth.token) return next(req);
  const token = auth.activeToken();
  if (!token) return EMPTY;

  const authReq = req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
  const response = next(authReq).pipe(
    catchError((error) => {
      if (error.status !== 401) return throwError(() => error);
      auth.expireSession(token);
      return EMPTY;
    }),
  );

  // CheckGate replaces the token while its own success is being delivered.
  return path === 'auth/checkgate' ? response : response.pipe(takeUntil(auth.sessionChanged$));
};
