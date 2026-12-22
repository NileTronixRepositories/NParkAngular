import { CommonModule } from '@angular/common';
import {
  Component,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable, Subscription, finalize } from 'rxjs';
import {
  GateOperationResponse,
  GateOperationStatus,
  generateGateRequestId,
  isInFlightGateOperationStatus,
  isUncertainHttpOutcome,
} from '../../../Domain/Gate/gate-operation.models';
import { GateOperationService } from '../../../Services/Gate/gate-operation.service';
import { GateOperationStoreService } from '../../../Services/Gate/gate-operation-store.service';
import { DashboardHubService } from '../../../Services/OverView/dashboard-hub.service';
import { LanguageService } from '../../../Services/i18n/language-service';
import { I18N_DICT, I18nDict } from '../../../Services/i18n/i18n.tokens';
import { TranslatePipePipe } from '../../../Services/i18n/translate-pipe-pipe';
import { ToastServices } from '../../../Services/Toster/toast-services';
import { ErrorExtractorService } from '../../../Services/Shared/error-extractor.service';
import { formatUtcInCairo } from '../../../Services/Membership/membership-date.util';

const GATE_OPS_I18N: I18nDict = {
  ar: {
    title: 'عمليات البوابة والتحكم اليدوي',
    manualOpenBtn: 'فتح البوابة يدويًا',
    refresh: 'تحديث',
    allStatuses: 'كل الحالات',
    statusPending: 'قيد الانتظار (Pending)',
    statusPublished: 'تم الإرسال للجهاز (Published)',
    statusAcknowledged: 'تأكيد الجهاز — استكمال معلّق (Acknowledged)',
    statusCompleted: 'مكتمل بنجاح (Completed)',
    statusFailed: 'فشل التنفيذ (Failed)',
    statusTimedOut: 'انتهت المهلة (TimedOut)',
    statusUnknown: 'نتيجة غير مؤكدة (Unknown)',
    colOpId: 'معرّف العملية',
    colType: 'النوع',
    colController: 'المتحكم',
    colMode: 'وضع التنفيذ',
    colStatus: 'الحالة',
    colCreated: 'التاريخ (القاهرة)',
    colReason: 'السبب',
    colActions: 'الإجراءات',
    detailsBtn: 'تفاصيل',
    retryBtn: 'إعادة إكمال العملية',
    reconcileBtn: 'توثيق عدم التنفيذ',
    reconciledTag: 'تم التوثيق',
    noOperations: 'لا توجد عمليات بوابة مسجلة حالياً.',
    loading: 'جاري تحميل عمليات البوابة...',
    loadError: 'تعذر تحميل عمليات البوابة.',
    manualConfirmTitle: 'تأكيد فتح البوابة يدويًا',
    manualConfirmBody:
      'سيتم إرسال أمر فتح يدوي للبوابة الحالية فقط دون إصدار تذكرة أو تسجيل خروج أو أي إجراء مالي.',
    gateLabel: 'البوابة',
    controllerLabel: 'معرّف المتحكم',
    confirmOpenBtn: 'تأكيد فتح البوابة',
    sendingOpen: 'جاري إرسال الأمر...',
    cancel: 'إلغاء',
    close: 'إغلاق',
    manualPendingNotice: 'تم إرسال أمر الفتح اليدوي وما زالت العملية قيد التنفيذ (بانتظار تأكيد الجهاز).',
    manualCompletedNotice: 'تم فتح البوابة يدويًا بنجاح (Completed).',
    manualFailedNotice: 'فشل تنفيذ أمر الفتح اليدوي للبوابة.',
    manualUncertainNotice: 'نتيجة أمر الفتح اليدوي غير مؤكدة (TimedOut / Unknown). تحقق من الحارة فعليًا قبل أي إجراء.',
    manualLostResponseNotice:
      'تعذر استلام استجابة أمر الفتح اليدوي بسبب انقطاع الاتصال. لا تقم بإعادة إرسال أمر فتح جديد؛ تحقق من حالة الطلب الأصلي أولاً.',
    checkManualStatusBtn: 'فحص حالة الطلب الأصلي',
    reconcileModalTitle: 'توثيق عدم تنفيذ أمر البوابة',
    reconcileModalSubtitle:
      'التوثيق يؤكد عدم فتح البوابة فعليًا فقط؛ لا يفتح البوابة ولا يحوّل الحالة إلى مكتمل ولا يسجّل معاملة مالية.',
    evidenceLabel: 'الدليل / سبب التأكد من عدم التنفيذ (حتى 500 حرف)',
    evidencePlaceholder: 'مثال: تمت مراجعة سجل جهاز البوابة وتأكد المسؤول من عدم تنفيذ الأمر فعليًا.',
    evidenceRequired: 'يرجى إدخال دليل نصي غير فارغ (1 إلى 500 حرف).',
    reconcileCheckboxLabel:
      'أؤكد أنني تحققت فعليًا من جهاز البوابة وتأكدت من عدم تنفيذ أمر الفتح.',
    submitReconcileBtn: 'تأكيد التوثيق',
    submitting: 'جاري التنفيذ...',
    reconcileSuccess: 'تم توثيق عدم تنفيذ أمر البوابة بنجاح.',
    retrySuccess: 'تمت إعادة محاولة إكمال العملية بنجاح.',
    detailsTitle: 'تفاصيل عملية البوابة',
    commandIdLabel: 'معرّف الأمر (Command ID)',
    ticketIdLabel: 'معرّف التذكرة',
    publishedAtLabel: 'وقت النشر',
    ackAtLabel: 'وقت تأكيد الجهاز',
    completedAtLabel: 'وقت الإكمال',
    ackCodeLabel: 'كود الاستجابة',
    typeManual: 'يدوي',
    typeEntry: 'دخول',
    typeExit: 'خروج',
    typeLockCardButton: 'قفل الكارت',
    modeHardware: 'جهاز (Hardware)',
    modeSoftware: 'برمجي (Software)',
    reconcilableCountLabel: 'عمليات تحتاج مراجعة',
    showOperations: 'عرض العمليات',
    hideOperations: 'إخفاء العمليات',
  },
  en: {
    title: 'Gate Operations & Manual Control',
    manualOpenBtn: 'Manual Open Gate',
    refresh: 'Refresh',
    allStatuses: 'All Statuses',
    statusPending: 'Pending (Waiting)',
    statusPublished: 'Published (Sent to Controller)',
    statusAcknowledged: 'Acknowledged (Completion Pending)',
    statusCompleted: 'Completed',
    statusFailed: 'Failed',
    statusTimedOut: 'Timed Out',
    statusUnknown: 'Unknown Outcome',
    colOpId: 'Operation ID',
    colType: 'Type',
    colController: 'Controller',
    colMode: 'Mode',
    colStatus: 'Status',
    colCreated: 'Date (Cairo)',
    colReason: 'Reason',
    colActions: 'Actions',
    detailsBtn: 'Details',
    retryBtn: 'Retry Completion',
    reconcileBtn: 'Reconcile Non-Execution',
    reconciledTag: 'Reconciled',
    noOperations: 'No gate operations recorded yet.',
    loading: 'Loading gate operations...',
    loadError: 'Failed to load gate operations.',
    manualConfirmTitle: 'Confirm Manual Gate Opening',
    manualConfirmBody:
      'This sends a physical manual open command to the current gate only. No ticket issuance, exit archival, or financial transaction will occur.',
    gateLabel: 'Gate',
    controllerLabel: 'Controller ID',
    confirmOpenBtn: 'Confirm Open Gate',
    sendingOpen: 'Sending command...',
    cancel: 'Cancel',
    close: 'Close',
    manualPendingNotice: 'Manual open command accepted and still in progress (awaiting hardware completion).',
    manualCompletedNotice: 'Gate opened manually and confirmed Completed.',
    manualFailedNotice: 'Manual gate opening failed.',
    manualUncertainNotice: 'Manual gate open outcome is uncertain (TimedOut / Unknown). Verify the lane physically before taking action.',
    manualLostResponseNotice:
      'Manual open response was lost due to a connection interruption. Do not resend a new physical open command; check the original request status first.',
    checkManualStatusBtn: 'Check Original Request Status',
    reconcileModalTitle: 'Reconcile Gate Non-Execution',
    reconcileModalSubtitle:
      'Documentation records verified hardware non-execution only. It does not open the gate, mark the operation Completed, or post any financial entry.',
    evidenceLabel: 'Verified Evidence (1–500 characters)',
    evidencePlaceholder: 'Example: Verified gate controller log and lane visually; barrier did not open.',
    evidenceRequired: 'Evidence is required (non-whitespace, maximum 500 characters).',
    reconcileCheckboxLabel:
      'I confirm that I physically verified at the gate hardware that this open command was NOT executed.',
    submitReconcileBtn: 'Submit Reconciliation',
    submitting: 'Submitting...',
    reconcileSuccess: 'Gate operation non-execution documented successfully.',
    retrySuccess: 'Gate operation completion retried successfully.',
    detailsTitle: 'Gate Operation Details',
    commandIdLabel: 'Command ID',
    ticketIdLabel: 'Ticket ID',
    publishedAtLabel: 'Published At',
    ackAtLabel: 'Acknowledged At',
    completedAtLabel: 'Completed At',
    ackCodeLabel: 'ACK Status Code',
    typeManual: 'Manual',
    typeEntry: 'Entry',
    typeExit: 'Exit',
    typeLockCardButton: 'Lock Card Button',
    modeHardware: 'Hardware',
    modeSoftware: 'Software',
    reconcilableCountLabel: 'Needs Review',
    showOperations: 'Show Operations',
    hideOperations: 'Hide Operations',
  },
};

const RECONCILED_OPS_STORAGE_PREFIX = 'npark_sup_reconciled_gate_ops_v1:';
const MAX_PERSISTED_RECONCILED_IDS = 200;

@Component({
  selector: 'app-supervisor-gate-operations',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipePipe],
  templateUrl: './supervisor-gate-operations.html',
  styleUrl: './supervisor-gate-operations.css',
  providers: [{ provide: I18N_DICT, useValue: GATE_OPS_I18N }],
})
export class SupervisorGateOperationsComponent implements OnInit, OnChanges, OnDestroy {
  readonly lang = inject(LanguageService);
  private readonly api = inject(GateOperationService);
  private readonly store = inject(GateOperationStoreService);
  private readonly hub = inject(DashboardHubService);
  private readonly toast = inject(ToastServices);
  private readonly errorExtractor = inject(ErrorExtractorService);

  private readonly _gateId = signal<string | null>(null);
  private readonly _gateName = signal<string | null>(null);
  private readonly _controllerId = signal<string | number | null>(null);
  private readonly _canManualOpen = signal(false);
  private readonly _canReconcile = signal(false);
  private readonly _reconcileEvidence = signal('');

  @Input()
  get gateId(): string | null {
    return this._gateId();
  }
  set gateId(value: string | null) {
    this._gateId.set(value ?? null);
  }

  @Input()
  get gateName(): string | null {
    return this._gateName();
  }
  set gateName(value: string | null) {
    this._gateName.set(value ?? null);
  }

  @Input()
  get controllerId(): string | number | null {
    return this._controllerId();
  }
  set controllerId(value: string | number | null) {
    this._controllerId.set(value ?? null);
  }

  @Input()
  get canManualOpen(): boolean {
    return this._canManualOpen();
  }
  set canManualOpen(value: boolean) {
    this._canManualOpen.set(!!value);
  }

  @Input()
  get canReconcile(): boolean {
    return this._canReconcile();
  }
  set canReconcile(value: boolean) {
    this._canReconcile.set(!!value);
  }

  @Input() refreshTrigger?: Observable<void>;

  get reconcileEvidence(): string {
    return this._reconcileEvidence();
  }
  set reconcileEvidence(value: string) {
    this._reconcileEvidence.set(value ?? '');
  }

  readonly dir = computed(() => this.lang.dir());
  readonly isRTL = computed(() => this.lang.isRTL());

  expanded = signal(false);
  loading = signal(false);
  loadError = signal<string | null>(null);
  statusFilter = signal<GateOperationStatus | ''>('');
  operations = signal<GateOperationResponse[]>([]);

  // Manual Open state
  showManualConfirmModal = signal(false);
  manualOpenSubmitting = signal(false);
  activeManualOp = signal<GateOperationResponse | null>(null);
  manualOpenError = signal<string | null>(null);
  pendingManualRequestId = signal<string | null>(null);
  checkingManualStatus = signal(false);

  // Operation Details modal
  detailsLoading = signal(false);
  detailsOp = signal<GateOperationResponse | null>(null);

  // Retry completion state
  retryingOpId = signal<string | null>(null);

  // Reconciliation modal state
  reconcileTarget = signal<GateOperationResponse | null>(null);
  reconcileConfirmed = signal(false);
  reconcileSubmitting = signal(false);
  reconcileError = signal<string | null>(null);
  private readonly reconciledIds = signal<Set<string>>(new Set());

  readonly reconcilableCount = computed(
    () => this.operations().filter((op) => this.canReconcileOperation(op)).length,
  );

  readonly validControllerId = computed<string | null>(() => {
    const raw = String(this._controllerId() ?? '').trim();
    if (!/^\d+$/.test(raw)) return null;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 1 && n <= 65535 ? raw : null;
  });

  readonly isManualOpenBlocked = computed(() => {
    if (!this._canManualOpen() || !this.validControllerId()) return true;
    if (this.manualOpenSubmitting() || this.pendingManualRequestId()) return true;
    const active = this.activeManualOp();
    return !!active && isInFlightGateOperationStatus(active.status);
  });

  readonly canSubmitReconciliation = computed(() => {
    const target = this.reconcileTarget();
    if (!target || !this.canReconcileOperation(target)) return false;
    if (this.reconcileSubmitting() || !this.reconcileConfirmed()) return false;
    const trimmed = this._reconcileEvidence().trim();
    return trimmed.length > 0 && trimmed.length <= 500;
  });

  private readonly subs = new Subscription();
  private listSub?: Subscription;
  private manualSub?: Subscription;
  private detailSub?: Subscription;
  private retrySub?: Subscription;
  private reconcileSub?: Subscription;
  private contextVersion = 0;

  t(key: string): string {
    return this.lang.translate(GATE_OPS_I18N, key);
  }

  ngOnInit(): void {
    this.reconciledIds.set(this.loadPersistedReconciledIds(this.normalizedGateId()));
    this.subs.add(
      this.hub.gateOperationStatusChanged$.subscribe((op) => this.handleIncomingOperation(op)),
    );
    this.subs.add(
      this.store.operationUpdates$.subscribe((op) => this.handleIncomingOperation(op)),
    );
    this.subs.add(
      this.hub.reconnected$.subscribe(() => {
        this.loadOperations();
        const pendingId = this.pendingManualRequestId();
        if (pendingId) this.checkManualRequestStatus(pendingId);
      }),
    );
    if (this.refreshTrigger) {
      this.subs.add(this.refreshTrigger.subscribe(() => this.loadOperations()));
    }
    this.loadOperations();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['gateId'] && !changes['gateId'].firstChange) {
      this.resetForGateChange();
      this.loadOperations();
    }
  }

  ngOnDestroy(): void {
    this.contextVersion++;
    this.cancelPendingCalls();
    this.subs.unsubscribe();
  }

  private resetForGateChange(): void {
    this.contextVersion++;
    this.cancelPendingCalls();
    this.operations.set([]);
    this.activeManualOp.set(null);
    this.manualOpenError.set(null);
    this.pendingManualRequestId.set(null);
    this.detailsOp.set(null);
    this.reconcileTarget.set(null);
    this.reconcileEvidence = '';
    this.reconcileConfirmed.set(false);
    this.reconcileError.set(null);
    this.reconciledIds.set(this.loadPersistedReconciledIds(this.normalizedGateId()));
  }

  private cancelPendingCalls(): void {
    this.listSub?.unsubscribe();
    this.manualSub?.unsubscribe();
    this.detailSub?.unsubscribe();
    this.retrySub?.unsubscribe();
    this.reconcileSub?.unsubscribe();
  }

  toggleExpanded(): void {
    this.expanded.update((v) => !v);
  }

  loadOperations(): void {
    const gid = this.normalizedGateId();
    if (!gid) return;

    this.listSub?.unsubscribe();
    const ver = this.contextVersion;
    this.loading.set(true);
    this.loadError.set(null);

    const status = this.statusFilter();
    this.listSub = this.api
      .listOperations({ status: status || undefined })
      .pipe(
        finalize(() => {
          if (ver === this.contextVersion) this.loading.set(false);
        }),
      )
      .subscribe({
        next: (rows) => {
          if (ver !== this.contextVersion) return;
          const scoped = rows
            .filter((op) => this.matchesGate(op.gateId))
            .sort((a, b) => Date.parse(b.createdAtUtc || '') - Date.parse(a.createdAtUtc || ''))
            .slice(0, 100);
          this.operations.set(scoped);
          for (const op of scoped) {
            this.store.upsertOperation(op, true);
            if (isInFlightGateOperationStatus(op.status)) {
              this.store.startPolling(op.operationId);
            }
          }
          if (this.reconcilableCount() > 0 && !this.expanded()) {
            this.expanded.set(true);
          }
        },
        error: (err) => {
          if (ver !== this.contextVersion) return;
          this.loadError.set(this.errorExtractor.extractErrorMessage(err, this.t('loadError')));
        },
      });
  }

  onStatusFilterChange(next: GateOperationStatus | ''): void {
    this.statusFilter.set(next);
    this.loadOperations();
  }

  // ==================== MANUAL GATE OPENING (API 28) ====================

  openManualConfirmDialog(): void {
    if (this.isManualOpenBlocked()) return;
    this.manualOpenError.set(null);
    this.showManualConfirmModal.set(true);
  }

  closeManualConfirmDialog(): void {
    if (this.manualOpenSubmitting()) return;
    this.showManualConfirmModal.set(false);
  }

  confirmManualOpen(): void {
    const cid = this.validControllerId();
    if (!cid || this.isManualOpenBlocked()) return;

    const ver = this.contextVersion;
    const requestId = generateGateRequestId();
    this.manualOpenSubmitting.set(true);
    this.manualOpenError.set(null);

    this.manualSub = this.api
      .openGate({
        controllerId: cid,
        operationType: 'Manual',
        requestId,
      })
      .pipe(
        finalize(() => {
          if (ver === this.contextVersion) this.manualOpenSubmitting.set(false);
        }),
      )
      .subscribe({
        next: (res) => {
          if (ver !== this.contextVersion) return;
          this.showManualConfirmModal.set(false);
          const op = res.body;
          if (!op || !this.matchesGate(op.gateId)) {
            this.manualOpenError.set(this.t('manualFailedNotice'));
            return;
          }

          this.pendingManualRequestId.set(null);
          this.activeManualOp.set(op);
          this.upsertLocalOperation(op);
          this.store.upsertOperation(op, true);

          if (res.status === 202 || isInFlightGateOperationStatus(op.status)) {
            this.store.startPolling(op.operationId);
            this.toast.info(this.t('manualPendingNotice'));
          } else if (op.status === 'Completed') {
            this.toast.success(this.t('manualCompletedNotice'));
          } else if (op.status === 'Failed') {
            this.manualOpenError.set(op.reasonMessage || this.t('manualFailedNotice'));
            this.toast.error(op.reasonMessage || this.t('manualFailedNotice'));
          } else {
            this.toast.warn(op.reasonMessage || this.t('manualUncertainNotice'));
          }
        },
        error: (err) => {
          if (ver !== this.contextVersion) return;
          this.showManualConfirmModal.set(false);
          if (isUncertainHttpOutcome(err)) {
            // Preserve requestId for status check via GET /api/Gate/operations/{requestId} — NEVER auto-resend physical open!
            this.pendingManualRequestId.set(requestId);
            this.manualOpenError.set(this.t('manualLostResponseNotice'));
            this.toast.warn(this.t('manualLostResponseNotice'));
            return;
          }
          const msg = this.errorExtractor.extractErrorMessage(err, this.t('manualFailedNotice'));
          this.manualOpenError.set(msg);
          this.toast.error(msg);
        },
      });
  }

  checkManualRequestStatus(requestId = this.pendingManualRequestId()): void {
    if (!requestId || this.checkingManualStatus()) return;
    const ver = this.contextVersion;
    this.checkingManualStatus.set(true);

    this.api
      .getOperation(requestId)
      .pipe(
        finalize(() => {
          if (ver === this.contextVersion) this.checkingManualStatus.set(false);
        }),
      )
      .subscribe({
        next: (res) => {
          if (ver !== this.contextVersion || !res.body || !this.matchesGate(res.body.gateId)) {
            return;
          }
          const op = res.body;
          this.pendingManualRequestId.set(null);
          this.activeManualOp.set(op);
          this.upsertLocalOperation(op);
          this.store.upsertOperation(op, true);
          if (isInFlightGateOperationStatus(op.status)) {
            this.store.startPolling(op.operationId);
            this.toast.info(this.t('manualPendingNotice'));
          } else if (op.status === 'Completed') {
            this.toast.success(this.t('manualCompletedNotice'));
          } else if (op.status === 'Failed') {
            this.toast.error(op.reasonMessage || this.t('manualFailedNotice'));
          } else {
            this.toast.warn(op.reasonMessage || this.t('manualUncertainNotice'));
          }
        },
        error: (err) => {
          if (ver !== this.contextVersion) return;
          const msg = this.errorExtractor.extractErrorMessage(
            err,
            this.t('manualLostResponseNotice'),
          );
          this.manualOpenError.set(msg);
          this.toast.warn(msg);
        },
      });
  }

  // ==================== OPERATION DETAILS (API 30) ====================

  openDetails(operationId: string): void {
    if (!operationId) return;
    const existing = this.operations().find((o) => o.operationId === operationId) ?? null;
    this.detailsOp.set(existing);
    this.detailsLoading.set(true);

    const ver = this.contextVersion;
    this.detailSub?.unsubscribe();
    this.detailSub = this.api
      .getOperation(operationId)
      .pipe(
        finalize(() => {
          if (ver === this.contextVersion) this.detailsLoading.set(false);
        }),
      )
      .subscribe({
        next: (res) => {
          if (ver !== this.contextVersion || !res.body || !this.matchesGate(res.body.gateId)) {
            return;
          }
          this.detailsOp.set(res.body);
          this.upsertLocalOperation(res.body);
          this.store.upsertOperation(res.body, true);
        },
        error: (err) => {
          if (ver !== this.contextVersion) return;
          this.toast.error(this.errorExtractor.extractErrorMessage(err, this.t('loadError')));
        },
      });
  }

  closeDetails(): void {
    this.detailsOp.set(null);
  }

  // ==================== RETRY COMPLETION (API 31) ====================

  canRetryCompletion(op: GateOperationResponse): boolean {
    return op.status === 'Acknowledged' && op.retryAllowed === true;
  }

  retryCompletion(op: GateOperationResponse): void {
    if (!this.canRetryCompletion(op) || this.retryingOpId()) return;
    const ver = this.contextVersion;
    this.retryingOpId.set(op.operationId);

    this.retrySub = this.api
      .retryOperation(op.operationId)
      .pipe(
        finalize(() => {
          if (ver === this.contextVersion) this.retryingOpId.set(null);
        }),
      )
      .subscribe({
        next: (res) => {
          if (ver !== this.contextVersion || !res.body || !this.matchesGate(res.body.gateId)) {
            return;
          }
          this.upsertLocalOperation(res.body);
          this.store.upsertOperation(res.body, true);
          if (res.body.status === 'Completed') {
            this.toast.success(this.t('retrySuccess'));
          } else {
            this.toast.info(this.statusLabel(res.body.status));
          }
        },
        error: (err) => {
          if (ver !== this.contextVersion) return;
          this.toast.fromProblem(err);
        },
      });
  }

  // ==================== RECONCILE NON-EXECUTION (API 32) ====================

  isReconciled(operationId: string): boolean {
    return this.reconciledIds().has(operationId.toLowerCase());
  }

  canReconcileOperation(op: GateOperationResponse): boolean {
    if (!this._canReconcile()) return false;
    if (op.completionMode !== 'Hardware') return false;
    if (op.status !== 'TimedOut' && op.status !== 'Unknown') return false;
    if (!this.matchesGate(op.gateId)) return false;
    return !this.isReconciled(op.operationId);
  }

  openReconcileModal(op: GateOperationResponse): void {
    if (!this.canReconcileOperation(op)) return;
    this.reconcileTarget.set(op);
    this.reconcileEvidence = '';
    this.reconcileConfirmed.set(false);
    this.reconcileError.set(null);
  }

  closeReconcileModal(): void {
    if (this.reconcileSubmitting()) return;
    this.reconcileTarget.set(null);
    this.reconcileEvidence = '';
    this.reconcileConfirmed.set(false);
    this.reconcileError.set(null);
  }

  submitReconciliation(): void {
    const target = this.reconcileTarget();
    if (!target || !this.canReconcileOperation(target) || this.reconcileSubmitting()) return;

    const trimmed = this.reconcileEvidence.trim();
    if (!trimmed || trimmed.length > 500) {
      this.reconcileError.set(this.t('evidenceRequired'));
      return;
    }
    if (!this.reconcileConfirmed()) return;

    const ver = this.contextVersion;
    this.reconcileSubmitting.set(true);
    this.reconcileError.set(null);

    this.reconcileSub = this.api
      .reconcileNonExecution(target.operationId, trimmed)
      .pipe(
        finalize(() => {
          if (ver === this.contextVersion) this.reconcileSubmitting.set(false);
        }),
      )
      .subscribe({
        next: (updated) => {
          if (ver !== this.contextVersion) return;
          this.markReconciled(target.operationId);
          if (updated?.operationId && this.matchesGate(updated.gateId)) {
            this.upsertLocalOperation(updated);
            this.store.upsertOperation(updated, true);
          }
          this.reconcileTarget.set(null);
          this.reconcileEvidence = '';
          this.reconcileConfirmed.set(false);
          this.toast.success(this.t('reconcileSuccess'));
        },
        error: (err) => {
          if (ver !== this.contextVersion) return;
          const status = Number(err?.status ?? 0);
          if (status === 409) {
            this.markReconciled(target.operationId);
          }
          const fallback =
            status === 400
              ? this.t('evidenceRequired')
              : status === 403
                ? this.lang.isRTL()
                  ? 'غير مصرح بتنفيذ التوثيق.'
                  : 'Not authorized to reconcile this operation.'
                : status === 404
                  ? this.lang.isRTL()
                    ? 'العملية غير موجودة.'
                    : 'Operation not found.'
                  : status === 409
                    ? this.lang.isRTL()
                      ? 'تم توثيق هذه العملية بالفعل أو حالتها غير صالحة.'
                      : 'Operation is already reconciled or in an invalid state.'
                    : this.t('loadError');
          const msg = this.errorExtractor.extractErrorMessage(err, fallback);
          this.reconcileError.set(msg);
          this.toast.error(msg);
        },
      });
  }

  private markReconciled(operationId: string): void {
    const normalizedOp = String(operationId ?? '').trim().toLowerCase();
    if (!normalizedOp) return;
    const next = new Set(this.reconciledIds());
    next.add(normalizedOp);
    this.reconciledIds.set(next);
    this.persistReconciledIds(this.normalizedGateId(), next);
  }

  private loadPersistedReconciledIds(gateId: string): Set<string> {
    if (!gateId || typeof localStorage === 'undefined') return new Set();
    try {
      const raw = localStorage.getItem(`${RECONCILED_OPS_STORAGE_PREFIX}${gateId}`);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return new Set();
      return new Set(
        parsed
          .map((item) => String(item ?? '').trim().toLowerCase())
          .filter(Boolean)
          .slice(-MAX_PERSISTED_RECONCILED_IDS),
      );
    } catch {
      return new Set();
    }
  }

  private persistReconciledIds(gateId: string, ids: Set<string>): void {
    if (!gateId || typeof localStorage === 'undefined') return;
    try {
      const trimmed = Array.from(ids).slice(-MAX_PERSISTED_RECONCILED_IDS);
      if (trimmed.length === 0) {
        localStorage.removeItem(`${RECONCILED_OPS_STORAGE_PREFIX}${gateId}`);
      } else {
        localStorage.setItem(
          `${RECONCILED_OPS_STORAGE_PREFIX}${gateId}`,
          JSON.stringify(trimmed),
        );
      }
    } catch {
      // Ignore storage quota/private mode failures; in-memory set remains active.
    }
  }

  // ==================== REAL-TIME SYNC ====================

  private handleIncomingOperation(op: GateOperationResponse): void {
    if (!op?.operationId || !this.matchesGate(op.gateId)) return;
    this.upsertLocalOperation(op);

    const active = this.activeManualOp();
    if (active && active.operationId.toLowerCase() === op.operationId.toLowerCase()) {
      const prevStatus = active.status;
      this.activeManualOp.set(op);
      if (prevStatus !== op.status) {
        if (op.status === 'Completed') {
          this.toast.success(this.t('manualCompletedNotice'));
        } else if (op.status === 'Failed') {
          this.manualOpenError.set(op.reasonMessage || this.t('manualFailedNotice'));
          this.toast.error(op.reasonMessage || this.t('manualFailedNotice'));
        } else if (op.status === 'TimedOut' || op.status === 'Unknown') {
          this.toast.warn(op.reasonMessage || this.t('manualUncertainNotice'));
        }
      }
    }

    const detail = this.detailsOp();
    if (detail && detail.operationId.toLowerCase() === op.operationId.toLowerCase()) {
      this.detailsOp.set(op);
    }
  }

  private upsertLocalOperation(op: GateOperationResponse): void {
    const filter = this.statusFilter();
    const list = this.operations().filter(
      (item) => item.operationId.toLowerCase() !== op.operationId.toLowerCase(),
    );
    if (!filter || op.status === filter) {
      list.unshift(op);
      list.sort((a, b) => Date.parse(b.createdAtUtc || '') - Date.parse(a.createdAtUtc || ''));
    }
    this.operations.set(list.slice(0, 100));
  }

  // ==================== FORMATTERS ====================

  statusLabel(status: GateOperationStatus): string {
    return this.t(`status${status}`);
  }

  typeLabel(type: GateOperationResponse['operationType']): string {
    return this.t(`type${type}`);
  }

  modeLabel(mode: GateOperationResponse['completionMode']): string {
    return this.t(`mode${mode}`);
  }

  formatUtc(iso: string | null | undefined): string {
    return formatUtcInCairo(iso, true);
  }

  shortId(id: string | null | undefined): string {
    const raw = String(id ?? '').trim();
    if (!raw) return '—';
    return raw.length > 13 ? `${raw.slice(0, 8)}…${raw.slice(-4)}` : raw;
  }

  private normalizedGateId(): string {
    return String(this._gateId() ?? '').trim().toLowerCase();
  }

  private matchesGate(targetGateId: string | null | undefined): boolean {
    const current = this.normalizedGateId();
    const target = String(targetGateId ?? '').trim().toLowerCase();
    return !!current && !!target && current === target;
  }
}
