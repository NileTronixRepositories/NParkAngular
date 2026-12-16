import { Component, Inject, OnInit, OnDestroy, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import {
  TicketDto,
  TicketAction,
  TicketDetailsDto,
  CollectDailyTicketsResponse,
  CalculateSalaryResponse,
  ScanTicketResponse,
  ValidateExitByVehicleNumberResponse,
  ValidateExitByTextResponse,
  SearchTicketResponse,
  ExitEligibility,
} from '../../Domain/tickets/tickets.model';
import {
  GateOperationResponse,
  PendingExitRequest,
  generateGateRequestId,
  isCompletedExitOperation,
  isFailedGateOperationStatus,
  isInFlightGateOperationStatus,
  isSoftwareCompletionMode,
  isTerminalGateOperationStatus,
  isUncertainGateOutcome,
  isUncertainHttpOutcome,
  isUnresolvedGateOperationStatus,
} from '../../Domain/Gate/gate-operation.models';
import { GateOperationService } from '../../Services/Gate/gate-operation.service';
import { GateOperationStoreService } from '../../Services/Gate/gate-operation-store.service';
import { TicketsServices } from '../../Services/Tickets/tickets-services';

import { LanguageService } from '../../Services/i18n/language-service';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';
import { EXITGATE_I18N } from './exitgate.i18n';
import {
  GateConnectionInfo,
  GateServices,
  OpenGateResponse,
} from '../../Services/Gate/gate-services';
import { GatePeripheralFacade } from '../../Services/Gate/gate-peripheral.facade';
import { AuthService } from '../../Services/Auth/auth-service';
import { GateType, GateDevicePeripheral, GateDto } from '../../Domain/Auth/auth.models';
import { LocalHealthService } from '../../Services/Gate/local-health.service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { NfcReaderService } from '../../Services/registration/nfc-reader.service';

import { ExitGateDevicesBlockComponent } from './exit-gate-devices-block-component/exit-gate-devices-block-component';
import { ExitSanctionsBlockComponent } from './exit-sanctions-block-component/exit-sanctions-block-component';
import { ExitTicketsTableBlockComponent } from './exit-tickets-table-block-component/exit-tickets-table-block-component';
import { ExitValidationBlockComponent } from './exit-validation-block-component/exit-validation-block-component';
import { SearchBlockComponent } from '../Shared/search-block-component/search-block-component';
import { ExitTourService } from '../../Services/Exit/exit-tour.service';

import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { TicketExitedNotification } from '../../Domain/OverView/dashboard-notifications.model';
import { ScanHubService, ScanFileMessage } from '../../Services/Gate/scan-hub.service';
import { ScannerAttachmentService } from '../../Services/Gate/scanner-attachment.service';
import {
  LprSignalRService,
  LprVehicleDetectedEvent,
  MqttCaptureDetectedEvent,
} from '../../Services/Gate/lpr-signalr.service';
import { SanctionService } from '../../Services/Sanction/sanction.service';
import { SanctionDto } from '../../Domain/Sanction/sanction.models';
import { TicketExceedTransactionService } from '../../Services/TicketExceedTransaction/ticket-exceed-transaction.service';
import {
  CollectExceedTransactionsResponse,
  CreateTicketExceedTransactionResponse,
} from '../../Domain/TicketExceedTransaction/ticket-exceed-transaction.models';
import {
  ExitGateSettlementResult,
  SettlementPartOutcome,
  buildExitGateSettlementResult,
  isNoneToCollectError,
} from '../../Domain/tickets/exit-settlement.models';
import { forkJoin, Observable, of, Subscription, timer } from 'rxjs';
import { catchError, finalize, map, switchMap } from 'rxjs/operators';
import { FinanceRecoveryService } from '../../Services/Finance/finance-recovery.service';
import { FinanceService } from '../../Services/Finance/finance.service';
import {
  BasePaymentReceipt,
  BasePaymentRecoveryRecord,
  MAX_SANCTION_IDEMPOTENCY_KEY_LENGTH,
  PendingSanctionRecoveryRecord,
  isPositiveMoney,
  isUncertainFinanceHttpOutcome,
  isValidNonNegativeMoney,
  moneyEquals,
  sumMoneyAmounts,
} from '../../Domain/finance/finance.models';
import { SupervisorModalBlockComponent } from '../Shared/supervisor-modal-block-component/supervisor-modal-block-component';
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
type ExitFeedbackTarget = 'validation' | 'openGate' | 'supervisor';

@Component({
  selector: 'app-exitgate-component',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ExitGateDevicesBlockComponent,
    ExitSanctionsBlockComponent,
    ExitTicketsTableBlockComponent,
    SearchBlockComponent,
    SupervisorModalBlockComponent,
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
  private readonly nfc = inject(NfcReaderService);
  private readonly exitTour = inject(ExitTourService);
  private readonly router = inject(Router);

  // NEW: SignalR Hub
  private readonly dashboardHub = inject(DashboardHubService);
  private readonly scanHub = inject(ScanHubService);
  private readonly scannerAttachment = inject(ScannerAttachmentService);
  private readonly lprSignalR = inject(LprSignalRService);
  private readonly sanctionSvc = inject(SanctionService);
  private readonly ticketExceedTransactionSvc = inject(TicketExceedTransactionService);
  private readonly localPrint = inject(LocalPrintService);
  private readonly ticketPrint = inject(TicketPrintService);
  private readonly exitPrint = inject(ExitPrintService);
  private readonly parkingConfigSvc = inject(Configurationervices);
  private readonly gateOperationSvc = inject(GateOperationService);
  private readonly gateOperationStore = inject(GateOperationStoreService);
  private readonly financeRecovery = inject(FinanceRecoveryService);
  private readonly hubSubscriptions = new Subscription();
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
    const fallback: Record<'ar' | 'en', Record<string, string>> = {
      ar: {
        helpTour: 'شرح الواجهة',
        gate_info: 'بيانات اتصال البوابة',
        print_qr: 'QR',
        print_receipt: 'الإيصال',
        take_snapshot: 'التقاط صورة',
        snapshot_failed: 'تعذر تحميل لقطة الكاميرا.',
        scanner_ready: 'كاميرا الرؤية الأمامية',
        vehicle_images: 'صور المركبة',
        vehicle_images_attached: 'تم إرفاق صور المركبة',
        vehicle_images_optional: 'صور المركبة اختيارية.',
        ready_to_scan: 'جاهز للمسح',
        scan_instruction: 'امسح QR أو الكارت أو أدخل رقم السيارة للتحقق والخروج.',
        ticketNumber: 'رقم التذكرة',
        startDate: 'تاريخ البداية',
        scan_render_failed: 'تعذر عرض الملف الممسوح.',
        supervisor_credentials_required:
          'يرجى إدخال اسم المستخدم وكلمة المرور للسوبرفايزر',
        no_ticket_for_exit: 'لا توجد تذكرة مرتبطة بهذا الكود لإتمام الخروج.',
        collect_ticket_missing: 'لا يمكن تحصيل المبلغ: لا يوجد رقم تذكرة متاح.',
        nfc_read_failed:
          'تعذر قراءة الكارت. تأكد من توصيل وتشغيل قارئ الـ NFC.',
        select_gate_first: 'يرجى اختيار بوابة أولاً',
      },
      en: {
        helpTour: 'Help Tour',
        gate_info: 'Gate connection info',
        print_qr: 'QR',
        print_receipt: 'Receipt',
        take_snapshot: 'Take snapshot',
        snapshot_failed: 'Failed to load camera snapshot.',
        scanner_ready: 'Front View Cam',
        vehicle_images: 'Vehicle images',
        vehicle_images_attached: 'Vehicle images attached',
        vehicle_images_optional: 'Vehicle images are optional.',
        ready_to_scan: 'Ready to scan',
        scan_instruction: 'Scan QR, card, or enter the vehicle number to validate exit.',
        ticketNumber: 'Ticket Number',
        startDate: 'Start Date',
        scan_render_failed: 'Error rendering scan.',
        supervisor_credentials_required: 'Please enter supervisor username and password.',
        no_ticket_for_exit: 'No ticket is linked to this code to complete exit.',
        collect_ticket_missing: 'Cannot collect: no ticket number is available.',
        nfc_read_failed:
          'Could not read the card. Check that the NFC reader is connected and running.',
        select_gate_first: 'Please select a gate first.',
      },
    };
    let text =
      this.dict[this.lang.current]?.[key] ??
      fallback[this.lang.current]?.[key] ??
      fallback.en[key] ??
      this.lang.fallbackText(key);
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

  private setFeedback(
    target: ExitFeedbackTarget,
    key: string,
    level: ExitToastLevel,
    params?: any[],
  ): string {
    const message = this.notify(level, key, params);
    if (target === 'validation') {
      this.validationMessage = level === 'error' ? null : message;
      this.validationError = level === 'error' ? message : null;
      return message;
    }
    if (target === 'openGate') {
      this.validationOpenGateError = level === 'success' ? null : message;
      if (level === 'success') {
        this.validationMessage = message;
      }
      return message;
    }
    this.supervisorCollectError = level === 'success' ? null : message;
    return message;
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
    this.activeExitGateOperation = null;
    this.pendingExitRequest = null;
    this.exitSubmissionUncertain = false;
    this.exitRequestConflict = false;
  }

  // ====== Gate devices / state ======
  gatesList: GateDto[] = [];
  selectedGateId: number | null = null;
  gateLoading = false;
  gateSaving = false;
  gatePeripheral: GateDevicePeripheral | null = null;
  operationalPriceType: PriceType | null = null;
  manualOpenLoading = false;
  confirmingManualOpen = false;
  reconcilingOperation = false;
  reconcilableGateOperations: GateOperationResponse[] = [];
  supervisorReconcileEvidence: Record<string, string> = {};
  supervisorUnsettledTotal: number | null = null;
  private selectedTicketValidExitDate: { ticketId: string; validExitDate: string } | null = null;
  private readonly financeSvc = inject(FinanceService);

  // ====== Dashboard KPI ======
  totalPriceToday = 0;
  scannedFile: { name: string; url: string; safeUrl?: any; type: string; bytes: any } | null = null;
  snapshotLoading = false;
  snapshotError: string | null = null;
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly errorExtractor = inject(ErrorExtractorService);

  // ====== Real-time Search ======
  searchingTickets = false;
  searchResults: TicketDto[] = [];
  headerTicketSearchText = '';

  searchingTicketNumber = false;

  salarySummary: CalculateSalaryResponse | null = null;

  // ====== Exit / collect flags ======
  addingExitTicket = false;
  exitTicketAdded = false;
  exitProcessing = false;

  // ====== Daily collect / supervisor (Finance V2 enabled by default; legacy disabled when V2 active) ======
  useFinanceV2Settlement = true;
  showFinanceV2SettlementModal = false;
  collectLoading = false;
  collectSummary: CollectDailyTicketsResponse | null = null;
  exceedCollectSummary: CollectExceedTransactionsResponse | null = null;
  settlementResult: ExitGateSettlementResult | null = null;
  private settlementInFlight = false;

  supervisorUsername = '';
  supervisorPassword = '';
  supervisorCollectLoading = false;
  showSupervisorCollectModal = false;
  supervisorCollectError: string | null = null;
  supervisorExceedCollectToken: string | null = null;

  // Ticket Details Modal
  showTicketDetailsModal = false;
  selectedTicketForModal: TicketDto | null = null;

  // ====== NFC ======
  readingCard = false;

  // ====== Tickets list & filters ======
  tickets: TicketDto[] = [];
  filtered: TicketDto[] = [];
  loading = false;
  Math = Math;

  q = '';
  action: TicketAction | '' = 'OUT';
  gate = '';

  page = 1;
  pageSize = 10;

  // Cashier confirm & Finance V2 Base Payment Recovery (WP C & WP D)
  cashierConfirming = false;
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
  vehicleValidationResult: ValidateExitByVehicleNumberResponse | null = null;
  textValidationResult: ValidateExitByTextResponse | null = null;
  detectedVehicleNumber = '';
  validationMessage: string | null = null;
  validationError: string | null = null;
  gateConnectionInfo: GateConnectionInfo | null = null;
  gateConnectionLoading = false;
  gateConnectionError: string | null = null;
  validationOpenGateLoading = false;
  validationOpenGateError: string | null = null;
  lastValidationOpenGateResponse: OpenGateResponse | null = null;
  validationCalculatedFee: number | null = null;
  validationAwaitingCollection = false;
  validationCollectingAndExiting = false;
  currentExitEligibility: ExitEligibility | null = null;
  activeExitGateOperation: GateOperationResponse | null = null;
  pendingExitRequest: PendingExitRequest | null = null;
  exitSubmissionUncertain = false;
  exitRequestConflict = false;
  private lastSubmittedExitRequestId: string | null = null;
  exceedTransactions: CreateTicketExceedTransactionResponse[] = [];
  private readonly printedExceedTransactionIds = new Set<string>();
  private readonly completedExitOperationIds = new Set<string>();
  private readonly completedExitTicketIds = new Set<string>();
  private lastValidatedInputText: string | null = null;
  lprMembershipLoading = false;
  lprSignalRConnected = false;
  lprSignalRError: string | null = null;
  clearValidationTextNonce = 0;
  focusValidationTextNonce = 0;
  setValidationTextNonce = 0;
  validationTextValue = '';
  private pendingValidationSource: 'validationText' | 'universal' = 'validationText';
  private pendingExitValidation: {
    text: string;
    source: 'validationText' | 'universal';
  } | null = null;

  get isExitGateConnectionReady(): boolean {
    return this.gatePeripheralFacade.hasControlConnection(this.gateConnectionInfo);
  }

  private get isExitValidationBusy(): boolean {
    return (
      this.textValidationLoading ||
      this.vehicleValidationLoading ||
      this.lprMembershipLoading ||
      this.addingExitTicket ||
      this.validationOpenGateLoading
    );
  }

  get hasValidatedTicketForExceed(): boolean {
    return !!(
      this.selectedTicketForExceed?.id ||
      this.vehicleValidationResult?.ticketId ||
      this.textValidationResult?.ticketId
    );
  }

  get isSupervisor(): boolean {
    return this.auth.isSupervisor;
  }

  // ========= Lifecycle =========

  ngOnInit(): void {
    this.initGatePeripheral();
    this.loadGateConnectionInfo();
    this.loadOperationalPricingMode();
    this.loadSanctions();
    this.reloadList();
    if (this.isSupervisor) {
      this.loadSupervisorUnsettledBalance();
    }

    this.initSignalRExitNotifications();

    this.scanHub.start().then(() => {
      const gateId = this.auth.getGateId();
      if (gateId) {
        this.scanHub.joinStation(gateId.toString());
      }
    });

    this.lprSignalR
      .start()
      .then(() => {
        this.lprSignalRConnected = true;
        this.lprSignalRError = null;
        this.cdr.markForCheck();
      })
      .catch((err) => {
        console.error('LPR SignalR (Exitgate) connection error', err);
        this.lprSignalRConnected = false;
        this.lprSignalRError = 'LPR SignalR connection failed';
        this.cdr.markForCheck();
      });

    this.hubSubscriptions.add(
      this.auth.sessionChanged$?.subscribe(() => {
        if (!this.auth.isLoggedIn()) {
          this.exitTour.cancelTour();
          this.hubSubscriptions.unsubscribe();
          void Promise.allSettled([
            this.dashboardHub.stop(),
            this.scanHub.stop(),
            this.lprSignalR.stop(),
          ]);
        }
      }),
    );

    this.hubSubscriptions.add(
      this.scanHub.scan$.subscribe((msg) => {
        console.log('ExitgateComponent: Received scan event', msg.fileName);
        this.handleScannedFile(msg);
      }),
    );

    this.hubSubscriptions.add(
      this.lprSignalR.vehicleDetected$.subscribe((event) => {
        this.handleLprVehicleDetected(event);
      }),
    );

    this.hubSubscriptions.add(
      this.lprSignalR.mqttCaptureDetected$.subscribe((event) => {
        this.handleMqttCaptureDetected(event);
      }),
    );

    this.hubSubscriptions.add(
      this.gateOperationStore.operationUpdates$.subscribe((op) => {
        if (op.operationType !== 'Exit') return;
        this.syncReconcilableGateOperation(op);
        const matchesActive =
          this.activeExitGateOperation?.operationId === op.operationId ||
          this.sameId(this.textValidationResult?.ticketId, op.ticketId) ||
          this.sameId(this.vehicleValidationResult?.ticketId, op.ticketId) ||
          this.sameId(this.selectedTicketForExceed?.id, op.ticketId) ||
          (!!this.pendingExitRequest &&
            this.sameId(this.pendingExitRequest.ticketId, op.ticketId) &&
            (!op.gateId ||
              !this.pendingExitRequest.gateId ||
              this.sameId(this.pendingExitRequest.gateId, op.gateId)));
        if (matchesActive) {
          this.applyExitGateOperation(op);
          this.cdr.markForCheck();
        }
      }),
    );

    if (this.dashboardHub.reconnected$) {
      this.hubSubscriptions.add(
        this.dashboardHub.reconnected$.subscribe(() => {
          this.onDashboardHubReconnected();
        }),
      );
    }

    this.recoverExitOperationsForCurrentContext();
    this.restoreFinanceRecoveryForCurrentContext();

    this.hubSubscriptions.add(
      timer(0, 5000)
        .pipe(switchMap(() => this.localHealth.checkPcHealth()))
        .subscribe((isHealthy) => {
          if (this.gatePeripheral) {
            this.gatePeripheral.hasPc = isHealthy;
            this.cdr.markForCheck();
          }
        }),
    );
  }

  private handleScannedFile(msg: ScanFileMessage): void {
    const currentGateId = this.auth.getGateId();
    if (
      msg.stationId &&
      currentGateId &&
      !this.sameId(msg.stationId, currentGateId)
    ) {
      return;
    }

    console.log(
      '%c ExitgateComponent: [SCAN EVENT] Handling file: ' + msg.fileName,
      'color: #00ffff; font-weight: bold;',
    );
    console.table({
      fileName: msg.fileName,
      contentType: msg.contentType,
      stationId: msg.stationId,
      bytesLength: (msg.bytes as any)?.length || 'N/A',
    });
    this.showToast('success', `${this.t('scanner_ready')}: ${msg.fileName}`);

    if (this.scannedFile?.url) {
      this.scannerAttachment.revokeUrl(this.scannedFile.url);
    }

    try {
      const attachment = this.scannerAttachment.fromScanMessage(msg);
      console.log('ExitgateComponent: Final data size:', attachment.size);

      this.scannedFile = {
        name: attachment.name,
        url: attachment.url,
        safeUrl: attachment.safeUrl,
        type: attachment.type,
        bytes: attachment.bytes,
      };

      console.log('ExitgateComponent: Processed file', msg.fileName);
      this.cdr.markForCheck();
    } catch (err) {
      console.error('ExitgateComponent: Error rendering scan', err);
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

    this.gateSvc.getSnapshot(cameraUrl).subscribe({
      next: (blob) => {
        this.attachSnapshotBlob(blob);
      },
      error: (err) => {
        console.error('Exit camera snapshot error', err);
        this.snapshotLoading = false;
        this.snapshotError = this.t('snapshot_failed');
        this.notify('warn', 'snapshot_failed');
        this.cdr.markForCheck();
      },
      complete: () => {
        this.snapshotLoading = false;
        this.cdr.markForCheck();
      },
    });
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

  ngOnDestroy(): void {
    this.exitTour.cancelTour();
    this.hubSubscriptions.unsubscribe();
    this.dashboardHub.stop();
    this.scanHub.stop();
    this.lprSignalR.stop();
  }

  private handleLprVehicleDetected(event: LprVehicleDetectedEvent): void {
    const gateMatch = this.getLprGateMatch(event.gateId);

    console.log('[Exit LPR SignalR] gate match check', {
      eventGateId: event.gateId,
      authGateId: this.auth.getGateId(),
      connectionGateId: this.gateConnectionInfo?.gateId,
      isCurrentGate: gateMatch,
      vehicleNumber: event.vehicleNumber,
    });

    if (!gateMatch) {
      return;
    }

    const vehicleNumber = this.normalizeRawSignalRVehicleNumber(event.vehicleNumber);
    if (!vehicleNumber) return;

    console.log('[Exit LPR SignalR] applying raw vehicleNumber to validation field', {
      rawVehicleNumber: event.vehicleNumber,
      vehicleNumber,
      gateId: event.gateId,
    });

    this.showToast('success', `${this.t('lpr_vehicle_received')}: ${vehicleNumber}`);
    this.onDetectedVehicleNumber(vehicleNumber);
    this.cdr.markForCheck();
  }

  private getLprGateMatch(gateId: string | number | null | undefined): boolean {
    if (!gateId) return false;

    const eventGateId = String(gateId).trim().toLowerCase();
    const candidates = [this.auth.getGateId(), this.gateConnectionInfo?.gateId]
      .filter((id) => id !== null && id !== undefined && String(id).trim().length > 0)
      .map((id) => String(id).trim().toLowerCase());

    return candidates.includes(eventGateId);
  }

  // ========= Init helpers =========

  private getStartOfDayIso(): string {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }

  private initGatePeripheral(): void {
    this.gatePeripheral = this.auth.getGateData();

    if (!this.auth.isLoggedIn()) return;

    if (!this.gatePeripheral) {
      if (this.auth.role === 'Admin') {
        this.router.navigate(['/overview']);
        return;
      }
      this.notify('warn', 'select_gate_first');
      this.router.navigate(['/gate-selection']);
      return;
    }
  }

  private loadOperationalPricingMode(): void {
    const activeGateId = this.currentGateId;
    if (!activeGateId) {
      this.operationalPriceType = null;
      return;
    }
    this.parkingConfigSvc
      .getOperationalConfiguration(true)
      .pipe(catchError(() => of(null)))
      .subscribe((cfg) => {
        if (!cfg || !this.sameId(cfg.gateId, this.currentGateId)) {
          return;
        }
        this.operationalPriceType = cfg.priceType;
        this.cdr.markForCheck();
      });
  }

  private loadGateConnectionInfo(gateId: string | number | null = this.auth.getGateId()): void {
    if (!gateId) {
      this.gateConnectionInfo = null;
      this.gateConnectionLoading = false;
      this.gateConnectionError = this.t('gate_connection_required');
      return;
    }

    this.gateConnectionLoading = true;
    this.gateConnectionError = null;
    this.snapshotError = null;

    this.gatePeripheralFacade.getConnectionInfo(gateId).subscribe({
      next: (info) => {
        this.gateConnectionInfo = info;
        this.mergeGateConnectionIntoPeripheral(info);
        if (!this.gatePeripheralFacade.hasControlConnection(info)) {
          this.gateConnectionError = this.t('gate_controller_mapping_missing');
        }

        const cameraUrl = this.gatePeripheralFacade.cameraUrl(info);
        if (cameraUrl) {
          this.loadCameraSnapshot(cameraUrl);
        }
      },
      error: (err) => {
        this.gateConnectionInfo = null;
        this.gateConnectionLoading = false;
        this.gateConnectionError = this.t('gate_connection_required');
        this.handleError('Gate/connection-info', err);
      },
      complete: () => {
        this.gateConnectionLoading = false;
      },
    });
  }

  private mergeGateConnectionIntoPeripheral(info: GateConnectionInfo): void {
    this.gatePeripheral = this.gatePeripheralFacade.mergeConnectionInfo(
      this.gatePeripheral,
      info,
    );
  }

  private handleError(operation: string, err: any): void {
    console.error(`${operation} error`, err);
    this.toast.fromProblem(err);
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
        this.revalidateCurrentTicketEligibility(this.lastValidatedInputText, false);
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

  // ========= SignalR Exit Notifications =========

  private initSignalRExitNotifications(): void {
    this.dashboardHub
      .start()
      .catch((err) => console.error('DashboardHub (Exitgate) connection error', err));

    this.hubSubscriptions.add(
      this.dashboardHub.ticketExited$.subscribe((n: TicketExitedNotification) => {
        if (!n) return;
        const isSameGate =
          !n.gateId || !this.currentGateId || this.sameId(n.gateId, this.currentGateId);

        this.clearPendingExitRequestForTicket(n.ticketId);
        this.refreshSanctionsTickets(n.ticketId);

        if (!isSameGate || this.hasCompletedExitForTicket(n.ticketId)) {
          return;
        }

        this.markCompletedExitTicket(n.ticketId);
        this.reloadList();
        const msg = this.buildExitNotificationMessage(n);
        this.showToast('success', msg);
      }),
    );
  }

  private buildExitNotificationMessage(n: TicketExitedNotification): string {
    const gateLabel =
      this.lang.current === 'ar'
        ? `بوابة ${n.gateNumber || ''}`.trim()
        : `Gate ${n.gateNumber || ''}`.trim();

    const hasNumericPrice = typeof n.price === 'number' && Number.isFinite(n.price);
    if (!hasNumericPrice) {
      return this.lang.current === 'ar'
        ? `${gateLabel} - تم تسجيل خروج التذكرة رقم ${n.ticketId}`
        : `${gateLabel} - Ticket #${n.ticketId} exited`;
    }

    const priceText =
      this.lang.current === 'ar' ? `${n.price!.toFixed(2)} ج.م` : `${n.price!.toFixed(2)} EGP`;

    return this.lang.current === 'ar'
      ? `${gateLabel} - تم خروج التذكرة رقم ${n.ticketId} بمبلغ ${priceText}`
      : `${gateLabel} - Ticket #${n.ticketId} exited with amount ${priceText}`;
  }

  // ========= Gates =========

  confirmGateSelection(): void {
    if (!this.selectedGateId) return;

    this.gateSaving = true;
    this.auth.selectGate(this.selectedGateId, GateType.Exit).subscribe({
      next: (res) => {
        this.gateSaving = false;

        if (res?.gateDevicePeripheral) {
          this.gatePeripheral = res.gateDevicePeripheral;
        } else {
          this.gatePeripheral = this.auth.getGateData();
        }

        this.notify('success', 'outOnlyTitle');
        this.pendingExitRequest = null;
        this.exitSubmissionUncertain = false;
        this.exitRequestConflict = false;
        this.activeExitGateOperation = null;
        this.loadGateConnectionInfo(this.selectedGateId);
        this.loadOperationalPricingMode();
        this.dashboardHub.reconnect?.().catch((err) =>
          console.error('DashboardHub reconnect error after gate change', err),
        );
        this.recoverExitOperationsForCurrentContext();
        this.restoreFinanceRecoveryForCurrentContext();

        if (this.selectedGateId) {
          this.scanHub.joinStation(this.selectedGateId.toString());
        }
      },
      error: (err) => {
        this.handleError('selectGate', err);
        this.gateSaving = false;
      },
    });
  }

  // ========= Sanctions =========

  private loadSanctions(): void {
    this.sanctionSvc.getAll().subscribe({
      next: (res) => (this.allSanctions = res || []),
      error: (err) => this.handleError('Sanction/GetAll', err),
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

    if (
      this.salarySummary &&
      this.sameId(this.salarySummary.ticketId, ticketId)
    ) {
      return !!(this.salarySummary.isValidForExit || this.salarySummary.isExitValid);
    }

    if (
      this.textValidationResult &&
      this.sameId(this.textValidationResult.ticketId, ticketId)
    ) {
      return !!this.textValidationResult.isValidForExit;
    }

    if (
      this.vehicleValidationResult &&
      this.sameId(this.vehicleValidationResult.ticketId, ticketId)
    ) {
      return !!this.vehicleValidationResult.isValidForExit;
    }

    return true;
  }

  onExceedTicketSelected(ticket: SearchTicketResponse): void {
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
    const scope = this.getExitFinanceScope();
    const quote$ = this.svc.calculateTicketSalary(ticketId, []);
    if (!quote$) return;
    quote$
      .pipe(catchError(() => of(null)))
      .subscribe((summary) => {
        if (!summary || !this.isSameExitAuthContext(authContext)) return;
        const normalizedDate = this.extractIsoDateOnly(summary.validExitDate);
        if (normalizedDate) {
          this.selectedTicketValidExitDate = { ticketId, validExitDate: normalizedDate };
        }
        this.salarySummary = summary;
        if (isValidNonNegativeMoney(summary.basePrice)) {
          this.boundQuoteContext = {
            ticketId: summary.ticketId || ticketId,
            basePrice: Number(summary.basePrice.toFixed(2)),
            actorId: scope.actorId,
            gateId: scope.gateId,
          };
        }
        this.cdr.markForCheck();
      });
  }

  private revalidateSanctionTargetTicket(continueExitAfterSuccess: boolean = false): void {
    const targetTicketId =
      this.selectedTicketForExceed?.id ??
      this.vehicleValidationResult?.ticketId ??
      this.textValidationResult?.ticketId ??
      null;

    const validatedMatchesTarget =
      !!this.lastValidatedInputText &&
      !!targetTicketId &&
      this.sameId(this.textValidationResult?.ticketId, targetTicketId);

    if (validatedMatchesTarget && this.lastValidatedInputText) {
      this.revalidateCurrentTicketEligibility(
        this.lastValidatedInputText,
        continueExitAfterSuccess,
      );
      return;
    }

    if (targetTicketId && !this.isSupervisor) {
      this.refreshQuoteForSanctionTicket(targetTicketId);
      if (continueExitAfterSuccess) {
        this.executeExitOperation(targetTicketId);
      }
    }
  }

  submitExceedForValidatedTicket(): void {
    const result = this.vehicleValidationResult || this.textValidationResult;
    const ticketId = this.selectedTicketForExceed?.id ?? result?.ticketId ?? null;
    this.submitExceed(ticketId, false);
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

    this.exitSelectedTicketLoading = true;
    this.executeExitOperation(ticket.id);
  }

  private getExitFinanceScope(): { actorId: string; gateId: string } {
    const actorId = String(this.auth.userId || this.auth.userName || '').trim();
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
      this.selectedTicketForExceed?.id ??
      this.vehicleValidationResult?.ticketId ??
      this.textValidationResult?.ticketId ??
      null;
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

  private formatLocalDateOnly(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private extractIsoDateOnly(raw: string | null | undefined): string | null {
    const match = String(raw ?? '').trim().match(/^(\d{4}-\d{2}-\d{2})/);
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

    if (
      this.salarySummary &&
      (!ticketId || this.sameId(this.salarySummary.ticketId, ticketId))
    ) {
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

    if (
      this.vehicleValidationResult &&
      (!ticketId || this.sameId(this.vehicleValidationResult.ticketId, ticketId))
    ) {
      candidates.push(
        this.vehicleValidationResult.validExitDate,
        this.vehicleValidationResult.eligibility?.validExitDate,
      );
    }

    const hasDifferentValidatedTicket =
      (!!this.textValidationResult?.ticketId &&
        (!ticketId || !this.sameId(this.textValidationResult.ticketId, ticketId))) ||
      (!!this.vehicleValidationResult?.ticketId &&
        (!ticketId || !this.sameId(this.vehicleValidationResult.ticketId, ticketId)));

    if (!hasDifferentValidatedTicket) {
      candidates.push(this.currentExitEligibility?.validExitDate);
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
    return String(raw ?? '').trim().slice(0, MAX_SANCTION_IDEMPOTENCY_KEY_LENGTH);
  }

  replayPendingSanction(): void {
    if (this.registeringExceed || !this.pendingSanctionRecovery) return;
    const record = this.pendingSanctionRecovery;
    this.dispatchSanctionPayment(
      {
        ticketId: record.ticketId,
        sanctionIds: [...record.sanctionIds],
        expectedAmount: record.expectedAmount,
        expectedValidExitDate: record.expectedValidExitDate,
        idempotencyKey: record.idempotencyKey,
      },
      false,
    );
  }

  private submitExceed(
    ticketId: string | null | undefined,
    continueExitAfterSuccess: boolean,
  ): void {
    if (this.registeringExceed) return;
    if (!ticketId) {
      this.notify('warn', 'please_select_ticket');
      return;
    }

    const scope = this.getExitFinanceScope();
    const existingPending = this.financeRecovery.getPendingSanctionForTicket(scope, ticketId);
    if (existingPending) {
      this.pendingSanctionRecovery = existingPending;
      this.dispatchSanctionPayment(
        {
          ticketId: existingPending.ticketId,
          sanctionIds: [...existingPending.sanctionIds],
          expectedAmount: existingPending.expectedAmount,
          expectedValidExitDate: existingPending.expectedValidExitDate,
          idempotencyKey: existingPending.idempotencyKey,
        },
        continueExitAfterSuccess,
      );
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

    if (observedValidExitDate) {
      this.dispatchSanctionPayment(
        {
          ticketId,
          sanctionIds: uniqueSanctionIds,
          expectedAmount,
          expectedValidExitDate: observedValidExitDate,
          idempotencyKey,
        },
        continueExitAfterSuccess,
      );
      return;
    }

    // Ticket was picked directly without prior validation/quote: fetch authoritative validExitDate first
    const quote$ = this.svc.calculateTicketSalary(ticketId, []);
    if (!quote$) {
      const fallbackDate =
        this.extractIsoDateOnly(this.selectedTicketForExceed?.startDate) ??
        this.formatLocalDateOnly(new Date());
      this.dispatchSanctionPayment(
        {
          ticketId,
          sanctionIds: uniqueSanctionIds,
          expectedAmount,
          expectedValidExitDate: fallbackDate,
          idempotencyKey,
        },
        continueExitAfterSuccess,
      );
      return;
    }

    this.registeringExceed = true;
    quote$
      .pipe(catchError(() => of(null)))
      .subscribe((summary) => {
        this.registeringExceed = false;
        const resolvedDate =
          this.extractIsoDateOnly(summary?.validExitDate) ??
          this.extractIsoDateOnly(this.selectedTicketForExceed?.startDate) ??
          this.formatLocalDateOnly(new Date());

        if (summary?.validExitDate) {
          this.selectedTicketValidExitDate = { ticketId, validExitDate: resolvedDate };
          this.salarySummary = summary;
        }

        this.dispatchSanctionPayment(
          {
            ticketId,
            sanctionIds: uniqueSanctionIds,
            expectedAmount,
            expectedValidExitDate: resolvedDate,
            idempotencyKey,
          },
          continueExitAfterSuccess,
        );
      });
  }

  private dispatchSanctionPayment(
    req: {
      ticketId: string;
      sanctionIds: string[];
      expectedAmount: number;
      expectedValidExitDate: string;
      idempotencyKey: string;
    },
    continueExitAfterSuccess: boolean,
  ): void {
    const authContext = this.getExitAuthContext();
    const scope = this.getExitFinanceScope();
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

    this.ticketExceedTransactionSvc
      .create(req)
      .pipe(
        finalize(() => {
          this.registeringExceed = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (response) => {
          this.financeRecovery.clearPendingSanction(scope, req.ticketId);
          if (!this.isSameExitAuthContext(authContext)) return;

          this.pendingSanctionRecovery = null;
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

          this.revalidateSanctionTargetTicket(continueExitAfterSuccess);
        },
        error: (err) => {
          const status = Number(err?.status ?? 0);
          const uncertain = isUncertainFinanceHttpOutcome(err) || status === 401 || status === 403;
          if (uncertain) {
            const codes = this.errorExtractor.extractErrorCodes(err);
            const msg = this.errorExtractor.extractErrorMessage(err, this.t('sanction_recovery_hint'));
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
              lastErrorMessage: msg,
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

          this.financeRecovery.clearPendingSanction(scope, req.ticketId);
          if (!this.isSameExitAuthContext(authContext)) return;
          this.pendingSanctionRecovery = null;
          this.handleTicketExceedError(err);
        },
      });
  }

  private resolveExceedPrintTicketContext(ticketId: string) {
    if (this.selectedTicketForExceed && this.sameId(this.selectedTicketForExceed.id, ticketId)) {
      return {
        uniqueCode: this.selectedTicketForExceed.uniqueCode,
        vehicleNumber: this.selectedTicketForExceed.vehicleNumber,
        cardNumber: this.selectedTicketForExceed.cardNumber,
      };
    }
    const validated = this.vehicleValidationResult || this.textValidationResult;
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
      console.warn('No valid qrCode returned from TicketExceedTransaction/Create', response);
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
        error: (err) => {
          console.error('[printExceedQrTicket] Print failed', err);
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
        error: (err) => {
          console.error('[printExceedReceipt] Print failed', err);
          this.notify('error', 'printing_failed');
        },
      });
  }

  // ========= Tickets list / filters =========

  private loadTicketsForExit(startDateIso: string, ticketNumber: string = ''): void {
    this.loading = true;

    this.svc.getTicketsForExit(startDateIso, ticketNumber).subscribe({
      next: (res) => {
        this.totalPriceToday = res.totalPrice ?? 0;

        const allItems = (res.items ?? [])
          .filter((t: TicketDto) => t.action === 'OUT')
          .sort(
            (a: TicketDto, b: TicketDto) => new Date(b.time).getTime() - new Date(a.time).getTime(),
          );

        this.tickets = this.deduplicateTickets(allItems);
        this.applyFilters();
      },
      error: (err) => {
        this.handleError('getTicketsForExit', err);
        this.loading = false;
      },
      complete: () => (this.loading = false),
    });
  }

  reloadList(): void {
    this.loadTicketsForExit(this.getStartOfDayIso());
  }

  gates(): string[] {
    return Array.from(new Set(this.tickets.map((t) => t.gate))).sort();
  }

  applyFilters(): void {
    const q = this.q.trim().toLowerCase();

    this.filtered = this.tickets.filter((t) => {
      const info = t.info?.toLowerCase() ?? '';
      const okQ =
        !q || t.plate.toLowerCase().includes(q) || String(t.id).includes(q) || info.includes(q);

      const okG = !this.gate || t.gate === this.gate;
      return okQ && okG;
    });

    this.page = 1;
  }

  // =======================
  // Real-time search (SearchBlockComponent)
  // =======================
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
        console.error('searchTickets error', err);
        this.toast.fromProblem(err);
      },
      complete: () => {
        this.searchingTickets = false;
      },
    });
  }

  onTicketSelected(ticket: TicketDto): void {
    const identifier = ticket.ticketNumber || String(ticket.id);
    const summaryText = ticket.info ? ` - ${ticket.info}` : '';

    if (ticket.isCollectedByCashier) {
      this.notify('warn', 'ticket_already_collected', [identifier, summaryText]);
    }

    this.searchResults = [];

    if (!this.isSupervisor) {
      const lookupRow: SearchTicketResponse = {
        id: String(ticket.id),
        startDate: ticket.time || '',
        vehicleNumber: ticket.plate || null,
        cardNumber: ticket.cardNumber ?? null,
        uniqueCode: ticket.ticketNumber || String(ticket.id),
        isSubscribe: false,
        price: Number(ticket.price ?? 0),
      };
      this.onExceedTicketSelected(lookupRow);

      const validationKey = ticket.cardNumber?.trim() || ticket.plate?.trim() || '';
      if (validationKey) {
        this.onValidateExitByText(validationKey, 'validationText');
      }
      return;
    }

    this.onExitTableTicketSelected(ticket);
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
  ): void {
    const trimmed = this.normalizeExitScanText(text);

    if (this.isExitValidationBusy) {
      if (trimmed) {
        this.pendingExitValidation = { text: trimmed, source };
        this.clearExitValidationInput(source);
      }
      return;
    }

    if (!trimmed) {
      this.setFeedback('validation', 'text_required', 'error');
      this.focusValidationTextNonce++;
      return;
    }

    if (trimmed.length > 200) {
      this.setFeedback('validation', 'text_required', 'error');
      this.focusValidationTextNonce++;
      return;
    }

    if (!this.isExitGateConnectionReady) {
      this.setFeedback('validation', 'gate_connection_required', 'error');
      this.focusValidationTextNonce++;
      return;
    }

    this.clearValidationFeedback();
    this.resetExceedState(false);
    this.pendingValidationSource = source;
    this.clearExitValidationInput(source);
    this.textValidationLoading = true;
    this.textValidationResult = null;
    this.vehicleValidationResult = null;
    this.lastValidationOpenGateResponse = null;

    this.lastValidatedInputText = trimmed;
    this.validateExitByTextWithFallback(trimmed).subscribe({
      next: (res) => {
        this.textValidationLoading = false;
        this.handleExitValidationResult(res, true);
      },
      error: (err) => {
        this.validationError =
          err?.status === 422
            ? this.errorExtractor.extractErrorMessage(err, this.t('text_required'))
            : this.t('failed_to_validate');
        this.handleError('validateExitByText', err);
        this.textValidationLoading = false;
        this.focusValidationTextNonce++;
        this.processPendingExitValidation();
      },
    });
  }

  private revalidateCurrentTicketEligibility(
    inputText: string,
    autoExitIfEligible: boolean = false,
  ): void {
    if (!inputText) return;
    this.textValidationLoading = true;
    this.validateExitByTextWithFallback(inputText).subscribe({
      next: (res) => {
        this.textValidationLoading = false;
        this.handleExitValidationResult(res, autoExitIfEligible);
      },
      error: (err) => {
        this.textValidationLoading = false;
        this.handleError('revalidateExitByText', err);
      },
    });
  }

  private handleExitValidationResult(
    res: ValidateExitByTextResponse,
    autoExitIfEligible: boolean,
  ): void {
    this.textValidationResult = res;
    this.currentExitEligibility = res.eligibility ?? null;

    // 1) Recover existing pending GateOperation if backend reports GateOperationPending
    const existingOpId = res.existingOperationId ?? res.eligibility?.existingOperationId ?? null;
    if (res.reasonCode === 'GateOperationPending' && existingOpId) {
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
    if (res.isValidForExit && res.ticketId) {
      this.validationError = null;
      this.validationAwaitingCollection = false;
      if (autoExitIfEligible) {
        this.executeExitOperation(res.ticketId);
      } else {
        const authContext = this.getExitAuthContext();
        const existingPending = this.gateOperationStore.getPendingExitRequest(
          authContext.userId,
          authContext.gateId,
          res.ticketId,
        );
        if (existingPending) {
          this.pendingExitRequest = existingPending;
          this.exitSubmissionUncertain = true;
          this.validationMessage = null;
          this.validationOpenGateError = this.t('exit_submission_uncertain');
        } else {
          this.validationMessage = this.t('allowed_for_exit');
        }
      }
      return;
    }

    // 3) Not yet eligible → inspect unified eligibility reasons
    if (
      res.ticketId &&
      (res.reasonCode === 'TicketAlreadyExited' || res.reasonCode === 'TicketArchived')
    ) {
      this.clearPendingExitRequestForTicket(res.ticketId);
    }
    const reason = this.getExitValidationBusinessMessage(res);
    this.validationError = reason;
    this.validationMessage = null;

    if (res.ticketId && !res.endDate) {
      this.syncValidatedTicketToSanctions(res, res.eligibility?.basePrice ?? 0);
    }

    // BasePaymentRequired → fetch fresh base fee quotation and wait for cashier confirmation
    const requiresBase = !!(res.requiresBasePayment ?? res.eligibility?.requiresBasePayment);
    if (requiresBase && res.ticketId) {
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
            this.cdr.markForCheck();
          }
        }),
      )
      .subscribe({
        next: (summary) => {
          if (!this.isSameExitAuthContext(authContext)) return;
          if (!summary || !isValidNonNegativeMoney(summary.basePrice)) {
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
          this.handleError('calculateTicketSalary (validated exit)', err);
          this.validationError = this.errorExtractor.extractErrorMessage(
            err,
            this.t('failed_to_validate'),
          );
        },
      });
  }

  private validateExitByTextWithFallback(text: string) {
    return this.svc.validateExitByText({ text }).pipe(
      switchMap((res) => {
        const fallback = this.getQrCaseFallbackText(text, res);
        return fallback ? this.svc.validateExitByText({ text: fallback }) : of(res);
      }),
    );
  }

  private getQrCaseFallbackText(text: string, res: ValidateExitByTextResponse): string | null {
    if (res.isValidForExit || res.ticketId) return null;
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
    if (!this.pendingExitValidation || this.isExitValidationBusy) return;

    const pending = this.pendingExitValidation;
    this.pendingExitValidation = null;

    setTimeout(() => {
      this.onValidateExitByText(pending.text, pending.source);
    }, 0);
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

    if (
      this.salarySummary &&
      this.sameId(this.salarySummary.ticketId, ticketId) &&
      isValidNonNegativeMoney(this.salarySummary.basePrice)
    ) {
      return Number(this.salarySummary.basePrice.toFixed(2));
    }

    return null;
  }

  onCollectAndExitValidatedTicket(ticketId: string): void {
    if (
      !ticketId ||
      this.basePaymentInFlight ||
      this.validationCollectingAndExiting ||
      this.cashierConfirming ||
      this.addingExitTicket
    ) {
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
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: () => {
          this.financeRecovery.clearBasePaymentAttempt(scope, ticketId);
          if (!this.isSameExitAuthContext(authContext)) return;

          this.pendingBasePaymentAttempt = null;
          this.validationAwaitingCollection = false;
          this.notify('success', 'collectCashierOk');

          if (this.lastValidatedInputText) {
            this.revalidateCurrentTicketEligibility(this.lastValidatedInputText, true);
          } else {
            this.executeExitOperation(ticketId);
          }
        },
        error: (err) => {
          this.handleBasePaymentError(err, ticketId, expectedBasePrice, scope, authContext, true);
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
  ): void {
    const codes = this.errorExtractor.extractErrorCodes(err);
    const code = codes[0] ?? this.extractProblemCode(err);

    if (isUncertainFinanceHttpOutcome(err)) {
      const msg = this.errorExtractor.extractErrorMessage(err, this.t('base_payment_recovery_hint'));
      this.financeRecovery.saveBasePaymentAttempt({
        ticketId,
        expectedBasePrice,
        cashierId: scope.actorId,
        gateId: scope.gateId,
        status: 'OutcomeUnknown',
        lastErrorCode: code,
        lastErrorMessage: msg,
      });
      if (this.isSameExitAuthContext(authContext)) {
        this.pendingBasePaymentAttempt = this.financeRecovery.getBasePaymentAttempt(scope, ticketId);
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
      if (this.lastValidatedInputText) {
        this.revalidateCurrentTicketEligibility(this.lastValidatedInputText, false);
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

    this.handleError('collectCashierV2', err);
    if (fromValidationFlow) {
      this.validationOpenGateError = this.errorExtractor.extractErrorMessage(
        err,
        this.t('exitTicketAddFailed'),
      );
    }
  }

  verifyPendingBasePayment(): void {
    const pending = this.pendingBasePaymentAttempt;
    if (!pending || this.verifyingBasePayment) return;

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
            this.sameId(receipt.cashierId, pending.cashierId) ||
            (!!this.auth.userId && this.sameId(receipt.cashierId, this.auth.userId));
          const ticketMatches = this.sameId(receipt.ticketId, pending.ticketId);
          const gateMatches = this.sameId(receipt.gateId, pending.gateId);
          const amountMatches = moneyEquals(receipt.amount, pending.expectedBasePrice);

          if (!ticketMatches || !cashierMatches || !gateMatches || !amountMatches) {
            this.basePaymentRecoveryError = this.t('base_payment_amount_mismatch');
            this.showToast('error', this.basePaymentRecoveryError);
            return;
          }

          this.financeRecovery.saveVerifiedBasePaymentReceipt(receipt);
          this.financeRecovery.clearBasePaymentAttempt(scope, pending.ticketId);
          this.pendingBasePaymentAttempt = null;
          this.verifiedBasePaymentReceipt = receipt;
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

  /**
   * FE-02: Single shared Exit GateOperation workflow with idempotent requestId persistence.
   * Calls POST /api/Ticket/ExitTicket once (no follow-up POST /api/Gate/open!)
   * Persists the PendingExitRequest in sessionStorage BEFORE sending HTTP so network failures,
   * timeouts, and browser refreshes preserve the original UUID for safe replay.
   */
  private executeExitOperation(
    ticketId: string,
    requestId?: string,
    forceFreshAttempt: boolean = false,
  ): void {
    const normalizedTicketId = String(ticketId ?? '').trim();
    if (!normalizedTicketId || this.addingExitTicket) return;

    if (
      !forceFreshAttempt &&
      this.activeExitGateOperation &&
      this.activeExitGateOperation.operationType === 'Exit' &&
      isInFlightGateOperationStatus(this.activeExitGateOperation.status) &&
      this.sameId(this.activeExitGateOperation.ticketId, normalizedTicketId)
    ) {
      this.gateOperationStore.startPolling(this.activeExitGateOperation.operationId);
      return;
    }

    const authContext = this.getExitAuthContext();
    const existingPending = this.gateOperationStore.getPendingExitRequest(
      authContext.userId,
      authContext.gateId,
      normalizedTicketId,
    );

    let effectiveRequestId: string;
    if (forceFreshAttempt) {
      const previousRequestId =
        existingPending?.requestId ??
        this.pendingExitRequest?.requestId ??
        this.lastSubmittedExitRequestId;
      this.gateOperationStore.clearPendingExitRequest(
        authContext.userId,
        authContext.gateId,
        normalizedTicketId,
      );
      effectiveRequestId = requestId?.trim() || generateGateRequestId();
      if (previousRequestId && effectiveRequestId === previousRequestId) {
        effectiveRequestId = generateGateRequestId();
      }
    } else if (existingPending) {
      effectiveRequestId = existingPending.requestId;
    } else {
      effectiveRequestId = requestId?.trim() || generateGateRequestId();
    }

    const pendingContext: PendingExitRequest = {
      requestId: effectiveRequestId,
      ticketId: normalizedTicketId,
      gateId: authContext.gateId,
      userId: authContext.userId,
      createdAtUtc:
        !forceFreshAttempt && existingPending?.createdAtUtc
          ? existingPending.createdAtUtc
          : new Date().toISOString(),
    };

    // Persist request identity BEFORE submitting HTTP so refresh or transport error preserves it
    this.gateOperationStore.savePendingExitRequest(pendingContext);
    this.pendingExitRequest = pendingContext;
    this.lastSubmittedExitRequestId = effectiveRequestId;
    this.exitSubmissionUncertain = false;
    this.exitRequestConflict = false;

    this.addingExitTicket = true;
    this.validationOpenGateError = null;
    this.validationMessage = this.t('waiting_gate_confirmation');

    this.svc.addExitTicket(normalizedTicketId, effectiveRequestId).subscribe({
      next: (httpRes) => {
        if (!this.isSameExitAuthContext(authContext)) {
          if (httpRes.body && isTerminalGateOperationStatus(httpRes.body.status)) {
            this.gateOperationStore.clearPendingExitRequest(
              authContext.userId,
              authContext.gateId,
              normalizedTicketId,
              effectiveRequestId,
            );
          }
          return;
        }

        const op = httpRes.body;
        if (!op || !op.operationId) {
          this.addingExitTicket = false;
          this.exitSubmissionUncertain = true;
          this.exitRequestConflict = false;
          this.validationMessage = null;
          this.validationOpenGateError = this.t('exit_submission_uncertain');
          this.notify('warn', 'exit_submission_uncertain');
          this.cdr.markForCheck();
          return;
        }

        const tracked = this.gateOperationStore.upsertOperation(op, true);
        this.applyExitGateOperation(tracked, httpRes.status);
      },
      error: (err) => {
        this.addingExitTicket = false;

        if (!this.isSameExitAuthContext(authContext)) {
          if (!isUncertainHttpOutcome(err)) {
            this.gateOperationStore.clearPendingExitRequest(
              authContext.userId,
              authContext.gateId,
              normalizedTicketId,
              effectiveRequestId,
            );
          }
          return;
        }

        if (isUncertainHttpOutcome(err)) {
          // Transport / timeout / lost response: preserve original UUID and never mark terminal Failed
          this.exitSubmissionUncertain = true;
          this.exitRequestConflict = false;
          this.validationMessage = null;
          this.validationOpenGateError = this.t('exit_submission_uncertain');
          this.notify('warn', 'exit_submission_uncertain');
          this.cdr.markForCheck();
          return;
        }

        const codes = this.errorExtractor.extractErrorCodes(err);
        if (codes.includes('GateRequestIdConflict')) {
          // Handle conflict without silently generating a replacement UUID or auto-retrying
          this.gateOperationStore.clearPendingExitRequest(
            authContext.userId,
            authContext.gateId,
            normalizedTicketId,
            effectiveRequestId,
          );
          this.pendingExitRequest = null;
          this.exitSubmissionUncertain = false;
          this.exitRequestConflict = true;
          this.validationMessage = null;
          this.validationOpenGateError = this.t('exit_request_id_conflict');
          this.notify('error', 'exit_request_id_conflict');
          this.cdr.markForCheck();
          return;
        }

        // Authoritative backend rejection: resolve pending exit request context
        this.gateOperationStore.clearPendingExitRequest(
          authContext.userId,
          authContext.gateId,
          normalizedTicketId,
          effectiveRequestId,
        );
        this.pendingExitRequest = null;
        this.exitSubmissionUncertain = false;
        this.exitRequestConflict = false;
        this.validationMessage = null;
        this.validationOpenGateError = this.errorExtractor.extractErrorMessage(
          err,
          this.t('exitTicketAddFailed'),
        );
        this.handleError('ExitTicket', err);

        if (err?.status === 409 && codes.includes('GateOperationPending')) {
          const existingOpId =
            err?.error?.existingOperationId ??
            err?.error?.ExistingOperationId ??
            err?.error?.operationId ??
            err?.error?.OperationId ??
            null;
          if (existingOpId) {
            this.gateOperationStore.refreshOperation(String(existingOpId)).subscribe((op) => {
              if (op && this.isSameExitAuthContext(authContext)) {
                this.applyExitGateOperation(op);
                this.cdr.markForCheck();
              }
            });
          } else {
            this.recoverBlockingGateOperation(normalizedTicketId);
          }
        }

        this.focusValidationTextNonce++;
        this.processPendingExitValidation();
      },
      complete: () => {
        this.addingExitTicket = false;
        if (!this.exitSubmissionUncertain && !this.exitRequestConflict) {
          this.processPendingExitValidation();
        }
      },
    });
  }

  private handleMqttCaptureDetected(event: MqttCaptureDetectedEvent): void {
    const controllerId = this.gatePeripheralFacade.controlId(this.gateConnectionInfo);
    if (controllerId && event.deviceId && event.deviceId !== controllerId) return;

    if (event.operationId) {
      this.gateOperationStore.refreshOperation(event.operationId).subscribe((op) => {
        if (op) {
          this.applyExitGateOperation(op);
        } else if (
          event.ticketExited &&
          event.operationStatus === 'Completed' &&
          event.workflowSucceeded !== false
        ) {
          this.completeLogicalExitFromMqtt(event);
        }
        this.cdr.markForCheck();
      });
      return;
    }

    if (event.ticketExited && event.workflowSucceeded !== false) {
      this.completeLogicalExitFromMqtt(event);
      this.cdr.markForCheck();
      return;
    }

    if (event.errorMessage) {
      this.validationError = event.errorMessage;
      this.showToast('warn', event.errorMessage);
    }
    this.cdr.markForCheck();
  }

  private completeLogicalExitFromMqtt(event: MqttCaptureDetectedEvent): void {
    this.clearPendingExitRequestForTicket(event.ticketId);
    this.clearExitLoadingStates();
    this.validationOpenGateError = null;
    this.validationError = null;
    this.validationMessage = this.t('exit_completed');
    this.exitTicketAdded = true;

    if (!this.hasRecordedCompletedExit(event.operationId, event.ticketId)) {
      this.recordCompletedExit(event.operationId, event.ticketId);
      this.notify('success', 'exit_completed');
      this.reloadList();
      this.refreshSanctionsTickets(event.ticketId);
    }

    this.resetExitInputForNextVehicle();
  }

  private clearExitLoadingStates(): void {
    this.addingExitTicket = false;
    this.validationOpenGateLoading = false;
    this.exitSelectedTicketLoading = false;
    this.validationCollectingAndExiting = false;
  }

  private resetExitInputForNextVehicle(): void {
    this.validationTextValue = '';
    this.clearValidationTextNonce++;
    this.focusValidationTextNonce++;
  }

  private normalizeExitTicketKey(ticketId: string | number | null | undefined): string | null {
    if (ticketId === null || ticketId === undefined) return null;
    const key = String(ticketId).trim().toLowerCase();
    return key.length > 0 ? key : null;
  }

  private markCompletedExitTicket(ticketId: string | number | null | undefined): void {
    const key = this.normalizeExitTicketKey(ticketId);
    if (key) {
      this.completedExitTicketIds.add(key);
    }
  }

  private hasCompletedExitForTicket(ticketId: string | number | null | undefined): boolean {
    const key = this.normalizeExitTicketKey(ticketId);
    return !!key && this.completedExitTicketIds.has(key);
  }

  private hasRecordedCompletedExit(
    operationId: string | null | undefined,
    ticketId: string | number | null | undefined,
  ): boolean {
    if (operationId && this.completedExitOperationIds.has(operationId)) {
      return true;
    }
    return this.hasCompletedExitForTicket(ticketId);
  }

  private recordCompletedExit(
    operationId: string | null | undefined,
    ticketId: string | number | null | undefined,
  ): void {
    if (operationId) {
      this.completedExitOperationIds.add(operationId);
    }
    this.markCompletedExitTicket(ticketId);
  }

  private applyExitGateOperation(op: GateOperationResponse, httpStatus?: number): void {
    this.activeExitGateOperation = op;
    this.lastValidationOpenGateResponse = op;
    this.exitSubmissionUncertain = false;
    this.exitRequestConflict = false;

    if (isCompletedExitOperation(op)) {
      this.gateOperationStore.stopPolling(op.operationId);
      this.clearPendingExitRequestForTicket(op.ticketId);
      this.clearExitLoadingStates();
      this.validationOpenGateError = null;
      this.validationError = null;
      this.validationMessage = this.t('exit_completed');
      this.exitTicketAdded = true;

      if (!this.hasRecordedCompletedExit(op.operationId, op.ticketId)) {
        this.recordCompletedExit(op.operationId, op.ticketId);
        this.notify('success', 'exit_completed');
        this.reloadList();
        this.refreshSanctionsTickets(op.ticketId);
      }

      this.resetExitInputForNextVehicle();
      return;
    }

    if (
      !isTerminalGateOperationStatus(op.status) &&
      (httpStatus === 202 || isInFlightGateOperationStatus(op.status))
    ) {
      this.validationOpenGateError = null;
      this.validationMessage =
        op.status === 'Acknowledged'
          ? this.t('completing_ticket_archive')
          : isSoftwareCompletionMode(op)
            ? this.t('waiting_gate_confirmation')
            : this.t('waiting_gate_confirmation_hardware');
      this.gateOperationStore.startPolling(op.operationId);
      return;
    }

    if (isFailedGateOperationStatus(op.status)) {
      this.gateOperationStore.stopPolling(op.operationId);
      this.clearPendingExitRequestForTicket(op.ticketId);
      this.clearExitLoadingStates();
      this.validationMessage = null;
      const errorKey =
        op.reasonCode === 'GateExitMqttDisabled'
          ? 'gate_exit_mqtt_disabled'
          : op.status === 'TimedOut'
            ? 'gate_execution_timed_out'
            : isSoftwareCompletionMode(op)
              ? 'open_gate_failed'
              : 'gate_execution_failed';
      this.setFeedback('openGate', errorKey, 'error');
      return;
    }

    if (isUncertainGateOutcome(op.status)) {
      this.gateOperationStore.stopPolling(op.operationId);
      this.clearPendingExitRequestForTicket(op.ticketId);
      this.clearExitLoadingStates();
      this.validationMessage = null;
      this.validationOpenGateError = this.t('gate_execution_unknown');
      this.notify('warn', 'gate_execution_unknown');
      return;
    }

    // Non-completed terminal state (e.g. Completed without ticketExited && archived)
    this.gateOperationStore.stopPolling(op.operationId);
    this.clearPendingExitRequestForTicket(op.ticketId);
    this.clearExitLoadingStates();
    this.validationMessage = null;
    this.setFeedback('openGate', 'open_gate_failed', 'error');
  }

  private getExitAuthContext(): { userId: string; gateId: string } {
    return {
      userId: String(this.auth.userId || this.auth.userName || '').trim(),
      gateId: String(this.auth.getGateId() ?? '').trim(),
    };
  }

  private isSameExitAuthContext(expected: { userId: string; gateId: string }): boolean {
    const current = this.getExitAuthContext();
    return (
      this.sameId(current.userId, expected.userId) &&
      this.sameId(current.gateId, expected.gateId)
    );
  }

  private sameId(
    a: string | number | null | undefined,
    b: string | number | null | undefined,
  ): boolean {
    const left = String(a ?? '').trim().toLowerCase();
    const right = String(b ?? '').trim().toLowerCase();
    return left === right && (left.length > 0 || (a === '' && b === ''));
  }

  private clearPendingExitRequestForTicket(ticketId: string | number | null | undefined): void {
    const key = this.normalizeExitTicketKey(ticketId);
    if (!key) return;
    const authContext = this.getExitAuthContext();
    this.gateOperationStore.clearPendingExitRequest(authContext.userId, authContext.gateId, key);
    if (this.pendingExitRequest && this.sameId(this.pendingExitRequest.ticketId, key)) {
      this.pendingExitRequest = null;
      this.exitSubmissionUncertain = false;
      this.exitRequestConflict = false;
    }
  }

  private findLatestExitOperationForTicket(
    ops: GateOperationResponse[],
    ticketId: string | number | null | undefined,
  ): GateOperationResponse | null {
    if (!ticketId || !ops?.length) return null;
    const matching = ops
      .filter((op) => op.operationType === 'Exit' && this.sameId(op.ticketId, ticketId))
      .sort((a, b) => String(b.createdAtUtc ?? '').localeCompare(String(a.createdAtUtc ?? '')));
    return matching[0] ?? null;
  }

  private findMatchingPendingExitOperation(
    ops: GateOperationResponse[],
    pending: PendingExitRequest | null,
    ticketId: string | number | null | undefined,
  ): GateOperationResponse | null {
    if (!ops?.length) return null;

    if (pending?.requestId) {
      const exactByRequestId = ops.find((op) => this.sameId(op.operationId, pending.requestId));
      if (exactByRequestId) {
        return exactByRequestId;
      }
    }

    return this.findLatestExitOperationForTicket(ops, pending?.ticketId ?? ticketId);
  }

  private recoverExitOperationsForCurrentContext(): void {
    const authContext = this.getExitAuthContext();
    if (!authContext.gateId) return;

    const controllerId = this.gatePeripheralFacade.controlId(this.gateConnectionInfo);
    const persistedPending =
      this.gateOperationStore.getPendingExitRequestsForContext(
        authContext.userId,
        authContext.gateId,
      )[0] ?? null;

    if (persistedPending) {
      this.pendingExitRequest = persistedPending;
      this.exitSubmissionUncertain = true;
      this.exitRequestConflict = false;
      this.validationMessage = null;
      this.validationOpenGateError = this.t('exit_submission_restored_uncertain');
      this.cdr.markForCheck();
    }

    this.hubSubscriptions.add(
      this.gateOperationStore
        .recoverForGate(
          authContext.gateId,
          controllerId,
          persistedPending?.ticketId ?? undefined,
        )
        .subscribe((ops) => {
          if (!this.isSameExitAuthContext(authContext)) return;

          this.reconcilableGateOperations = ops.filter(
            (o) =>
              o.operationType === 'Exit' &&
              (o.status === 'TimedOut' || o.status === 'Unknown'),
          );

          if (persistedPending) {
            const matched = this.findMatchingPendingExitOperation(
              ops,
              persistedPending,
              persistedPending.ticketId,
            );
            if (matched) {
              this.applyExitGateOperation(matched);
              this.cdr.markForCheck();
              return;
            }
          }

          const blockingOp = ops.find(
            (o) => o.operationType === 'Exit' && isUnresolvedGateOperationStatus(o.status),
          );
          if (blockingOp) {
            this.activeExitGateOperation = blockingOp;
            this.cdr.markForCheck();
          }
        }),
    );
  }

  private onDashboardHubReconnected(): void {
    // Read-only status synchronization on SignalR reconnection: never initiate a new exit attempt
    if (!this.exitSubmissionUncertain || !this.pendingExitRequest) return;
    const authContext = this.getExitAuthContext();
    if (
      !authContext.gateId ||
      !this.sameId(this.pendingExitRequest.userId, authContext.userId) ||
      !this.sameId(this.pendingExitRequest.gateId, authContext.gateId)
    ) {
      return;
    }

    const controllerId = this.gatePeripheralFacade.controlId(this.gateConnectionInfo);
    const pendingSnapshot = this.pendingExitRequest;

    this.hubSubscriptions.add(
      this.gateOperationStore
        .recoverForGate(authContext.gateId, controllerId, pendingSnapshot.ticketId)
        .subscribe((ops) => {
          if (!this.isSameExitAuthContext(authContext)) return;
          const matched = this.findMatchingPendingExitOperation(
            ops,
            pendingSnapshot,
            pendingSnapshot.ticketId,
          );
          if (matched) {
            this.applyExitGateOperation(matched);
            this.cdr.markForCheck();
          }
        }),
    );
  }

  onRecoverPendingExitRequest(): void {
    if (this.addingExitTicket || this.validationOpenGateLoading) return;
    const authContext = this.getExitAuthContext();
    const pending =
      this.pendingExitRequest &&
      this.sameId(this.pendingExitRequest.userId, authContext.userId) &&
      this.sameId(this.pendingExitRequest.gateId, authContext.gateId)
        ? this.pendingExitRequest
        : this.gateOperationStore.getPendingExitRequestsForContext(
            authContext.userId,
            authContext.gateId,
          )[0] ?? null;

    if (!pending) {
      this.pendingExitRequest = null;
      this.exitSubmissionUncertain = false;
      this.cdr.markForCheck();
      return;
    }

    this.executeExitOperation(pending.ticketId, pending.requestId, false);
  }

  onCheckPendingExitStatus(): void {
    if (this.addingExitTicket || this.validationOpenGateLoading) return;
    const authContext = this.getExitAuthContext();
    if (!authContext.gateId) return;

    const pending =
      this.pendingExitRequest &&
      this.sameId(this.pendingExitRequest.userId, authContext.userId) &&
      this.sameId(this.pendingExitRequest.gateId, authContext.gateId)
        ? this.pendingExitRequest
        : null;

    const ticketId =
      pending?.ticketId ??
      this.textValidationResult?.ticketId ??
      this.vehicleValidationResult?.ticketId ??
      this.selectedTicketForExceed?.id ??
      null;
    const controllerId = this.gatePeripheralFacade.controlId(this.gateConnectionInfo);

    this.validationOpenGateLoading = true;
    this.gateOperationStore
      .recoverForGate(authContext.gateId, controllerId, ticketId ? String(ticketId) : null)
      .subscribe({
        next: (ops) => {
          if (!this.isSameExitAuthContext(authContext)) return;
          const matched = this.findMatchingPendingExitOperation(ops, pending, ticketId);
          if (matched) {
            this.applyExitGateOperation(matched);
          } else if (pending) {
            this.validationMessage = null;
            this.validationOpenGateError = this.t('exit_status_not_found_yet');
            this.notify('warn', 'exit_status_not_found_yet');
          }
          this.cdr.markForCheck();
        },
        complete: () => {
          this.validationOpenGateLoading = false;
          this.cdr.markForCheck();
        },
      });
  }

  private recoverBlockingGateOperation(ticketId?: string | null): void {
    const gateId = this.auth.getGateId();
    const controllerId = this.gatePeripheralFacade.controlId(this.gateConnectionInfo);
    if (!gateId) return;

    this.gateOperationStore
      .recoverForGate(String(gateId), controllerId, ticketId ?? undefined)
      .subscribe((ops) => {
        const blocking = ops.find((o) => isUnresolvedGateOperationStatus(o.status));
        if (blocking) {
          this.activeExitGateOperation = blocking;
          this.lastValidationOpenGateResponse = blocking;
          this.validationMessage = this.t('operation_already_pending');
          this.cdr.markForCheck();
        }
      });
  }

  onRetryExitGateOperation(_operationId: string): void {
    if (this.addingExitTicket || this.validationOpenGateLoading) return;

    if (
      this.activeExitGateOperation &&
      !isFailedGateOperationStatus(this.activeExitGateOperation.status) &&
      !isUncertainGateOutcome(this.activeExitGateOperation.status)
    ) {
      return;
    }

    const ticketId =
      this.activeExitGateOperation?.ticketId ??
      this.textValidationResult?.ticketId ??
      this.vehicleValidationResult?.ticketId ??
      this.selectedTicketForExceed?.id ??
      null;

    if (!ticketId) {
      this.notify('warn', 'no_ticket_for_exit');
      return;
    }

    // Terminal failure / TimedOut / Unknown starts a brand-new exit request with a fresh requestId
    this.executeExitOperation(String(ticketId), undefined, true);
  }

  onRetryArchiveOperation(operationId: string): void {
    if (!operationId || this.validationOpenGateLoading || this.addingExitTicket) return;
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
          if (res.body) {
            const tracked = this.gateOperationStore.upsertOperation(res.body, true);
            this.applyExitGateOperation(tracked, res.status);
          }
        },
        error: (err) => {
          if (!this.isSameExitAuthContext(authContext)) return;
          this.handleError('Gate/operations/retry', err);
          this.validationOpenGateError = this.errorExtractor.extractErrorMessage(
            err,
            this.t('open_gate_failed'),
          );
        },
      });
  }

  onReconcileNonExecution(payload: { operationId: string; evidence: string }): void {
    if (!this.isSupervisor || this.reconcilingOperation) return;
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
          const tracked = this.gateOperationStore.upsertOperation(op, true);
          this.activeExitGateOperation = tracked;
          this.syncReconcilableGateOperation(tracked);
          delete this.supervisorReconcileEvidence[payload.operationId];
          this.notify('success', 'reconcile_submitted');
        },
        error: (err) => {
          this.handleError('Gate/operations/reconcile-non-execution', err);
        },
      });
  }

  onSupervisorReconcileOperation(operationId: string): void {
    const evidence = this.supervisorReconcileEvidence[operationId] ?? '';
    this.onReconcileNonExecution({ operationId, evidence });
  }

  private syncReconcilableGateOperation(op: GateOperationResponse): void {
    const needsReconcile =
      op.operationType === 'Exit' &&
      (op.status === 'TimedOut' || op.status === 'Unknown');
    const idx = this.reconcilableGateOperations.findIndex(
      (o) => o.operationId === op.operationId,
    );
    if (needsReconcile) {
      if (idx >= 0) {
        this.reconcilableGateOperations = this.reconcilableGateOperations.map((o, i) =>
          i === idx ? op : o,
        );
      } else {
        this.reconcilableGateOperations = [op, ...this.reconcilableGateOperations];
      }
    } else if (idx >= 0) {
      this.reconcilableGateOperations = this.reconcilableGateOperations.filter(
        (o) => o.operationId !== op.operationId,
      );
    }
  }

  private loadSupervisorUnsettledBalance(): void {
    if (!this.isSupervisor) return;
    const authContext = this.getExitAuthContext();
    this.financeSvc
      .getUnsettledPayments({ pageNumber: 1, pageSize: 1 }, { skipErrorToast: true })
      .pipe(catchError(() => of(null)))
      .subscribe((page) => {
        if (!page || !this.isSameExitAuthContext(authContext)) return;
        this.supervisorUnsettledTotal = Number(page.totals?.unsettledRevenue ?? 0);
        this.cdr.markForCheck();
      });
  }

  requestManualOpenGate(): void {
    if (this.manualOpenLoading || this.addingExitTicket) return;
    this.confirmingManualOpen = true;
    this.cdr.markForCheck();
  }

  cancelManualOpenGate(): void {
    this.confirmingManualOpen = false;
    this.cdr.markForCheck();
  }

  confirmManualOpenGate(): void {
    this.confirmingManualOpen = false;
    this.onManualOpenGate();
  }

  onManualOpenGate(): void {
    if (this.manualOpenLoading || this.addingExitTicket) return;
    const controllerId = this.gatePeripheralFacade.controlId(this.gateConnectionInfo);
    if (!controllerId) {
      this.notify('warn', 'gate_controller_mapping_missing');
      return;
    }

    this.manualOpenLoading = true;
    this.gateOperationSvc
      .openGate({
        controllerId,
        operationType: 'Manual',
        requestId: generateGateRequestId(),
      })
      .pipe(
        finalize(() => {
          this.manualOpenLoading = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res) => {
          if (res.body) {
            this.gateOperationStore.upsertOperation(res.body, true);
            if (isInFlightGateOperationStatus(res.body.status)) {
              this.gateOperationStore.startPolling(res.body.operationId);
            }
          }
          this.notify('success', 'manual_open_sent');
        },
        error: (err) => {
          this.handleError('Gate/open (Manual)', err);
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
        if (res.startDate && !this.isToday(res.startDate)) return this.t('ticket_not_valid_today_msg');
        return this.t('not_valid_for_exit');
    }
  }

  private isToday(value: string): boolean {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return false;

    const today = new Date();
    return (
      date.getFullYear() === today.getFullYear() &&
      date.getMonth() === today.getMonth() &&
      date.getDate() === today.getDate()
    );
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
    const res = this.vehicleValidationResult || this.textValidationResult;
    if (!res || res.ticketId !== ticketId || !res.isValidForExit) {
      this.notify('warn', 'not_valid_for_exit');
      return;
    }

    this.addExitTicket({
      id: res.ticketId!,
      ticketNumber: res.ticketNumber || '',
      ticketInfo: res.vehicleNumber || res.cardNumber || '',
      price: 0,
      startDate: res.startDate || '',
      isCollectedByCashier: false,
    } as ScanTicketResponse);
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

  // ========= Exit ticket log / collect =========

  addExitTicket(t: ScanTicketResponse): void {
    if (!t?.id) return;
    this.executeExitOperation(String(t.id));
  }

  collectCashier(): void {
    if (
      this.basePaymentInFlight ||
      this.cashierConfirming ||
      this.validationCollectingAndExiting ||
      !this.salarySummary
    ) {
      return;
    }

    if (this.pendingBasePaymentAttempt) {
      this.showToast('warn', this.t('base_payment_recovery_hint'));
      return;
    }

    const ticketId = this.salarySummary.ticketId;
    if (!ticketId) {
      this.notify('error', 'collect_ticket_missing');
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
    this.cashierConfirming = true;
    this.basePaymentRecoveryError = null;

    this.svc
      .collectCashierV2(ticketId, expectedBasePrice, true)
      .pipe(
        finalize(() => {
          this.basePaymentInFlight = false;
          this.cashierConfirming = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (ok) => {
          this.financeRecovery.clearBasePaymentAttempt(scope, ticketId);
          if (!this.isSameExitAuthContext(authContext)) return;
          this.pendingBasePaymentAttempt = null;
          if (ok && this.salarySummary) {
            this.salarySummary = {
              ...this.salarySummary,
              isCollectByCashier: true,
            };
            this.notify('success', 'collectCashierOk');
          }
        },
        error: (err) => {
          this.handleBasePaymentError(err, ticketId, expectedBasePrice, scope, authContext, false);
        },
      });
  }

  // ========= Daily collect / supervisor =========

  collectDailyForGate(): void {
    if (this.useFinanceV2Settlement || this.showFinanceV2SettlementModal) {
      this.openFinanceV2SettlementModal();
      return;
    }
    if (this.collectLoading || this.supervisorCollectLoading || this.settlementInFlight) return;
    this.executeExitGateSettlement({ mode: 'direct' });
  }

  submitSupervisorCollect(): void {
    if (this.supervisorCollectLoading || this.settlementInFlight) return;
    const user = this.supervisorUsername.trim();
    const pwd = this.supervisorPassword;
    const gateData = this.gatePeripheral ?? this.auth.getGateData();
    const gateNumber = gateData?.gateNumber ?? null;
    const gateType = GateType.Exit;

    if (!user || !pwd) {
      this.setFeedback('supervisor', 'supervisor_credentials_required', 'warn');
      return;
    }

    if (gateNumber == null) {
      this.setFeedback('supervisor', 'select_gate_first', 'warn');
      return;
    }

    this.supervisorCollectError = null;
    this.supervisorCollectLoading = true;
    this.collectSummary = null;
    this.exceedCollectSummary = null;
    this.settlementResult = null;
    this.supervisorExceedCollectToken = null;

    this.ticketExceedTransactionSvc
      .startExceedCollectAsSupervisor({
        userName: user,
        password: pwd,
        gateType,
        gateNumber,
      })
      .subscribe({
        next: (token) => {
          this.supervisorExceedCollectToken = token;
          this.cdr.markForCheck();
        },
        error: (err) => {
          if (err?.status === 403) {
            const msg = this.t('incorrect_credentials');
            this.supervisorCollectError = msg;
            this.showToast('error', msg);
          } else {
            this.handleError('collectExceedTransactionsAsSupervisor', err);
            this.supervisorCollectError = this.errorExtractor.extractErrorMessage(
              err,
              'فشل الدخول كـ Supervisor. تأكد من البيانات أو الصلاحيات.',
            );
          }
          this.supervisorCollectLoading = false;
          this.cdr.markForCheck();
        },
        complete: () => {
          this.supervisorCollectLoading = false;
          this.cdr.markForCheck();
        },
      });
  }

  confirmSupervisorExceedCollection(): void {
    if (this.useFinanceV2Settlement || this.showFinanceV2SettlementModal) return;
    if (
      !this.supervisorExceedCollectToken ||
      this.supervisorCollectLoading ||
      this.collectLoading ||
      this.settlementInFlight ||
      this.settlementResult
    ) {
      return;
    }

    const token = this.supervisorExceedCollectToken;
    this.executeExitGateSettlement({ mode: 'modal', token });
  }

  private executeExitGateSettlement(
    opts: { mode: 'direct' } | { mode: 'modal'; token: string },
  ): void {
    const authContext = this.getExitAuthContext();
    this.settlementInFlight = true;
    this.supervisorCollectError = null;
    this.collectSummary = null;
    this.exceedCollectSummary = null;
    this.settlementResult = null;

    if (opts.mode === 'direct') {
      this.collectLoading = true;
    } else {
      this.supervisorCollectLoading = true;
    }

    const baseRequest$: Observable<CollectDailyTicketsResponse> =
      opts.mode === 'direct'
        ? this.svc.collectDailyTickets()
        : this.svc.collectDailyTicketsWithToken(opts.token);

    const exceedRequest$: Observable<CollectExceedTransactionsResponse> =
      opts.mode === 'direct'
        ? this.ticketExceedTransactionSvc.collectExceedTransactions()
        : this.ticketExceedTransactionSvc.collectExceedTransactionsWithToken(opts.token);

    const settleBase$: Observable<SettlementPartOutcome<CollectDailyTicketsResponse>> =
      baseRequest$.pipe(
        map((res): SettlementPartOutcome<CollectDailyTicketsResponse> => {
          const hasConfirmedItems =
            Number(res?.totalTicketsCollected ?? 0) > 0 ||
            (res?.ticketCollectDetails?.length ?? 0) > 0 ||
            Number(res?.totalPriceCollected ?? 0) > 0;
          return {
            status: hasConfirmedItems ? 'collected' : 'empty',
            data: hasConfirmedItems ? res : null,
            error: null,
            errorCode: hasConfirmedItems ? null : 'Tickets.NoneToCollect',
            errorMessage: null,
            isUncertainNetworkError: false,
          };
        }),
        catchError((err) => of(this.classifySettlementError<CollectDailyTicketsResponse>(err))),
      );

    const settleExceed$: Observable<SettlementPartOutcome<CollectExceedTransactionsResponse>> =
      exceedRequest$.pipe(
        map((res): SettlementPartOutcome<CollectExceedTransactionsResponse> => {
          const hasConfirmedItems =
            Number(res?.totalTransactionsCollected ?? 0) > 0 ||
            (res?.ticketExceedCollectDetails?.length ?? 0) > 0 ||
            Number(res?.totalExceedAmountCollected ?? 0) > 0;
          return {
            status: hasConfirmedItems ? 'collected' : 'empty',
            data: hasConfirmedItems ? res : null,
            error: null,
            errorCode: hasConfirmedItems ? null : 'Tickets.NoneToCollect',
            errorMessage: null,
            isUncertainNetworkError: false,
          };
        }),
        catchError((err) => of(this.classifySettlementError<CollectExceedTransactionsResponse>(err))),
      );

    forkJoin({ base: settleBase$, exceed: settleExceed$ })
      .pipe(
        finalize(() => {
          this.settlementInFlight = false;
          this.collectLoading = false;
          this.supervisorCollectLoading = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: ({ base, exceed }) => {
          if (!this.isSameExitAuthContext(authContext)) return;

          const result = buildExitGateSettlementResult(base, exceed);
          this.settlementResult = result;
          this.collectSummary = result.base.status === 'collected' ? result.base.data : null;
          this.exceedCollectSummary =
            result.exceed.status === 'collected' ? result.exceed.data : null;

          if (opts.mode === 'modal') {
            this.supervisorExceedCollectToken = null;
          }

          this.presentExitSettlementOutcome(result, opts.mode);

          if (result.status === 'collected' || result.status === 'partial') {
            if (opts.mode === 'modal') {
              this.exitTicketAdded = true;
              this.scannedFile = null;
            }
            this.sanctionsTicketsRefreshNonce += 1;
            this.reloadList();
            if (this.isSupervisor) {
              this.loadSupervisorUnsettledBalance();
            }
          }
        },
        error: (err) => {
          if (!this.isSameExitAuthContext(authContext)) return;
          this.handleError('executeExitGateSettlement', err);
        },
      });
  }

  private classifySettlementError<T>(err: unknown): SettlementPartOutcome<T> {
    const codes = this.errorExtractor.extractErrorCodes(err);
    if (isNoneToCollectError(err, codes)) {
      return {
        status: 'empty',
        data: null,
        error: null,
        errorCode: 'Tickets.NoneToCollect',
        errorMessage: null,
        isUncertainNetworkError: false,
      };
    }

    const isUncertain = isUncertainHttpOutcome(err);
    const extracted = this.errorExtractor.extractErrorMessage(
      err,
      isUncertain ? this.t('exit_collect_uncertain_network') : this.t('exit_collect_failed'),
    );

    return {
      status: 'failed',
      data: null,
      error: err,
      errorCode: codes[0] ?? null,
      errorMessage: extracted || this.t('exit_collect_failed'),
      isUncertainNetworkError: isUncertain,
    };
  }

  private presentExitSettlementOutcome(
    result: ExitGateSettlementResult,
    mode: 'direct' | 'modal',
  ): void {
    const failedParts = [result.base, result.exceed].filter((p) => p.status === 'failed');
    const hasUncertainFailure = failedParts.some((p) => p.isUncertainNetworkError);
    const combinedErrorMessage = failedParts
      .map((p) => p.errorMessage)
      .filter((m): m is string => !!m && m.trim().length > 0)
      .join(' | ');

    if (result.status === 'collected') {
      this.supervisorCollectError = null;
      if (result.base.status === 'collected' && result.exceed.status === 'collected') {
        this.notify('success', 'exit_collect_both_ok');
      } else if (result.base.status === 'collected') {
        this.notify('success', 'collectDailyOk');
      } else {
        this.notify('success', 'collectExceedOk');
      }
      return;
    }

    if (result.status === 'empty') {
      this.supervisorCollectError = null;
      this.notify('info', 'exit_collect_empty');
      return;
    }

    if (result.status === 'partial') {
      const msg = hasUncertainFailure
        ? `${this.t('exit_collect_partial_warn')} ${this.t('exit_collect_uncertain_network')}`
        : combinedErrorMessage || this.t('exit_collect_partial_warn');
      this.supervisorCollectError = mode === 'modal' ? msg : null;
      this.showToast('warn', msg);
      return;
    }

    // status === 'failed' (zero collected, at least one genuine failure)
    const errorMsg = hasUncertainFailure
      ? this.t('exit_collect_uncertain_network')
      : combinedErrorMessage || this.t('exit_collect_failed');
    this.supervisorCollectError = mode === 'modal' ? errorMsg : null;
    this.showToast('error', errorMsg);
  }

  onCollectClick(): void {
    if (this.collectLoading || this.supervisorCollectLoading || this.settlementInFlight) return;
    if (this.useFinanceV2Settlement) {
      this.openFinanceV2SettlementModal();
      return;
    }
    if (this.isSupervisor) {
      this.collectDailyForGate();
      return;
    }
    this.openSupervisorCollectModal();
  }

  get settlementReceiptPrinterName(): string | null {
    return (
      this.gateConnectionInfo?.receiptPrinterName?.trim() ||
      environment.receiptPrinterName?.trim() ||
      null
    );
  }

  openFinanceV2SettlementModal(): void {
    this.showSupervisorCollectModal = false;
    this.showFinanceV2SettlementModal = true;
    this.cdr.markForCheck();
  }

  closeFinanceV2SettlementModal(): void {
    this.showFinanceV2SettlementModal = false;
    this.cdr.markForCheck();
  }

  onFinanceV2SettlementConfirmed(_receipt: ParkingSettlementReceipt): void {
    this.sanctionsTicketsRefreshNonce += 1;
    this.reloadList();
    if (this.isSupervisor) {
      this.loadSupervisorUnsettledBalance();
    }
  }

  openSupervisorCollectModal(): void {
    this.supervisorUsername = '';
    this.supervisorPassword = '';
    this.supervisorCollectError = null;
    this.collectSummary = null;
    this.exceedCollectSummary = null;
    this.settlementResult = null;
    this.supervisorExceedCollectToken = null;
    this.showSupervisorCollectModal = true;
  }

  closeSupervisorCollectModal(): void {
    if (this.supervisorCollectLoading || this.settlementInFlight) return;

    this.showSupervisorCollectModal = false;
    this.supervisorUsername = '';
    this.supervisorPassword = '';
    this.supervisorCollectError = null;
    this.collectSummary = null;
    this.exceedCollectSummary = null;
    this.settlementResult = null;
    this.supervisorExceedCollectToken = null;
  }

  clearCollectSummaries(): void {
    this.collectSummary = null;
    this.exceedCollectSummary = null;
    this.settlementResult = null;
    this.supervisorExceedCollectToken = null;
    this.supervisorCollectError = null;
  }

  finishSupervisorCollect(): void {
    this.closeSupervisorCollectModal();
  }

  // ========= NFC =========

  async readCard(): Promise<void> {
    if (this.readingCard) return;
    this.readingCard = true;

    try {
      const uid = await this.nfc.readUID();
      const normalized = String(uid).trim().toUpperCase();

      this.setValidationText(normalized);
    } catch (err: any) {
      console.error(err);
      this.showToast('error', err?.message || this.t('nfc_read_failed'));
    } finally {
      this.readingCard = false;
    }
  }

  // ========= Helpers =========

  private syncValidatedTicketToSanctions(
    res: ValidateExitByTextResponse,
    price: number = 0,
  ): void {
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

  private deduplicateTickets(list: TicketDto[]): TicketDto[] {
    const sorted = [...list].sort(
      (a, b) => new Date(b.time).getTime() - new Date(a.time).getTime(),
    );
    const result: TicketDto[] = [];
    const seenIds = new Set<string>();

    for (const t of sorted) {
      const idKey = String(t.id ?? '').trim().toLowerCase();
      if (!idKey) {
        result.push(t);
        continue;
      }
      if (!seenIds.has(idKey)) {
        seenIds.add(idKey);
        result.push(t);
      }
    }
    return result;
  }
}
