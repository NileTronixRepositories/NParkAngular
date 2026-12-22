import { ActiveTicketsBlockComponent } from './active-tickets-block';
import { ExitGateBalanceComponent } from './exit-gate-balance';
import { ExitTodayTicketsComponent } from './exit-today-tickets';
import { SupervisorGateOperationsComponent } from '../Shared/supervisor-gate-operations/supervisor-gate-operations';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, Inject, OnInit, OnDestroy, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';

import {
  TicketDto,
  CalculateSalaryResponse,
  ValidateExitByVehicleNumberResponse,
  ValidateExitByTextResponse,
  SearchTicketResponse,
  ExitEligibility,
} from '../../Domain/tickets/tickets.model';
import {
  GateOperationResponse,
  newerOperation,
  shouldAcceptIncomingOperationState,
  validExitOperation,
  validUuid,
  normalizeGateOperationResponse,
  PendingExitRequest,
  generateGateRequestId,
  isCompletedExitOperation,
  isInFlightGateOperationStatus,
  isTerminalGateOperationStatus,
} from '../../Domain/Gate/gate-operation.models';
import { GateOperationService } from '../../Services/Gate/gate-operation.service';
import { GateOperationStoreService } from '../../Services/Gate/gate-operation-store.service';
import { TicketsServices } from '../../Services/Tickets/tickets-services';

import { LanguageService } from '../../Services/i18n/language-service';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';
import { EXITGATE_I18N } from './exitgate.i18n';
import {
  GateConnectionInfo,
  LprAutomationMode,
  GateServices,
} from '../../Services/Gate/gate-services';
import {
  GatePeripheralFacade,
  isExitConfiguration,
} from '../../Services/Gate/gate-peripheral.facade';
import { AuthService } from '../../Services/Auth/auth-service';
import { GateDevicePeripheral } from '../../Domain/Auth/auth.models';
import { LocalHealthService } from '../../Services/Gate/local-health.service';
import { ToastServices } from '../../Services/Toster/toast-services';

import { ExitGateDevicesBlockComponent } from './exit-gate-devices-block-component/exit-gate-devices-block-component';
import { ExitSanctionsBlockComponent } from './exit-sanctions-block-component/exit-sanctions-block-component';
import { ExitValidationBlockComponent } from './exit-validation-block-component/exit-validation-block-component';
import { SearchBlockComponent } from '../Shared/search-block-component/search-block-component';
import { ExitTourService } from '../../Services/Exit/exit-tour.service';

import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { ScanHubService, ScanFileMessage } from '../../Services/Gate/scan-hub.service';
import { ScannerAttachmentService } from '../../Services/Gate/scanner-attachment.service';
import {
  LprSignalRService,
  LprCaptureEvent,
  MqttCaptureDetectedEvent,
} from '../../Services/Gate/lpr-signalr.service';
import { SanctionService } from '../../Services/Sanction/sanction.service';
import { SanctionDto } from '../../Domain/Sanction/sanction.models';
import { TicketExceedTransactionService } from '../../Services/TicketExceedTransaction/ticket-exceed-transaction.service';
import { CreateTicketExceedTransactionResponse } from '../../Domain/TicketExceedTransaction/ticket-exceed-transaction.models';
import { Subject, merge, auditTime, buffer, forkJoin, of, Subscription, timer } from 'rxjs';
import { catchError, finalize, map, switchMap } from 'rxjs/operators';
import { FinanceRecoveryService } from '../../Services/Finance/finance-recovery.service';
import {
  BasePaymentReceipt,
  BasePaymentRecoveryRecord,
  MAX_SANCTION_IDEMPOTENCY_KEY_LENGTH,
  PendingSanctionRecoveryRecord,
  isPositiveMoney,
  isUncertainFinanceHttpOutcome,
  isValidNonNegativeMoney,
  moneyEquals,
  validBusinessDate,
  validConfirmationTime,
  sumMoneyAmounts,
} from '../../Domain/finance/finance.models';
import { SupervisorFinanceV2ModalComponent } from '../Finance/supervisor-finance-v2-modal/supervisor-finance-v2-modal';
import { ParkingSettlementReceipt } from '../../Domain/finance/finance.models';
import { TicketDetailsModalBlockComponent } from '../Shared/ticket-details-modal-block-component/ticket-details-modal-block-component';
import { ErrorExtractorService } from '../../Services/Shared/error-extractor.service';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { LocalPrintService } from '../../Services/Print/local-print.service';
import { TicketPrintService } from '../../Services/Print/ticket-print.service';
import { ExitPrintService } from '../../Services/Exit/exit-print.service';
import { Configurationervices } from '../../Services/configuration/configurationervices';
import { PriceType } from '../../Domain/parking-config/parking-config.model';
import { environment } from '../../Shared/environment/environment';

type ExitToastLevel = 'success' | 'warn' | 'error' | 'info';
type ExitValidationOrigin = 'scan' | 'search' | 'lpr';

interface ExitValidationOptions {
  autoExitIfEligible?: boolean;
  expectedTicketId?: string | null;
  requiresExplicitConfirmation?: boolean;
  origin?: ExitValidationOrigin;
}

@Component({
  selector: 'app-exitgate-component',
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    ActiveTicketsBlockComponent,
    ExitGateBalanceComponent,
    ExitTodayTicketsComponent,
    SupervisorGateOperationsComponent,
    FormsModule,
    ExitGateDevicesBlockComponent,
    ExitSanctionsBlockComponent,
    SearchBlockComponent,
    SupervisorFinanceV2ModalComponent,
    TicketDetailsModalBlockComponent,
    TranslatePipePipe,
    ExitValidationBlockComponent,
  ],
  templateUrl: './exitgate-component.html',
  styleUrls: ['./exitgate-component.css'],
  providers: [
    {
      provide: I18N_DICT,
      useValue: EXITGATE_I18N,
    },
  ],
})
export class ExitgateComponent implements OnInit, OnDestroy {
  // ====== Injects ======
  private readonly svc = inject(TicketsServices);
  private readonly gateSvc = inject(GateServices);
  private readonly gatePeripheralFacade = inject(GatePeripheralFacade);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastServices);
  private readonly exitTour = inject(ExitTourService);

  // NEW: SignalR Hub
  readonly dashboardHub = inject(DashboardHubService);
  private readonly scanHub = inject(ScanHubService);
  private readonly scannerAttachment = inject(ScannerAttachmentService);
  readonly lprSignalR = inject(LprSignalRService);
  private readonly sanctionSvc = inject(SanctionService);
  private readonly ticketExceedTransactionSvc = inject(TicketExceedTransactionService);
  private readonly localPrint = inject(LocalPrintService);
  private readonly ticketPrint = inject(TicketPrintService);
  private readonly exitPrint = inject(ExitPrintService);
  private readonly parkingConfigSvc = inject(Configurationervices);
  private readonly gateOperationSvc = inject(GateOperationService);
  private readonly gateOperationStore = inject(GateOperationStoreService);
  private readonly financeRecovery = inject(FinanceRecoveryService);
  private readonly localHealth = inject(LocalHealthService);

  startTour(): void {
    this.exitTour.startTour();
  }

  get currentGateId(): string | null {
    const id = this.auth.getGateId();
    return id != null && String(id).trim() !== '' ? String(id).trim() : null;
  }

  constructor(
    public lang: LanguageService,
    @Inject(I18N_DICT) private dict: I18nDict,
  ) {}

  t(key: string, params?: any[]): string {
    let text = this.dict[this.lang.current]?.[key] ?? this.lang.fallbackText(key);
    if (params && params.length > 0) {
      params.forEach((p, i) => {
        text = text.replace(`{${i}}`, p);
      });
    }
    return text;
  }

  private notify(level: ExitToastLevel, key: string, params?: any[]): string {
    const message = this.t(key, params);
    this.showToast(level, message);
    return message;
  }

  private showToast(level: ExitToastLevel, message: string): void {
    if (!message) return;
    if (level === 'success') {
      this.toast.success(message);
      return;
    }
    if (level === 'info') {
      if (typeof this.toast.info === 'function') {
        this.toast.info(message);
      } else {
        this.toast.warn(message);
      }
      return;
    }
    if (level === 'warn') {
      this.toast.warn(message);
      return;
    }
    this.toast.error(message);
  }

  private clearValidationFeedback(): void {
    this.validationError = null;
    this.validationOpenGateError = null;
    this.validationMessage = null;
    this.validationCalculatedFee = null;
    this.validationAwaitingCollection = false;
    this.validationCollectingAndExiting = false;
    this.currentExitEligibility = null;
    this.salarySummary = null;
    this.boundQuoteContext = null;
    this.selectedValidationTicketId = null;
    this.requiresExplicitExitConfirmation = false;
  }

  // ====== Gate devices / state ======
  gatePeripheral: GateDevicePeripheral | null = null;
  operationalPriceType: PriceType | null = null;
  manualOpenLoading = false;
  confirmingManualOpen = false;
  reconcilingOperation = false;
  reconcilableGateOperations: GateOperationResponse[] = [];
  supervisorReconcileEvidence: Record<string, string> = {};
  private selectedTicketValidExitDate: { ticketId: string; validExitDate: string } | null = null;

  // ====== Dashboard KPI ======
  scannedFile: { name: string; url: string; safeUrl?: any; type: string; bytes: any } | null = null;
  snapshotLoading = false;
  snapshotError: string | null = null;
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly errorExtractor = inject(ErrorExtractorService);

  // ====== Real-time Search ======
  searchingTickets = false;
  searchResults: TicketDto[] = [];
  headerTicketSearchText = '';

  salarySummary: CalculateSalaryResponse | null = null;

  // ====== Exit / collect flags ======
  addingExitTicket = false;

  showFinanceV2SettlementModal = false;

  // Ticket Details Modal
  showTicketDetailsModal = false;
  selectedTicketForModal: TicketDto | null = null;

  // Cashier confirm & Finance V2 Base Payment Recovery (WP C & WP D)
  basePaymentInFlight = false;
  pendingBasePaymentAttempt: BasePaymentRecoveryRecord | null = null;
  verifyingBasePayment = false;
  verifiedBasePaymentReceipt: BasePaymentReceipt | null = null;
  basePaymentRecoveryError: string | null = null;
  private boundQuoteContext: {
    ticketId: string;
    basePrice: number;
    actorId: string;
    gateId: string;
  } | null = null;

  // Sanctions & Finance V2 Sanction Recovery (WP E)
  allSanctions: SanctionDto[] = [];
  selectedSanctionIds: string[] = [];
  registeringExceed = false;
  isExceedRegistered = false;
  isExceedAlreadyExists = false;
  exceedAmount = 0;
  totalPriceAfterExceed = 0;
  ticketExceedTransaction: CreateTicketExceedTransactionResponse | null = null;
  selectedTicketForExceed: SearchTicketResponse | null = null;
  exitSelectedTicketLoading = false;
  sanctionsTicketsRefreshNonce = 0;
  pendingSanctionRecovery: PendingSanctionRecoveryRecord | null = null;

  // ====== Exit Validation ======
  vehicleValidationLoading = false;
  textValidationLoading = false;
  textValidationResult: ValidateExitByTextResponse | null = null;
  detectedVehicleNumber = '';
  validationMessage: string | null = null;
  validationError: string | null = null;
  gateConnectionInfo: GateConnectionInfo | null = null;
  gateConnectionLoading = false;
  gateConnectionError: string | null = null;
  validationOpenGateLoading = false;
  validationOpenGateError: string | null = null;
  validationCalculatedFee: number | null = null;
  validationAwaitingCollection = false;
  validationCollectingAndExiting = false;
  currentExitEligibility: ExitEligibility | null = null;
  activeExitGateOperation: GateOperationResponse | null = null;
  pendingExitRequest: PendingExitRequest | null = null;
  exitSubmissionUncertain = false;
  exitRequestConflict = false;
  exceedTransactions: CreateTicketExceedTransactionResponse[] = [];
  private readonly printedExceedTransactionIds = new Set<string>();
  private lastValidatedInputText: string | null = null;

  clearValidationTextNonce = 0;
  focusValidationTextNonce = 0;
  setValidationTextNonce = 0;
  validationTextValue = '';
  selectedValidationTicketId: string | null = null;
  requiresExplicitExitConfirmation = false;
  private pendingExitValidation: {
    text: string;
    source: 'validationText' | 'universal';
    options?: ExitValidationOptions;
  } | null = null;

  private readonly subscriptions = new Subscription();
  private readonly invalidations = new Subject<'balance' | 'tickets' | 'both'>();
  readonly balanceRefresh = new Subject<void>();
  readonly ticketsRefresh = new Subject<void>();
  private readonly session = this.auth.exitSession();
  private readonly token = this.auth.token;
  private readonly captures = new Set<string>();
  private deferredCapture?: LprCaptureEvent;
  observedCapture: LprCaptureEvent | null = null;
  captureMessage = '';
  private plateKey: string | null = null;
  private disposed = false;

  get currentSession(): boolean {
    return !this.disposed && !!this.session?.canRead && this.auth.activeToken() === this.token;
  }

  get canFinance(): boolean {
    return this.currentSession && (!this.isSupervisor || !!this.session?.canSettle);
  }

  get cashierReady(): boolean {
    return !this.isSupervisor && this.isExitGateConnectionReady;
  }

  get isExitGateConnectionReady(): boolean {
    return (
      this.currentSession &&
      !!this.gateConnectionInfo &&
      this.operationalPriceType !== null &&
      (!this.gateConnectionInfo.enableExitGateMqtt ||
        this.gatePeripheralFacade.hasControlConnection(this.gateConnectionInfo))
    );
  }

  get paymentBusy(): boolean {
    return this.basePaymentInFlight || this.registeringExceed || this.verifyingBasePayment;
  }

  private get isExitValidationBusy(): boolean {
    return (
      this.paymentBusy ||
      this.textValidationLoading ||
      this.vehicleValidationLoading ||
      this.addingExitTicket ||
      this.validationOpenGateLoading
    );
  }

  get isSupervisor(): boolean {
    return !!this.session?.supervisor;
  }

  get canSettleMemberships(): boolean {
    return this.isSupervisor && !!this.auth.canAccessGateMembershipSettlement;
  }

  get supervisorName(): string | null {
    return this.auth.userName;
  }

  ngOnInit(): void {
    this.subscriptions.add(this.auth.sessionChanged$.subscribe(() => this.dispose()));
    this.loadGateConnectionInfo();
  }

  loadGateConnectionInfo(): void {
    if (!this.currentSession || this.gateConnectionLoading || this.gateConnectionInfo) return;
    const gateId = this.session!.gateId;
    this.gateConnectionLoading = true;
    this.gateConnectionError = null;
    this.subscriptions.add(
      forkJoin({
        info: this.gatePeripheralFacade.getConnectionInfo(gateId),
        config: this.parkingConfigSvc.getOperationalConfiguration(true),
      })
        .pipe(finalize(() => (this.gateConnectionLoading = false)))
        .subscribe({
          next: ({ info, config }) => {
            if (!this.currentSession) return;
            if (
              !isExitConfiguration(info, gateId) ||
              !this.sameId(config?.gateId, gateId) ||
              ![PriceType.Entry, PriceType.Exit].includes(config.priceType)
            ) {
              this.gateConnectionError = this.t('gate_connection_required');
              return;
            }
            this.operationalPriceType = config.priceType;
            this.gateConnectionInfo = info;
            this.gatePeripheral = this.gatePeripheralFacade.mergeConnectionInfo(
              this.auth.getGateData(),
              info,
            );
            if (!this.isExitGateConnectionReady)
              this.gateConnectionError = this.t('gate_controller_mapping_missing');
            this.connectWorkspace();
          },
          error: () => (this.gateConnectionError = this.t('gate_connection_required')),
        }),
    );
  }

  private connectWorkspace(): void {
    const hub = this.dashboardHub;
    const add = (subscription: Subscription) => this.subscriptions.add(subscription);
    add(
      this.invalidations
        .pipe(buffer(this.invalidations.pipe(auditTime(150))))
        .subscribe((events) => {
          if (events.some((event) => event !== 'tickets')) this.balanceRefresh.next();
          if (events.some((event) => event !== 'balance')) this.ticketsRefresh.next();
        }),
    );
    add(hub.gateBalanceChanged$.subscribe(() => this.invalidations.next('balance')));
    add(hub.activeTicketsChanged$.subscribe(() => this.invalidations.next('tickets')));
    add(hub.ticketAdded$.subscribe(() => this.invalidations.next('tickets')));
    add(
      hub.ticketExited$.subscribe((event) => {
        if (this.sameId(event.gateId, this.currentGateId)) this.invalidations.next('both');
      }),
    );
    add(
      this.gateOperationStore.operationUpdates$.subscribe((op) => this.applyExitGateOperation(op)),
    );
    add(
      merge(hub.reconnected$, this.lprSignalR.reconnected$)
        .pipe(auditTime(100))
        .subscribe(() => this.resync()),
    );
    add(
      timer(30000, 30000).subscribe(() => {
        if (hub.state() !== 'Connected' || this.lprSignalR.state() !== 'Connected') this.resync();
      }),
    );
    add(this.lprSignalR.exitProcessed$.subscribe((event) => this.handleCapture(event, 'Backend')));
    add(
      this.lprSignalR.mqttCaptureDetected$.subscribe((event) =>
        this.handleMqttCaptureDetected(event),
      ),
    );
    if (!this.isSupervisor) {
      this.restoreFinanceRecoveryForCurrentContext();
      this.loadSanctions();
      add(
        this.lprSignalR.vehicleDetected$.subscribe((event) =>
          this.handleCapture(event, 'Frontend'),
        ),
      );
      add(this.scanHub.scan$.subscribe((msg) => this.handleScannedFile(msg)));
      void this.scanHub
        .start()
        .then(() => {
          if (this.currentSession) this.scanHub.joinStation(this.session!.gateId);
        })
        .catch(() => this.notify('warn', 'scan_render_failed'));
      const url = this.gatePeripheralFacade.cameraUrl(this.gateConnectionInfo);
      if (url) this.loadCameraSnapshot(url);
      add(
        timer(0, 5000)
          .pipe(switchMap(() => this.localHealth.checkPcHealth()))
          .subscribe((healthy) => {
            if (this.gatePeripheral) this.gatePeripheral.hasPc = healthy;
          }),
      );
    }
    this.recoverExitOperationsForCurrentContext();
    void Promise.allSettled([hub.start(), this.lprSignalR.start()]);
  }

  resync(): void {
    if (!this.currentSession) return;
    this.refreshBoth();
    this.recoverExitOperationsForCurrentContext();
  }

  private refreshBoth(): void {
    this.balanceRefresh.next();
    this.ticketsRefresh.next();
  }

  private dispose(): void {
    this.disposed = true;
    this.subscriptions.unsubscribe();
    this.exitTour.cancelTour();
    this.gateConnectionInfo = null;
    this.operationalPriceType = null;
    this.gatePeripheral = null;
    this.showFinanceV2SettlementModal = false;
    this.observedCapture = null;
    this.deferredCapture = undefined;
    this.captures.clear();
    this.activeExitGateOperation = null;
    this.pendingExitRequest = null;
    this.selectedTicketForExceed = null;
    this.textValidationResult = null;
    this.selectedValidationTicketId = null;
    this.requiresExplicitExitConfirmation = false;
    this.pendingExitValidation = null;
    this.clearScannedFile();
  }

  ngOnDestroy(): void {
    if (!this.disposed && this.auth.token === this.token) {
      void Promise.allSettled([
        this.dashboardHub.stop(),
        this.scanHub.stop(),
        this.lprSignalR.stop(),
      ]);
    }
    this.dispose();
  }

  private handleCapture(event: LprCaptureEvent, mode: LprAutomationMode): void {
    if (
      !this.currentSession ||
      this.gateConnectionInfo?.lprAutomationMode !== mode ||
      event?.automationMode !== mode ||
      !this.sameId(event.gateId, this.currentGateId) ||
      !validUuid(event.captureId) ||
      event.duplicateOf != null ||
      typeof event.vehicleNumber !== 'string' ||
      !event.vehicleNumber.trim() ||
      typeof event.vehicleNumberKey !== 'string' ||
      !event.vehicleNumberKey.trim()
    )
      return;
    const key = event.captureId.toLowerCase();
    if (this.captures.has(key)) return;
    if (mode === 'Frontend') {
      if (
        !this.cashierReady ||
        event.disposition !== 'FrontendAccepted' ||
        event.operation ||
        (event.ticketId != null && !validUuid(event.ticketId))
      )
        return;
    } else if (event.disposition === 'BackendAccepted' || event.disposition === 'OperationReused') {
      if (!event.operation) return;
      let op: GateOperationResponse;
      try {
        op = normalizeGateOperationResponse(event.operation);
      } catch {
        return;
      }
      if (
        !this.scopedOperation(op) ||
        !this.sameId(op.ticketId, event.ticketId) ||
        (event.disposition === 'BackendAccepted' &&
          (op.source !== 'Lpr' || !this.sameId(event.captureId, op.captureId)))
      )
        return;
      this.gateOperationStore.upsertOperation(op, false);
      if (this.activeExitGateOperation && newerOperation(this.activeExitGateOperation, op)) return;
    } else if (!['NotEligible', 'Rejected'].includes(event.disposition) || event.operation) return;

    this.captures.add(key);
    if (this.captures.size > 256) this.captures.delete(this.captures.values().next().value!);
    this.detectedVehicleNumber = event.vehicleNumber;
    this.observedCapture = event;
    this.captureMessage = event.reasonCode
      ? this.getExitValidationBusinessMessage({
          reasonCode: event.reasonCode,
        } as ValidateExitByTextResponse)
      : this.t('v2' + event.disposition);
    if (mode === 'Backend') return;

    if (this.isExitValidationBusy || this.pendingBasePaymentAttempt || this.pendingSanctionRecovery)
      this.deferredCapture = event;
    else this.validatePlate(event);
  }

  loadDeniedCapture(event: LprCaptureEvent): void {
    if (
      !this.cashierReady ||
      this.isExitValidationBusy ||
      this.pendingBasePaymentAttempt ||
      this.pendingSanctionRecovery ||
      event?.disposition !== 'NotEligible' ||
      !event.vehicleNumberKey?.trim()
    )
      return;
    this.validatePlate(event, false);
  }

  private validatePlate(event: LprCaptureEvent, autoExitIfEligible = true): void {
    if (
      !this.cashierReady ||
      this.pendingExitRequest ||
      this.pendingBasePaymentAttempt ||
      this.pendingSanctionRecovery
    )
      return;
    this.clearValidationFeedback();
    this.textValidationResult = null;
    this.vehicleValidationLoading = true;
    this.plateKey = event.vehicleNumberKey;
    this.lastValidatedInputText = null;
    this.subscriptions.add(
      this.svc.validateExitByVehicleNumber(event.vehicleNumberKey).subscribe({
        next: (result) => {
          this.vehicleValidationLoading = false;
          if (!this.cashierReady || (event.ticketId && !this.sameId(result.ticketId, event.ticketId))) {
            this.validationError = this.t('failed_to_validate');
            this.processPendingExitValidation();
            return;
          }
          this.handleExitValidationResult(
            { ...result, inputText: event.vehicleNumberKey, matchType: 'VehicleNumber' },
            autoExitIfEligible && !!event.ticketId,
            {
              expectedTicketId: event.ticketId ?? null,
              requiresExplicitConfirmation: false,
              origin: 'lpr',
            },
          );
        },
        error: () => {
          this.vehicleValidationLoading = false;
          this.validationError = this.t('failed_to_validate');
          this.processPendingExitValidation();
        },
      }),
    );
  }

  private handleScannedFile(msg: ScanFileMessage): void {
    const currentGateId = this.auth.getGateId();
    if (msg.stationId && currentGateId && !this.sameId(msg.stationId, currentGateId)) {
      return;
    }

    this.showToast('success', `${this.t('scanner_ready')}: ${msg.fileName}`);

    if (this.scannedFile?.url) {
      this.scannerAttachment.revokeUrl(this.scannedFile.url);
    }

    try {
      const attachment = this.scannerAttachment.fromScanMessage(msg);

      this.scannedFile = {
        name: attachment.name,
        url: attachment.url,
        safeUrl: attachment.safeUrl,
        type: attachment.type,
        bytes: attachment.bytes,
      };

      this.cdr.markForCheck();
    } catch (err) {
      this.notify('error', 'scan_render_failed');
    }
  }

  clearScannedFile(): void {
    if (this.scannedFile?.url) {
      this.scannerAttachment.revokeUrl(this.scannedFile.url);
    }

    this.scannedFile = null;
    this.cdr.markForCheck();
  }

  retrySnapshot(): void {
    const cameraUrl = this.gatePeripheralFacade.cameraUrl(this.gateConnectionInfo);
    if (!cameraUrl) return;
    this.loadCameraSnapshot(cameraUrl);
  }

  private loadCameraSnapshot(cameraUrl: string): void {
    this.snapshotLoading = true;
    this.snapshotError = null;
    this.cdr.markForCheck();

    this.subscriptions.add(
      this.gateSvc.getSnapshot(cameraUrl).subscribe({
        next: (blob) => {
          this.attachSnapshotBlob(blob);
        },
        error: () => {
          this.snapshotLoading = false;
          this.snapshotError = this.t('snapshot_failed');
          this.notify('warn', 'snapshot_failed');
          this.cdr.markForCheck();
        },
        complete: () => {
          this.snapshotLoading = false;
          this.cdr.markForCheck();
        },
      }),
    );
  }

  private attachSnapshotBlob(blob: Blob): void {
    if (this.scannedFile?.url) {
      this.scannerAttachment.revokeUrl(this.scannedFile.url);
    }

    const attachment = this.scannerAttachment.fromSnapshotBlob(blob);
    this.scannedFile = {
      name: attachment.name,
      url: attachment.url,
      safeUrl: attachment.safeUrl,
      type: attachment.type,
      bytes: attachment.bytes,
    };

    this.cdr.markForCheck();
  }

  private handleTicketExceedError(err: any): void {
    const code = this.extractProblemCode(err);

    if (
      code === 'TicketExceedTransaction.AlreadyExists' ||
      code === 'OvernightPenaltyAlreadyCovered' ||
      code === 'Sanction.AlreadyApplied'
    ) {
      this.isExceedRegistered = false;
      this.isExceedAlreadyExists = true;
      this.ticketExceedTransaction = null;
      this.exceedAmount = 0;
      this.totalPriceAfterExceed = 0;
      this.notify(
        'warn',
        code === 'Sanction.AlreadyApplied' ? 'sanction_already_applied' : 'exceed_already_exists',
      );
      if (this.lastValidatedInputText) {
        this.revalidateSanctionTargetTicket();
      }
      return;
    }

    if (code === 'Payment.AmountChanged' || code === 'Payment.ExpectedAmountRequired') {
      this.notify('warn', 'sanction_conflict_amount');
      this.loadSanctions();
      return;
    }

    if (code === 'Payment.AmountMustBePositive') {
      this.notify('warn', 'sanction_amount_positive_required');
      return;
    }

    if (code === 'Payment.ValidityChanged') {
      this.notify('warn', 'sanction_conflict_validity');
      this.revalidateSanctionTargetTicket();
      return;
    }

    if (code === 'Payment.IdempotencyConflict' || code === 'Payment.IdempotencyKeyRequired') {
      this.notify('warn', 'sanction_conflict_idempotency');
      this.revalidateSanctionTargetTicket();
      return;
    }

    if (code === 'Ticket.NotFound') {
      this.notify('warn', 'ticket_refresh_required');
      return;
    }

    if (code === 'Sanction.NotFound') {
      this.notify('warn', 'sanction_refresh_required');
      this.loadSanctions();
      return;
    }

    if (code === 'Token.GateOrUser.NotFound' || code === 'Gate.NotFound') {
      this.notify('warn', 'gate_session_invalid');
      return;
    }

    if (code === 'User.NotFound') {
      this.notify('warn', 'user_not_found');
      return;
    }

    if (code === 'TicketId.Required') {
      this.notify('warn', 'please_select_ticket');
      return;
    }

    if (code === 'SanctionIds.Required') {
      this.notify('warn', 'please_select_sanction');
      return;
    }

    if (code === 'SanctionIds.Duplicated') {
      this.notify('warn', 'duplicate_sanctions');
      return;
    }

    const message = this.errorExtractor.extractErrorMessage(err, this.t('failed_register_exceed'));
    this.showToast('error', message);
  }

  private extractProblemCode(err: any): string | null {
    const raw = err?.error ?? err;
    const errors = raw?.errors;

    if (Array.isArray(errors)) {
      const match = errors.find((item) => item?.code);
      return match?.code ?? null;
    }

    return typeof raw?.code === 'string' ? raw.code : null;
  }

  private loadSanctions(): void {
    this.sanctionSvc.getAll().subscribe({
      next: (res) => (this.allSanctions = res || []),
      error: (err) => this.toast.fromProblem(err),
    });
  }

  onToggleSanction(id: string): void {
    if (!id || this.registeringExceed) {
      return;
    }

    const idx = this.selectedSanctionIds.indexOf(id);
    if (idx >= 0) {
      this.selectedSanctionIds.splice(idx, 1);
    } else {
      this.selectedSanctionIds.push(id);
    }
  }

  get canExitSelectedSanctionTicket(): boolean {
    const ticketId = this.selectedTicketForExceed?.id;
    if (!ticketId) return false;

    if (this.salarySummary && this.sameId(this.salarySummary.ticketId, ticketId)) {
      return !!(this.salarySummary.isValidForExit || this.salarySummary.isExitValid);
    }

    if (this.textValidationResult && this.sameId(this.textValidationResult.ticketId, ticketId)) {
      return !!this.textValidationResult.isValidForExit;
    }

    return false;
  }

  onExceedTicketSelected(ticket: SearchTicketResponse): void {
    if (!this.cashierReady || this.paymentBusy) return;
    this.salarySummary = null;
    this.selectedTicketForExceed = ticket;
    this.selectedTicketValidExitDate = null;
    this.resetExceedState(true);
    this.refreshPendingSanctionForTicket(ticket?.id ?? null);

    if (!this.isSupervisor && ticket?.id) {
      this.refreshQuoteForSanctionTicket(ticket.id);
    }
  }

  private refreshQuoteForSanctionTicket(ticketId: string): void {
    const authContext = this.getExitAuthContext();
    const quote$ = this.svc.calculateTicketSalary(ticketId, []);
    if (!quote$) return;
    quote$.pipe(catchError(() => of(null))).subscribe((summary) => {
      if (
        !summary ||
        !this.sameId(summary.ticketId, ticketId) ||
        !this.sameId(this.selectedTicketForExceed?.id, ticketId) ||
        !this.isSameExitAuthContext(authContext)
      )
        return;
      const normalizedDate = this.extractIsoDateOnly(summary.validExitDate);
      if (normalizedDate) {
        this.selectedTicketValidExitDate = { ticketId, validExitDate: normalizedDate };
      }
      if (!this.textValidationResult || this.sameId(this.textValidationResult.ticketId, ticketId)) {
        this.salarySummary = summary;
      }
      this.cdr.markForCheck();
    });
  }

  private revalidateSanctionTargetTicket(ticketId = this.selectedTicketForExceed?.id): void {
    if (!ticketId || !this.cashierReady) return;
    if (this.sameId(this.textValidationResult?.ticketId, ticketId)) {
      this.revalidateOriginal(ticketId, this.lastValidatedInputText, this.plateKey, false);
    } else this.refreshQuoteForSanctionTicket(ticketId);
  }

  submitExceedForValidatedTicket(): void {
    const result = this.textValidationResult;
    const ticketId = this.selectedTicketForExceed?.id ?? result?.ticketId ?? null;
    this.submitExceed(ticketId);
  }

  exitSelectedTicketAfterExceed(): void {
    const ticket = this.selectedTicketForExceed;
    if (!ticket?.id) {
      this.notify('warn', 'please_select_ticket');
      return;
    }

    if (!this.canExitSelectedSanctionTicket) {
      this.notify('warn', 'not_valid_for_exit');
      this.refreshQuoteForSanctionTicket(ticket.id);
      return;
    }

    if (!this.cashierReady || this.isExitValidationBusy || this.exitSelectedTicketLoading) return;
    this.exitSelectedTicketLoading = true;
    this.subscriptions.add(
      this.svc
        .calculateTicketSalary(ticket.id, [])
        .pipe(finalize(() => (this.exitSelectedTicketLoading = false)))
        .subscribe({
          next: (quote) => {
            if (
              !this.paymentBusy &&
              this.selectedTicketForExceed?.id === ticket.id &&
              quote?.ticketId === ticket.id &&
              quote.isValidForExit === true
            )
              this.executeExitOperation(ticket.id);
            else this.notify('warn', 'not_valid_for_exit');
          },
          error: () => this.notify('warn', 'failed_to_validate'),
        }),
    );
  }

  private getExitFinanceScope(): { actorId: string; gateId: string } {
    const actorId = String(this.auth.userId ?? '').trim();
    const gateId = String(this.auth.getGateId() ?? '').trim();
    return { actorId, gateId };
  }

  restoreFinanceRecoveryForCurrentContext(): void {
    const scope = this.getExitFinanceScope();
    this.boundQuoteContext = null;
    this.verifiedBasePaymentReceipt = null;
    this.basePaymentRecoveryError = null;

    if (!scope.actorId || !scope.gateId) {
      this.pendingBasePaymentAttempt = null;
      this.pendingSanctionRecovery = null;
      return;
    }

    const baseAttempts = this.financeRecovery.getBasePaymentAttemptsForScope(scope);
    this.pendingBasePaymentAttempt =
      baseAttempts.find((item) => item.status !== 'Confirmed') ?? null;

    const pendingSanctions = this.financeRecovery.getPendingSanctionsForScope(scope);
    const activeTicketId =
      this.selectedTicketForExceed?.id ?? this.textValidationResult?.ticketId ?? null;
    this.pendingSanctionRecovery = activeTicketId
      ? (this.financeRecovery.getPendingSanctionForTicket(scope, activeTicketId) ??
        pendingSanctions[0] ??
        null)
      : (pendingSanctions[0] ?? null);
  }

  private refreshPendingSanctionForTicket(ticketId: string | null): void {
    const scope = this.getExitFinanceScope();
    if (!scope.actorId || !scope.gateId) {
      this.pendingSanctionRecovery = null;
      return;
    }
    if (ticketId) {
      this.pendingSanctionRecovery =
        this.financeRecovery.getPendingSanctionForTicket(scope, ticketId) ??
        this.financeRecovery.getPendingSanctionsForScope(scope)[0] ??
        null;
      return;
    }
    this.pendingSanctionRecovery =
      this.financeRecovery.getPendingSanctionsForScope(scope)[0] ?? null;
  }

  private extractIsoDateOnly(raw: string | null | undefined): string | null {
    const match = String(raw ?? '')
      .trim()
      .match(/^(\d{4}-\d{2}-\d{2})/);
    return match ? match[1] : null;
  }

  /**
   * Finance V2 (WP E): Always returns the target ticket's ACTUAL observed validExitDate
   * (including past/expired dates on overnight overdue tickets). Never borrows a date
   * from a different ticket.
   */
  private resolveExpectedValidExitDate(ticketId?: string | null): string | null {
    const candidates: Array<string | null | undefined> = [];

    if (
      this.selectedTicketValidExitDate &&
      (!ticketId || this.sameId(this.selectedTicketValidExitDate.ticketId, ticketId))
    ) {
      candidates.push(this.selectedTicketValidExitDate.validExitDate);
    }

    if (this.salarySummary && (!ticketId || this.sameId(this.salarySummary.ticketId, ticketId))) {
      candidates.push(this.salarySummary.validExitDate);
    }

    if (
      this.textValidationResult &&
      (!ticketId || this.sameId(this.textValidationResult.ticketId, ticketId))
    ) {
      candidates.push(
        this.textValidationResult.validExitDate,
        this.textValidationResult.eligibility?.validExitDate,
      );
    }

    for (const raw of candidates) {
      const normalized = this.extractIsoDateOnly(raw);
      if (normalized) {
        return normalized;
      }
    }

    return null;
  }

  private createSafeSanctionIdempotencyKey(): string {
    const raw = this.ticketExceedTransactionSvc.generateIdempotencyKey();
    return String(raw ?? '')
      .trim()
      .slice(0, MAX_SANCTION_IDEMPOTENCY_KEY_LENGTH);
  }

  replayPendingSanction(): void {
    if (this.registeringExceed || !this.pendingSanctionRecovery) return;
    const record = this.pendingSanctionRecovery;
    this.dispatchSanctionPayment({
      ticketId: record.ticketId,
      sanctionIds: [...record.sanctionIds],
      expectedAmount: record.expectedAmount,
      expectedValidExitDate: record.expectedValidExitDate,
      idempotencyKey: record.idempotencyKey,
    });
  }

  private submitExceed(ticketId: string | null | undefined): void {
    if (!this.cashierReady || this.isExitValidationBusy) return;
    if (!ticketId) {
      this.notify('warn', 'please_select_ticket');
      return;
    }

    const scope = this.getExitFinanceScope();
    const existingPending = this.financeRecovery.getPendingSanctionForTicket(scope, ticketId);
    if (existingPending || this.pendingSanctionRecovery) {
      this.pendingSanctionRecovery = existingPending ?? this.pendingSanctionRecovery;
      this.notify('warn', 'sanction_recovery_title');
      return;
    }

    if (!this.selectedSanctionIds || this.selectedSanctionIds.length === 0) {
      this.notify('warn', 'please_select_sanction');
      return;
    }

    const uniqueSanctionIds = Array.from(new Set(this.selectedSanctionIds));
    if (uniqueSanctionIds.length !== this.selectedSanctionIds.length) {
      this.notify('warn', 'duplicate_sanctions');
      return;
    }

    const expectedAmount = sumMoneyAmounts(
      uniqueSanctionIds.map((id) => this.allSanctions.find((s) => s.id === id)?.amount ?? 0),
    );
    if (!isPositiveMoney(expectedAmount)) {
      this.notify('warn', 'sanction_amount_positive_required');
      return;
    }

    const idempotencyKey = this.createSafeSanctionIdempotencyKey();
    const observedValidExitDate = this.resolveExpectedValidExitDate(ticketId);

    if (validBusinessDate(observedValidExitDate)) {
      this.dispatchSanctionPayment({
        ticketId,
        sanctionIds: uniqueSanctionIds,
        expectedAmount,
        expectedValidExitDate: observedValidExitDate,
        idempotencyKey,
      });
      return;
    }

    this.notify('warn', 'ticket_refresh_required');
    this.refreshQuoteForSanctionTicket(ticketId);
  }

  private dispatchSanctionPayment(req: {
    ticketId: string;
    sanctionIds: string[];
    expectedAmount: number;
    expectedValidExitDate: string;
    idempotencyKey: string;
  }): void {
    const authContext = this.getExitAuthContext();
    const scope = this.getExitFinanceScope();
    if (
      !this.cashierReady ||
      this.isExitValidationBusy ||
      this.pendingBasePaymentAttempt ||
      !req.idempotencyKey ||
      !validBusinessDate(req.expectedValidExitDate) ||
      !isPositiveMoney(req.expectedAmount)
    )
      return;
    const persisted = this.financeRecovery.savePendingSanction({
      ticketId: req.ticketId,
      sanctionIds: req.sanctionIds,
      expectedAmount: req.expectedAmount,
      expectedValidExitDate: req.expectedValidExitDate,
      idempotencyKey: req.idempotencyKey,
      cashierId: scope.actorId,
      gateId: scope.gateId,
      status: 'Submitting',
    });

    if (!persisted) {
      this.notify('error', 'base_payment_storage_unavailable');
      return;
    }

    this.registeringExceed = true;
    this.isExceedAlreadyExists = false;

    this.subscriptions.add(
      this.ticketExceedTransactionSvc
        .create(req)
        .pipe(
          map((response) => {
            const ids = response?.sanctionIds;
            if (
              !response ||
              response.paymentStatus !== 'Confirmed' ||
              typeof response.ticketExceedTransactionId !== 'string' ||
              !response.ticketExceedTransactionId.trim() ||
              !this.sameId(response.ticketId, req.ticketId) ||
              !this.sameId(response.gateId, scope.gateId) ||
              !this.sameId(response.userCollectId, scope.actorId) ||
              !Array.isArray(ids) ||
              ids.length !== req.sanctionIds.length ||
              !req.sanctionIds.every((id) => ids.some((actual) => this.sameId(actual, id))) ||
              !isPositiveMoney(response.exceedAmount) ||
              !moneyEquals(response.exceedAmount, req.expectedAmount) ||
              !validConfirmationTime(response.paymentConfirmedAtUtc) ||
              !validBusinessDate(response.validExitDate)
            ) {
              throw new HttpErrorResponse({ status: 200 });
            }
            return response;
          }),
          finalize(() => {
            this.registeringExceed = false;
            this.processPendingExitValidation();
            this.cdr.markForCheck();
          }),
        )
        .subscribe({
          next: (response) => {
            if (!this.isSameExitAuthContext(authContext)) return;
            this.financeRecovery.clearPendingSanction(scope, req.ticketId);

            this.pendingSanctionRecovery = null;
            this.refreshBoth();
            this.ticketExceedTransaction = response;
            this.exceedAmount = Number(response.exceedAmount ?? 0);
            this.totalPriceAfterExceed = Number(response.totalPriceAfterExceed ?? 0);
            this.isExceedRegistered = true;

            const txId = response.ticketExceedTransactionId;
            if (txId && !this.exceedTransactions.some((t) => t.ticketExceedTransactionId === txId)) {
              this.exceedTransactions = [response, ...this.exceedTransactions];
            }

            this.selectedSanctionIds = [];
            this.notify('success', 'exceed_registered_success');

            if (!txId || !this.printedExceedTransactionIds.has(txId)) {
              if (txId) this.printedExceedTransactionIds.add(txId);
              this.printExceedQrTicket(response);
              this.printExceedReceipt(response);
            }

            if (response.validExitDate) {
              const normalized = this.extractIsoDateOnly(response.validExitDate);
              if (normalized) {
                this.selectedTicketValidExitDate = {
                  ticketId: req.ticketId,
                  validExitDate: normalized,
                };
              }
            }

            this.revalidateSanctionTargetTicket(req.ticketId);
          },
          error: (err) => {
            const status = Number(err?.status ?? 0);
            if (!this.isSameExitAuthContext(authContext)) return;
            const uncertain =
              this.extractProblemCode(err) === 'Payment.IdempotencyConflict' ||
              isUncertainFinanceHttpOutcome(err) ||
              [401, 403, 404].includes(status);
            if (uncertain) {
              const codes = this.errorExtractor.extractErrorCodes(err);
              this.financeRecovery.savePendingSanction({
                ticketId: req.ticketId,
                sanctionIds: req.sanctionIds,
                expectedAmount: req.expectedAmount,
                expectedValidExitDate: req.expectedValidExitDate,
                idempotencyKey: req.idempotencyKey,
                cashierId: scope.actorId,
                gateId: scope.gateId,
                status: 'OutcomeUnknown',
                lastErrorCode: codes[0] ?? null,
              });
              if (this.isSameExitAuthContext(authContext)) {
                this.pendingSanctionRecovery = this.financeRecovery.getPendingSanctionForTicket(
                  scope,
                  req.ticketId,
                );
                this.showToast('warn', this.t('sanction_recovery_title'));
              }
              return;
            }

            if (!this.isSameExitAuthContext(authContext)) return;
            this.financeRecovery.clearPendingSanction(scope, req.ticketId);
            this.pendingSanctionRecovery = null;
            this.handleTicketExceedError(err);
          },
        }),
    );
  }

  private resolveExceedPrintTicketContext(ticketId: string) {
    if (this.selectedTicketForExceed && this.sameId(this.selectedTicketForExceed.id, ticketId)) {
      return {
        uniqueCode: this.selectedTicketForExceed.uniqueCode,
        vehicleNumber: this.selectedTicketForExceed.vehicleNumber,
        cardNumber: this.selectedTicketForExceed.cardNumber,
      };
    }
    const validated = this.textValidationResult;
    if (validated && this.sameId(validated.ticketId, ticketId)) {
      return {
        uniqueCode: validated.ticketNumber,
        vehicleNumber: validated.vehicleNumber,
        cardNumber: validated.cardNumber,
      };
    }
    return null;
  }

  private printExceedQrTicket(response: CreateTicketExceedTransactionResponse): void {
    const qrImage = this.ticketPrint.normalizeQrImage(response.qrCode);
    if (!qrImage) {
      this.notify('warn', 'qr_code_missing');
      return;
    }

    const printerName =
      this.gateConnectionInfo?.qrPrinterName?.trim() || environment.qrPrinterName?.trim();

    if (!printerName) {
      this.notify('warn', 'qr_printer_missing');
      return;
    }

    const htmlContent = this.exitPrint.buildExceedQrTicketHtml(
      response,
      qrImage,
      this.resolveExceedPrintTicketContext(response.ticketId),
      this.gatePeripheral?.gateNumber,
    );

    this.localPrint
      .printHtml({
        printerName,
        htmlContent,
        jobName: `Exceed-QR-${response.ticketInfo || response.ticketId}`,
      })
      .subscribe({
        next: () => this.notify('success', 'printing_sent'),
        error: () => {
          this.notify('error', 'printing_failed');
        },
      });
  }

  private printExceedReceipt(response: CreateTicketExceedTransactionResponse): void {
    const printerName =
      this.gateConnectionInfo?.receiptPrinterName?.trim() || environment.receiptPrinterName?.trim();

    if (!printerName) {
      this.notify('warn', 'receipt_printer_missing');
      return;
    }

    const htmlContent = this.exitPrint.buildExceedReceiptHtml(
      response,
      this.allSanctions,
      this.resolveExceedPrintTicketContext(response.ticketId),
      this.gatePeripheral?.gateNumber,
    );

    this.localPrint
      .printHtml({
        printerName,
        htmlContent,
        jobName: `Exceed-Receipt-${response.ticketId}`,
      })
      .subscribe({
        next: () => this.notify('success', 'printing_sent'),
        error: () => {
          this.notify('error', 'printing_failed');
        },
      });
  }

  onSearchTickets(query: string): void {
    this.headerTicketSearchText = query ?? '';

    if (!query?.trim()) {
      this.searchResults = [];
      return;
    }

    this.searchingTickets = true;

    this.svc.searchTickets(query).subscribe({
      next: (results) => {
        this.searchResults = results;
      },
      error: (err) => {
        this.toast.fromProblem(err);
      },
      complete: () => {
        this.searchingTickets = false;
      },
    });
  }

  onTicketSelected(ticket: TicketDto): void {
    if (!ticket) return;
    const selectedTicketId = String(ticket.id ?? '').trim();
    const identifier = ticket.ticketNumber || selectedTicketId;
    const summaryText = ticket.info ? ` - ${ticket.info}` : '';

    if (ticket.isCollectedByCashier) {
      this.notify('warn', 'ticket_already_collected', [identifier, summaryText]);
    }

    this.searchResults = [];

    if (!this.isSupervisor) {
      if (!this.cashierReady || !selectedTicketId) {
        return;
      }

      const validationKey =
        ticket.cardNumber?.trim() || ticket.plate?.trim() || ticket.ticketNumber?.trim() || '';
      if (validationKey) {
        this.validateSelectedSearchTicket(selectedTicketId, validationKey);
      } else {
        const lookupRow: SearchTicketResponse = {
          id: selectedTicketId,
          startDate: ticket.time || '',
          vehicleNumber: ticket.plate || null,
          cardNumber: ticket.cardNumber ?? null,
          uniqueCode: ticket.ticketNumber || selectedTicketId,
          isSubscribe: false,
          price: Number(ticket.price ?? 0),
        };
        this.onExceedTicketSelected(lookupRow);
      }
      return;
    }

    this.onExitTableTicketSelected(ticket);
  }

  private validateSelectedSearchTicket(selectedTicketId: string, validationKey: string): void {
    this.onValidateExitByText(validationKey, 'validationText', {
      autoExitIfEligible: false,
      expectedTicketId: selectedTicketId,
      requiresExplicitConfirmation: true,
      origin: 'search',
    });
  }

  onExitTableTicketSelected(ticket: TicketDto): void {
    this.selectedTicketForModal = ticket;
    this.showTicketDetailsModal = true;
    this.cdr.markForCheck();
  }

  // ========= Exit Validation Methods =========

  onDetectedVehicleNumber(vehicleNumber: string): void {
    const normalized = this.normalizeRawSignalRVehicleNumber(vehicleNumber);
    if (!normalized) return;

    this.detectedVehicleNumber = normalized;
    this.setValidationText(normalized);
  }

  private setValidationText(text: string): void {
    this.validationTextValue = this.normalizeRawSignalRVehicleNumber(text);
    this.setValidationTextNonce++;
  }

  onValidateExitByText(
    text: string,
    source: 'validationText' | 'universal' = 'validationText',
    options?: ExitValidationOptions,
  ): void {
    if (!this.cashierReady) return;
    const trimmed = this.normalizeExitScanText(text);
    const autoExitIfEligible = options?.autoExitIfEligible ?? true;
    const expectedTicketId = options?.expectedTicketId?.trim() || null;
    const requiresExplicitConfirmation = options?.requiresExplicitConfirmation ?? false;
    const origin: ExitValidationOrigin = options?.origin ?? 'scan';

    if (this.isExitValidationBusy) {
      if (trimmed) {
        this.pendingExitValidation = {
          text: trimmed,
          source,
          options: {
            autoExitIfEligible,
            expectedTicketId,
            requiresExplicitConfirmation,
            origin,
          },
        };
        this.clearExitValidationInput(source);
      }
      return;
    }

    if (!trimmed || trimmed.length > 200) {
      this.validationError = this.notify('error', 'text_required');
      this.focusValidationTextNonce++;
      return;
    }

    const authContext = this.getExitAuthContext();
    this.clearValidationFeedback();
    this.resetExceedState(false);
    if (origin === 'search') {
      this.selectedTicketForExceed = null;
      this.selectedTicketValidExitDate = null;
    }
    this.clearExitValidationInput(source);
    this.textValidationLoading = true;
    this.textValidationResult = null;
    this.selectedValidationTicketId = expectedTicketId;
    this.requiresExplicitExitConfirmation = requiresExplicitConfirmation;

    this.plateKey = null;
    this.lastValidatedInputText = trimmed;
    this.subscriptions.add(
      this.validateExitByTextWithFallback(trimmed, origin !== 'search').subscribe({
        next: (res) => {
          this.textValidationLoading = false;
          if (!this.cashierReady || !this.isSameExitAuthContext(authContext)) return;

          if (expectedTicketId) {
            const returnedTicketId = res?.ticketId ? String(res.ticketId).trim() : null;
            const mismatchedTicket =
              (!!returnedTicketId && !this.sameId(returnedTicketId, expectedTicketId)) ||
              (!returnedTicketId && res?.isValidForExit === true);

            if (mismatchedTicket) {
              this.rejectMismatchedSearchValidation();
              return;
            }
          }

          this.handleExitValidationResult(res, autoExitIfEligible, {
            expectedTicketId,
            requiresExplicitConfirmation,
            origin,
          });
        },
        error: (err) => {
          this.textValidationLoading = false;
          if (!this.isSameExitAuthContext(authContext)) return;
          this.selectedValidationTicketId = null;
          this.requiresExplicitExitConfirmation = false;
          this.validationError =
            err?.status === 422
              ? this.errorExtractor.extractErrorMessage(err, this.t('text_required'))
              : this.t('failed_to_validate');
          this.toast.fromProblem(err);
          this.focusValidationTextNonce++;
          this.processPendingExitValidation();
        },
      }),
    );
  }

  private rejectMismatchedSearchValidation(): void {
    this.clearValidationFeedback();
    this.textValidationResult = null;
    this.selectedTicketForExceed = null;
    this.selectedTicketValidExitDate = null;
    this.validationError = this.notify('error', 'ticket_identity_mismatch');
    this.focusValidationTextNonce++;
    this.processPendingExitValidation();
  }

  private isBlockedValidationResponse(
    res: ValidateExitByTextResponse | ValidateExitByVehicleNumberResponse | null | undefined,
  ): boolean {
    if (!res) return true;
    const codes = [
      res.reasonCode,
      res.eligibility?.reasonCode,
      ...(res.failureReasons ?? []).map((f) => f.code),
      ...(res.eligibility?.failureReasons ?? []).map((f) => f.code),
    ]
      .filter(Boolean)
      .map((code) => String(code).trim());

    return (
      !!res.endDate ||
      codes.includes('TicketArchived') ||
      codes.includes('AmbiguousTicket') ||
      codes.includes('TicketAlreadyExited')
    );
  }

  private isEligibleForExitResponse(
    res: ValidateExitByTextResponse | ValidateExitByVehicleNumberResponse | null | undefined,
  ): boolean {
    if (!res || res.isValidForExit !== true || !res.ticketId) return false;
    if (this.isBlockedValidationResponse(res)) return false;
    if (
      res.requiresBasePayment ||
      res.requiresOvernightPenalty ||
      res.hasOutstandingSanctions ||
      res.eligibility?.requiresBasePayment ||
      res.eligibility?.requiresOvernightPenalty ||
      res.eligibility?.hasOutstandingSanctions
    ) {
      return false;
    }
    return true;
  }

  private revalidateOriginal(
    ticketId: string,
    text: string | null,
    key: string | null,
    exit: boolean,
  ): void {
    if (!this.cashierReady || (!key && !text)) return;
    this.textValidationLoading = true;
    const validation = key
      ? this.svc
          .validateExitByVehicleNumber(key)
          .pipe(
            map((result) => ({ ...result, inputText: key, matchType: 'VehicleNumber' as const })),
          )
      : this.validateExitByTextWithFallback(text!);
    this.subscriptions.add(
      validation.subscribe({
        next: (result) => {
          this.textValidationLoading = false;
          if (!this.cashierReady || !this.sameId(result.ticketId, ticketId)) {
            this.validationError = this.t('ticket_refresh_required');
            return;
          }
          this.handleExitValidationResult(result, exit, {
            expectedTicketId: ticketId,
            requiresExplicitConfirmation: !exit,
            origin: key ? 'lpr' : 'scan',
          });
          this.processPendingExitValidation();
        },
        error: () => {
          this.textValidationLoading = false;
          this.validationError = this.t('failed_to_validate');
        },
      }),
    );
  }

  private handleExitValidationResult(
    res: ValidateExitByTextResponse,
    autoExitIfEligible: boolean,
    context?: {
      expectedTicketId?: string | null;
      requiresExplicitConfirmation?: boolean;
      origin?: ExitValidationOrigin;
    },
  ): void {
    if (!this.cashierReady) return;
    this.textValidationResult = res;
    this.currentExitEligibility = res.eligibility ?? null;
    this.selectedValidationTicketId = context?.expectedTicketId ?? null;
    this.requiresExplicitExitConfirmation = false;
    if (res.validExitDate && res.ticketId && validBusinessDate(res.validExitDate)) {
      this.selectedTicketValidExitDate = {
        ticketId: res.ticketId,
        validExitDate: res.validExitDate,
      };
    }

    // 1) Recover existing pending GateOperation if backend reports GateOperationPending
    const existingOpId = res.existingOperationId ?? res.eligibility?.existingOperationId ?? null;
    if (existingOpId) {
      this.validationError = this.getExitValidationBusinessMessage(res);
      this.validationMessage = this.t('operation_already_pending');
      this.gateOperationStore.refreshOperation(existingOpId).subscribe((op) => {
        if (op) {
          this.applyExitGateOperation(op);
          if (isInFlightGateOperationStatus(op.status)) {
            this.gateOperationStore.startPolling(op.operationId);
          }
          this.cdr.markForCheck();
        }
      });
      return;
    }

    // 2) Eligible for exit → authorize ONE backend ExitTicket operation (no follow-up Gate/open!)
    if (this.isEligibleForExitResponse(res)) {
      this.validationError = null;
      this.validationAwaitingCollection = false;
      if (autoExitIfEligible) {
        this.executeExitOperation(res.ticketId!);
      } else {
        this.requiresExplicitExitConfirmation = !!context?.requiresExplicitConfirmation;
        if (context?.origin === 'search' && res.ticketId && !res.endDate) {
          this.syncValidatedTicketToSanctions(res, res.eligibility?.basePrice ?? 0);
          this.refreshPendingSanctionForTicket(res.ticketId);
        }
        const authContext = this.getExitAuthContext();
        const existingPending = this.gateOperationStore.getPendingExitRequest(
          authContext.userId,
          authContext.gateId,
          res.ticketId!,
        );
        if (existingPending) {
          this.pendingExitRequest = existingPending;
          this.exitSubmissionUncertain = true;
          this.validationMessage = null;
          this.validationOpenGateError = this.t('exit_submission_uncertain');
        } else {
          this.validationMessage = this.requiresExplicitExitConfirmation
            ? null
            : this.t('allowed_for_exit');
        }
      }
      return;
    }

    const reason = this.getExitValidationBusinessMessage(res);
    this.validationError = reason;
    this.validationMessage = null;

    if (res.ticketId && !this.isBlockedValidationResponse(res)) {
      this.syncValidatedTicketToSanctions(res, res.eligibility?.basePrice ?? 0);
      this.refreshPendingSanctionForTicket(res.ticketId);
    } else if (
      this.isBlockedValidationResponse(res) &&
      this.selectedTicketForExceed &&
      (!res.ticketId || this.sameId(this.selectedTicketForExceed.id, res.ticketId))
    ) {
      this.selectedTicketForExceed = null;
      this.selectedTicketValidExitDate = null;
      this.resetExceedState(true);
    }

    // BasePaymentRequired → fetch fresh base fee quotation and wait for cashier confirmation
    const requiresBase = !!(res.requiresBasePayment ?? res.eligibility?.requiresBasePayment);
    if (requiresBase && res.ticketId && !this.isBlockedValidationResponse(res)) {
      this.fetchBaseFeeQuotationForValidation(res.ticketId);
      return;
    }

    this.validationAwaitingCollection = false;
    this.showToast('warn', reason);
    this.focusValidationTextNonce++;
    this.processPendingExitValidation();
  }

  private fetchBaseFeeQuotationForValidation(ticketId: string): void {
    const authContext = this.getExitAuthContext();
    const scope = this.getExitFinanceScope();
    this.textValidationLoading = true;
    this.validationMessage = this.t('calculating_fee');
    this.boundQuoteContext = null;

    this.svc
      .calculateTicketSalary(ticketId, [])
      .pipe(
        finalize(() => {
          if (this.isSameExitAuthContext(authContext)) {
            this.textValidationLoading = false;
            this.processPendingExitValidation();
            this.cdr.markForCheck();
          }
        }),
      )
      .subscribe({
        next: (summary) => {
          if (!this.isSameExitAuthContext(authContext)) return;
          if (
            !summary ||
            !this.sameId(summary.ticketId, ticketId) ||
            !isValidNonNegativeMoney(summary.basePrice)
          ) {
            this.salarySummary = null;
            this.validationCalculatedFee = null;
            this.validationAwaitingCollection = false;
            this.boundQuoteContext = null;
            this.validationError = this.t('failed_to_validate');
            return;
          }
          this.salarySummary = summary;
          this.validationCalculatedFee = summary.basePrice;
          this.boundQuoteContext = {
            ticketId,
            basePrice: Number(summary.basePrice.toFixed(2)),
            actorId: scope.actorId,
            gateId: scope.gateId,
          };
          this.validationAwaitingCollection = !summary.isCollectByCashier;
          this.validationMessage = this.validationAwaitingCollection
            ? this.t('awaiting_exit_collection')
            : null;
          this.cdr.markForCheck();
        },
        error: (err) => {
          if (!this.isSameExitAuthContext(authContext)) return;
          this.salarySummary = null;
          this.validationCalculatedFee = null;
          this.validationAwaitingCollection = false;
          this.boundQuoteContext = null;
          this.toast.fromProblem(err);
          this.validationError = this.errorExtractor.extractErrorMessage(
            err,
            this.t('failed_to_validate'),
          );
        },
      });
  }

  private validateExitByTextWithFallback(text: string, allowCaseFallback = true) {
    return this.svc.validateExitByText({ text }).pipe(
      switchMap((res) => {
        if (!allowCaseFallback) return of(res);
        const fallback = this.getQrCaseFallbackText(text, res);
        return fallback ? this.svc.validateExitByText({ text: fallback }) : of(res);
      }),
    );
  }

  private getQrCaseFallbackText(text: string, res: ValidateExitByTextResponse): string | null {
    if (
      res.isValidForExit ||
      res.ticketId ||
      res.reasonCode === 'AmbiguousTicket' ||
      res.reasonCode === 'TicketArchived'
    ) {
      return null;
    }
    if (!/^[A-Za-z0-9+/=_-]+$/.test(text) || !/[A-Za-z]/.test(text)) return null;

    const fallback = text.replace(/[A-Za-z]/g, (ch) =>
      ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase(),
    );

    return fallback !== text ? fallback : null;
  }

  private clearExitValidationInput(_source: 'validationText' | 'universal'): void {
    this.validationTextValue = '';
    this.clearValidationTextNonce++;
  }

  private processPendingExitValidation(): void {
    if (
      !this.cashierReady ||
      this.isExitValidationBusy ||
      this.pendingBasePaymentAttempt ||
      this.pendingSanctionRecovery
    )
      return;
    const pending = this.pendingExitValidation;
    if (pending) {
      this.pendingExitValidation = null;
      this.onValidateExitByText(pending.text, pending.source, pending.options);
    } else if (this.deferredCapture) {
      const event = this.deferredCapture;
      this.deferredCapture = undefined;
      this.validatePlate(event);
    }
  }

  private resolveBoundAuthoritativeBasePrice(ticketId: string): number | null {
    const scope = this.getExitFinanceScope();
    if (!scope.actorId || !scope.gateId) return null;

    if (
      this.boundQuoteContext &&
      this.sameId(this.boundQuoteContext.ticketId, ticketId) &&
      this.sameId(this.boundQuoteContext.actorId, scope.actorId) &&
      this.sameId(this.boundQuoteContext.gateId, scope.gateId) &&
      isValidNonNegativeMoney(this.boundQuoteContext.basePrice)
    ) {
      return this.boundQuoteContext.basePrice;
    }

    return null;
  }

  onCollectAndExitValidatedTicket(ticketId: string): void {
    if (
      !ticketId ||
      !this.cashierReady ||
      this.isExitValidationBusy ||
      !this.sameId(this.textValidationResult?.ticketId, ticketId) ||
      this.validationCollectingAndExiting ||
      this.addingExitTicket
    ) {
      return;
    }

    if (this.pendingSanctionRecovery) {
      this.notify('warn', 'sanction_recovery_title');
      return;
    }
    if (this.pendingBasePaymentAttempt) {
      this.showToast('warn', this.t('base_payment_recovery_hint'));
      return;
    }

    const expectedBasePrice = this.resolveBoundAuthoritativeBasePrice(ticketId);
    if (expectedBasePrice === null) {
      this.notify('warn', 'base_payment_stale_quote');
      this.fetchBaseFeeQuotationForValidation(ticketId);
      return;
    }

    const scope = this.getExitFinanceScope();
    const authContext = this.getExitAuthContext();

    const payment = Object.freeze({
      ticketId,
      expectedBasePrice,
      scope,
      session: authContext,
      quote: this.boundQuoteContext,
      text: this.lastValidatedInputText,
      key: this.plateKey,
      exit: true,
    });
    if (!payment.text && !payment.key) return;
    const persisted = this.financeRecovery.saveBasePaymentAttempt({
      ticketId,
      expectedBasePrice,
      cashierId: scope.actorId,
      gateId: scope.gateId,
      status: 'Submitting',
    });
    if (!persisted) {
      this.notify('error', 'base_payment_storage_unavailable');
      return;
    }

    this.basePaymentInFlight = true;
    this.validationCollectingAndExiting = true;
    this.validationOpenGateError = null;
    this.basePaymentRecoveryError = null;

    this.svc
      .collectCashierV2(ticketId, expectedBasePrice, true)
      .pipe(
        finalize(() => {
          this.basePaymentInFlight = false;
          this.validationCollectingAndExiting = false;
          this.processPendingExitValidation();
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (confirmed) => {
          if (!this.isSameExitAuthContext(payment.session)) return;
          if (confirmed !== true) {
            this.handleBasePaymentError(
              { status: 200 },
              ticketId,
              expectedBasePrice,
              scope,
              authContext,
              true,
            );
            return;
          }
          this.financeRecovery.clearBasePaymentAttempt(scope, ticketId);
          this.pendingBasePaymentAttempt = null;
          this.validationAwaitingCollection = false;
          this.boundQuoteContext = null;
          this.refreshBoth();
          this.notify('success', 'collectCashierOk');
          this.revalidateOriginal(payment.ticketId, payment.text, payment.key, payment.exit);
        },
        error: (err) => {
          this.handleBasePaymentError(err, ticketId, expectedBasePrice, scope, authContext, true, {
            text: payment.text,
            key: payment.key,
          });
        },
      });
  }

  private handleBasePaymentError(
    err: any,
    ticketId: string,
    expectedBasePrice: number,
    scope: { actorId: string; gateId: string },
    authContext: { userId: string; gateId: string },
    fromValidationFlow: boolean,
    paymentInput?: { text: string | null; key: string | null },
  ): void {
    const codes = this.errorExtractor.extractErrorCodes(err);
    const code = codes[0] ?? this.extractProblemCode(err);

    if (!this.isSameExitAuthContext(authContext)) return;
    if (isUncertainFinanceHttpOutcome(err) || [401, 403, 404].includes(err?.status)) {
      const msg = this.errorExtractor.extractErrorMessage(
        err,
        this.t('base_payment_recovery_hint'),
      );
      this.financeRecovery.saveBasePaymentAttempt({
        ticketId,
        expectedBasePrice,
        cashierId: scope.actorId,
        gateId: scope.gateId,
        status: 'OutcomeUnknown',
        lastErrorCode: code,
      });
      if (this.isSameExitAuthContext(authContext)) {
        this.pendingBasePaymentAttempt = this.financeRecovery.getBasePaymentAttempt(
          scope,
          ticketId,
        );
        this.basePaymentRecoveryError = msg;
        this.showToast('warn', this.t('base_payment_recovery_title'));
      }
      return;
    }

    this.financeRecovery.clearBasePaymentAttempt(scope, ticketId);
    if (!this.isSameExitAuthContext(authContext)) return;
    this.pendingBasePaymentAttempt = null;

    if (code === 'BaseAlreadyPaid') {
      this.validationAwaitingCollection = false;
      this.notify('info', 'base_already_paid');
      if (paymentInput?.text || paymentInput?.key) {
        this.revalidateOriginal(ticketId, paymentInput.text, paymentInput.key, false);
      } else {
        this.fetchBaseFeeQuotationForValidation(ticketId);
      }
      return;
    }

    if (code === 'BaseQuoteChanged' || code === 'BaseQuoteRequired') {
      this.boundQuoteContext = null;
      this.notify('warn', 'payment_amount_changed');
      this.fetchBaseFeeQuotationForValidation(ticketId);
      return;
    }

    if (code === 'BasePayment.Unverified') {
      const msg = this.t('base_payment_unverified');
      this.validationOpenGateError = msg;
      this.showToast('error', msg);
      return;
    }

    this.toast.fromProblem(err);
    if (fromValidationFlow) {
      this.validationOpenGateError = this.errorExtractor.extractErrorMessage(
        err,
        this.t('exitTicketAddFailed'),
      );
    }
  }

  verifyPendingBasePayment(): void {
    const pending = this.pendingBasePaymentAttempt;
    if (!this.cashierReady || !pending || this.paymentBusy) return;

    const scope = this.getExitFinanceScope();
    const authContext = this.getExitAuthContext();

    if (
      !scope.actorId ||
      !scope.gateId ||
      !this.sameId(scope.actorId, pending.cashierId) ||
      !this.sameId(scope.gateId, pending.gateId)
    ) {
      this.basePaymentRecoveryError = this.t('base_payment_forbidden');
      this.showToast('error', this.basePaymentRecoveryError);
      return;
    }

    this.verifyingBasePayment = true;
    this.basePaymentRecoveryError = null;

    this.svc
      .verifyBasePayment(pending.ticketId, pending.expectedBasePrice, true)
      .pipe(
        finalize(() => {
          this.verifyingBasePayment = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (receipt) => {
          if (!this.isSameExitAuthContext(authContext)) return;

          const cashierMatches =
            this.sameId(receipt.cashierId, pending.cashierId) &&
            this.sameId(receipt.cashierId, scope.actorId);
          const ticketMatches = this.sameId(receipt.ticketId, pending.ticketId);
          const gateMatches = this.sameId(receipt.gateId, pending.gateId);
          const amountMatches = moneyEquals(receipt.amount, pending.expectedBasePrice);

          if (
            receipt.status !== 'Confirmed' ||
            !validConfirmationTime(receipt.paymentConfirmedAtUtc) ||
            !['Ticket', 'Archive'].includes(receipt.source) ||
            receipt.pricingMode !== 'Exit' ||
            !isPositiveMoney(receipt.amount) ||
            !ticketMatches ||
            !cashierMatches ||
            !gateMatches ||
            !amountMatches
          ) {
            this.basePaymentRecoveryError = this.t('base_payment_amount_mismatch');
            this.showToast('error', this.basePaymentRecoveryError);
            return;
          }

          this.financeRecovery.saveVerifiedBasePaymentReceipt(receipt);
          this.financeRecovery.clearBasePaymentAttempt(scope, pending.ticketId);
          this.pendingBasePaymentAttempt = null;
          this.verifiedBasePaymentReceipt = receipt;
          this.refreshBoth();
          this.validationAwaitingCollection = false;
          if (this.salarySummary && this.sameId(this.salarySummary.ticketId, receipt.ticketId)) {
            this.salarySummary = { ...this.salarySummary, isCollectByCashier: true };
          }
          this.showToast('success', this.t('base_payment_verified_title'));
        },
        error: (err) => {
          if (!this.isSameExitAuthContext(authContext)) return;
          const status = Number(err?.status ?? 0);
          const codes = this.errorExtractor.extractErrorCodes(err);
          const code = codes[0] ?? this.extractProblemCode(err);

          let message: string;
          if (status === 401 || status === 403 || code === 'Finance.Forbidden') {
            message = this.t('base_payment_forbidden');
          } else if (status === 404 || code === 'BasePayment.Unknown') {
            message = this.t('base_payment_unknown');
          } else if (code === 'BasePayment.Unpaid') {
            message = this.t('base_payment_unpaid');
          } else if (code === 'BasePayment.NoCharge') {
            message = this.t('base_payment_no_charge');
            this.financeRecovery.clearBasePaymentAttempt(scope, pending.ticketId);
            this.pendingBasePaymentAttempt = null;
          } else if (code === 'BasePayment.AmountMismatch') {
            message = this.t('base_payment_amount_mismatch');
          } else if (code === 'BasePayment.Unverified') {
            message = this.t('base_payment_unverified');
          } else if (status === 422 || code === 'BasePayment.Invalid') {
            message = this.t('base_payment_invalid');
          } else {
            message = this.errorExtractor.extractErrorMessage(
              err,
              this.t('base_payment_recovery_hint'),
            );
          }

          this.basePaymentRecoveryError = message;
          this.showToast('warn', message);
        },
      });
  }

  private scopedOperation(op: GateOperationResponse): boolean {
    return (
      this.currentSession && validExitOperation(op) && this.sameId(op.gateId, this.currentGateId)
    );
  }

  private executeExitOperation(ticketId: string, replay?: PendingExitRequest): void {
    if (
      this.paymentBusy ||
      this.pendingBasePaymentAttempt ||
      this.pendingSanctionRecovery ||
      !this.cashierReady ||
      !validUuid(ticketId) ||
      this.addingExitTicket ||
      this.validationOpenGateLoading ||
      this.registeringExceed ||
      this.manualOpenLoading
    )
      return;
    const session = this.session!;
    const existing = this.gateOperationStore.getPendingExitRequest(
      session.userId,
      session.gateId,
      ticketId,
    );
    if (replay && (existing?.requestId !== replay.requestId || !this.sameGrant(replay))) return;
    if (!replay && this.pendingExitRequest) return;
    if (!replay && existing) {
      this.pendingExitRequest = existing;
      this.exitSubmissionUncertain = true;
      return;
    }
    const current = this.gateOperationStore.getLatestForTicket(ticketId);
    if (
      current?.operationType === 'Exit' &&
      (isInFlightGateOperationStatus(current.status) || isCompletedExitOperation(current))
    ) {
      this.applyExitGateOperation(current);
      return;
    }
    const request = replay ?? {
      ticketId,
      requestId: generateGateRequestId(),
      userId: session.userId,
      gateId: session.gateId,
      sessionId: session.sessionId,
      occupancyId: session.occupancyId,
      createdAtUtc: new Date().toISOString(),
    };
    try {
      this.pendingExitRequest = this.gateOperationStore.savePendingExitRequest(request);
    } catch {
      this.notify('error', 'base_payment_storage_unavailable');
      return;
    }
    this.exitSubmissionUncertain = false;
    this.exitRequestConflict = false;
    this.validationOpenGateError = null;
    this.addingExitTicket = true;
    this.subscriptions.add(
      this.svc
        .addExitTicket(ticketId, request.requestId)
        .pipe(
          finalize(() => {
            this.addingExitTicket = false;
            this.exitSelectedTicketLoading = false;
            this.processPendingExitValidation();
          }),
        )
        .subscribe({
          next: ({ body, status }) => {
            if (!this.currentSession || this.pendingExitRequest?.requestId !== request.requestId)
              return;
            if (
              !body ||
              !this.scopedOperation(body) ||
              !this.sameId(body.ticketId, ticketId) ||
              (status !== 200 && status !== 202) ||
              (status === 202 && !isInFlightGateOperationStatus(body.status)) ||
              (body.operationId === request.requestId && !this.matchesRequest(body, request))
            ) {
              this.exitSubmissionUncertain = true;
              return;
            }
            const tracked = this.gateOperationStore.upsertOperation(body);
            this.applyExitGateOperation(tracked);
            if (
              this.pendingExitRequest?.requestId === request.requestId &&
              !this.matchesRequest(tracked, request)
            ) {
              this.exitSubmissionUncertain = true;
              this.onCheckPendingExitStatus();
            }
          },
          error: (err) => {
            if (!this.currentSession || this.pendingExitRequest?.requestId !== request.requestId)
              return;
            const code = this.extractProblemCode(err);
            this.exitRequestConflict = code === 'GateRequestIdConflict';
            if (!this.exitRequestConflict && [400, 409, 422].includes(err?.status) && !replay) {
              this.clearRequest(request);
              if (code === 'GateOperationPending') this.recoverExitOperationsForCurrentContext();
            } else {
              this.exitSubmissionUncertain = !this.exitRequestConflict;
              this.onCheckPendingExitStatus();
            }
            this.validationOpenGateError = this.errorExtractor.extractErrorMessage(
              err,
              this.t('exit_submission_uncertain'),
            );
          },
        }),
    );
  }

  private handleMqttCaptureDetected(event: MqttCaptureDetectedEvent): void {
    const controller = this.gatePeripheralFacade.controlId(this.gateConnectionInfo);
    if (
      !this.currentSession ||
      !controller ||
      !this.sameId(event.gateId, this.currentGateId) ||
      event.deviceId !== controller ||
      (event.controllerIdFromPacket != null &&
        event.controllerIdFromPacket !== Number(controller)) ||
      !validUuid(event.operationId)
    )
      return;
    const id = event.operationId;
    this.subscriptions.add(
      this.gateOperationSvc.getOperation(id).subscribe({
        next: ({ body }) => {
          if (
            !body ||
            !this.scopedOperation(body) ||
            body.operationId !== id ||
            body.controllerId !== Number(controller) ||
            (event.ticketId && !this.sameId(body.ticketId, event.ticketId))
          )
            return;
          this.gateOperationStore.upsertOperation(body);
        },
        error: () => this.invalidations.next('tickets'),
      }),
    );
  }

  private matchesRequest(op: GateOperationResponse, request: PendingExitRequest): boolean {
    return (
      this.sameGrant(request) &&
      this.sameId(op.operationId, request.requestId) &&
      this.sameId(op.ticketId, request.ticketId) &&
      op.source === 'Human' &&
      !op.captureId &&
      op.completionMode === (this.gateConnectionInfo?.enableExitGateMqtt ? 'Hardware' : 'Software')
    );
  }

  private sameGrant(request: PendingExitRequest): boolean {
    return (
      this.currentSession &&
      request.sessionId === this.session?.sessionId &&
      request.occupancyId === this.session?.occupancyId &&
      this.sameId(request.userId, this.session?.userId) &&
      this.sameId(request.gateId, this.currentGateId)
    );
  }

  private clearRequest(request: PendingExitRequest): void {
    this.gateOperationStore.clearPendingExitRequest(
      request.userId,
      request.gateId,
      request.ticketId,
      request.requestId,
    );
    if (this.pendingExitRequest?.requestId !== request.requestId) return;
    this.pendingExitRequest = null;
    this.exitSubmissionUncertain = false;
    this.exitRequestConflict = false;
  }

  private applyExitGateOperation(op: GateOperationResponse): void {
    if (!this.scopedOperation(op)) return;
    const pending = this.pendingExitRequest;
    if (pending && op.operationId === pending.requestId && !this.matchesRequest(op, pending))
      return;
    if (op.status === 'Acknowledged') this.invalidations.next('tickets');
    if (isCompletedExitOperation(op)) this.invalidations.next('both');
    if (this.session?.canSettle) this.syncReconcilableGateOperation(op);
    if (isInFlightGateOperationStatus(op.status))
      this.gateOperationStore.startPolling(op.operationId);
    if (pending && this.matchesRequest(op, pending)) {
      if (isTerminalGateOperationStatus(op.status)) this.clearRequest(pending);
      else this.exitSubmissionUncertain = false;
    }
    if (pending && !this.matchesRequest(op, pending) && isTerminalGateOperationStatus(op.status))
      return;
    const active = this.activeExitGateOperation;
    if (
      active &&
      (active.operationId === op.operationId
        ? !shouldAcceptIncomingOperationState(active, op, false)
        : !newerOperation(op, active))
    )
      return;
    this.activeExitGateOperation = op;
    if (
      this.paymentBusy ||
      (this.textValidationResult?.ticketId &&
        !this.sameId(this.textValidationResult.ticketId, op.ticketId))
    )
      return;
    if (isCompletedExitOperation(op)) {
      this.validationOpenGateError = null;
      this.validationError = null;
      this.validationMessage = this.t(
        op.completionMode === 'Software' ? 'v2Logical' : 'exit_completed',
      );
      this.refreshSanctionsTickets(op.ticketId);
      this.clearExitValidationInput('validationText');
      this.focusValidationTextNonce++;
    } else if (isTerminalGateOperationStatus(op.status)) {
      this.validationMessage = null;
      this.validationOpenGateError = this.t(
        op.status === 'Unknown'
          ? 'gate_execution_unknown'
          : op.status === 'TimedOut'
            ? 'gate_execution_timed_out'
            : 'gate_execution_failed',
      );
    }
  }

  private getExitAuthContext() {
    return this.session!;
  }

  private isSameExitAuthContext(expected: { userId: string; gateId: string }): boolean {
    return this.currentSession && expected === this.session;
  }

  private sameId(a: unknown, b: unknown): boolean {
    return !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase();
  }

  private recoverExitOperationsForCurrentContext(): void {
    if (!this.currentSession) return;
    const { userId, gateId } = this.session!;
    if (!this.pendingExitRequest && !this.isSupervisor) {
      this.pendingExitRequest =
        this.gateOperationStore
          .getPendingExitRequestsForContext(userId, gateId)
          .find(
            (request) =>
              this.sameGrant(request) &&
              validUuid(request.requestId) &&
              validUuid(request.ticketId),
          ) ?? null;
      this.exitSubmissionUncertain = !!this.pendingExitRequest;
    }
    this.subscriptions.add(
      this.gateOperationStore.recoverForGate(gateId).subscribe((rows) => {
        // The store emits changes as it merges. Restore unchanged rows only when reopening the page.
        for (const op of rows) {
          if (this.session?.canSettle) this.syncReconcilableGateOperation(op);
          if (
            !this.activeExitGateOperation ||
            this.pendingExitRequest?.requestId === op.operationId
          ) {
            this.applyExitGateOperation(op);
          }
        }
      }),
    );
    this.onCheckPendingExitStatus();
  }

  onRecoverPendingExitRequest(): void {
    if (this.pendingExitRequest && this.exitSubmissionUncertain && !this.exitRequestConflict) {
      this.executeExitOperation(this.pendingExitRequest.ticketId, this.pendingExitRequest);
    }
  }

  onCheckPendingExitStatus(): void {
    const request = this.pendingExitRequest;
    if (!request || !this.sameGrant(request)) return;
    this.subscriptions.add(
      this.gateOperationStore.refreshOperation(request.requestId).subscribe((op) => {
        if (op && this.matchesRequest(op, request)) this.applyExitGateOperation(op);
      }),
    );
  }

  onRetryExitGateOperation(operationId: string): void {
    const op = this.activeExitGateOperation;
    if (
      !op?.ticketId ||
      op.operationId !== operationId ||
      !['Failed', 'TimedOut', 'Unknown'].includes(op.status)
    )
      return;
    this.executeExitOperation(op.ticketId);
  }

  onRetryArchiveOperation(operationId: string): void {
    if (
      this.paymentBusy ||
      !this.cashierReady ||
      this.activeExitGateOperation?.operationId !== operationId ||
      this.activeExitGateOperation.status !== 'Acknowledged' ||
      !this.activeExitGateOperation.retryAllowed ||
      this.validationOpenGateLoading ||
      this.addingExitTicket
    )
      return;
    const authContext = this.getExitAuthContext();
    this.validationOpenGateLoading = true;
    this.validationOpenGateError = null;

    this.gateOperationSvc
      .retryOperation(operationId)
      .pipe(
        finalize(() => {
          this.validationOpenGateLoading = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res) => {
          if (!this.isSameExitAuthContext(authContext)) return;
          if (res.body?.operationId === operationId && this.scopedOperation(res.body)) {
            const tracked = this.gateOperationStore.upsertOperation(res.body, true);
            this.applyExitGateOperation(tracked);
          }
        },
        error: (err) => {
          if (!this.isSameExitAuthContext(authContext)) return;
          this.toast.fromProblem(err);
          this.validationOpenGateError = this.errorExtractor.extractErrorMessage(
            err,
            this.t('open_gate_failed'),
          );
        },
      });
  }

  onReconcileNonExecution(payload: { operationId: string; evidence: string }): void {
    if (
      !this.currentSession ||
      !this.session?.canSettle ||
      this.reconcilingOperation ||
      !this.reconcilableGateOperations.some((op) => op.operationId === payload.operationId)
    )
      return;
    const evidence = String(payload?.evidence ?? '').trim();
    if (!payload?.operationId || !evidence || evidence.length > 500) {
      this.notify('warn', 'reconcile_evidence_required');
      return;
    }

    this.reconcilingOperation = true;
    this.gateOperationSvc
      .reconcileNonExecution(payload.operationId, evidence)
      .pipe(
        finalize(() => {
          this.reconcilingOperation = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (op) => {
          if (
            !this.currentSession ||
            !this.sameId(op.gateId, this.currentGateId) ||
            op.operationId !== payload.operationId
          )
            return;
          this.reconciled.add(op.operationId);
          this.syncReconcilableGateOperation(this.gateOperationStore.upsertOperation(op));
          delete this.supervisorReconcileEvidence[payload.operationId];
          this.notify('success', 'reconcile_submitted');
        },
        error: (err) => {
          if (this.currentSession) this.toast.fromProblem(err);
        },
      });
  }

  onSupervisorReconcileOperation(operationId: string): void {
    const evidence = this.supervisorReconcileEvidence[operationId] ?? '';
    this.onReconcileNonExecution({ operationId, evidence });
  }

  private readonly reconciled = new Set<string>();

  private syncReconcilableGateOperation(op: GateOperationResponse): void {
    if (
      !this.currentSession ||
      !this.sameId(op.gateId, this.currentGateId) ||
      op.completionMode !== 'Hardware' ||
      !['TimedOut', 'Unknown'].includes(op.status)
    )
      return;
    if (this.reconciled.has(op.operationId)) {
      this.reconcilableGateOperations = this.reconcilableGateOperations.filter(
        (row) => row.operationId !== op.operationId,
      );
    } else if (!this.reconcilableGateOperations.some((row) => row.operationId === op.operationId)) {
      this.reconcilableGateOperations = [...this.reconcilableGateOperations, op];
    }
  }

  get manualOpenReady(): boolean {
    return (
      this.isExitGateConnectionReady &&
      !!this.gateConnectionInfo?.enableExitGateMqtt &&
      !this.manualOpenLoading &&
      !this.addingExitTicket
    );
  }

  requestManualOpenGate(): void {
    if (!this.manualOpenReady) return;
    this.confirmingManualOpen = true;
    this.cdr.markForCheck();
  }

  cancelManualOpenGate(): void {
    this.confirmingManualOpen = false;
    this.cdr.markForCheck();
  }

  confirmManualOpenGate(): void {
    if (!this.confirmingManualOpen || !this.manualOpenReady) return;
    this.confirmingManualOpen = false;
    const controllerId = this.gatePeripheralFacade.controlId(this.gateConnectionInfo);
    if (!controllerId) {
      this.notify('warn', 'gate_controller_mapping_missing');
      return;
    }

    this.manualOpenLoading = true;
    const requestId = generateGateRequestId();
    this.gateOperationSvc
      .openGate({
        controllerId,
        operationType: 'Manual',
        requestId,
      })
      .pipe(
        finalize(() => {
          this.manualOpenLoading = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res) => {
          if (!this.currentSession) return;
          if (
            res.body?.operationType === 'Manual' &&
            res.body.operationId === requestId &&
            this.sameId(res.body.gateId, this.currentGateId) &&
            res.body.controllerId === Number(controllerId)
          ) {
            this.gateOperationStore.upsertOperation(res.body, true);
            if (isInFlightGateOperationStatus(res.body.status)) {
              this.gateOperationStore.startPolling(res.body.operationId);
              this.notify('info', 'manual_open_sent');
            } else if (res.body.status === 'Completed') {
              this.notify('success', 'gate_opened_successfully');
            } else if (res.body.status === 'Failed') {
              this.notify('error', 'gate_execution_failed');
            } else if (res.body.status === 'TimedOut') {
              this.notify('warn', 'gate_execution_timed_out');
              if (this.session?.canSettle) this.syncReconcilableGateOperation(res.body);
            } else {
              this.notify('warn', 'gate_execution_unknown');
              if (this.session?.canSettle) this.syncReconcilableGateOperation(res.body);
            }
          } else this.notify('warn', 'open_gate_failed');
        },
        error: (err) => {
          if (this.currentSession) this.toast.fromProblem(err);
        },
      });
  }

  onRefreshExitGateOperation(operationId: string): void {
    if (!operationId || this.validationOpenGateLoading) return;
    this.validationOpenGateLoading = true;
    this.gateOperationStore.refreshOperation(operationId).subscribe({
      next: (op) => {
        if (op) this.applyExitGateOperation(op);
      },
      complete: () => {
        this.validationOpenGateLoading = false;
      },
    });
  }

  private getExitValidationBusinessMessage(
    res: ValidateExitByTextResponse | ValidateExitByVehicleNumberResponse,
  ): string {
    const code = res.reasonCode ?? res.eligibility?.reasonCode ?? '';
    switch (code) {
      case 'TicketNotFound':
        return this.t('no_matching_ticket');
      case 'TicketArchived':
        return this.t('ticket_archived_msg');
      case 'TicketAlreadyExited':
        return this.t('ticket_already_exited_msg');
      case 'AmbiguousTicket':
        return this.t('ambiguous_ticket_msg');
      case 'EntryNotConfirmed':
        return this.t('entry_not_confirmed_msg');
      case 'BasePaymentRequired':
        return this.t('base_payment_required');
      case 'OvernightPenaltyRequired':
        return this.t('overnight_penalty_required');
      case 'SanctionPaymentRequired':
        return this.t('outstanding_sanctions');
      case 'GateOperationPending':
        return this.t('operation_already_pending');
      case 'GateNotFound':
      case 'InvalidExitGate':
        return this.t('invalid_exit_gate_msg');
      case 'InvalidExitDate':
        return this.t('ticket_not_valid_today_msg');
      case 'OvernightPenaltyConfigurationMissing':
        return this.t('overnight_config_missing_msg');
      case 'PricingScheme.Exit.InvalidConfiguration':
      case 'PricingSchema.NotConfigured':
        return this.lang.current === 'ar'
          ? 'إعدادات تسعير الخروج غير صالحة أو غير مهيأة. يرجى مراجعة ترتيب شرائح الخروج.'
          : 'Exit pricing configuration is invalid or not configured. Please review the exit pricing order.';
      default:
        if (res.reasonMessage) return res.reasonMessage;
        if (!res.ticketId) return this.t('no_matching_ticket');
        if (res.endDate) return this.t('ticket_already_exited_msg');
        return this.t('not_valid_for_exit');
    }
  }

  private normalizeExitScanText(value: string): string {
    let text = String(value ?? '')
      .replace(/[\r\n]+/g, '')
      .trim();

    const lastExcelQuoteStart = text.lastIndexOf('="');
    if (lastExcelQuoteStart > 0 && lastExcelQuoteStart < text.length - 2) {
      text = text.slice(lastExcelQuoteStart + 2).trim();
    }

    const lastQuote = text.lastIndexOf('"');
    if (lastQuote > 0 && lastQuote < text.length - 1) {
      text = text.slice(lastQuote + 1).trim();
    }

    if (text.startsWith('=')) {
      text = text.slice(1).trim();
    }

    text = text.replace(/["'\u201c\u201d\u00ab\u00bb]/g, '').trim();

    text = text
      .replace(/^[\s"'“”«»]+/, '')
      .replace(/[\s"'“”«»]+$/, '')
      .trim();

    let changed = true;
    while (changed && text.length >= 2) {
      changed = false;
      const first = text.charAt(0);
      const last = text.charAt(text.length - 1);
      if (
        (first === '"' && last === '"') ||
        (first === "'" && last === "'") ||
        (first === '“' && last === '”') ||
        (first === '«' && last === '»')
      ) {
        text = text.slice(1, -1).trim();
        changed = true;
      }
    }

    return text;
  }

  private normalizeRawSignalRVehicleNumber(value: string | null | undefined): string {
    return String(value ?? '')
      .replace(/[\r\n]+/g, '')
      .trim();
  }

  onConfirmValidationExit(ticketId: string): void {
    const normalizedTicketId = String(ticketId ?? '').trim();
    if (!normalizedTicketId || !this.cashierReady) {
      return;
    }

    if (
      this.isExitValidationBusy ||
      this.pendingExitRequest ||
      this.pendingBasePaymentAttempt ||
      this.pendingSanctionRecovery
    ) {
      return;
    }

    if (
      this.activeExitGateOperation &&
      this.sameId(this.activeExitGateOperation.ticketId, normalizedTicketId) &&
      (isInFlightGateOperationStatus(this.activeExitGateOperation.status) ||
        isCompletedExitOperation(this.activeExitGateOperation))
    ) {
      return;
    }

    const res = this.textValidationResult;
    if (
      !res ||
      !this.sameId(res.ticketId, normalizedTicketId) ||
      (this.selectedValidationTicketId &&
        !this.sameId(this.selectedValidationTicketId, normalizedTicketId)) ||
      !this.isEligibleForExitResponse(res)
    ) {
      this.notify('warn', 'not_valid_for_exit');
      return;
    }

    this.executeExitOperation(res.ticketId!);
  }

  closeTicketDetailsModal(): void {
    this.showTicketDetailsModal = false;
    this.selectedTicketForModal = null;
  }

  /** Search ticket by its number and validate for exit */
  onSearchTicketNumber(ticketNumber: string): void {
    const trimmed = ticketNumber?.trim();
    if (!trimmed) return;
    this.onValidateExitByText(trimmed, 'validationText');
  }

  get settlementReceiptPrinterName(): string | null {
    return (
      this.gateConnectionInfo?.receiptPrinterName?.trim() ||
      environment.receiptPrinterName?.trim() ||
      null
    );
  }

  openFinanceV2SettlementModal(): void {
    if (!this.canFinance) return;
    this.showFinanceV2SettlementModal = true;
    this.cdr.markForCheck();
  }

  closeFinanceV2SettlementModal(): void {
    this.showFinanceV2SettlementModal = false;
    this.cdr.markForCheck();
  }

  onFinanceV2SettlementConfirmed(_receipt: ParkingSettlementReceipt): void {
    this.balanceRefresh.next();
  }

  // ========= Helpers =========

  private syncValidatedTicketToSanctions(res: ValidateExitByTextResponse, price: number = 0): void {
    if (!res.ticketId || res.endDate) return;

    const existingSameTicket =
      this.selectedTicketForExceed && this.sameId(this.selectedTicketForExceed.id, res.ticketId)
        ? this.selectedTicketForExceed
        : null;

    this.selectedTicketForExceed = {
      id: res.ticketId,
      startDate: res.startDate ?? '',
      vehicleNumber: res.vehicleNumber ?? null,
      cardNumber: res.cardNumber ?? null,
      uniqueCode: res.ticketNumber ?? '',
      isSubscribe: existingSameTicket?.isSubscribe ?? false,
      price,
    };
    const normalizedDate = this.extractIsoDateOnly(
      res.validExitDate ?? res.eligibility?.validExitDate,
    );
    if (normalizedDate) {
      this.selectedTicketValidExitDate = { ticketId: res.ticketId, validExitDate: normalizedDate };
    }
    if (!this.sameId(this.ticketExceedTransaction?.ticketId, res.ticketId))
      this.resetExceedState(true);
  }

  private refreshSanctionsTickets(exitedTicketId?: string | number | null): void {
    if (
      exitedTicketId != null &&
      this.selectedTicketForExceed?.id != null &&
      String(this.selectedTicketForExceed.id).toLowerCase() === String(exitedTicketId).toLowerCase()
    ) {
      this.selectedTicketForExceed = null;
      this.resetExceedState(true);
    }

    this.sanctionsTicketsRefreshNonce++;
  }

  private resetExceedState(clearSanctions: boolean = false): void {
    this.registeringExceed = false;
    this.isExceedRegistered = false;
    this.isExceedAlreadyExists = false;
    this.exceedAmount = 0;
    this.totalPriceAfterExceed = 0;
    this.ticketExceedTransaction = null;
    this.exitSelectedTicketLoading = false;

    if (clearSanctions) {
      this.selectedSanctionIds = [];
    }
  }
}
