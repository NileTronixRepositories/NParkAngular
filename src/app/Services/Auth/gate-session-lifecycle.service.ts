import { DestroyRef, Injectable, NgZone, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { DashboardHubService } from '../OverView/dashboard-hub.service';
import { GateOperationStoreService } from '../Gate/gate-operation-store.service';
import { LprSignalRService } from '../Gate/lpr-signalr.service';
import { ScanHubService } from '../Gate/scan-hub.service';
import { TicketPrintService } from '../Print/ticket-print.service';
import { AuthService } from './auth-service';

@Injectable({ providedIn: 'root' })
export class GateSessionLifecycleService {
  private readonly auth = inject(AuthService);
  private readonly zone = inject(NgZone);
  private readonly destroy = inject(DestroyRef);
  private readonly dashboard = inject(DashboardHubService);
  private readonly printing = inject(TicketPrintService);
  private readonly scanner = inject(ScanHubService);
  private readonly lpr = inject(LprSignalRService);
  private readonly operations = inject(GateOperationStoreService);
  private initialized = false;
  private initPromise?: Promise<void>;
  private expiryTimer?: number;

  init(): Promise<void> {
    if (this.initialized) return this.initPromise ?? Promise.resolve();
    if (typeof window === 'undefined') return Promise.resolve();

    this.initialized = true;
    this.auth.purgeLegacySharedAuth();
    this.scheduleExpiry();

    this.auth.sessionChanged$.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      this.scheduleExpiry();
      this.operations.resetSession();
      this.printing.clearSession();
      void Promise.allSettled([this.dashboard.stop(), this.scanner.stop(), this.lpr.stop()]);
    });

    const listeners = new AbortController();
    const options = { signal: listeners.signal };

    // Only re-evaluate this tab's own JWT expiry after bfcache restore or background wake.
    // Never listen to cross-tab localStorage changes or reload unrelated tabs.
    window.addEventListener(
      'pageshow',
      (event) => {
        if (event.persisted) {
          void this.auth.claimTabOwnership().finally(() => this.scheduleExpiry());
        }
      },
      options,
    );
    window.addEventListener(
      'pagehide',
      () => {
        this.auth.releaseTabOwnership();
      },
      options,
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (!document.hidden) this.scheduleExpiry();
      },
      options,
    );
    this.destroy.onDestroy(() => {
      listeners.abort();
      window.clearTimeout(this.expiryTimer);
      this.auth.releaseTabOwnership();
    });

    this.initPromise = this.auth
      .claimTabOwnership()
      .then(() => {
        this.scheduleExpiry();
      })
      .catch(() => {
        this.scheduleExpiry();
      });

    return this.initPromise;
  }

  private scheduleExpiry(): void {
    window.clearTimeout(this.expiryTimer);
    const token = this.auth.token;
    if (!token) return;
    const remaining = this.auth.expiresAt(token) - Date.now();
    // A long-lived timer inside Angular would keep the app unstable.
    this.zone.runOutsideAngular(() => {
      this.expiryTimer = window.setTimeout(
        () => {
          if (token !== this.auth.token) return;
          if (this.auth.isLoggedIn()) this.scheduleExpiry();
          else this.zone.run(() => this.auth.expireSession(token));
        },
        Math.max(0, Math.min(remaining, 2_147_483_647)),
      );
    });
  }
}
