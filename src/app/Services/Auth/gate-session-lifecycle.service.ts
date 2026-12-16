import { Injectable, inject } from '@angular/core';

import { DashboardHubService } from '../OverView/dashboard-hub.service';
import { GateOperationStoreService } from '../Gate/gate-operation-store.service';
import { LprSignalRService } from '../Gate/lpr-signalr.service';
import { ScanHubService } from '../Gate/scan-hub.service';
import { TicketPrintService } from '../Print/ticket-print.service';
import { SESSION_KEY, AuthService } from './auth-service';

@Injectable({ providedIn: 'root' })
export class GateSessionLifecycleService {
  private auth = inject(AuthService);
  private readonly dashboard = inject(DashboardHubService);
  private readonly printing = inject(TicketPrintService);
  private readonly scanner = inject(ScanHubService);
  private readonly lpr = inject(LprSignalRService);
  private readonly operations = inject(GateOperationStoreService);
  private initialized = false;

  init(): void {
    if (this.initialized || typeof window === 'undefined') return;

    this.initialized = true;
    this.auth.syncOtherTab();
    this.auth.sessionChanged$.subscribe(() => {
      this.operations.resetSession();
      this.printing.clearSession();
      void Promise.allSettled([this.dashboard.stop(), this.scanner.stop(), this.lpr.stop()]);
    });
    const reconcile = () => {
      if (this.auth.syncOtherTab()) window.location.reload();
    };
    window.addEventListener('storage', (event) => {
      if (event.key === SESSION_KEY || event.key === null) reconcile();
    });
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) reconcile();
    });
  }
}
