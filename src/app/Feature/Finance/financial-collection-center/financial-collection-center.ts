import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { Subscription, auditTime, catchError, merge, of } from 'rxjs';
import { AuthService } from '../../../Services/Auth/auth-service';
import { LanguageService } from '../../../Services/i18n/language-service';
import { I18N_DICT } from '../../../Services/i18n/i18n.tokens';
import { TranslatePipePipe } from '../../../Services/i18n/translate-pipe-pipe';
import { GateServices } from '../../../Services/Gate/gate-services';
import { FinanceService } from '../../../Services/Finance/finance.service';
import { DashboardHubService } from '../../../Services/OverView/dashboard-hub.service';
import {
  GateOutstandingBalance,
  GatePaymentMetadata,
} from '../../../Domain/finance/finance.models';
import { FINANCE_V2_I18N } from '../finance.i18n';
import { ParkingSettlementPanelComponent } from '../parking-settlement-panel/parking-settlement-panel';

@Component({
  selector: 'app-financial-collection-center',
  standalone: true,
  imports: [CommonModule, RouterModule, TranslatePipePipe, ParkingSettlementPanelComponent],
  templateUrl: './financial-collection-center.html',
  styleUrl: './financial-collection-center.css',
  providers: [
    {
      provide: I18N_DICT,
      useValue: FINANCE_V2_I18N,
    },
  ],
})
export class FinancialCollectionCenterComponent implements OnInit, OnDestroy {
  readonly lang = inject(LanguageService);
  private readonly auth = inject(AuthService);
  private readonly gateSvc = inject(GateServices);
  private readonly financeSvc = inject(FinanceService);
  private readonly hub = inject(DashboardHubService);
  private readonly router = inject(Router);

  @ViewChild(ParkingSettlementPanelComponent)
  private settlementPanel?: ParkingSettlementPanelComponent;

  readonly dir = computed(() => this.lang.dir());
  readonly isRTL = computed(() => this.lang.isRTL());

  readonly gateDirectory = signal<ReadonlyMap<string, string>>(new Map());
  readonly userDirectory = signal<ReadonlyMap<string, string>>(new Map());
  readonly paymentMetaDirectory = signal<ReadonlyMap<string, GatePaymentMetadata>>(new Map());
  readonly gateOverview = signal<GateOutstandingBalance | null>(null);
  readonly receiptPrinterName = signal<string | null>(null);

  private readonly subs = new Subscription();
  private overviewSub?: Subscription;

  get supervisorUserId(): string | null {
    return this.auth.userId || this.auth.userName;
  }

  get supervisorName(): string | null {
    return this.auth.userName;
  }

  get gateId(): string | null {
    const raw = this.auth.getGateId();
    return raw !== null && raw !== undefined && String(raw).trim() ? String(raw).trim() : null;
  }

  get gateNumber(): string | number | null {
    return this.auth.getGateData()?.gateNumber ?? null;
  }

  get gateType(): number | null {
    const t = this.auth.getGateData()?.gateType;
    return t !== undefined && t !== null ? Number(t) : null;
  }

  get canSettleParking(): boolean {
    return this.auth.isSupervisor && this.auth.hasPermission('CollectTickets') && !!this.gateId;
  }

  get canReadMemberships(): boolean {
    return this.auth.isSupervisor && this.auth.hasPermission('SettleMemberships');
  }

  get canViewReports(): boolean {
    return this.auth.canAccessSupervisorReports;
  }

  get activeGateRoute(): string | null {
    if (!this.auth.canAccessGateMonitoring) return null;
    if (this.gateType === 1) return '/tickets/entry';
    if (this.gateType === 2) return '/tickets/exit';
    return null;
  }

  ngOnInit(): void {
    const selfId = this.auth.userId;
    const selfName = this.auth.userName;
    if (selfId && selfName) {
      const users = new Map<string, string>();
      users.set(selfId.toLowerCase(), selfName);
      this.userDirectory.set(users);
    }

    // Use authorized gate lookup only; never fabricate labels when unavailable
    this.subs.add(
      this.gateSvc
        .getAll()
        .pipe(catchError(() => of([])))
        .subscribe((gates) => {
          const map = new Map<string, string>();
          for (const g of gates ?? []) {
            if (g?.gateId) {
              const label = String(g.gateName ?? '').trim() || String(g.gateId);
              map.set(String(g.gateId).toLowerCase(), label);
            }
          }
          this.gateDirectory.set(map);
        }),
    );

    if (this.gateId && this.auth.hasPermission('GetTickets')) {
      this.subs.add(
        this.gateSvc
          .getGateConnectionInfo(this.gateId)
          .pipe(catchError(() => of(null)))
          .subscribe((info) => {
            const printer = info?.receiptPrinterName?.trim() || null;
            this.receiptPrinterName.set(printer);
          }),
      );
    }

    this.loadGateOverview();

    this.subs.add(
      merge(this.hub.gateBalanceChanged$, this.hub.reconnected$)
        .pipe(auditTime(250))
        .subscribe(() => {
          this.loadGateOverview();
          if (this.settlementPanel && !this.settlementPanel.isSelectionFrozen) {
            this.settlementPanel.loadEmployees();
            if (this.settlementPanel.activeTab() === 'unsettled') {
              this.settlementPanel.loadUnsettled();
            }
          }
        }),
    );

    void this.hub.start().catch(() => undefined);
  }

  ngOnDestroy(): void {
    this.overviewSub?.unsubscribe();
    this.subs.unsubscribe();
  }

  loadGateOverview(): void {
    const gid = this.gateId;
    if (!gid || !this.canSettleParking) return;

    this.overviewSub?.unsubscribe();
    this.overviewSub = this.financeSvc
      .getGateOutstandingBalance(gid, 1)
      .pipe(catchError(() => of(null)))
      .subscribe((balance) => {
        if (!balance) return;
        this.gateOverview.set(balance);

        const nextUsers = new Map(this.userDirectory());
        for (const emp of balance.employees ?? []) {
          if (emp.employeeUserId && emp.employeeName?.trim()) {
            nextUsers.set(emp.employeeUserId.toLowerCase(), emp.employeeName.trim());
          }
        }
        const nextMeta = new Map(this.paymentMetaDirectory());
        for (const tx of balance.transactions?.data ?? []) {
          if (tx.employeeUserId && tx.employeeName?.trim()) {
            nextUsers.set(tx.employeeUserId.toLowerCase(), tx.employeeName.trim());
          }
          if (tx.sourceRecordId) {
            nextMeta.set(tx.sourceRecordId.toLowerCase(), {
              ticketNumber: tx.ticketNumber ?? null,
              vehicleNumber: tx.vehicleNumber ?? null,
              cardNumber: tx.cardNumber ?? null,
              employeeName: tx.employeeName ?? null,
            });
          }
        }
        this.userDirectory.set(nextUsers);
        this.paymentMetaDirectory.set(nextMeta);
      });
  }

  onReceiptConfirmed(): void {
    this.loadGateOverview();
  }

  onReauthRequired(): void {
    this.router.navigate(['/gate-selection']);
  }
}
