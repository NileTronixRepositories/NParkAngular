import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs/operators';
import { GateType } from '../../../Domain/Auth/auth.models';
import {
  ParkingSettlementReceipt,
  TemporarySupervisorSession,
} from '../../../Domain/finance/finance.models';
import { FinanceService } from '../../../Services/Finance/finance.service';
import { AuthService } from '../../../Services/Auth/auth-service';
import { LanguageService } from '../../../Services/i18n/language-service';
import { ErrorExtractorService } from '../../../Services/Shared/error-extractor.service';
import { ParkingSettlementPanelComponent } from '../parking-settlement-panel/parking-settlement-panel';

@Component({
  selector: 'app-supervisor-finance-v2-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, ParkingSettlementPanelComponent],
  templateUrl: './supervisor-finance-v2-modal.html',
  styleUrl: './supervisor-finance-v2-modal.css',
})
export class SupervisorFinanceV2ModalComponent implements OnChanges, OnDestroy {
  readonly lang = inject(LanguageService);
  private readonly financeSvc = inject(FinanceService);
  private readonly auth = inject(AuthService);
  private readonly errorExtractor = inject(ErrorExtractorService);

  @Input() show = false;
  @Input() gateId: string | number | null = null;
  @Input() gateNumber: number | null = null;
  @Input() gateType: GateType = GateType.Entrance;

  @Output() closed = new EventEmitter<void>();
  @Output() settlementConfirmed = new EventEmitter<ParkingSettlementReceipt>();

  readonly dir = computed(() => this.lang.dir());
  readonly isRTL = computed(() => this.lang.isRTL());

  username = '';
  password = '';
  showPassword = false;
  authenticating = signal(false);
  authError = signal<string | null>(null);

  /** Ephemeral in-memory temporary supervisor session (never written to localStorage/sessionStorage or AuthService). */
  tempSupervisor = signal<TemporarySupervisorSession | null>(null);

  get isAlreadyAuthenticatedGateSupervisor(): boolean {
    return (
      this.auth.isSupervisor &&
      this.auth.hasPermission('CollectTickets') &&
      !!this.effectiveGateId
    );
  }

  get isSettlementReady(): boolean {
    return this.isAlreadyAuthenticatedGateSupervisor || !!this.tempSupervisor();
  }

  get effectiveGateId(): string {
    const raw = this.tempSupervisor()?.gateId || this.gateId || this.auth.getGateId() || '';
    return String(raw).trim();
  }

  get effectiveSupervisorUserId(): string | null {
    if (this.tempSupervisor()) return this.tempSupervisor()!.supervisorUserId;
    if (this.isAlreadyAuthenticatedGateSupervisor) {
      return this.auth.userId || this.auth.userName;
    }
    return null;
  }

  get effectiveSupervisorName(): string | null {
    if (this.tempSupervisor()) return this.tempSupervisor()!.supervisorName;
    if (this.isAlreadyAuthenticatedGateSupervisor) return this.auth.userName;
    return null;
  }

  get effectiveCanReadMemberships(): boolean {
    const temp = this.tempSupervisor();
    if (temp) {
      return temp.permissions.some((p) => p.toLowerCase() === 'settlememberships');
    }
    return this.auth.isSupervisor && this.auth.hasPermission('SettleMemberships');
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['show'] && !this.show) {
      this.disposeTemporaryCredentials();
    }
  }

  ngOnDestroy(): void {
    this.disposeTemporaryCredentials();
  }

  authenticateSupervisor(): void {
    if (this.authenticating()) return;
    const user = this.username.trim();
    const pwd = this.password;

    if (!user || !pwd) {
      this.authError.set(
        this.isRTL()
          ? 'يرجى إدخال اسم المستخدم وكلمة المرور للمشرف.'
          : 'Please enter supervisor username and password.',
      );
      return;
    }

    if (this.gateNumber == null || Number(this.gateNumber) <= 0) {
      this.authError.set(
        this.isRTL() ? 'يرجى اختيار البوابة أولاً.' : 'Please select an active gate first.',
      );
      return;
    }

    this.authenticating.set(true);
    this.authError.set(null);

    this.financeSvc
      .authenticateSupervisorForGate({
        userName: user,
        password: pwd,
        gateType: this.gateType,
        gateNumber: Number(this.gateNumber),
      })
      .pipe(
        finalize(() => {
          this.authenticating.set(false);
          // Promptly clear credentials from memory regardless of outcome
          this.password = '';
        }),
      )
      .subscribe({
        next: (session) => {
          const isSup = session.role.toLowerCase() === 'supervisor';
          const hasCollect = session.permissions.some(
            (p) => p.toLowerCase() === 'collecttickets',
          );

          if (!isSup || !hasCollect || !session.gateId) {
            this.authError.set(
              this.isRTL()
                ? 'هذا الحساب لا يمتلك صلاحية المشرف (CollectTickets) لهذه البوابة.'
                : 'This account does not have gate Supervisor (CollectTickets) authorization.',
            );
            return;
          }

          const activeGate = String(this.gateId ?? this.auth.getGateId() ?? '').trim();
          if (activeGate && session.gateId.toLowerCase() !== activeGate.toLowerCase()) {
            this.authError.set(
              this.isRTL()
                ? 'جلسة المشرف لا تطابق البوابة الحالية.'
                : 'Supervisor token gate does not match the current gate.',
            );
            return;
          }

          this.username = '';
          this.tempSupervisor.set(session);
        },
        error: (err) => {
          const fallback = this.isRTL()
            ? 'فشل تسجيل دخول المشرف. تأكد من البيانات والصلاحيات.'
            : 'Supervisor login failed. Check credentials or permissions.';
          this.authError.set(this.errorExtractor.extractErrorMessage(err, fallback));
        },
      });
  }

  onReauthRequested(): void {
    // Allow supervisor to re-authenticate in-place for original-operation recovery
    this.disposeTemporaryCredentials();
  }

  onReceiptConfirmed(receipt: ParkingSettlementReceipt): void {
    this.settlementConfirmed.emit(receipt);
  }

  closeModal(): void {
    if (this.authenticating()) return;
    this.disposeTemporaryCredentials();
    this.closed.emit();
  }

  private disposeTemporaryCredentials(): void {
    this.username = '';
    this.password = '';
    this.showPassword = false;
    this.authError.set(null);
    this.tempSupervisor.set(null);
  }
}
