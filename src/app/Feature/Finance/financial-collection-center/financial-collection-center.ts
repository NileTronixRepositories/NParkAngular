import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { catchError, of } from 'rxjs';
import { AuthService } from '../../../Services/Auth/auth-service';
import { LanguageService } from '../../../Services/i18n/language-service';
import { I18N_DICT } from '../../../Services/i18n/i18n.tokens';
import { TranslatePipePipe } from '../../../Services/i18n/translate-pipe-pipe';
import { GateServices } from '../../../Services/Gate/gate-services';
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
export class FinancialCollectionCenterComponent implements OnInit {
  readonly lang = inject(LanguageService);
  private readonly auth = inject(AuthService);
  private readonly gateSvc = inject(GateServices);
  private readonly router = inject(Router);

  readonly dir = computed(() => this.lang.dir());
  readonly isRTL = computed(() => this.lang.isRTL());

  readonly gateDirectory = signal<ReadonlyMap<string, string>>(new Map());
  readonly userDirectory = signal<ReadonlyMap<string, string>>(new Map());
  readonly receiptPrinterName = signal<string | null>(null);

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

  ngOnInit(): void {
    const selfId = this.auth.userId;
    const selfName = this.auth.userName;
    if (selfId && selfName) {
      const users = new Map<string, string>();
      users.set(selfId.toLowerCase(), selfName);
      this.userDirectory.set(users);
    }

    // Use authorized gate lookup only; never fabricate labels when unavailable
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
      });

    if (this.gateId && this.auth.hasPermission('GetTickets')) {
      this.gateSvc
        .getGateConnectionInfo(this.gateId)
        .pipe(catchError(() => of(null)))
        .subscribe((info) => {
          const printer = info?.receiptPrinterName?.trim() || null;
          this.receiptPrinterName.set(printer);
        });
    }
  }

  onReauthRequired(): void {
    this.router.navigate(['/gate-selection']);
  }
}
