import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subject, catchError, finalize, of, takeUntil } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { GateType } from '../../../Domain/Auth/auth.models';
import {
  GateSettlementReceipt,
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

  private readonly closedSession = new Subject<void>();

  constructor() {
    this.auth.sessionChanged$?.pipe(takeUntilDestroyed()).subscribe(() => this.disposeTemporaryCredentials());
  }

  @Input() show = false;
  @Input() gateId: string | number | null = null;
  @Input() gateNumber: number | null = null;
  @Input() gateType: GateType = GateType.Entrance;
  @Input() receiptPrinterName: string | null = null;
  @Input() printReceiptEnabled = true;
  @Input() autoPrintReceipt = true;

  @Output() closed = new EventEmitter<void>();
  @Output() settlementConfirmed = new EventEmitter<GateSettlementReceipt>();

  @ViewChild('supUserInput') supUserInput?: ElementRef<HTMLInputElement>;

  readonly dir = computed(() => this.lang.dir());
  readonly isRTL = computed(() => this.lang.isRTL());

  username = '';
  password = '';
  showPassword = false;
  authenticating = signal(false);
  panelSubmitting = signal(false);
  authError = signal<string | null>(null);
  panelStep = signal<'review' | 'receipt'>('review');

  /** Ephemeral in-memory temporary supervisor session (never written to localStorage/sessionStorage or AuthService). */
  tempSupervisor = signal<TemporarySupervisorSession | null>(null);
  private readonly discoveredUsers = signal<ReadonlyMap<string, string>>(new Map());

  /** Current step number in the single-surface 3-step drawer (1: Auth, 2: Review & Confirm, 3: Receipt). */
  get currentStep(): 1 | 2 | 3 {
    if (!this.isSettlementReady) return 1;
    return this.panelStep() === 'receipt' ? 3 : 2;
  }

  get activeCashierUserId(): string | null {
    if (this.auth.isSupervisor) return null;
    const id = String(this.auth.userId ?? '').trim();
    return id || null;
  }

  get activeCashierName(): string | null {
    if (this.auth.isSupervisor) return null;
    const name = String(this.auth.userName ?? '').trim();
    return name || null;
  }

  readonly userDirectory = computed<ReadonlyMap<string, string>>(() => {
    const map = new Map<string, string>(this.discoveredUsers());
    const currentId = String(this.auth.userId ?? '').trim();
    const currentName = String(this.auth.userName ?? '').trim();
    if (currentId && currentName) {
      map.set(currentId.toLowerCase(), currentName);
    }
    const temp = this.tempSupervisor();
    if (temp?.supervisorUserId && temp.supervisorName) {
      map.set(temp.supervisorUserId.trim().toLowerCase(), temp.supervisorName.trim());
    }
    return map;
  });

  get gateTypeLabel(): string {
    if (this.gateType === GateType.Entrance) {
      return this.isRTL() ? 'بوابة دخول' : 'Entrance Gate';
    }
    if (this.gateType === GateType.Exit) {
      return this.isRTL() ? 'بوابة خروج' : 'Exit Gate';
    }
    return '';
  }

  readonly gateDirectory = computed<ReadonlyMap<string, string>>(() => {
    const map = new Map<string, string>();
    const gid = this.effectiveGateId;
    if (gid && this.gateNumber != null) {
      const label = this.isRTL()
        ? `البوابة رقم ${this.gateNumber}`
        : `Gate #${this.gateNumber}`;
      map.set(gid.toLowerCase(), label);
    }
    return map;
  });

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (!this.show) return;
    this.closeModal();
  }

  get isAlreadyAuthenticatedGateSupervisor(): boolean {
    return (
      this.auth.isSupervisor &&
      this.auth.hasPermission('CollectTickets') &&
      this.auth.hasPermission('SettleMemberships') &&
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

  private expiryTimer?: ReturnType<typeof setTimeout>;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['gateId'] && !changes['gateId'].firstChange) this.disposeTemporaryCredentials();
    if (changes['show']) {
      if (!this.show) {
        this.disposeTemporaryCredentials();
      } else {
        this.panelStep.set('review');
        this.panelSubmitting.set(false);
        this.scheduleAuthInputFocus();
      }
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

    if (user.length > 100) {
      this.authError.set(
        this.isRTL()
          ? 'اسم المستخدم يجب ألا يتجاوز 100 حرف.'
          : 'Username must not exceed 100 characters.',
      );
      return;
    }

    if (
      this.gateNumber == null ||
      Number(this.gateNumber) <= 0 ||
      (this.gateType !== GateType.Entrance && this.gateType !== GateType.Exit)
    ) {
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
        takeUntil(this.closedSession),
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
          const hasSettleMemberships = session.permissions.some(
            (p) => p.toLowerCase() === 'settlememberships',
          );

          if (!isSup || !hasCollect || !hasSettleMemberships || !session.gateId) {
            this.authError.set(
              this.isRTL()
                ? 'تتطلب تسوية خزينة البوابة الموحدة حساب مشرف يمتلك صلاحيتي CollectTickets و SettleMemberships لهذه البوابة.'
                : 'Unified whole-drawer gate settlement requires a gate Supervisor with both CollectTickets and SettleMemberships permissions.',
            );
            return;
          }

          const activeGate = String(this.gateId ?? this.auth.getGateId() ?? '').trim();
          if (!activeGate || session.gateId.toLowerCase() !== activeGate.toLowerCase()) {
            this.authError.set(
              this.isRTL()
                ? 'جلسة المشرف لا تطابق البوابة الحالية.'
                : 'Supervisor token gate does not match the current gate.',
            );
            return;
          }

          this.username = '';
          this.panelStep.set('review');
          if (!session.expiresAt || session.expiresAt <= Date.now()) {
            this.disposeTemporaryCredentials();
            return;
          }
          this.expiryTimer = setTimeout(
            () => this.onReauthRequested(),
            session.expiresAt - Date.now(),
          );
          this.tempSupervisor.set(session);
          this.enrichCashierNames(session.gateId, session.token);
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
    // Allow supervisor to re-authenticate in-place for original-operation recovery without affecting cashier session
    const hadTemp = !!this.tempSupervisor();
    this.disposeTemporaryCredentials();
    if (hadTemp) {
      this.authError.set(
        this.isRTL()
          ? 'انتهت صلاحية جلسة المشرف المؤقتة. يرجى إعادة تسجيل الدخول للمتابعة (جلسة الكاشير لم تتأثر).'
          : 'Temporary supervisor session expired. Sign in again to continue (active cashier session is untouched).',
      );
    }
    this.scheduleAuthInputFocus();
  }

  private enrichCashierNames(gateId: string, token: string): void {
    this.financeSvc
      .getGateOutstandingBalance(gateId, 1, undefined, { token, skipErrorToast: true })
      .pipe(
        takeUntil(this.closedSession),
        catchError(() => of(null)),
      )
      .subscribe((balance) => {
        if (!balance?.employees?.length) return;
        const map = new Map(this.discoveredUsers());
        for (const emp of balance.employees) {
          if (emp.employeeUserId && emp.employeeName?.trim()) {
            map.set(emp.employeeUserId.toLowerCase(), emp.employeeName.trim());
          }
        }
        this.discoveredUsers.set(map);
      });
  }

  onPanelStepChanged(step: 'review' | 'receipt'): void {
    this.panelStep.set(step);
  }

  onReceiptConfirmed(receipt: GateSettlementReceipt): void {
    this.panelStep.set('receipt');
    this.settlementConfirmed.emit(receipt);
  }

  closeModal(): void {
    if (this.authenticating() || this.panelSubmitting()) return;
    this.disposeTemporaryCredentials();
    this.closed.emit();
  }

  private focusTimer?: ReturnType<typeof setTimeout>;

  private scheduleAuthInputFocus(): void {
    if (this.isSettlementReady) return;
    clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => {
      this.supUserInput?.nativeElement?.focus();
    }, 60);
  }

  private disposeTemporaryCredentials(): void {
    clearTimeout(this.expiryTimer);
    clearTimeout(this.focusTimer);
    this.closedSession.next();
    this.username = '';
    this.password = '';
    this.showPassword = false;
    this.authError.set(null);
    this.panelStep.set('review');
    this.panelSubmitting.set(false);
    this.tempSupervisor.set(null);
    this.discoveredUsers.set(new Map());
  }
}
