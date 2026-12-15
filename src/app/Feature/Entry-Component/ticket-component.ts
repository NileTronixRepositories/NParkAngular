import {
  Component,
  ElementRef,
  ViewChild,
  inject,
  signal,
  OnInit,
  OnDestroy,
  computed,
  ChangeDetectorRef,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription, firstValueFrom, of, timer } from 'rxjs';
import { catchError, exhaustMap, finalize, switchMap, take } from 'rxjs/operators';
import { Router } from '@angular/router';
import {
  LocalPrintJobRequest,
  PrintJobOutcome,
  classifyPrintError,
} from '../../Services/Print/local-print.service';
import {
  IsolatedTicketPrintContext,
  PrintDocumentKind,
  PrintPreparationIssue,
  PrintRecoveryRecord,
  TicketIssuanceUiState,
  isInitialPrintStage,
} from '../../Services/Print/ticket-issuance-ui.models';

import {
  TicketDto,
  TicketAction,
  TicketDetailsDto,
  ParkingCardSummaryDto,
  CollectDailyTicketsResponse,
  MembershipCheckResponse,
  CardMembershipCheckResponse,
  AddTicketRequest,
  EntryConfirmationStatus,
  EntryRequestResponse,
  isEntryRequestFailed,
  isEntryRequestInFlight,
  isEntryRequestIssued,
} from '../../Domain/tickets/tickets.model';
import {
  GateOperationResponse,
  generateGateRequestId,
  isFailedGateOperationStatus,
  isInFlightGateOperationStatus,
  isUncertainGateOutcome,
} from '../../Domain/Gate/gate-operation.models';
import { GateOperationService } from '../../Services/Gate/gate-operation.service';
import { GateOperationStoreService } from '../../Services/Gate/gate-operation-store.service';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';

import { TicketsServices } from '../../Services/Tickets/tickets-services';
import { LanguageService, AppLang } from '../../Services/i18n/language-service';
import {
  GateConnectionInfo,
  GateServices,
  OpenGateResponse,
} from '../../Services/Gate/gate-services';
import { GatePeripheralFacade } from '../../Services/Gate/gate-peripheral.facade';
import { AuthService } from '../../Services/Auth/auth-service';
import { GateDevicePeripheral, GateDto, GateType } from '../../Domain/Auth/auth.models';
import {
  OperationalConfigErrorKind,
  OperationalConfigStatus,
  PriceType,
} from '../../Domain/parking-config/parking-config.model';
import {
  Configurationervices,
  InvalidOperationalConfigurationError,
} from '../../Services/configuration/configurationervices';
import { isValidNonNegativeMoney } from '../../Domain/finance/finance.models';
import { LocalHealthService } from '../../Services/Gate/local-health.service';

import { NfcReaderService } from '../../Services/registration/nfc-reader.service';
import { ToastServices } from '../../Services/Toster/toast-services';

import { GateDevicesBlockComponent } from './gate-devices-block-component/gate-devices-block-component';
import { IssueTicketBlockComponent } from './issue-ticket-block-component/issue-ticket-block-component';
import { TicketsTableBlockComponent } from './tickets-table-block-component/tickets-table-block-component';
import { SearchBlockComponent } from '../Shared/search-block-component/search-block-component';
import { ScanHubService, ScanFileMessage } from '../../Services/Gate/scan-hub.service';
import { ScannerAttachmentService } from '../../Services/Gate/scanner-attachment.service';
import {
  LprSignalRService,
  MqttCaptureDetectedEvent,
  LprVehicleDetectedEvent,
} from '../../Services/Gate/lpr-signalr.service';
import { EntryTourService } from '../../Services/Entry/entry-tour.service';
import { SupervisorModalBlockComponent } from '../Shared/supervisor-modal-block-component/supervisor-modal-block-component';
import { SupervisorFinanceV2ModalComponent } from '../Finance/supervisor-finance-v2-modal/supervisor-finance-v2-modal';
import { ParkingSettlementReceipt } from '../../Domain/finance/finance.models';
import { ErrorExtractorService } from '../../Services/Shared/error-extractor.service';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { TicketDetailsModalBlockComponent } from '../Shared/ticket-details-modal-block-component/ticket-details-modal-block-component';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';
import { PricingSchemaDto } from '../../Domain/registration/registration-model';
import { Registrationservice } from '../../Services/registration/registrationservice';
import {
  PrintJobExecutionResult,
  TicketPrintService,
} from '../../Services/Print/ticket-print.service';
import { formatPlateForDisplay } from './plate-display';

type LprMembershipStatus = 'idle' | 'checking' | 'subscriber' | 'non-subscriber' | 'error';

type CardMembershipStatus = 'idle' | 'checking' | 'member' | 'not-member' | 'error';

interface EntryVehicleImage {
  name: string;
  url: string;
  safeUrl?: SafeResourceUrl;
  type: string;
  file: File;
  source?: 'scanner' | 'snapshot' | 'upload';
}

@Component({
  selector: 'app-ticket-component',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    GateDevicesBlockComponent,
    IssueTicketBlockComponent,
    TicketsTableBlockComponent,
    SearchBlockComponent,
    SupervisorModalBlockComponent,
    SupervisorFinanceV2ModalComponent,
    TicketDetailsModalBlockComponent,
    TranslatePipePipe,
  ],
  templateUrl: './ticket-component.html',
  styleUrls: ['./ticket-component.css'],
  providers: [
    {
      provide: I18N_DICT,
      useValue: <I18nDict>{
        ar: {
          helpTour: 'شرح الواجهة',
        },
        en: {
          helpTour: 'Help Tour',
        },
      },
    },
  ],
})
export class TicketComponent implements OnInit, OnDestroy {
  // =======================
  // Services
  // =======================
  private readonly ticketsSvc = inject(TicketsServices);
  readonly i18n = inject(LanguageService);
  private readonly gateSvc = inject(GateServices);
  private readonly gatePeripheralFacade = inject(GatePeripheralFacade);
  private readonly auth = inject(AuthService);
  private readonly nfc = inject(NfcReaderService);
  private readonly toast = inject(ToastServices);
  private readonly entryTour = inject(EntryTourService);
  private readonly scanHub = inject(ScanHubService);
  private readonly scannerAttachment = inject(ScannerAttachmentService);
  private readonly lprSignalR = inject(LprSignalRService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly errorExtractor = inject(ErrorExtractorService);
  private readonly hubSubscriptions = new Subscription();
  private readonly localHealth = inject(LocalHealthService);
  private readonly router = inject(Router);
  private readonly registrationSvc = inject(Registrationservice);
  private readonly configSvc = inject(Configurationervices);
  private readonly ticketPrint = inject(TicketPrintService);
  private readonly gateOperationSvc = inject(GateOperationService);
  private readonly gateOperationStore = inject(GateOperationStoreService);
  private readonly dashboardHub = inject(DashboardHubService);

  startTour(): void {
    this.entryTour.startTour();
  }

  // =======================
  // Gate selection
  // =======================
  showGateSelectionModal = false;
  gatesList: GateDto[] = [];
  selectedGateId: string | number | null = null;
  gateLoading = false;
  gateSaving = false;

  gatePeripheral: GateDevicePeripheral | null = null;
  cashierToken: string | null = null;
  gateConnectionInfo: GateConnectionInfo | null = null;
  gateConnectionLoading = false;
  gateConnectionError: string | null = null;
  snapshotLoading = false;
  snapshotError: string | null = null;
  openGateLoading = false;
  openGateError: string | null = null;
  lastOpenGateResponse: OpenGateResponse | null = null;
  lastIssuedValidExitDate: string | null = null;
  lastIssuedEntryConfirmationStatus: EntryConfirmationStatus | null = null;
  private confirmedEntryOperationIds = new Set<string>();

  // =======================
  // Manual inputs / card
  // =======================
  manualLprPlate = '';
  cardNumber = '';
  readonly readingCard = signal(false);
  cardMembershipStatus: CardMembershipStatus = 'idle';
  private lprMembershipCheckTimer?: ReturnType<typeof setTimeout>;
  private cardMembershipCheckTimer?: ReturnType<typeof setTimeout>;
  private lprMembershipCheck?: Subscription;
  private lastCheckedCardNumber = '';
  private readonly cardMembershipCache = new Map<string, CardMembershipCheckResponse>();

  private readonly autoCreatedLprVehicleNumbers = new Set<string>();
  private readonly autoCreatedCardNumbers = new Set<string>();
  private capturedLprPlate: string | null = null;

  get displayVehicleNumber(): string | null {
    return this.manualLprPlate ? formatPlateForDisplay(this.manualLprPlate) : null;
  }
  lprMembershipStatus: LprMembershipStatus = 'idle';
  lprMembershipCardNumber: string | null = null;
  pricingSchemas: PricingSchemaDto[] = [];
  pricingSchemasLoading = false;
  pricingSchemasError: string | null = null;
  selectedPricingSchemaId = '';
  entrancePaymentConfirmed = false;
  collectionPriceType: PriceType | null = null;
  operationalConfigStatus: OperationalConfigStatus = 'Loading';
  operationalConfigError: string | null = null;
  operationalConfigErrorKind: OperationalConfigErrorKind | null = null;
  private operationalConfigSub: Subscription | null = null;
  private operationalConfigRequestSeq = 0;
  private pricingSchemasSub: Subscription | null = null;
  private pricingSchemasRequestSeq = 0;

  get isOperationalConfigReady(): boolean {
    return this.operationalConfigStatus === 'Ready' && this.collectionPriceType !== null;
  }

  get isExitCollectionMode(): boolean {
    return this.isOperationalConfigReady && this.collectionPriceType === PriceType.Exit;
  }

  get requiresEntrancePricingSchema(): boolean {
    return this.isOperationalConfigReady && this.collectionPriceType === PriceType.Entry;
  }
  showMissingLprVehicleHint = false;
  lprFocusRequest = 0;

  // =======================
  // Card summary (subscriber)
  // =======================
  cardSummary: ParkingCardSummaryDto | null = null;
  loadingCardSummary = false;

  // =======================
  // Ticket summary / cashier
  // =======================
  lastIssuedTicketId: string | number | null = null;
  lastIssuedTicketInfo: string | null = null;
  private _lastTicketPrice: number | null = null;
  private _lastTicketCreatedAt: string | null = null;
  private _cashierCollected = false;
  collectingCashierCash = false;
  collectingTicketId: string | null = null;
  lastIssuedVehicleNumber: string | null = null;

  // =======================
  // Daily collect summary (Supervisor)
  // =======================
  collectSummary: CollectDailyTicketsResponse | null = null;
  collectLoading = false;

  // Supervisor collect (Finance V2 enabled by default; legacy disabled when V2 active)
  useFinanceV2Settlement = true;
  showFinanceV2SettlementModal = false;
  showSupervisorCollectModal = false;
  supervisorUsername = '';
  supervisorPassword = '';
  supervisorCollectLoading = false;
  supervisorCollectError: string | null = null;
  supervisorCollectToken: string | null = null;

  // Ticket Details Modal
  showTicketDetailsModal = false;
  selectedTicketForModal: TicketDto | null = null;
  modalPrinting = false;

  // =======================
  // Tickets list / filters
  // =======================
  tickets: TicketDto[] = [];
  filtered: TicketDto[] = [];
  loading = false;

  q = '';
  action: '' | TicketAction = '';
  gate: string = '';

  // =======================
  // Issue ticket QR state
  // =======================
  adding = false;
  currentIssuedQr: string | null = null;
  currentIssuedQrType: 'image' | 'text' | null = null;
  printQrEnabled = true;
  printReceiptEnabled = true;

  // =======================
  // Scan / admit
  // =======================
  scanBuffer = '';
  scanning = false;
  scannedTicket: TicketDetailsDto | null = null;
  collecting = false;

  totalPriceToday = 0;
  scannedFile: EntryVehicleImage | null = null;
  uploadedVehicleImages: EntryVehicleImage[] = [];

  // =======================
  // PR #10 ACK-Based Entry Request State (Manual + Automatic + Recovery)
  // =======================
  activeEntryRequest: EntryRequestResponse | null = null;
  entryRequestRetrying = false;
  printRetryAvailable = false;
  submissionGuardState: 'Idle' | 'Submitting' | 'SubmissionOutcomeUnknown' = 'Idle';
  unresolvedSubmissionMeta: {
    kind: 'AddTicket' | 'RetryAttempt';
    clientRequestId?: string;
    attemptRequestId?: string;
    entryRequestId?: string | null;
    isSubscriber: boolean;
    vehicleNumber?: string | null;
    cardNumber?: string | null;
    pricingSchemaId?: string | null;
    expectedBasePrice?: number | null;
    hadAttachments: boolean;
    gateId: string;
    userId: string;
    createdAtUtc: string;
  } | null = null;

  entryStatusPanelDismissed = false;
  entryRecoveryError: string | null = null;
  entryRecoveryAuthRequired = false;
  recoverableEntryRequestRef: {
    entryRequestId: string;
    operationId: string | null;
    paymentConfirmed: boolean;
    paidAmount: number;
    gateId: string;
    userId: string;
  } | null = null;

  // Independent automatic visitor entry monitoring state (Bug #5)
  automaticEntryRequest: EntryRequestResponse | null = null;
  automaticEntryRetrying = false;

  // Async printing recovery & unified issuance UI state
  issuanceUiState: TicketIssuanceUiState = 'Idle';
  issuanceCompletedWithoutPrint = false;
  reprintingActive = false;
  failedPrintJobs: LocalPrintJobRequest[] = [];
  printErrorMessage: string | null = null;
  activePrintRecovery: PrintRecoveryRecord | null = null;
  previousUnresolvedPrintRecovery: PrintRecoveryRecord | null = null;
  private activeIssuanceContextId: string | null = null;
  private activePrintContext: IsolatedTicketPrintContext | null = null;

  private pendingClientRequestId: string | null = null;
  private pendingAttemptRequestId: string | null = null;
  private pendingAutomaticAttemptRequestId: string | null = null;
  private lastSubmittedEntryPayload: AddTicketRequest | null = null;
  private lastEntryLocationHeader: string | null = null;

  // Single-lifecycle polling & refresh subscriptions (Bug #1)
  private entryRequestPollSub: Subscription | null = null;
  private pollingEntryRequestId: string | null = null;
  private entryRequestPollGeneration = 0;
  private manualRefreshSub: Subscription | null = null;

  private automaticEntryPollSub: Subscription | null = null;
  private automaticPollingEntryRequestId: string | null = null;
  private automaticPollGeneration = 0;
  private automaticRefreshSub: Subscription | null = null;

  private activeAuthContextKey = '';
  private readonly printedEntryRequestIds = new Set<string>();
  private readonly notifiedFailedEntryOperationIds = new Set<string>();
  private readonly seenTicketAddedIds = new Set<string>();
  private readonly seenAutomaticOpStates = new Set<string>();

  private readonly entryRequestStorageKey = 'npark_active_entry_request_v1';
  private readonly unresolvedSubmissionStorageKey = 'npark_unresolved_entry_submission_v1';
  private readonly printRecoveryStorageKey = 'npark_entry_print_recovery_v1';

  get entryRequestInFlight(): boolean {
    return isEntryRequestInFlight(this.activeEntryRequest);
  }

  get isInitialPrintInProgress(): boolean {
    return isInitialPrintStage(this.issuanceUiState);
  }

  get entrySubmissionBlocked(): boolean {
    return (
      this.adding ||
      this.entryRequestInFlight ||
      this.isInitialPrintInProgress ||
      this.submissionGuardState === 'SubmissionOutcomeUnknown'
    );
  }

  get transportReplayAvailable(): boolean {
    if (this.submissionGuardState !== 'SubmissionOutcomeUnknown') return false;
    if (this.unresolvedSubmissionMeta?.kind === 'RetryAttempt') {
      return (
        !!this.unresolvedSubmissionMeta.entryRequestId &&
        !!this.unresolvedSubmissionMeta.attemptRequestId &&
        !this.entryRequestRetrying
      );
    }
    return !!this.pendingClientRequestId && !!this.lastSubmittedEntryPayload && !this.adding;
  }

  get hasHiddenUnresolvedPaidRequest(): boolean {
    if (!this.entryStatusPanelDismissed) return false;
    if (
      this.activeEntryRequest &&
      !isEntryRequestIssued(this.activeEntryRequest) &&
      this.activeEntryRequest.paymentConfirmed
    ) {
      return true;
    }
    return !!this.recoverableEntryRequestRef?.paymentConfirmed;
  }

  get entryFailureMessage(): string | null {
    if (!this.activeEntryRequest || !isEntryRequestFailed(this.activeEntryRequest)) {
      return null;
    }
    return this.toast.getReasonMessage(
      this.activeEntryRequest.reasonCode,
      this.activeEntryRequest.reasonMessage || this.t('entry_attempt_failed'),
    );
  }

  get automaticEntryFailureMessage(): string | null {
    if (!this.automaticEntryRequest || !isEntryRequestFailed(this.automaticEntryRequest)) {
      return null;
    }
    return this.toast.getReasonMessage(
      this.automaticEntryRequest.reasonCode,
      this.automaticEntryRequest.reasonMessage || this.t('entry_attempt_failed'),
    );
  }

  // =======================
  // Real-time search
  // =======================
  searchingTickets = false;
  searchResults: TicketDto[] = [];

  // =======================
  // Getters / Setters
  // =======================
  get lastIssuedPrice(): number | null {
    return this._lastTicketPrice;
  }
  set lastIssuedPrice(v: number | null) {
    this._lastTicketPrice = v;
  }

  get lastIssuedCreatedAt(): string | null {
    return this._lastTicketCreatedAt;
  }
  set lastIssuedCreatedAt(v: string | null) {
    this._lastTicketCreatedAt = v;
  }

  get lastIssuedCollected(): boolean {
    return this._cashierCollected;
  }
  set lastIssuedCollected(v: boolean) {
    this._cashierCollected = v;
  }

  get cashierConfirming(): boolean {
    return this.collectingCashierCash;
  }
  set cashierConfirming(v: boolean) {
    this.collectingCashierCash = v;
  }

  get hasVehicleImages(): boolean {
    return !!this.scannedFile || this.uploadedVehicleImages.length > 0;
  }

  get isSupervisor(): boolean {
    return this.auth.isSupervisor;
  }

  get activeGateId(): string | number | null {
    return this.auth.getGateId();
  }

  @ViewChild('scanBox') scanBox?: ElementRef<HTMLInputElement>;

  // =======================
  // i18n Dictionary
  // =======================
  private readonly dict: Record<AppLang, Record<string, string>> = {
    ar: {
      issue_ticket: 'إصدار تذكرة',
      issue_ticket_subscriber: 'إصدار تذكرة للعميل',
      entry: 'دخول',
      no_ticket_yet: 'لا توجد تذكرة بعد — اضغط "إنشاء تذكرة"',
      add_new_ticket: 'إضافة تذكرة جديدة',
      create_ticket: 'إنشاء تذكرة',
      print_ticket: 'طباعة التذكرة',
      ticket_id: 'رقم التذكرة',
      scan_admit: 'المسح والسماح بالدخول',
      scanner_ready: 'كاميرا الرؤية الأمامية',
      scan_label: 'امسح QR / ألصق الكود',
      scan_placeholder: 'ضع المؤشر هنا ثم امسح...',
      id: 'المعرّف',
      plate: 'رقم السيارة',
      start: 'البداية',
      end: 'النهاية',
      price: 'السعر',
      exceed: 'قيمة التجاوز',
      total: 'الإجمالي',
      admit: 'سماح بالدخول',
      tickets_entry_title: 'التذاكر — دخول',
      search_id_plate: 'بحث بالمعرّف / اللوحة',
      all_actions: 'كل الإجراءات',
      all_gates: 'كل البوابات',
      action_in: 'دخول',
      action_out: 'خروج',
      time: 'الوقت',
      action: 'الإجراء',
      gate: 'البوابة',
      no_tickets: 'لا توجد تذاكر',
      prev: 'السابق',
      next: 'التالي',
      showing: 'عرض',
      of: 'من',
      admit_done: 'تم التحصيل بنجاح',
      chip_entry: 'دخول',
      focus_to_scan: 'ضع المؤشر هنا ثم امسح...',
      ticket_number: 'التذاكر',
      ticket_details: 'تفاصيل',
      select_gate: 'اختيار البوابة',
      choose_gate: 'اختر البوابة',
      cancel: 'إلغاء',
      confirm: 'تأكيد',
      no_gates_available: 'لا توجد بوابات متاحة',
      gate_devices: 'أجهزة البوابة',
      devices_status: 'حالة الأجهزة',
      pc_device: 'PC',
      lpr_device: 'كاميرا قراءة اللوحات (LPR)',
      device_connected: 'متصل / مفعّل',
      device_not_connected: 'غير متوفر',
      ip_address: 'العنوان',
      no_gate_devices: 'لم يتم ربط أجهزة بهذه البوابة بعد',
      cardData: 'بيانات الكارت',
      cardNumber: 'رقم الكارت',
      readCard: 'قراءة الكارت',
      reading: 'جاري القراءة…',
      readCardTitle: 'قراءة UID من القارئ',
      cashier_status: 'حالة التحصيل',
      cashier_collected: 'تم التحصيل من الزائر',
      cashier_not_collected: 'لم يتم التحصيل بعد',
      cashier_confirm_button: 'تأكيد تحصيل الكاشير',
      created_at: 'تاريخ الإنشاء',
      fees: 'الرسوم',
      cashier_collected_yes: 'تم التحصيل من الزائر',
      cashier_collected_no: 'لم يتم التحصيل بعد',
      cashier_collected_short: 'تم',
      customer_name: 'اسم العميل',
      phone: 'الهاتف',
      national_id: 'الرقم القومي',
      vehicle_number: 'رقم المركبة',
      expiryDate: 'تاريخ الانتهاء',
      balance: 'الرصيد',
      total_fees_today: 'إجمالي الرسوم اليوم',
      collectAllToday: 'تحصيل اليوم',
      collect_summary: 'ملخص تحصيل اليوم',
      total_collected_amount: 'إجمالي المبلغ المحصَّل',
      total_collected_tickets: 'عدد التذاكر المحصَّلة',
      collected_at: 'وقت التحصيل',
      last_collection_time: 'وقت آخر تحصيل',
      no_uncollected_tickets: 'لا توجد تذاكر غير محصلة لهذه البوابة.',
      gate_number: 'رقم البوابة',
      gate_type: 'نوع البوابة',
      gate_type_entry: 'دخول',
      gate_type_exit: 'خروج',
      collect: 'تحصيل',
      collected: 'تم التحصيل',
      actions: 'الإجراءات',
      save: 'حفظ',
      enter_plate_first: 'يرجى إدخال رقم السيارة أولاً',
      lpr_non_subscriber_manual: 'هذه المركبة غير مشتركة. اضغط إنشاء تذكرة لإصدار تذكرة عادية.',
      membership_check_failed: 'تعذر التحقق من الاشتراك لهذه المركبة.',
      no_card_for_subscriber: 'لا يوجد رقم كارت لعميل مشترك',
      create_ticket_failed: 'فشل إنشاء تذكرة',
      qr_invalid_warning: 'تم إصدار التذكرة بنجاح، لكن QR code غير صالح.',
      enter_supervisor_creds: 'يرجى إدخال اسم المستخدم وكلمة المرور للسوبرفايزر',
      supervisor_login_failed: 'فشل الدخول كـ Supervisor. تأكد من البيانات أو الصلاحيات.',
      enter_card_first: 'يرجى إدخال رقم الكارت أولاً',
      no_card_summary: 'لا توجد بيانات عضوية لهذا الكارت',
      nfc_read_error: 'تعذر قراءة الكارت. تأكد من تشغيل قارئ الـ NFC.',
      incorrect_credentials: 'اسم المستخدم أو كلمة المرور غير صحيحة',
      // Search
      search_tickets_placeholder: 'ابحث برقم التذكرة، اللوحة، أو الكارت',
      helpTour: 'شرح الواجهة',
      supervisor_mode: 'وضع المشرف',
      lpr_status_checking: 'جار التحقق من الاشتراك...',
      lpr_status_subscriber: 'تم التحقق من الاشتراك.',
      lpr_status_non_subscriber: 'المركبة غير مشتركة. اختر تعريفة ثم أنشئ التذكرة يدويا.',
      lpr_status_error: 'فشل التحقق من الاشتراك.',
      pricing_schema: 'التعريفة',
      select_pricing_schema: 'اختر التعريفة',
      select_pricing_schema_first: 'يرجى اختيار التعريفة أولا',
      no_enter_price_schemas: 'لا توجد أسعار دخول. يرجى إنشاء سعر دخول أولا.',
      lpr_vehicle_number_missing_after_pricing: 'لم يتم إدخال رقم سيارة من LPR',
      create_lpr_ticket: 'إنشاء تذكرة LPR',
      vehicle_images: 'ماسح الصور',
      vehicle_images_optional: 'صور المركبة اختيارية.',
      vehicle_images_attached: 'تم إرفاق صور المركبة',
      printing_failed: 'تعذر إرسال أوامر الطباعة إلى خدمة الطابعة المحلية.',
      printing_sent: 'تم إرسال أوامر الطباعة بنجاح.',
      collect_receipt_printer_missing: 'طابعة الإيصال غير مفعلة لهذه البوابة.',
      print_options: 'خيارات الطباعة',
      print_qr: 'QR',
      print_receipt: 'الإيصال',
      select_print_option: 'اختر نوع طباعة واحد على الأقل',
      gate_info: 'بيانات اتصال البوابة',
      control_id: 'معرّف وحدة التحكم',
      camera_url: 'رابط الكاميرا',
      camera_snapshot: 'لقطة الكاميرا',
      take_snapshot: 'التقاط صورة',
      retry_snapshot: 'إعادة التقاط الصورة',
      continue_without_image: 'المتابعة بدون صورة',
      gate_connection_failed: 'تعذر تحميل بيانات اتصال البوابة.',
      gate_connection_loading: 'جاري تحميل بيانات اتصال البوابة.',
      snapshot_failed: 'تعذر تحميل لقطة الكاميرا.',
      scanner_photo_required: 'صورة الـ Scanner مطلوبة لهذه البوابة.',
      card_not_member: 'هذا الكارت غير مسجل كعضوية.',
      card_membership_failed: 'تعذر التحقق من عضوية الكارت.',
      open_gate_success: 'تم فتح البوابة بنجاح.',
      open_gate_failed: 'تم إنشاء التذكرة بنجاح، لكن تعذر فتح البوابة.',
      retry_open_gate: 'إعادة فتح البوابة',
      save_to_pc: 'حفظ على الجهاز',
      currency: 'ج.م',
      entry_status_title: 'حالة طلب الدخول',
      entry_status_pending: 'في انتظار استجابة البوابة...',
      entry_status_published: 'تم إرسال أمر فتح البوابة، في انتظار التأكيد (ACK)...',
      entry_status_acknowledged: 'تم تأكيد استجابة البوابة، جاري إصدار التذكرة...',
      entry_status_completed: 'تم تأكيد الدخول وإصدار التذكرة',
      entry_status_failed: 'فشلت محاولة فتح البوابة',
      entry_status_timed_out: 'انتهت مهلة استجابة البوابة',
      entry_status_unknown: 'حالة البوابة غير مؤكدة — تحقق من الحارة',
      entry_attempt_failed: 'لم تصدر تذكرة — فشلت محاولة فتح البوابة.',
      entry_payment_retained: 'تم حفظ المبلغ المحصل — لا تقم بالتحصيل مرة أخرى',
      entry_payment_status: 'حالة الدفع',
      entry_payment_confirmed: 'تم تأكيد الدفع',
      entry_payment_none: 'لا يوجد دفع مطلوب',
      entry_retry_lane_hint: 'تحقق من الحارة والمركبة قبل إعادة محاولة فتح البوابة.',
      entry_retry_attempt: 'إعادة محاولة فتح البوابة',
      entry_refresh_status: 'تحديث الحالة',
      entry_replay_submission: 'إعادة إرسال الطلب السابق',
      entry_retry_print: 'إعادة الطباعة فقط',
      entry_clear_request: 'إغلاق',
      entry_no_ticket_issued: 'لم يتم إصدار تذكرة',
      entry_print_failed_keep_ticket: 'تم إصدار التذكرة بنجاح، لكن تعذر الطباعة. يمكنك إعادة الطباعة دون إعادة فتح البوابة.',
      entry_submission_outcome_unknown:
        'لم يتم التأكد من نتيجة طلب الدخول السابق. يرجى استرجاع الطلب أو التحقق منه قبل تحصيل مبلغ آخر أو إصدار طلب جديد.',
      entry_submission_verify_clear: 'تأكيد التحقق وإعادة فتح الإدخال',
      entry_submission_payload_unavailable:
        'تعذر إعادة بناء ملفات الطلب الأصلي بعد تحديث الصفحة. يرجى التحقق من حالة الدخول قبل إصدار طلب جديد.',
      entry_recovery_temp_error:
        'تعذر استرجاع حالة طلب الدخول مؤقتاً بسبب انقطاع الاتصال أو الخادم. تم حفظ المرجع.',
      entry_recovery_auth_required: 'يرجى إعادة تسجيل الدخول لاسترجاع طلب الدخول المعلّق.',
      entry_recovery_forbidden: 'غير مصرح بالوصول إلى طلب الدخول المحفوظ لهذه الجلسة.',
      entry_recovery_not_found:
        'لم يتم العثور على طلب الدخول على الخادم أو لا يطابق البوابة/المستخدم الحالي. يرجى التحقق قبل تحصيل مبلغ آخر.',
      entry_recovery_retry_btn: 'إعادة محاولة الاسترجاع',
      entry_reopen_unresolved_paid: 'إظهار طلب الدخول المدفوع المعلّق',
      entry_auto_title: 'دخول تلقائي (زائر)',
      entry_auto_card_only: 'كارت فقط (بدون رقم لوحة)',
      entry_auto_retry: 'إعادة محاولة الدخول التلقائي',
      entry_print_partial_failed: 'تعذرت طباعة بعض المستندات. يمكنك إعادة طباعة المستندات الفاشلة فقط.',
      issuance_state_creating: 'جاري إصدار التذكرة...',
      issuance_state_confirming: 'جاري تأكيد دخول المركبة...',
      issuance_state_preparing_print: 'جاري تجهيز التذكرة للطباعة...',
      issuance_state_submitting_print: 'جاري إرسال التذكرة للطابعة...',
      issuance_state_completed: 'تم إصدار التذكرة وإرسالها للطباعة بنجاح.',
      issuance_state_completed_no_print: 'تم إصدار التذكرة بنجاح.',
      issuance_state_print_failed: 'تم إصدار التذكرة بنجاح، ولكن تعذرت الطباعة.',
      issuance_state_partial_print_failed: 'تم إصدار التذكرة، ولكن تعذرت طباعة بعض المستندات.',
      issuance_state_print_unknown: 'تم إصدار التذكرة، ولكن تعذر التأكد من نتيجة الطباعة.',
      issuance_toast_print_failed:
        'تم إصدار التذكرة بنجاح، ولكن تعذرت الطباعة. يمكنك إعادة الطباعة فقط.',
      issuance_toast_print_unknown:
        'تم إصدار التذكرة بنجاح، ولكن تعذر التأكد من نتيجة الطباعة. يرجى التحقق من الطابعة قبل إعادة المحاولة.',
      issuance_print_config_missing:
        'تم إصدار التذكرة، ولكن إعدادات الطابعة المطلوبة غير مكتملة. تحقق من إعدادات طابعات البوابة قبل إعادة المحاولة.',
      issuance_print_qr_invalid:
        'تم إصدار التذكرة، ولكن بيانات رمز QR المطلوبة غير صالحة أو غير متوفرة. تعذر إتمام الطباعة.',
      issuance_print_retry_in_progress: 'جاري إعادة الطباعة...',
      issuance_previous_print_recovery_title: 'طباعة غير مكتملة لتذكرة سابقة',
      issuance_print_check_printer_hint:
        'تحقق من الطابعة قبل إعادة المحاولة لتجنب الطباعة المكررة.',
      operational_config_loading: 'جاري تحميل إعدادات التسعير التشغيلية للبوابة...',
      operational_config_error: 'تعذر تحميل إعدادات التسعير التشغيلية للبوابة.',
      operational_config_blocked_hint:
        'تم تعطيل إصدار تذاكر الزوار حتى يتم تحميل إعدادات التسعير المعتمدة من الخادم.',
      operational_config_gate_mismatch:
        'إعدادات البوابة المسترجعة لا تطابق البوابة النشطة الحالية. يرجى إعادة اختيار البوابة أو إعادة تسجيل الدخول.',
      operational_config_unavailable:
        'إعدادات التسعير التشغيلية غير متاحة حالياً لهذه البوابة. يرجى المحاولة لاحقاً أو مراجعة الإدارة.',
      operational_config_forbidden:
        'غير مصرح لهذه الجلسة بقراءة إعدادات التسعير التشغيلية للبوابة.',
      operational_config_unauthorized:
        'انتهت صلاحية الجلسة. يرجى إعادة تسجيل الدخول.',
      operational_config_invalid:
        'استجابة إعدادات التسعير التشغيلية غير صالحة. لن يتم افتراض وضع تسعير تلقائياً.',
      retry: 'إعادة المحاولة',
      reauthenticate_gate: 'إعادة تسجيل الدخول / اختيار البوابة',
      selected_tariff_due: 'رسوم التعريفة المحددة',
      collect_and_create_ticket: 'تحصيل وإنشاء التذكرة',
      create_free_ticket: 'إنشاء تذكرة مجانية',
      confirm_entrance_payment_received: 'أؤكد استلام مبلغ التعريفة المعروض بالكامل من الزائر.',
      confirm_free_entrance_tariff: 'أؤكد إصدار تذكرة دخول مجانية (0.00 ج.م).',
      confirm_entrance_payment_required:
        'يرجى تأكيد استلام مبلغ التعريفة المحددة قبل إنشاء التذكرة.',
      exit_pricing_mode_hint:
        'وضع التسعير عند الخروج مفعّل — لا يلزم اختيار تعريفة أو تحصيل مبلغ عند الدخول.',
      base_quote_changed_reload:
        'تغيّرت قيمة التعريفة أو لم تعد صالحة. تم تحديث التعريفات؛ يرجى المراجعة والتأكيد من جديد.',
      payment_server_evidence_required:
        'لا يمكن تأكيد الدفع محلياً دون إثبات معتمد من الخادم.',
    },
    en: {
      issue_ticket: 'Issue Ticket',
      issue_ticket_subscriber: 'Issue ticket (subscriber)',
      entry: 'ENTRY',
      no_ticket_yet: 'No ticket yet — click "Create Ticket"',
      add_new_ticket: 'Add New Ticket',
      create_ticket: 'Create Ticket',
      print_ticket: 'Print Ticket',
      ticket_id: 'Ticket ID',
      scan_admit: 'Scan & Admit',
      scanner_ready: 'Front View Cam',
      scan_label: 'Scan QR / Paste Code',
      scan_placeholder: 'Focus here then scan...',
      id: 'ID',
      plate: 'Plate',
      start: 'Start',
      end: 'End',
      price: 'Price',
      exceed: 'Exceed',
      total: 'Total',
      admit: 'Admit',
      tickets_entry_title: 'Tickets — Entry',
      search_id_plate: 'Search ID / Plate',
      all_actions: 'All actions',
      all_gates: 'All gates',
      action_in: 'IN',
      action_out: 'OUT',
      time: 'Time',
      action: 'Action',
      gate: 'Gate',
      no_tickets: 'No tickets',
      prev: 'Prev',
      next: 'Next',
      showing: 'Showing',
      of: 'of',
      admit_done: 'Collected successfully',
      chip_entry: 'ENTRY',
      focus_to_scan: 'Focus here then scan...',
      ticket_number: 'Tickets',
      ticket_details: 'Details',
      select_gate: 'Select Gate',
      choose_gate: 'Choose Gate',
      cancel: 'Cancel',
      confirm: 'Confirm',
      no_gates_available: 'No gates available',
      gate_devices: 'Gate Devices',
      devices_status: 'Devices Status',
      pc_device: 'PC',
      lpr_device: 'LPR Camera',
      device_connected: 'Connected / Enabled',
      device_not_connected: 'Not available',
      ip_address: 'IP Address',
      no_gate_devices: 'No devices are linked to this gate yet',
      cardData: 'Card data',
      cardNumber: 'Card number',
      readCard: 'Read card',
      reading: 'Reading…',
      readCardTitle: 'Read UID from reader',
      cashier_status: 'Cashier status',
      cashier_collected: 'Cash collected from visitor',
      cashier_not_collected: 'Not collected yet',
      cashier_confirm_button: 'Confirm cashier collection',
      created_at: 'Created at',
      fees: 'Fees',
      cashier_collected_yes: 'Cash collected from visitor',
      cashier_collected_no: 'Not collected yet',
      cashier_collected_short: 'OK',
      cardSummary: 'Card summary',
      no_card_summary: 'No membership data for this card',
      customer_name: 'Customer name',
      phone: 'Phone',
      national_id: 'National ID',
      vehicle_number: 'Vehicle number',
      expiryDate: 'Expiry date',
      balance: 'Balance',
      total_fees_today: 'Total fees today',
      collectAllToday: 'Collect today',
      collect_summary: 'Daily collection summary',
      total_collected_amount: 'Total collected amount',
      total_collected_tickets: 'Total collected tickets',
      collected_at: 'Collected at',
      last_collection_time: 'Last collection time',
      no_uncollected_tickets: 'There are no uncollected tickets for this gate.',
      gate_number: 'Gate number',
      gate_type: 'Gate type',
      gate_type_entry: 'Entry',
      gate_type_exit: 'Exit',
      collect: 'Collect',
      collected: 'Collected',
      actions: 'Actions',
      save: 'Save',
      enter_plate_first: 'Please enter vehicle number first',
      lpr_non_subscriber_manual:
        'This vehicle is not a subscriber. Click Create Ticket to issue a normal ticket.',
      membership_check_failed: 'Could not check membership for this vehicle.',
      no_card_for_subscriber: 'No card number for subscriber',
      create_ticket_failed: 'Failed to create ticket.',
      qr_invalid_warning: 'Ticket issued successfully, but QR code is invalid.',
      enter_supervisor_creds: 'Please enter supervisor username and password',
      supervisor_login_failed: 'Supervisor login failed. Check credentials or permissions.',
      enter_card_first: 'Please enter card number first',
      nfc_read_error: 'Failed to read card. Make sure NFC reader is running.',
      incorrect_credentials: 'Incorrect user name or password',
      // Search
      search_tickets_placeholder: 'Search by ticket, plate, or card number',
      helpTour: 'Help Tour',
      supervisor_mode: 'Supervisor mode',
      lpr_status_checking: 'Checking membership...',
      lpr_status_subscriber: 'Membership verified.',
      lpr_status_non_subscriber:
        'Non-subscriber detected. Select a pricing schema and create the ticket manually.',
      lpr_status_error: 'Membership lookup failed.',
      pricing_schema: 'Pricing schema',
      select_pricing_schema: 'Select pricing schema',
      select_pricing_schema_first: 'Please select a pricing schema first',
      no_enter_price_schemas: 'No enter price schemas found. Please create one first.',
      lpr_vehicle_number_missing_after_pricing: 'No LPR vehicle number entered',
      create_lpr_ticket: 'Create LPR ticket',
      vehicle_images: 'Vehicle images',
      vehicle_images_optional: 'Vehicle images are optional.',
      vehicle_images_attached: 'Vehicle images attached',
      printing_failed: 'Failed to send print jobs to the local printer service.',
      printing_sent: 'Print jobs were sent successfully.',
      collect_receipt_printer_missing: 'Receipt printer is not configured for this gate.',
      print_options: 'Print options',
      print_qr: 'QR',
      print_receipt: 'Receipt',
      select_print_option: 'Select at least one print option.',
      gate_info: 'Gate connection info',
      control_id: 'Control ID',
      camera_url: 'Camera URL',
      camera_snapshot: 'Camera snapshot',
      take_snapshot: 'Take snapshot',
      retry_snapshot: 'Retry snapshot',
      continue_without_image: 'Continue without image',
      gate_connection_failed: 'Cannot load gate connection information.',
      gate_connection_loading: 'Loading gate connection information.',
      snapshot_failed: 'Failed to load camera snapshot.',
      scanner_photo_required: 'Scanner photo is required for this gate.',
      card_not_member: 'This card is not registered as a membership.',
      card_membership_failed: 'Failed to check card membership.',
      open_gate_success: 'Gate opened successfully.',
      open_gate_failed: 'Ticket created successfully, but gate open failed.',
      retry_open_gate: 'Retry open gate',
      save_to_pc: 'Save to PC',
      currency: 'EGP',
      entry_status_title: 'Entry Request Status',
      entry_status_pending: 'Waiting for gate response...',
      entry_status_published: 'Gate command sent, awaiting ACK...',
      entry_status_acknowledged: 'Gate acknowledged, issuing ticket...',
      entry_status_completed: 'Entry confirmed & ticket issued',
      entry_status_failed: 'Gate entry attempt failed',
      entry_status_timed_out: 'Gate acknowledgment timed out',
      entry_status_unknown: 'Gate status uncertain — verify lane',
      entry_attempt_failed: 'No ticket issued — gate entry attempt failed.',
      entry_payment_retained: 'Payment retained — do not collect again',
      entry_payment_status: 'Payment Status',
      entry_payment_confirmed: 'Payment confirmed',
      entry_payment_none: 'No payment required',
      entry_retry_lane_hint: 'Verify the vehicle and lane before retrying gate entry.',
      entry_retry_attempt: 'Retry Gate Entry',
      entry_refresh_status: 'Refresh Status',
      entry_replay_submission: 'Retry Previous Submission',
      entry_retry_print: 'Retry Print Only',
      entry_clear_request: 'Dismiss',
      entry_no_ticket_issued: 'No ticket issued',
      entry_print_failed_keep_ticket: 'Ticket issued successfully, but printing failed. Retry printing without re-issuing.',
      entry_submission_outcome_unknown:
        'The previous entry submission outcome is unknown. Verify or recover the original request before collecting another payment or submitting it again.',
      entry_submission_verify_clear: 'Confirm Verified & Unlock',
      entry_submission_payload_unavailable:
        'The original multipart files cannot be reconstructed after refresh. Verify the entry status before creating a new request.',
      entry_recovery_temp_error:
        'Temporarily unable to recover entry request status due to network or server outage. Reference preserved.',
      entry_recovery_auth_required: 'Please sign in again to recover the pending entry request.',
      entry_recovery_forbidden: 'Not authorized to access the saved entry request for this session.',
      entry_recovery_not_found:
        'Entry request was not found or does not match the current user/gate. Verify before collecting another payment.',
      entry_recovery_retry_btn: 'Retry Recovery',
      entry_reopen_unresolved_paid: 'Reopen Unresolved Paid Request',
      entry_auto_title: 'Automatic Visitor Entry',
      entry_auto_card_only: 'Card-only entry (no plate)',
      entry_auto_retry: 'Retry Automatic Entry',
      entry_print_partial_failed: 'Some print jobs failed. Retry only the failed print jobs.',
      issuance_state_creating: 'Issuing ticket...',
      issuance_state_confirming: 'Confirming vehicle entry...',
      issuance_state_preparing_print: 'Preparing ticket documents...',
      issuance_state_submitting_print: 'Sending ticket to printer...',
      issuance_state_completed: 'Ticket issued and sent to the printer successfully.',
      issuance_state_completed_no_print: 'Ticket issued successfully.',
      issuance_state_print_failed: 'Ticket issued successfully, but printing failed.',
      issuance_state_partial_print_failed: 'Ticket issued, but some documents failed to print.',
      issuance_state_print_unknown:
        'Ticket issued, but printing outcome could not be confirmed.',
      issuance_toast_print_failed:
        'The ticket was issued successfully, but printing failed. Retry printing only.',
      issuance_toast_print_unknown:
        'The ticket was issued successfully, but the printing outcome could not be confirmed. Check the printer before retrying.',
      issuance_print_config_missing:
        'Ticket issued, but required printer configuration is missing. Check gate printer settings before retrying.',
      issuance_print_qr_invalid:
        'Ticket issued, but required QR data is invalid or unavailable. Printing could not be completed.',
      issuance_print_retry_in_progress: 'Retrying print...',
      issuance_previous_print_recovery_title: 'Unresolved printing for previous ticket',
      issuance_print_check_printer_hint:
        'Check the printer before retrying to avoid duplicate prints.',
      operational_config_loading: 'Loading operational pricing configuration...',
      operational_config_error: 'Failed to load operational pricing configuration.',
      operational_config_blocked_hint:
        'Visitor ticket issuance is disabled until authoritative pricing configuration is resolved.',
      operational_config_gate_mismatch:
        'Returned configuration gate does not match the active authenticated gate. Please re-select the gate or sign in again.',
      operational_config_unavailable:
        'Operational pricing configuration is currently unavailable for this gate.',
      operational_config_forbidden:
        'This session is not authorized to read operational pricing configuration for this gate.',
      operational_config_unauthorized:
        'Session expired or unauthorized. Please sign in again.',
      operational_config_invalid:
        'Operational pricing configuration response is invalid. No default mode will be assumed.',
      retry: 'Retry',
      reauthenticate_gate: 'Sign In / Select Gate',
      selected_tariff_due: 'Selected tariff due',
      collect_and_create_ticket: 'Collect & Create Ticket',
      create_free_ticket: 'Create Free Ticket',
      confirm_entrance_payment_received:
        'I confirm I have received the full displayed tariff amount from the visitor.',
      confirm_free_entrance_tariff:
        'I confirm issuing a free entrance ticket (0.00 EGP).',
      confirm_entrance_payment_required:
        'Please confirm receipt of the selected tariff amount before creating the ticket.',
      exit_pricing_mode_hint:
        'Exit Pricing is active — no entrance tariff or upfront payment is required.',
      base_quote_changed_reload:
        'The tariff quote changed or is no longer valid. Authoritative tariffs have been reloaded; please review and confirm again.',
      payment_server_evidence_required:
        'Payment status can only be confirmed from authoritative server evidence.',
    },
  };

  t = (k: string) => this.i18n.translate(this.dict, k);
  dir = computed(() => this.i18n.dir());
  isRTL = computed(() => this.i18n.isRTL());

  // =======================
  // Lifecycle
  // =======================
  ngOnInit(): void {
    this.initGatePeripheral();
    this.loadGateConnectionInfo();
    this.loadGates();
    this.loadEntryGates();
    this.loadEntryTicketsForCurrentMode();
    this.loadParkingCollectionMode();

    this.scanHub.start().then(() => {
      const gateId = this.auth.getGateId();
      if (gateId) {
        this.scanHub.joinStation(gateId.toString());
      }
    });

    this.lprSignalR
      .start()
      .then(() => {
        console.log('[Entry LPR SignalR] connected', {
          gateId: this.auth.getGateId(),
        });
      })
      .catch((err) => console.error('LPR SignalR (Entry) connection error', err));

    this.dashboardHub
      .start()
      .catch((err) => console.error('DashboardHub (Entry) connection error', err));

    this.hubSubscriptions.add(
      this.gateOperationStore.operationUpdates$.subscribe((op) => {
        this.handleEntryGateOperationUpdate(op);
      }),
    );

    this.hubSubscriptions.add(
      this.dashboardHub.ticketAdded$.subscribe((event) => {
        this.handleDashboardTicketAdded(event);
      }),
    );

    this.activeAuthContextKey = this.currentAuthContextKey();

    this.hubSubscriptions.add(
      this.dashboardHub.reconnected$.subscribe(() => {
        if (!this.isSameAuthContext(this.activeAuthContextKey)) {
          this.stopAllEntryMonitoring();
          return;
        }
        if (
          this.activeEntryRequest?.entryRequestId &&
          isEntryRequestInFlight(this.activeEntryRequest)
        ) {
          this.refreshActiveEntryRequest();
        }
        if (
          this.automaticEntryRequest?.entryRequestId &&
          isEntryRequestInFlight(this.automaticEntryRequest)
        ) {
          this.refreshAutomaticEntryRequest();
        }
        const gateId = this.auth.getGateId();
        if (gateId) {
          for (const ref of this.gateOperationStore.getPersistedRefsForGate(String(gateId))) {
            if (ref.operationType === 'Entry' && ref.entryRequestId) {
              this.inspectAutomaticEntryRequest(ref.entryRequestId);
            }
          }
        }
      }),
    );

    this.recoverUnresolvedSubmissionState();
    this.recoverPersistedEntryRequest();
    this.recoverPersistedPrintState();

    const currentGateId = this.auth.getGateId();
    if (currentGateId) {
      this.hubSubscriptions.add(
        this.gateOperationStore
          .recoverForGate(String(currentGateId))
          .subscribe((ops) => {
            const activeEntry = ops.find(
              (o) => o.operationType === 'Entry' && isInFlightGateOperationStatus(o.status),
            );
            if (activeEntry) {
              this.lastOpenGateResponse = activeEntry;
              if (activeEntry.ticketId) {
                this.lastIssuedTicketId = activeEntry.ticketId;
                this.lastIssuedEntryConfirmationStatus = 'Pending';
              }
              this.cdr.markForCheck();
            }
          }),
      );
    }

    this.hubSubscriptions.add(
      this.scanHub.scan$.subscribe((msg) => {
        console.log('TicketComponent: Received scan event', msg.fileName);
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
        console.log('[Entry LPR SignalR] mqttCaptureDetected received', event);
        this.handleMqttCaptureDetected(event);
      }),
    );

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
    console.log(
      '%c TicketComponent: [SCAN EVENT] Handling file: ' + msg.fileName,
      'color: #00ff00; font-weight: bold;',
    );
    console.table({
      fileName: msg.fileName,
      contentType: msg.contentType,
      stationId: msg.stationId,
      bytesLength: (msg.bytes as any)?.length || 'N/A',
    });
    this.toast.success(this.t('scanner_ready') + ': ' + msg.fileName);

    try {
      const attachment = this.scannerAttachment.fromScanMessage(msg);

      const scannedAttachment: EntryVehicleImage = {
        name: attachment.name,
        url: attachment.url,
        safeUrl: attachment.safeUrl,
        type: attachment.type,
        file: attachment.file,
        source: 'scanner',
      };

      this.uploadedVehicleImages = [...this.uploadedVehicleImages, scannedAttachment];

      console.log('TicketComponent: Successfully processed file', {
        name: msg.fileName,
        type: msg.contentType,
        size: attachment.size,
      });

      this.cdr.markForCheck();
    } catch (err) {
      console.error('TicketComponent: Error rendering scan', err);
      this.toast.error('Error rendering scan');
    }
  }

  ngOnDestroy(): void {
    this.operationalConfigSub?.unsubscribe();
    this.pricingSchemasSub?.unsubscribe();
    this.stopAllEntryMonitoring();
    this.cancelLprMembershipCheck();
    if (this.cardMembershipCheckTimer) {
      clearTimeout(this.cardMembershipCheckTimer);
    }
    this.uploadedVehicleImages.forEach((file) => this.revokeImageUrl(file));
    if (
      this.scannedFile &&
      !this.uploadedVehicleImages.some((file) => file.url === this.scannedFile?.url)
    ) {
      this.revokeImageUrl(this.scannedFile);
    }
    this.entryTour.cancelTour();
    this.hubSubscriptions.unsubscribe();
    this.lprSignalR.stop();
  }

  private handleLprVehicleDetected(event: LprVehicleDetectedEvent): void {
    if (
      !this.isCurrentGateEvent(event.gateId) ||
      this.entrySubmissionBlocked ||
      !event.vehicleNumber.trim() ||
      event.vehicleNumber === this.capturedLprPlate
    ) {
      return;
    }

    this.capturedLprPlate = event.vehicleNumber;
    this.selectedPricingSchemaId = '';
    this.onManualLprPlateChange(event.vehicleNumber);
    this.requestLprPlateFocus();
    this.cdr.markForCheck();
  }

  private isCurrentGateEvent(gateId: string): boolean {
    const currentGateId = this.auth.getGateId();
    if (!gateId || !currentGateId) return false;

    return String(gateId).trim().toLowerCase() === String(currentGateId).trim().toLowerCase();
  }

  private handleMqttCaptureDetected(event: MqttCaptureDetectedEvent): void {
    const eventDeviceId = this.normalizeDeviceId(event.deviceId);
    const currentControlId = this.normalizeDeviceId(this.gateConnectionInfo?.controlIp);
    const shouldCapture = event.captureId && !!eventDeviceId && eventDeviceId === currentControlId;

    console.log('[Entry LPR SignalR] MQTT capture match check', {
      eventDeviceId,
      currentControlId,
      captureId: event.captureId,
      shouldCapture,
    });

    if (!shouldCapture) return;

    const cameraUrl = this.gatePeripheralFacade.cameraUrl(this.gateConnectionInfo);
    if (!cameraUrl) {
      this.snapshotError = this.t('snapshot_failed');
      this.toast.warn(this.t('snapshot_failed'));
      return;
    }

    if (this.snapshotLoading) return;
    this.loadCameraSnapshot(cameraUrl);
  }

  private normalizeDeviceId(value: string | number | null | undefined): string {
    return String(value ?? '')
      .trim()
      .toLowerCase();
  }

  // =======================
  // Shared backend error handler
  // =======================
  private handleBackendError(context: string, err: any): void {
    console.error(context, err);
    this.toast.fromProblem(err);
  }

  // =======================
  // Gate / Auth init
  // =======================
  private initGatePeripheral(): void {
    this.cashierToken = this.auth.token;
    this.gatePeripheral = this.auth.getGateData();

    // If not logged in, don't redirect
    if (!this.auth.isLoggedIn()) return;

    // If no gate selected, redirect to gate selection page
    if (!this.gatePeripheral) {
      this.toast.warn(
        this.i18n.current === 'ar' ? 'يرجى اختيار بوابة أولاً' : 'Please select a gate first',
      );
      this.router.navigate(['/gate-selection']);
      return;
    }
  }

  private loadGateConnectionInfo(gateId: string | number | null = this.auth.getGateId()): void {
    if (!gateId) {
      this.gateConnectionInfo = null;
      this.applyGatePrinterOptions(null);
      this.gateConnectionError = this.t('gate_connection_failed');
      return;
    }

    this.gateConnectionLoading = true;
    this.gateConnectionError = null;
    this.snapshotError = null;

    this.gatePeripheralFacade.getConnectionInfo(gateId).subscribe({
      next: (info) => {
        this.gateConnectionInfo = info;
        this.applyGatePrinterOptions(info);
        this.mergeGateConnectionIntoPeripheral(info);

        const cameraUrl = this.gatePeripheralFacade.cameraUrl(info);
        if (cameraUrl) {
          this.loadCameraSnapshot(cameraUrl, false);
        }
      },
      error: (err) => {
        console.error('Gate connection-info error', err);
        this.gateConnectionInfo = null;
        this.applyGatePrinterOptions(null);
        this.gateConnectionError = this.t('gate_connection_failed');
        this.toast.error(this.t('gate_connection_failed'));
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

  private applyGatePrinterOptions(info: GateConnectionInfo | null): void {
    const options = this.gatePeripheralFacade.printerOptions(info);
    this.printQrEnabled = options.printQrEnabled;
    this.printReceiptEnabled = options.printReceiptEnabled;
  }

  private ensureGateConnectionReady(): boolean {
    if (this.gateConnectionInfo && !this.gateConnectionError) {
      return true;
    }

    this.toast.warn(
      this.gateConnectionLoading
        ? this.t('gate_connection_loading')
        : this.t('gate_connection_failed'),
    );
    return false;
  }

  retrySnapshot(): void {
    const cameraUrl = this.gatePeripheralFacade.cameraUrl(this.gateConnectionInfo);
    if (!cameraUrl) return;
    this.loadCameraSnapshot(cameraUrl);
  }

  continueWithoutImage(): void {
    this.snapshotError = null;
  }

  private loadCameraSnapshot(cameraUrl: string, showWarningToast = true): void {
    this.snapshotLoading = true;
    this.snapshotError = null;

    this.gateSvc.getSnapshot(cameraUrl).subscribe({
      next: (blob) => {
        this.attachSnapshotFile(this.scannerAttachment.fromSnapshotBlob(blob).file);
      },
      error: (err) => {
        console.error('Camera snapshot error', err);
        this.snapshotLoading = false;
        this.snapshotError = this.t('snapshot_failed');
        if (showWarningToast) {
          this.toast.warn(this.t('snapshot_failed'));
        }
        this.cdr.markForCheck();
      },
      complete: () => {
        this.snapshotLoading = false;
        this.cdr.markForCheck();
      },
    });
  }

  private async captureSnapshotForPricingTicket(): Promise<boolean> {
    const cameraUrl = this.gatePeripheralFacade.cameraUrl(this.gateConnectionInfo);
    if (!cameraUrl) return false;

    this.snapshotLoading = true;
    this.snapshotError = null;

    try {
      const blob = await firstValueFrom(this.gateSvc.getSnapshot(cameraUrl));
      this.attachSnapshotFile(this.scannerAttachment.fromSnapshotBlob(blob).file);
      return true;
    } catch (err) {
      console.error('Camera snapshot error', err);
      this.snapshotError = this.t('snapshot_failed');
      this.toast.warn(this.t('snapshot_failed'));
      return false;
    } finally {
      this.snapshotLoading = false;
      this.cdr.markForCheck();
    }
  }

  private attachSnapshotFile(file: File): void {
    const rawUrl = URL.createObjectURL(file);
    const snapshotAttachment: EntryVehicleImage = {
      name: file.name,
      url: rawUrl,
      safeUrl: this.sanitizer.bypassSecurityTrustResourceUrl(rawUrl),
      type: file.type || 'image/jpeg',
      file,
      source: 'snapshot',
    };

    if (
      this.scannedFile &&
      this.isSnapshotAttachment(this.scannedFile) &&
      !this.uploadedVehicleImages.some((attachment) => attachment.url === this.scannedFile?.url)
    ) {
      this.revokeImageUrl(this.scannedFile);
    }

    this.scannedFile = snapshotAttachment;
  }

  // =======================
  // GATES LOADING
  // =======================
  private loadGates(): void {
    this.gateLoading = true;

    this.gateSvc.getAll().subscribe({
      next: (all) => {
        this.gatesList = (all ?? []).filter(
          (g) => g.gateType === GateType.Entrance || g.gateType === GateType.Exit,
        );
        if (this.gatesList.length > 0) {
          this.showGateSelectionModal = true;
        } else {
          this.toast.warn(this.t('no_gates_available'));
        }
      },
      error: (err) => {
        this.handleBackendError('Gate/GetAll error (all gates)', err);
      },
      complete: () => {
        this.gateLoading = false;
      },
    });
  }

  private loadEntryGates(): void {
    this.gateLoading = true;

    this.gateSvc.getAll().subscribe({
      next: (all) => {
        this.gatesList = (all ?? []).filter((g) => g.gateType === GateType.Entrance);
      },
      error: (err) => {
        this.handleBackendError('Gate/GetAll error (entry gates)', err);
      },
      complete: () => {
        this.gateLoading = false;
      },
    });
  }

  selectGate(): void {
    if (!this.selectedGateId) {
      this.toast.warn(this.t('choose_gate'));
      return;
    }

    this.gateSaving = true;

    this.auth.selectGate(this.selectedGateId, GateType.Entrance).subscribe({
      next: (res) => {
        this.showGateSelectionModal = false;
        this.gatePeripheral = res?.gateDevicePeripheral ?? this.auth.getGateData();
        this.toast.success(this.t('select_gate'));
        this.activeAuthContextKey = this.currentAuthContextKey();
        this.loadParkingCollectionMode();
        this.loadEntryTicketsForCurrentMode();
        this.loadGateConnectionInfo(this.selectedGateId);

        if (this.selectedGateId) {
          this.scanHub.joinStation(this.selectedGateId.toString());
        }
      },

      error: (err) => {
        this.handleBackendError('selectGate error', err);
      },
      complete: () => {
        this.gateSaving = false;
      },
    });
  }

  confirmGateSelection(): void {
    this.selectGate();
  }

  // =======================
  // Create ticket (Normal / Subscriber)
  // =======================
  onManualLprPlateChange(value: string): void {
    this.cancelLprMembershipCheck();
    clearTimeout(this.cardMembershipCheckTimer);
    this.manualLprPlate = value;
    this.lprMembershipStatus = 'idle';
    this.lprMembershipCardNumber = null;
    if (!this.capturedLprPlate) this.selectedPricingSchemaId = '';
    this.showMissingLprVehicleHint = false;

    if (!this.capturedLprPlate && this.vehicleIdentityKey(value).length >= 3) {
      this.lprMembershipCheckTimer = setTimeout(() => this.onManualLprPlateBlur(), 650);
    }
  }

  onManualLprPlateBlur(): void {
    clearTimeout(this.lprMembershipCheckTimer);
    if (
      this.capturedLprPlate ||
      this.entrySubmissionBlocked ||
      this.lprMembershipStatus !== 'idle' ||
      this.vehicleIdentityKey(this.manualLprPlate).length < 3
    ) {
      return;
    }

    this.checkLprMembership(this.manualLprPlate, 'automatic');
  }

  private cancelLprMembershipCheck(): void {
    clearTimeout(this.lprMembershipCheckTimer);
    this.lprMembershipCheck?.unsubscribe();
  }

  async onVehicleImagesSelected(files: FileList | null): Promise<void> {
    if (!files?.length) return;

    const uploaded: EntryVehicleImage[] = [];

    for (const file of Array.from(files)) {
      const rawUrl = URL.createObjectURL(file);
      uploaded.push({
        name: file.name,
        url: rawUrl,
        safeUrl: this.sanitizer.bypassSecurityTrustResourceUrl(rawUrl),
        type: file.type || 'application/octet-stream',
        file,
        source: 'upload',
      });
    }

    this.uploadedVehicleImages = [...this.uploadedVehicleImages, ...uploaded];
  }

  removeVehicleImage(index: number): void {
    if (index < 0 || index >= this.uploadedVehicleImages.length) return;

    const removed = this.uploadedVehicleImages[index];
    this.uploadedVehicleImages = this.uploadedVehicleImages.filter((_, i) => i !== index);

    this.revokeImageUrl(removed);
  }

  selectVehicleImagePreview(index: number): void {
    if (index < 0 || index >= this.uploadedVehicleImages.length) return;
  }

  async onPricingSchemaSelected(pricingSchemaId: string): Promise<void> {
    const selectedId = pricingSchemaId.trim();
    if (!this.requiresEntrancePricingSchema || this.entrySubmissionBlocked) return;
    if (this.selectedPricingSchemaId !== selectedId) {
      this.selectedPricingSchemaId = selectedId;
      // Finance V2: Changing tariff selection never auto-creates a ticket and resets explicit payment confirmation
      this.entrancePaymentConfirmed = false;
    }
  }

  onEntrancePaymentConfirmedChange(confirmed: boolean): void {
    this.entrancePaymentConfirmed = !!confirmed;
  }

  retryOperationalConfiguration(): void {
    this.loadParkingCollectionMode();
  }

  reauthenticateOperationalConfiguration(): void {
    if (this.operationalConfigErrorKind === 'Unauthorized') {
      this.auth.clearUserData();
      this.router.navigate(['/login']);
      return;
    }
    this.router.navigate(['/gate-selection']);
  }

  retryPricingSchemasLoad(): void {
    this.ensurePricingSchemasLoaded(true);
  }

  async createTicket(): Promise<void> {
    if (this.entrySubmissionBlocked) {
      if (this.submissionGuardState === 'SubmissionOutcomeUnknown') {
        this.toast.warn(this.t('entry_submission_outcome_unknown'));
      }
      return;
    }

    const vehicleNumber = this.manualLprPlate;
    this.showMissingLprVehicleHint = !this.vehicleIdentityKey(vehicleNumber);
    if (this.showMissingLprVehicleHint) {
      this.toast.warn(this.t('enter_plate_first'));
      this.requestLprPlateFocus();
      return;
    }
    if (!this.ensureGateConnectionReady()) return;

    // FIN-021: Block manual visitor entry until operational configuration is Ready
    if (!this.cardSummary && !this.isOperationalConfigReady) {
      this.toast.warn(this.operationalConfigError || this.t('operational_config_loading'));
      return;
    }

    const capturedPlate = this.capturedLprPlate;
    const pricingSchemaId = this.selectedPricingSchemaId;
    if (pricingSchemaId && !this.snapshotLoading && !this.snapshotError && !this.hasVehicleImages) {
      await this.captureSnapshotForPricingTicket();
      if (
        this.manualLprPlate !== vehicleNumber ||
        this.selectedPricingSchemaId !== pricingSchemaId ||
        this.capturedLprPlate !== capturedPlate ||
        this.entrySubmissionBlocked
      ) {
        return;
      }
    }

    if (capturedPlate) {
      this.createNonSubscriberLprTicket(vehicleNumber);
      return;
    }

    this.checkLprMembership(vehicleNumber, 'operator');
  }

  createSubscriberTicket(): void {
    if (this.entrySubmissionBlocked) return;
    if (!this.ensureGateConnectionReady()) return;

    const card = this.cardNumber?.trim();
    if (!card) {
      this.toast.warn(this.t('no_card_for_subscriber'));
      return;
    }

    this.checkCardMembershipAndCreate(card);
  }

  onCardNumberInput(value: string): void {
    const normalizedCard = this.normalizeCardNumber(value);
    this.cardNumber = normalizedCard;

    if (this.cardMembershipCheckTimer) {
      clearTimeout(this.cardMembershipCheckTimer);
    }

    if (normalizedCard.length < 3) {
      this.resetCardLookupState();
      this.lastCheckedCardNumber = '';
      return;
    }

    this.cardMembershipStatus = 'idle';
    this.cardSummary = null;

    this.cardMembershipCheckTimer = setTimeout(() => {
      const currentCardNumber = this.normalizeCardNumber(this.cardNumber);
      if (
        !currentCardNumber ||
        currentCardNumber !== normalizedCard ||
        currentCardNumber === this.lastCheckedCardNumber
      ) {
        return;
      }

      this.checkCardMembershipAndCreate(currentCardNumber, true, false);
    }, 650);
  }

  private checkCardMembershipAndCreate(
    cardNumber: string,
    autoCreateSubscriber = true,
    showWarnings = true,
  ): void {
    if (!this.ensureGateConnectionReady()) return;

    const normalizedCard = this.normalizeCardNumber(cardNumber);
    if (!normalizedCard) {
      this.toast.warn(this.t('enter_card_first'));
      return;
    }

    const cachedMembership = this.cardMembershipCache.get(normalizedCard);
    if (cachedMembership) {
      this.applyCardMembershipResult(
        normalizedCard,
        cachedMembership,
        autoCreateSubscriber,
        showWarnings,
      );
      return;
    }

    this.lastCheckedCardNumber = normalizedCard;
    this.cardMembershipStatus = 'checking';

    this.ticketsSvc.checkMembershipByCardNumber(normalizedCard).subscribe({
      next: (res) => {
        if (this.normalizeCardNumber(this.cardNumber) !== normalizedCard) {
          return;
        }

        this.cardMembershipCache.set(normalizedCard, res);
        this.applyCardMembershipResult(normalizedCard, res, autoCreateSubscriber, showWarnings);
      },
      error: (err) => {
        if (this.normalizeCardNumber(this.cardNumber) !== normalizedCard) {
          return;
        }

        this.cardMembershipStatus = 'error';
        this.handleBackendError('check-by-card-number error', err);
        if (showWarnings) {
          this.toast.warn(this.t('card_membership_failed'));
        }
      },
    });
  }

  private applyCardMembershipResult(
    cardNumber: string,
    membership: CardMembershipCheckResponse,
    autoCreateSubscriber: boolean,
    showWarnings: boolean,
  ): void {
    this.cardNumber = cardNumber;

    if (!membership.isMember) {
      this.cardMembershipStatus = 'not-member';
      this.cardSummary = null;

      if (showWarnings) {
        this.toast.warn(this.t('card_not_member'));
      }
      return;
    }

    this.cardMembershipStatus = 'member';
    this.selectedPricingSchemaId = '';

    if (membership.summary) {
      this.cardSummary = membership.summary;
    }

    if (!autoCreateSubscriber) return;
    if (this.entrySubmissionBlocked) return;
    if (this.autoCreatedCardNumbers.has(cardNumber)) return;

    this.autoCreatedCardNumbers.add(cardNumber);
    setTimeout(() => this.autoCreatedCardNumbers.delete(cardNumber), 10000);

    this.createSubscriberTicketWithPayload({
      cardNumber: membership.cardNumber?.trim() || cardNumber,
      vehicleNumber:
        membership.vehicleNumber?.trim() ||
        membership.summary?.vehicleNumber?.trim() ||
        this.cardSummary?.vehicleNumber?.trim() ||
        undefined,
    });
  }

  private checkLprMembership(vehicleNumber: string, trigger: 'automatic' | 'operator'): void {
    this.cancelLprMembershipCheck();
    if (!this.ensureGateConnectionReady()) {
      this.lprMembershipStatus = 'error';
      return;
    }

    this.lprMembershipStatus = 'checking';
    this.lprMembershipCardNumber = null;
    this.lprMembershipCheck = this.ticketsSvc.isMembership(vehicleNumber).subscribe({
      next: (membership) => {
        this.applyLprMembershipResult(vehicleNumber, membership, trigger === 'automatic');
        if (trigger === 'operator' && !this.entrySubmissionBlocked) {
          if (membership.isExist) {
            this.createSubscriberTicketFromMembership(vehicleNumber, membership);
          } else {
            this.createNonSubscriberLprTicket(vehicleNumber);
          }
        }
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.handleBackendError('IsMemberShip error', err);
        this.lprMembershipStatus = 'error';
        this.toast.warn(this.t('membership_check_failed'));
        this.cdr.markForCheck();
      },
    });
  }

  private applyLprMembershipResult(
    vehicleNumber: string,
    membership: MembershipCheckResponse,
    autoCreateSubscriber: boolean,
  ): void {
    if (membership.isExist) {
      const cardNumber = this.getMembershipCardNumber(membership);
      this.lprMembershipStatus = 'subscriber';
      this.lprMembershipCardNumber = cardNumber;
      this.selectedPricingSchemaId = '';
      this.cardNumber = cardNumber ?? '';
      this.cardSummary = membership.summary ?? null;

      if (autoCreateSubscriber && !this.capturedLprPlate && !this.entrySubmissionBlocked) {
        this.createSubscriberTicketFromMembership(vehicleNumber, membership);
      }
      return;
    }

    this.lprMembershipStatus = 'non-subscriber';
    this.lprMembershipCardNumber = null;
    this.cardSummary = null;
    this.cardNumber = '';
    this.cardMembershipStatus = 'idle';

    if (this.requiresEntrancePricingSchema) this.ensurePricingSchemasLoaded();
    if (autoCreateSubscriber && this.isExitCollectionMode) {
      this.createNonSubscriberLprTicket(vehicleNumber);
    }
  }

  loadParkingCollectionMode(): void {
    // Cancel any in-flight operational config or tariff request immediately on gate/session change
    this.operationalConfigSub?.unsubscribe();
    this.operationalConfigSub = null;
    this.pricingSchemasSub?.unsubscribe();
    this.pricingSchemasSub = null;
    this.pricingSchemasLoading = false;

    const reqSeq = ++this.operationalConfigRequestSeq;
    const expectedGateId = String(this.auth.getGateId() ?? '').trim();

    this.collectionPriceType = null;
    this.selectedPricingSchemaId = '';
    this.entrancePaymentConfirmed = false;
    this.pricingSchemas = [];
    this.pricingSchemasError = null;
    this.operationalConfigError = null;
    this.operationalConfigErrorKind = null;

    // WP M: Admin does not call the operational endpoint (restricted to EntranceCashier, ExitCashier, Supervisor)
    if (this.auth.role === 'Admin') {
      this.operationalConfigStatus = 'Error';
      this.operationalConfigErrorKind = 'Forbidden';
      this.operationalConfigError = this.t('operational_config_forbidden');
      this.cdr.markForCheck();
      return;
    }

    if (!expectedGateId) {
      this.operationalConfigStatus = 'Error';
      this.operationalConfigErrorKind = 'Forbidden';
      this.operationalConfigError = this.t('choose_gate');
      this.cdr.markForCheck();
      return;
    }

    this.operationalConfigStatus = 'Loading';
    this.cdr.markForCheck();

    const expectedContextKey = this.currentAuthContextKey();

    this.operationalConfigSub = this.configSvc.getOperationalConfiguration(true).subscribe({
      next: (cfg) => {
        if (
          reqSeq !== this.operationalConfigRequestSeq ||
          !this.isSameAuthContext(expectedContextKey)
        ) {
          return;
        }

        const activeGate = String(this.auth.getGateId() ?? '').trim();
        if (
          !cfg?.gateId ||
          !activeGate ||
          cfg.gateId.trim().toLowerCase() !== activeGate.toLowerCase()
        ) {
          this.setOperationalConfigError('GateMismatch', this.t('operational_config_gate_mismatch'));
          return;
        }

        if (cfg.priceType !== PriceType.Entry && cfg.priceType !== PriceType.Exit) {
          this.setOperationalConfigError('InvalidPayload', this.t('operational_config_invalid'));
          return;
        }

        this.collectionPriceType = cfg.priceType;
        this.operationalConfigStatus = 'Ready';
        this.operationalConfigError = null;
        this.operationalConfigErrorKind = null;
        this.selectedPricingSchemaId = '';
        this.entrancePaymentConfirmed = false;

        if (cfg.priceType === PriceType.Entry) {
          this.ensurePricingSchemasLoaded(true);
        } else {
          this.pricingSchemas = [];
        }
        this.cdr.markForCheck();
      },
      error: (err) => {
        if (
          reqSeq !== this.operationalConfigRequestSeq ||
          !this.isSameAuthContext(expectedContextKey)
        ) {
          return;
        }

        this.classifyAndSetOperationalConfigError(err);
      },
    });
  }

  private setOperationalConfigError(kind: OperationalConfigErrorKind, message: string): void {
    this.collectionPriceType = null;
    this.selectedPricingSchemaId = '';
    this.entrancePaymentConfirmed = false;
    this.pricingSchemas = [];
    this.operationalConfigStatus = 'Error';
    this.operationalConfigErrorKind = kind;
    this.operationalConfigError = message;
    this.cdr.markForCheck();
  }

  private classifyAndSetOperationalConfigError(err: any): void {
    if (err instanceof InvalidOperationalConfigurationError) {
      this.setOperationalConfigError('InvalidPayload', this.t('operational_config_invalid'));
      return;
    }

    const status = Number(err?.status ?? 0);
    const codes = this.errorExtractor.extractErrorCodes(err);

    if (status === 401) {
      this.setOperationalConfigError('Unauthorized', this.t('operational_config_unauthorized'));
      return;
    }

    if (status === 403 || codes.includes('Configuration.GateForbidden')) {
      const msg = this.errorExtractor.extractErrorMessage(err, this.t('operational_config_forbidden'));
      this.setOperationalConfigError('Forbidden', msg);
      return;
    }

    if (status === 409 || codes.includes('Configuration.OperationalUnavailable')) {
      const msg = this.errorExtractor.extractErrorMessage(
        err,
        this.t('operational_config_unavailable'),
      );
      this.setOperationalConfigError('Unavailable', msg);
      return;
    }

    const fallback = this.errorExtractor.extractErrorMessage(err, this.t('operational_config_error'));
    this.setOperationalConfigError('Network', fallback);
  }

  private ensurePricingSchemasLoaded(forceRefresh = false): void {
    // FIN-021: Never request entrance tariffs until Entrance Pricing (0) is confirmed
    if (!this.requiresEntrancePricingSchema) return;
    if (this.pricingSchemasLoading && !forceRefresh) return;
    if (!forceRefresh && this.pricingSchemas.length) return;

    this.pricingSchemasSub?.unsubscribe();
    const seq = ++this.pricingSchemasRequestSeq;
    const expectedContextKey = this.currentAuthContextKey();

    this.pricingSchemasLoading = true;
    this.pricingSchemasError = null;

    this.pricingSchemasSub = this.registrationSvc
      .getEnterPriceSchemasForSelection()
      .pipe(
        finalize(() => {
          if (seq === this.pricingSchemasRequestSeq) {
            this.pricingSchemasLoading = false;
            this.cdr.markForCheck();
          }
        }),
      )
      .subscribe({
        next: (schemas) => {
          if (
            seq !== this.pricingSchemasRequestSeq ||
            !this.isSameAuthContext(expectedContextKey) ||
            !this.requiresEntrancePricingSchema
          ) {
            return;
          }

          this.pricingSchemas = (schemas ?? []).map((schema: any) => ({
            id: schema.id ?? schema.Id ?? '',
            name: schema.name ?? schema.Name ?? '',
            description: schema.description ?? schema.Description ?? null,
            salary: Number(schema.salary ?? schema.Salary ?? 0),
            pricingSchemeType: schema.pricingSchemeType ?? null,
          }));
          if (
            this.selectedPricingSchemaId &&
            !this.pricingSchemas.some((schema) => schema.id === this.selectedPricingSchemaId)
          ) {
            this.selectedPricingSchemaId = '';
            this.entrancePaymentConfirmed = false;
          }
          this.cdr.markForCheck();
        },
        error: (err) => {
          if (
            seq !== this.pricingSchemasRequestSeq ||
            !this.isSameAuthContext(expectedContextKey)
          ) {
            return;
          }
          this.pricingSchemasError = this.errorExtractor.extractErrorMessage(
            err,
            this.t('no_enter_price_schemas'),
          );
          this.handleBackendError('Get Pricing Schemas error', err);
          this.cdr.markForCheck();
        },
      });
  }

  private createNonSubscriberLprTicket(vehicleNumber: string): void {
    if (!this.isOperationalConfigReady) {
      this.toast.warn(this.operationalConfigError || this.t('operational_config_loading'));
      return;
    }

    if (this.isExitCollectionMode) {
      this.selectedPricingSchemaId = '';
      this.entrancePaymentConfirmed = false;
      this.createNormalTicket(vehicleNumber, false, undefined, undefined);
      return;
    }

    const pricingSchemaId = this.selectedPricingSchemaId?.trim();
    if (!pricingSchemaId) {
      this.ensurePricingSchemasLoaded();
      this.toast.warn(this.t('select_pricing_schema_first'));
      return;
    }

    const selectedSchema = this.pricingSchemas.find((s) => s.id === pricingSchemaId);
    const rawSalary = selectedSchema?.salary;
    if (!selectedSchema || rawSalary === null || rawSalary === undefined || !isValidNonNegativeMoney(Number(rawSalary))) {
      this.selectedPricingSchemaId = '';
      this.entrancePaymentConfirmed = false;
      this.ensurePricingSchemasLoaded(true);
      this.toast.warn(this.t('select_pricing_schema_first'));
      return;
    }

    this.createNormalTicket(vehicleNumber, false, pricingSchemaId, Number(Number(rawSalary).toFixed(2)));
  }

  private createNormalTicket(
    vehicleNumber?: string,
    statePrepared = false,
    pricingSchemaId?: string,
    expectedBasePrice?: number,
  ): void {
    if (this.entrySubmissionBlocked && !statePrepared) {
      if (this.submissionGuardState === 'SubmissionOutcomeUnknown') {
        this.toast.warn(this.t('entry_submission_outcome_unknown'));
      }
      return;
    }
    const scannerPhoto = this.getScannerPhotoPayload();
    if (!this.ensureRequiredScannerPhoto(scannerPhoto)) return;

    if (!statePrepared) {
      if (this.adding) return;
      this.prepareNewTicketState();
    }

    this.lastIssuedVehicleNumber = vehicleNumber ?? null;
    const ticketsImages = this.getVehicleImagePayloads();
    const clientRequestId = generateGateRequestId();

    const payload: AddTicketRequest = {
      clientRequestId,
      isSubscriber: false,
      vehicleNumber,
      pricingSchemaId: this.isExitCollectionMode ? undefined : pricingSchemaId,
      expectedBasePrice: this.isExitCollectionMode ? undefined : expectedBasePrice,
      scannerPhoto,
      ticketsImages,
    };
    this.submitEntryRequestPayload(payload, 'AddTicketV2 (normal) error', vehicleNumber);
  }

  private createSubscriberTicketFromMembership(
    vehicleNumber: string,
    membership: MembershipCheckResponse,
  ): void {
    const identityKey = this.vehicleIdentityKey(vehicleNumber);
    if (this.autoCreatedLprVehicleNumbers.has(identityKey)) return;

    this.autoCreatedLprVehicleNumbers.add(identityKey);
    setTimeout(() => this.autoCreatedLprVehicleNumbers.delete(identityKey), 10000);
    this.createSubscriberTicketWithPayload({
      cardNumber: this.getMembershipCardNumber(membership) ?? undefined,
      vehicleNumber,
    });
  }

  private createSubscriberTicketWithPayload(
    data: { cardNumber?: string; vehicleNumber?: string },
    statePrepared = false,
  ): void {
    if (this.entrySubmissionBlocked && !statePrepared) {
      if (this.submissionGuardState === 'SubmissionOutcomeUnknown') {
        this.toast.warn(this.t('entry_submission_outcome_unknown'));
      }
      return;
    }
    const scannerPhoto = this.getScannerPhotoPayload();
    if (!this.ensureRequiredScannerPhoto(scannerPhoto)) return;

    if (!statePrepared) {
      if (this.adding) return;
      this.prepareNewTicketState();
    }

    const { vehicleNumber } = data;
    this.lastIssuedVehicleNumber = vehicleNumber ?? null;
    const ticketsImages = this.getVehicleImagePayloads();
    const clientRequestId = generateGateRequestId();

    const payload: AddTicketRequest = {
      clientRequestId,
      isSubscriber: true,
      vehicleNumber,
      cardNumber: data.cardNumber,
      scannerPhoto,
      ticketsImages,
    };
    this.submitEntryRequestPayload(
      payload,
      'AddTicket (subscriber) error',
      vehicleNumber,
      data.cardNumber,
    );
  }

  private isUncertainHttpOutcome(err: any): boolean {
    const status = err?.status;
    return (
      status === 0 ||
      status === 500 ||
      status === 502 ||
      status === 503 ||
      status === 504 ||
      err?.name === 'TimeoutError'
    );
  }

  private submitEntryRequestPayload(
    payload: AddTicketRequest,
    errorContext: string,
    vehicleNumber?: string | null,
    cardNumber?: string | null,
  ): void {
    const contextKey = this.currentAuthContextKey();
    this.activeAuthContextKey = contextKey;
    const clientRequestId = payload.clientRequestId?.trim() || generateGateRequestId();
    const lockedPayload: AddTicketRequest = { ...payload, clientRequestId };

    this.pendingClientRequestId = clientRequestId;
    this.lastSubmittedEntryPayload = lockedPayload;
    this.submissionGuardState = 'Submitting';
    this.issuanceUiState = 'CreatingTicket';
    this.issuanceCompletedWithoutPrint = false;
    this.printRetryAvailable = false;
    this.failedPrintJobs = [];
    this.printErrorMessage = null;
    this.entryRecoveryError = null;
    this.entryStatusPanelDismissed = false;

    // Persist non-sensitive metadata BEFORE sending so refresh during lost response is protected
    const meta = {
      kind: 'AddTicket' as const,
      clientRequestId,
      entryRequestId: null,
      isSubscriber: lockedPayload.isSubscriber,
      vehicleNumber: lockedPayload.vehicleNumber ?? null,
      cardNumber: lockedPayload.cardNumber ?? null,
      pricingSchemaId: lockedPayload.pricingSchemaId ?? null,
      expectedBasePrice:
        lockedPayload.expectedBasePrice !== undefined && lockedPayload.expectedBasePrice !== null
          ? lockedPayload.expectedBasePrice
          : null,
      hadAttachments: !!(
        lockedPayload.scannerPhoto ||
        lockedPayload.scannedFile ||
        lockedPayload.ticketsImages?.length ||
        lockedPayload.vehicleImages?.length
      ),
      gateId: String(this.auth.getGateId() ?? ''),
      userId: String(this.auth.userName ?? ''),
      createdAtUtc: new Date().toISOString(),
    };
    this.unresolvedSubmissionMeta = meta;
    this.persistUnresolvedSubmission(meta);

    this.ticketsSvc.addTicketV2(lockedPayload).subscribe({
      next: (httpRes) => {
        if (!this.isSameAuthContext(contextKey)) return;
        this.clearUnresolvedSubmission();
        this.pendingClientRequestId = null;
        this.lastSubmittedEntryPayload = null;
        this.entrancePaymentConfirmed = false;
        const locationHeader = httpRes.headers?.get('Location') ?? null;
        this.handleEntryRequestResponse(httpRes.body, locationHeader, httpRes.status, true);
      },
      error: (e) => {
        if (!this.isSameAuthContext(contextKey)) return;
        const codes = this.errorExtractor.extractErrorCodes(e);
        if (
          !lockedPayload.isSubscriber &&
          (codes.includes('BaseQuoteRequired') ||
            codes.includes('BaseQuoteChanged') ||
            codes.includes('EnterPriceSchema.InvalidForEnterTicket') ||
            codes.includes('Configuration.PricingSchema.Missing') ||
            codes.includes('PricingScheme.NotFound') ||
            codes.includes('PricingSchema.NotFound'))
        ) {
          this.selectedPricingSchemaId = '';
          this.entrancePaymentConfirmed = false;
          this.loadParkingCollectionMode();
          this.toast.warn(this.t('base_quote_changed_reload'));
        }

        if (this.isUncertainHttpOutcome(e)) {
          this.submissionGuardState = 'SubmissionOutcomeUnknown';
          this.issuanceUiState = 'Idle';
          this.adding = false;
          this.openGateLoading = false;
          this.openGateError = this.t('entry_submission_outcome_unknown');
          this.toast.warn(this.t('entry_submission_outcome_unknown'));
          this.cdr.markForCheck();
          return;
        }

        // Definitive rejection (e.g. 400/409/422): safe to clear unresolved submission guard
        this.clearUnresolvedSubmission();
        this.pendingClientRequestId = null;
        this.lastSubmittedEntryPayload = null;
        this.handleAddTicketFailure(errorContext, e, vehicleNumber, cardNumber);
      },
    });
  }

  retryTransportSubmit(): void {
    if (this.submissionGuardState !== 'SubmissionOutcomeUnknown') return;

    if (this.unresolvedSubmissionMeta?.kind === 'RetryAttempt') {
      const entryReqId = this.unresolvedSubmissionMeta.entryRequestId;
      const attemptId = this.unresolvedSubmissionMeta.attemptRequestId;
      if (!entryReqId || !attemptId || this.entryRequestRetrying) return;
      this.executeRetryEntryRequest(entryReqId, attemptId);
      return;
    }

    if (!this.lastSubmittedEntryPayload || !this.pendingClientRequestId || this.adding) return;
    this.adding = true;
    this.openGateError = null;
    this.submitEntryRequestPayload(
      { ...this.lastSubmittedEntryPayload, clientRequestId: this.pendingClientRequestId },
      'AddTicket (transport replay) error',
      this.lastSubmittedEntryPayload.vehicleNumber,
      this.lastSubmittedEntryPayload.cardNumber,
    );
  }

  confirmUnresolvedSubmissionVerified(): void {
    if (this.adding || this.entryRequestRetrying) return;
    this.clearUnresolvedSubmission();
    this.pendingClientRequestId = null;
    this.pendingAttemptRequestId = null;
    this.lastSubmittedEntryPayload = null;
    this.openGateError = null;
    this.cdr.markForCheck();
  }

  private getMembershipCardNumber(membership: MembershipCheckResponse): string | null {
    const card =
      membership.cardNumber ??
      (membership.summary as any)?.cardNumber ??
      (membership.summary as any)?.CardNumber ??
      null;

    return card ? String(card).trim() : null;
  }

  private normalizeCardNumber(value: string | undefined | null): string {
    return String(value ?? '')
      .replace(/\s+/g, '')
      .trim()
      .toUpperCase();
  }

  private vehicleIdentityKey(value: string): string {
    return value
      .replace(/\p{White_Space}+/gu, '')
      .replace(/[a-z]/g, (letter) => letter.toUpperCase());
  }

  private resetCardLookupState(): void {
    this.cardMembershipStatus = 'idle';
    this.cardSummary = null;
  }

  private getVehicleImagePayloads(): File[] {
    const files = this.uploadedVehicleImages
      .map((file) => file.file)
      .filter((file): file is File => !!file);

    if (
      this.scannedFile?.file &&
      !this.uploadedVehicleImages.some((file) => file.url === this.scannedFile?.url)
    ) {
      files.push(this.scannedFile.file);
    }

    return Array.from(new Set(files));
  }

  private getScannerPhotoPayload(): File | null {
    for (let i = this.uploadedVehicleImages.length - 1; i >= 0; i--) {
      const attachment = this.uploadedVehicleImages[i];
      if (this.isScannerAttachment(attachment)) {
        return attachment.file;
      }
    }

    const currentPreview = this.scannedFile;
    if (!currentPreview || !this.isScannerAttachment(currentPreview)) return null;
    return currentPreview.file;
  }

  private ensureRequiredScannerPhoto(scannerPhoto: File | null): boolean {
    if (this.gateConnectionInfo?.hasScanner !== true) return true;
    if (scannerPhoto) return true;

    this.toast.warn(this.t('scanner_photo_required'));
    this.adding = false;
    this.cdr.markForCheck();
    return false;
  }

  private revokeImageUrl(file: EntryVehicleImage | null | undefined): void {
    if (file?.url?.startsWith('blob:')) {
      URL.revokeObjectURL(file.url);
    }
  }

  private requestLprPlateFocus(): void {
    this.lprFocusRequest += 1;
    this.cdr.markForCheck();
  }

  private resolveActivePreviewAfterAdd(attachment: EntryVehicleImage): EntryVehicleImage {
    if (this.isImageAttachment(attachment)) {
      return attachment;
    }

    if (this.isImageAttachment(this.scannedFile)) {
      return this.scannedFile;
    }

    return this.findPreferredPreviewAttachment() ?? attachment;
  }

  private findPreferredPreviewAttachment(
    candidates: EntryVehicleImage[] = this.uploadedVehicleImages,
  ): EntryVehicleImage | null {
    const pool = [...candidates, ...this.uploadedVehicleImages];

    for (let i = pool.length - 1; i >= 0; i--) {
      const file = pool[i];
      if (this.isSnapshotAttachment(file) && this.isImageAttachment(file)) {
        return file;
      }
    }

    for (let i = pool.length - 1; i >= 0; i--) {
      const file = pool[i];
      if (this.isImageAttachment(file)) {
        return file;
      }
    }

    return null;
  }

  private isImageAttachment(file: EntryVehicleImage | null | undefined): file is EntryVehicleImage {
    return !!file?.type?.startsWith('image/');
  }

  private isSnapshotAttachment(file: EntryVehicleImage | null | undefined): boolean {
    return file?.source === 'snapshot' || !!file?.name?.startsWith('gate-snapshot-');
  }

  private isScannerAttachment(file: EntryVehicleImage | null | undefined): boolean {
    return file?.source === 'scanner';
  }

  private prepareNewTicketState(): void {
    this.stopEntryRequestPolling();
    // Preserve any unresolved print recovery from the previous ticket in an isolated slot
    if (this.activePrintRecovery) {
      this.previousUnresolvedPrintRecovery = this.activePrintRecovery;
      this.activePrintRecovery = null;
    }
    this.activeIssuanceContextId = generateGateRequestId();
    this.activePrintContext = null;
    this.issuanceUiState = 'CreatingTicket';
    this.issuanceCompletedWithoutPrint = false;
    this.adding = true;
    this.showMissingLprVehicleHint = false;
    this.currentIssuedQr = null;
    this.currentIssuedQrType = null;
    this.lastIssuedTicketId = null;
    this.lastIssuedTicketInfo = null;
    this._lastTicketPrice = null;
    this._lastTicketCreatedAt = null;
    this._cashierCollected = false;
    this.openGateLoading = false;
    this.openGateError = null;
    this.lastOpenGateResponse = null;
    this.activeEntryRequest = null;
    this.entryRequestRetrying = false;
    this.printRetryAvailable = false;
    this.failedPrintJobs = [];
    this.printErrorMessage = null;
    this.pendingAttemptRequestId = null;
  }

  private handleEntryRequestResponse(
    res: EntryRequestResponse | null,
    locationHeader: string | null = null,
    httpStatus?: number,
    allowStartPolling = false,
    expectedGeneration?: number,
  ): void {
    if (!res) {
      this.handleAddTicketFailure('AddTicket returned empty entry request response', res);
      return;
    }

    // Ignore stale responses from previous attempts or superseded polling generations (POL-05)
    if (
      expectedGeneration !== undefined &&
      expectedGeneration !== this.entryRequestPollGeneration
    ) {
      return;
    }
    if (
      this.activeEntryRequest?.entryRequestId &&
      res.entryRequestId &&
      this.activeEntryRequest.entryRequestId === res.entryRequestId &&
      this.activeEntryRequest.operationId &&
      res.operationId &&
      this.activeEntryRequest.operationId !== res.operationId &&
      !allowStartPolling &&
      isEntryRequestInFlight(this.activeEntryRequest) &&
      isEntryRequestFailed(res)
    ) {
      return;
    }

    if (locationHeader) {
      this.lastEntryLocationHeader = locationHeader;
    }

    this.activeEntryRequest = res;
    this.adding = false;
    this.entryRequestRetrying = false;
    this.entryRecoveryError = null;
    this.entryRecoveryAuthRequired = false;

    if (isEntryRequestIssued(res)) {
      this.stopEntryRequestPolling();
      this.clearPersistedEntryRequest();
      this.recoverableEntryRequestRef = null;
      this.entryStatusPanelDismissed = false;
      this.openGateLoading = false;
      this.openGateError = null;
      this.completeIssuedEntryRequest(res);
      this.cdr.markForCheck();
      return;
    }

    if (httpStatus === 202 || isEntryRequestInFlight(res)) {
      this.persistActiveEntryRequest(res);
      this.openGateLoading = true;
      this.openGateError = null;
      this.issuanceUiState = 'AwaitingEntryConfirmation';
      // Separate response processing from polling initialization (Bug #1):
      // Only ensure a single polling lifecycle when not already polling this entryRequestId.
      if (allowStartPolling && res.entryRequestId) {
        this.ensureEntryRequestPolling(res.entryRequestId);
      }
      this.cdr.markForCheck();
      return;
    }

    if (isEntryRequestFailed(res)) {
      this.stopEntryRequestPolling();
      this.openGateLoading = false;
      this.issuanceUiState = 'Idle';
      if (res.retryAllowed || res.paymentConfirmed) {
        this.persistActiveEntryRequest(res);
      } else {
        this.clearPersistedEntryRequest();
      }

      const reason = this.toast.getReasonMessage(
        res.reasonCode,
        res.reasonMessage || this.t('entry_attempt_failed'),
      );
      this.openGateError = reason;

      const failKey = `${res.entryRequestId}:${res.operationId ?? res.status}`;
      if (!this.notifiedFailedEntryOperationIds.has(failKey)) {
        this.notifiedFailedEntryOperationIds.add(failKey);
        if (res.status === 'Unknown') {
          this.toast.warn(reason);
        } else {
          this.toast.error(reason);
        }
      }
      this.cdr.markForCheck();
    }
  }

  private completeIssuedEntryRequest(issued: EntryRequestResponse): void {
    this.uploadedVehicleImages.forEach((file) => this.revokeImageUrl(file));
    if (
      this.scannedFile &&
      !this.uploadedVehicleImages.some((file) => file.url === this.scannedFile?.url)
    ) {
      this.revokeImageUrl(this.scannedFile);
    }
    this.scannedFile = null;
    this.uploadedVehicleImages = [];
    this.selectedPricingSchemaId = '';
    this.showMissingLprVehicleHint = false;
    this.lprMembershipStatus = 'idle';
    this.lprMembershipCardNumber = null;
    this.cancelLprMembershipCheck();
    this.capturedLprPlate = null;
    this.manualLprPlate = '';
    this.cardMembershipStatus = 'idle';
    this.cardNumber = '';
    this.cardSummary = null;
    this.lastCheckedCardNumber = '';

    this.lastIssuedTicketId = issued.ticketId;
    this.lastIssuedTicketInfo = issued.ticketInfo ?? null;
    this.lastIssuedPrice = issued.price ?? issued.paidAmount ?? null;
    this.lastIssuedCreatedAt = issued.createdAt ?? null;
    this.lastIssuedValidExitDate = issued.validExitDate ?? null;
    this.lastIssuedEntryConfirmationStatus = issued.entryConfirmationStatus ?? 'Confirmed';
    this._cashierCollected = !!(issued.isCashierCollected || issued.paymentConfirmed);

    if (issued.vehicleNumber && issued.vehicleNumber.trim().length > 0) {
      this.lastIssuedVehicleNumber = issued.vehicleNumber.trim();
    }

    const normalizedQr = issued.qrCode
      ? this.ticketPrint.normalizeQrImage(issued.qrCode)
      : null;

    if (normalizedQr) {
      this.currentIssuedQr = normalizedQr;
      this.currentIssuedQrType = 'image';
      this.ticketPrint.cacheTicketQr(
        this.lastIssuedTicketId,
        this.lastIssuedTicketInfo,
        normalizedQr,
      );
    } else if (issued.isSubscriber) {
      // Empty QR image is valid for subscriber tickets; never synthesize a visitor QR from TicketId
      this.currentIssuedQr = null;
      this.currentIssuedQrType = null;
    } else {
      const fallbackTicketText = issued.ticketInfo ?? issued.ticketId ?? null;
      this.currentIssuedQr = fallbackTicketText;
      this.currentIssuedQrType = fallbackTicketText ? 'text' : null;
    }

    const dedupeKey = issued.entryRequestId || issued.ticketId || '';
    if (dedupeKey && this.printedEntryRequestIds.has(dedupeKey)) {
      this.loadEntryTicketsForCurrentMode();
      return;
    }
    if (dedupeKey) {
      this.printedEntryRequestIds.add(dedupeKey);
    }

    // Build an immutable print context isolated to this issued ticket
    const contextId = generateGateRequestId();
    this.activeIssuanceContextId = contextId;
    const printContext = this.createIsolatedPrintContext(issued, contextId);
    this.activePrintContext = printContext;

    this.startCoordinatedPostIssuancePrinting(printContext);

    this.loadEntryTicketsForCurrentMode();
  }

  retryActiveEntryRequest(): void {
    const req = this.activeEntryRequest;
    if (!req?.entryRequestId || !req.retryAllowed || this.entryRequestRetrying) return;
    const attemptRequestId = this.pendingAttemptRequestId ?? generateGateRequestId();
    this.executeRetryEntryRequest(req.entryRequestId, attemptRequestId);
  }

  private executeRetryEntryRequest(entryRequestId: string, attemptRequestId: string): void {
    const contextKey = this.currentAuthContextKey();
    this.activeAuthContextKey = contextKey;
    this.stopEntryRequestPolling();
    this.entryRequestRetrying = true;
    this.openGateError = null;
    this.pendingAttemptRequestId = attemptRequestId;
    this.submissionGuardState = 'Submitting';

    const meta = {
      kind: 'RetryAttempt' as const,
      attemptRequestId,
      entryRequestId,
      isSubscriber: !!this.activeEntryRequest?.isSubscriber,
      vehicleNumber: this.activeEntryRequest?.vehicleNumber ?? null,
      cardNumber: this.activeEntryRequest?.cardNumber ?? null,
      pricingSchemaId: null,
      hadAttachments: false,
      gateId: String(this.auth.getGateId() ?? ''),
      userId: String(this.auth.userName ?? ''),
      createdAtUtc: new Date().toISOString(),
    };
    this.unresolvedSubmissionMeta = meta;
    this.persistUnresolvedSubmission(meta);

    this.ticketsSvc.retryEntryRequest(entryRequestId, attemptRequestId).subscribe({
      next: (httpRes) => {
        if (!this.isSameAuthContext(contextKey)) return;
        this.clearUnresolvedSubmission();
        this.pendingAttemptRequestId = null;
        const locationHeader = httpRes.headers?.get('Location') ?? null;
        this.handleEntryRequestResponse(httpRes.body, locationHeader, httpRes.status, true);
      },
      error: (err) => {
        if (!this.isSameAuthContext(contextKey)) return;
        this.entryRequestRetrying = false;
        if (this.isUncertainHttpOutcome(err)) {
          this.submissionGuardState = 'SubmissionOutcomeUnknown';
          this.openGateError = this.t('entry_submission_outcome_unknown');
          this.toast.warn(this.t('entry_submission_outcome_unknown'));
          this.cdr.markForCheck();
          return;
        }
        this.clearUnresolvedSubmission();
        this.pendingAttemptRequestId = null;
        const codes = this.errorExtractor.extractErrorCodes(err);
        const mapped = codes.length
          ? this.toast.getReasonMessage(codes[0], this.errorExtractor.extractErrorMessage(err))
          : this.errorExtractor.extractErrorMessage(err, this.t('entry_attempt_failed'));
        this.openGateError = mapped;
        this.toast.fromProblem(err);
        this.cdr.markForCheck();
      },
    });
  }

  refreshActiveEntryRequest(): void {
    const entryRequestId =
      this.activeEntryRequest?.entryRequestId ?? this.recoverableEntryRequestRef?.entryRequestId;
    if (!entryRequestId) return;

    // Prevent overlapping SignalR / manual refresh requests (Bug #1)
    if (this.manualRefreshSub && !this.manualRefreshSub.closed) {
      return;
    }

    const contextKey = this.currentAuthContextKey();
    const generation = this.entryRequestPollGeneration;
    this.manualRefreshSub = this.ticketsSvc.getEntryRequest(entryRequestId).subscribe({
      next: (res) => {
        if (!this.isSameAuthContext(contextKey)) return;
        const shouldStartPoll = isEntryRequestInFlight(res) && !this.pollingEntryRequestId;
        this.handleEntryRequestResponse(res, null, undefined, shouldStartPoll, generation);
      },
      error: (err) => {
        if (!this.isSameAuthContext(contextKey)) return;
        this.handleRecoveryHttpError(err, this.recoverableEntryRequestRef);
      },
    });
  }

  reprintIssuedTicket(): void {
    if (this.reprintingActive) return;

    if (this.activePrintRecovery) {
      this.executePrintRecoveryRetry(this.activePrintRecovery, false);
      return;
    }

    if (!this.lastIssuedTicketId) return;
    // Bug #4: Retry only failed print jobs if present; never call AddTicket/Attempts/Gate/open
    if (this.failedPrintJobs.length > 0) {
      this.printTicketDocuments(this.failedPrintJobs, {
        context: this.activePrintContext ?? this.buildFallbackPrintContextFromCurrentTicket(),
        isRetry: true,
        isPreviousRecovery: false,
      });
      return;
    }
    this.printTicketDocuments(undefined, {
      context: this.activePrintContext ?? this.buildFallbackPrintContextFromCurrentTicket(),
      isRetry: true,
      isPreviousRecovery: false,
    });
  }

  retryPreviousUnresolvedPrint(): void {
    if (this.reprintingActive || !this.previousUnresolvedPrintRecovery) return;
    this.executePrintRecoveryRetry(this.previousUnresolvedPrintRecovery, true);
  }

  dismissPreviousUnresolvedPrint(): void {
    if (this.reprintingActive) return;
    this.previousUnresolvedPrintRecovery = null;
    if (!this.activePrintRecovery) {
      this.clearPrintRecoveryState();
    }
    this.cdr.markForCheck();
  }

  /**
   * Bug #3: Separates dismissing the UI panel from deleting persisted recovery references.
   * Unresolved paid requests remain recoverable via reopenUnresolvedEntryRequest().
   */
  clearActiveEntryRequest(): void {
    if (this.entryRequestInFlight) return;
    this.stopEntryRequestPolling();

    const isUnresolvedPaid =
      !!this.activeEntryRequest &&
      !isEntryRequestIssued(this.activeEntryRequest) &&
      this.activeEntryRequest.paymentConfirmed;

    if (isUnresolvedPaid) {
      this.entryStatusPanelDismissed = true;
      this.persistActiveEntryRequest(this.activeEntryRequest!);
      this.cdr.markForCheck();
      return;
    }

    this.activeEntryRequest = null;
    this.entryStatusPanelDismissed = false;
    this.entryRecoveryError = null;
    this.openGateError = null;
    this.pendingAttemptRequestId = null;
    this.recoverableEntryRequestRef = null;
    this.clearPersistedEntryRequest();
    this.cdr.markForCheck();
  }

  reopenUnresolvedEntryRequest(): void {
    this.entryStatusPanelDismissed = false;
    if (!this.activeEntryRequest && this.recoverableEntryRequestRef?.entryRequestId) {
      this.recoverPersistedEntryRequest();
    }
    this.cdr.markForCheck();
  }

  /**
   * Bug #1: Single non-overlapping RxJS polling lifecycle per active entry request.
   * Subscription owns BOTH timer and HTTP request via exhaustMap.
   */
  private ensureEntryRequestPolling(entryRequestId: string, intervalMs = 1500, maxAttempts = 45): void {
    if (!entryRequestId) return;
    if (
      this.pollingEntryRequestId === entryRequestId &&
      this.entryRequestPollSub &&
      !this.entryRequestPollSub.closed
    ) {
      return;
    }

    this.stopEntryRequestPolling();
    const generation = ++this.entryRequestPollGeneration;
    const contextKey = this.currentAuthContextKey();
    this.pollingEntryRequestId = entryRequestId;

    this.entryRequestPollSub = timer(intervalMs, intervalMs)
      .pipe(
        take(maxAttempts),
        exhaustMap(() =>
          this.ticketsSvc.getEntryRequest(entryRequestId).pipe(
            catchError(() => of(null)),
          ),
        ),
      )
      .subscribe({
        next: (res) => {
          if (!res) return;
          if (!this.isSameAuthContext(contextKey) || generation !== this.entryRequestPollGeneration) {
            this.stopEntryRequestPolling();
            return;
          }
          // Process response without spawning another polling lifecycle
          this.handleEntryRequestResponse(res, null, undefined, false, generation);
        },
        complete: () => {
          // Monitoring limit reached: preserve activeEntryRequest for explicit read-only refresh
          if (generation === this.entryRequestPollGeneration) {
            this.pollingEntryRequestId = null;
            this.entryRequestPollSub = null;
            this.openGateLoading = false;
            this.cdr.markForCheck();
          }
        },
      });
  }

  private stopEntryRequestPolling(): void {
    this.entryRequestPollGeneration += 1;
    this.pollingEntryRequestId = null;
    if (this.entryRequestPollSub) {
      this.entryRequestPollSub.unsubscribe();
      this.entryRequestPollSub = null;
    }
    if (this.manualRefreshSub) {
      this.manualRefreshSub.unsubscribe();
      this.manualRefreshSub = null;
    }
  }

  private stopAllEntryMonitoring(): void {
    this.stopEntryRequestPolling();
    this.stopAutomaticEntryPolling();
  }

  // =======================
  // Bug #5: Independent Automatic Visitor Entry Monitoring
  // =======================
  private inspectAutomaticEntryRequest(entryRequestId: string): void {
    if (!entryRequestId) return;
    if (
      this.activeEntryRequest?.entryRequestId &&
      String(this.activeEntryRequest.entryRequestId).toLowerCase() ===
        String(entryRequestId).toLowerCase()
    ) {
      this.refreshActiveEntryRequest();
      return;
    }
    if (this.automaticRefreshSub && !this.automaticRefreshSub.closed) {
      return;
    }

    const contextKey = this.currentAuthContextKey();
    const generation = this.automaticPollGeneration;
    this.automaticRefreshSub = this.ticketsSvc.getEntryRequest(entryRequestId).subscribe({
      next: (res) => {
        if (!this.isSameAuthContext(contextKey)) return;
        if (!res.isAutomatic) return;
        this.applyAutomaticEntryRequestResponse(res, true, generation);
      },
      error: () => {
        // Non-blocking for manual cashier flow
      },
    });
  }

  private applyAutomaticEntryRequestResponse(
    res: EntryRequestResponse,
    allowStartPolling: boolean,
    expectedGeneration?: number,
  ): void {
    if (expectedGeneration !== undefined && expectedGeneration !== this.automaticPollGeneration) {
      return;
    }

    this.automaticEntryRequest = res;
    this.automaticEntryRetrying = false;

    if (isEntryRequestIssued(res)) {
      this.stopAutomaticEntryPolling();
      this.loadEntryTicketsForCurrentMode();
      this.cdr.markForCheck();
      return;
    }

    if (isEntryRequestInFlight(res)) {
      if (allowStartPolling && res.entryRequestId) {
        this.ensureAutomaticEntryPolling(res.entryRequestId);
      }
      this.cdr.markForCheck();
      return;
    }

    if (isEntryRequestFailed(res)) {
      this.stopAutomaticEntryPolling();
      const reason = this.toast.getReasonMessage(
        res.reasonCode,
        res.reasonMessage || this.t('entry_attempt_failed'),
      );
      const failKey = `auto:${res.entryRequestId}:${res.operationId ?? res.status}`;
      if (!this.notifiedFailedEntryOperationIds.has(failKey)) {
        this.notifiedFailedEntryOperationIds.add(failKey);
        this.toast.warn(`${this.t('entry_auto_title')}: ${reason}`);
      }
      this.cdr.markForCheck();
    }
  }

  private ensureAutomaticEntryPolling(entryRequestId: string, intervalMs = 1500, maxAttempts = 45): void {
    if (!entryRequestId) return;
    if (
      this.automaticPollingEntryRequestId === entryRequestId &&
      this.automaticEntryPollSub &&
      !this.automaticEntryPollSub.closed
    ) {
      return;
    }

    this.stopAutomaticEntryPolling();
    const generation = ++this.automaticPollGeneration;
    const contextKey = this.currentAuthContextKey();
    this.automaticPollingEntryRequestId = entryRequestId;

    this.automaticEntryPollSub = timer(intervalMs, intervalMs)
      .pipe(
        take(maxAttempts),
        exhaustMap(() =>
          this.ticketsSvc.getEntryRequest(entryRequestId).pipe(
            catchError(() => of(null)),
          ),
        ),
      )
      .subscribe({
        next: (res) => {
          if (!res) return;
          if (!this.isSameAuthContext(contextKey) || generation !== this.automaticPollGeneration) {
            this.stopAutomaticEntryPolling();
            return;
          }
          this.applyAutomaticEntryRequestResponse(res, false, generation);
        },
        complete: () => {
          if (generation === this.automaticPollGeneration) {
            this.automaticPollingEntryRequestId = null;
            this.automaticEntryPollSub = null;
            this.cdr.markForCheck();
          }
        },
      });
  }

  private stopAutomaticEntryPolling(): void {
    this.automaticPollGeneration += 1;
    this.automaticPollingEntryRequestId = null;
    if (this.automaticEntryPollSub) {
      this.automaticEntryPollSub.unsubscribe();
      this.automaticEntryPollSub = null;
    }
    if (this.automaticRefreshSub) {
      this.automaticRefreshSub.unsubscribe();
      this.automaticRefreshSub = null;
    }
  }

  refreshAutomaticEntryRequest(): void {
    const id = this.automaticEntryRequest?.entryRequestId;
    if (!id) return;
    this.inspectAutomaticEntryRequest(id);
  }

  retryAutomaticEntryRequest(): void {
    const req = this.automaticEntryRequest;
    if (!req?.entryRequestId || !req.retryAllowed || this.automaticEntryRetrying) return;
    const contextKey = this.currentAuthContextKey();
    const attemptRequestId = this.pendingAutomaticAttemptRequestId ?? generateGateRequestId();
    this.pendingAutomaticAttemptRequestId = attemptRequestId;
    this.automaticEntryRetrying = true;

    this.ticketsSvc.retryEntryRequest(req.entryRequestId, attemptRequestId).subscribe({
      next: (httpRes) => {
        if (!this.isSameAuthContext(contextKey)) return;
        this.pendingAutomaticAttemptRequestId = null;
        if (httpRes.body) {
          this.applyAutomaticEntryRequestResponse(httpRes.body, true);
        }
      },
      error: (err) => {
        if (!this.isSameAuthContext(contextKey)) return;
        this.automaticEntryRetrying = false;
        if (!this.isUncertainHttpOutcome(err)) {
          this.pendingAutomaticAttemptRequestId = null;
        }
        this.toast.fromProblem(err);
        this.cdr.markForCheck();
      },
    });
  }

  dismissAutomaticEntryRequest(): void {
    if (isEntryRequestInFlight(this.automaticEntryRequest)) return;
    this.stopAutomaticEntryPolling();
    this.automaticEntryRequest = null;
    this.pendingAutomaticAttemptRequestId = null;
    this.cdr.markForCheck();
  }

  // =======================
  // Auth Context & Persisted Recovery Helpers (Bugs #2, #3, #4)
  // =======================
  private currentAuthContextKey(): string {
    return `${String(this.auth.getGateId() ?? '')}::${String(this.auth.userName ?? '')}`;
  }

  private isSameAuthContext(expectedKey: string): boolean {
    return !expectedKey || this.currentAuthContextKey() === expectedKey;
  }

  private persistActiveEntryRequest(res: EntryRequestResponse): void {
    if (!res.entryRequestId || typeof sessionStorage === 'undefined') return;
    try {
      const ref = {
        entryRequestId: res.entryRequestId,
        operationId: res.operationId,
        paymentConfirmed: !!res.paymentConfirmed,
        paidAmount: Number(res.paidAmount ?? 0),
        gateId: String(this.auth.getGateId() ?? ''),
        userId: String(this.auth.userName ?? ''),
      };
      this.recoverableEntryRequestRef = ref;
      sessionStorage.setItem(this.entryRequestStorageKey, JSON.stringify(ref));
    } catch {
      // Ignore storage quota/availability errors
    }
  }

  private clearPersistedEntryRequest(): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.removeItem(this.entryRequestStorageKey);
    } catch {
      // Ignore
    }
  }

  private persistUnresolvedSubmission(meta: NonNullable<TicketComponent['unresolvedSubmissionMeta']>): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.setItem(this.unresolvedSubmissionStorageKey, JSON.stringify(meta));
    } catch {
      // Ignore
    }
  }

  private clearUnresolvedSubmission(): void {
    this.submissionGuardState = 'Idle';
    this.unresolvedSubmissionMeta = null;
    if (typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.removeItem(this.unresolvedSubmissionStorageKey);
    } catch {
      // Ignore
    }
  }

  private recoverUnresolvedSubmissionState(): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      const raw = sessionStorage.getItem(this.unresolvedSubmissionStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const currentGateId = String(this.auth.getGateId() ?? '');
      const currentUserId = String(this.auth.userName ?? '');
      if (
        (parsed.gateId && currentGateId && parsed.gateId !== currentGateId) ||
        (parsed.userId && currentUserId && parsed.userId !== currentUserId)
      ) {
        return;
      }

      this.unresolvedSubmissionMeta = parsed;
      this.submissionGuardState = 'SubmissionOutcomeUnknown';
      this.pendingClientRequestId = parsed.clientRequestId ?? null;
      this.pendingAttemptRequestId = parsed.attemptRequestId ?? null;

      if (parsed.kind === 'RetryAttempt' && parsed.entryRequestId) {
        const contextKey = this.currentAuthContextKey();
        this.ticketsSvc.getEntryRequest(String(parsed.entryRequestId)).subscribe({
          next: (res) => {
            if (!this.isSameAuthContext(contextKey)) return;
            if (isEntryRequestIssued(res) || isEntryRequestInFlight(res)) {
              this.clearUnresolvedSubmission();
            }
            this.handleEntryRequestResponse(res, null, undefined, isEntryRequestInFlight(res));
          },
          error: () => {
            // Preserve SubmissionOutcomeUnknown state on temporary failure
          },
        });
      }
      this.cdr.markForCheck();
    } catch {
      this.clearUnresolvedSubmission();
    }
  }

  recoverPersistedEntryRequest(): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      const raw = sessionStorage.getItem(this.entryRequestStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const currentGateId = String(this.auth.getGateId() ?? '');
      const currentUserId = String(this.auth.userName ?? '');
      if (
        !parsed?.entryRequestId ||
        (parsed.gateId && currentGateId && parsed.gateId !== currentGateId) ||
        (parsed.userId && currentUserId && parsed.userId !== currentUserId)
      ) {
        return;
      }

      this.recoverableEntryRequestRef = {
        entryRequestId: String(parsed.entryRequestId),
        operationId: parsed.operationId ?? null,
        paymentConfirmed: !!parsed.paymentConfirmed,
        paidAmount: Number(parsed.paidAmount ?? 0),
        gateId: String(parsed.gateId ?? ''),
        userId: String(parsed.userId ?? ''),
      };

      const contextKey = this.currentAuthContextKey();
      // Recover authoritative state only — never trigger a physical retry automatically
      this.ticketsSvc.getEntryRequest(String(parsed.entryRequestId)).subscribe({
        next: (res) => {
          if (!this.isSameAuthContext(contextKey)) return;
          this.handleEntryRequestResponse(res, null, undefined, isEntryRequestInFlight(res));
        },
        error: (err) => {
          if (!this.isSameAuthContext(contextKey)) return;
          this.handleRecoveryHttpError(err, this.recoverableEntryRequestRef);
        },
      });
    } catch {
      // Malformed JSON only
      this.clearPersistedEntryRequest();
    }
  }

  /**
   * Bug #3: Classifies recovery HTTP failures and preserves references on temporary outages.
   */
  private handleRecoveryHttpError(
    err: any,
    ref: TicketComponent['recoverableEntryRequestRef'],
  ): void {
    const status = err?.status;
    this.entryRecoveryAuthRequired = false;

    if (status === 0 || status === 500 || status === 502 || status === 503 || status === 504) {
      // Preserve persisted reference and allow recovery when connectivity returns
      this.entryRecoveryError = this.t('entry_recovery_temp_error');
      this.toast.warn(this.entryRecoveryError);
      this.cdr.markForCheck();
      return;
    }

    if (status === 401) {
      this.entryRecoveryAuthRequired = true;
      this.entryRecoveryError = this.t('entry_recovery_auth_required');
      this.toast.warn(this.entryRecoveryError);
      this.cdr.markForCheck();
      return;
    }

    if (status === 403) {
      // Prevent unauthorized access — do not display private data
      this.activeEntryRequest = null;
      this.entryRecoveryError = this.t('entry_recovery_forbidden');
      this.toast.error(this.entryRecoveryError);
      this.cdr.markForCheck();
      return;
    }

    if (status === 404) {
      // Do not interpret 404 as proof payment never existed; display mismatch warning
      this.entryRecoveryError = this.t('entry_recovery_not_found');
      if (!ref?.paymentConfirmed) {
        this.clearPersistedEntryRequest();
      }
      this.toast.warn(this.entryRecoveryError);
      this.cdr.markForCheck();
      return;
    }

    this.entryRecoveryError = this.t('entry_recovery_temp_error');
    this.cdr.markForCheck();
  }

  private persistPrintRecoveryState(
    context: IsolatedTicketPrintContext,
    opts: {
      inProgress: boolean;
      outcomeState: 'PrintFailed' | 'PartialPrintFailure' | 'PrintOutcomeUnknown';
      pendingDocumentKinds: PrintDocumentKind[];
      failedJobNames: string[];
      preparationIssues: PrintPreparationIssue[];
      message: string;
    },
  ): void {
    if (typeof sessionStorage === 'undefined' || !context.ticketId) return;
    try {
      const ref = {
        ticketId: context.ticketId,
        ticketInfo: context.ticketInfo,
        vehicleNumber: context.vehicleNumber,
        price: context.price,
        createdAt: context.createdAt,
        isSubscriber: context.isSubscriber,
        gateNumber: context.gateNumber,
        isExitGate: context.isExitGate,
        qrPrinterName: context.qrPrinterName,
        receiptPrinterName: context.receiptPrinterName,
        printQrRequired: context.printQrRequired,
        printReceiptRequired: context.printReceiptRequired,
        inProgress: opts.inProgress,
        outcomeState: opts.outcomeState,
        pendingDocumentKinds: opts.pendingDocumentKinds,
        failedJobNames: opts.failedJobNames,
        preparationIssues: opts.preparationIssues,
        message: opts.message,
        gateId: String(this.auth.getGateId() ?? ''),
        userId: String(this.auth.userName ?? ''),
      };
      sessionStorage.setItem(this.printRecoveryStorageKey, JSON.stringify(ref));
    } catch {
      // Ignore
    }
  }

  private clearPrintRecoveryState(): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      sessionStorage.removeItem(this.printRecoveryStorageKey);
    } catch {
      // Ignore
    }
  }

  private recoverPersistedPrintState(): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
      const raw = sessionStorage.getItem(this.printRecoveryStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const currentGateId = String(this.auth.getGateId() ?? '');
      const currentUserId = String(this.auth.userName ?? '');
      if (
        !parsed?.ticketId ||
        (parsed.gateId && currentGateId && parsed.gateId !== currentGateId) ||
        (parsed.userId && currentUserId && parsed.userId !== currentUserId)
      ) {
        return;
      }

      this.lastIssuedTicketId = parsed.ticketId;
      this.lastIssuedTicketInfo = parsed.ticketInfo ?? null;
      this.lastIssuedVehicleNumber = parsed.vehicleNumber ?? null;
      this.lastIssuedPrice = parsed.price ?? null;
      this.lastIssuedCreatedAt = parsed.createdAt ?? null;
      const cachedQr = this.ticketPrint.getCachedTicketQr(parsed.ticketId, parsed.ticketInfo);
      if (cachedQr) {
        this.currentIssuedQr = cachedQr;
        this.currentIssuedQrType = 'image';
      }

      const pendingKinds: PrintDocumentKind[] = Array.isArray(parsed.pendingDocumentKinds)
        ? parsed.pendingDocumentKinds.filter(
            (k: unknown): k is PrintDocumentKind => k === 'qr' || k === 'receipt',
          )
        : [];
      const prepIssues: PrintPreparationIssue[] = Array.isArray(parsed.preparationIssues)
        ? parsed.preparationIssues
        : [];

      // Refresh during in-flight printing is classified conservatively as PrintOutcomeUnknown
      const recoveredState: 'PrintFailed' | 'PartialPrintFailure' | 'PrintOutcomeUnknown' =
        parsed.inProgress === true || parsed.outcomeState === 'PrintOutcomeUnknown'
          ? 'PrintOutcomeUnknown'
          : parsed.outcomeState === 'PartialPrintFailure'
            ? 'PartialPrintFailure'
            : 'PrintFailed';

      const recoveredMessage =
        recoveredState === 'PrintOutcomeUnknown'
          ? this.t('issuance_toast_print_unknown')
          : recoveredState === 'PartialPrintFailure'
            ? this.t('issuance_state_partial_print_failed')
            : typeof parsed.message === 'string' && parsed.message.trim()
              ? parsed.message
              : this.t('issuance_toast_print_failed');

      const contextId = generateGateRequestId();
      this.activeIssuanceContextId = contextId;
      const recoveredContext: IsolatedTicketPrintContext = {
        contextId,
        entryRequestId: null,
        ticketId: parsed.ticketId,
        ticketInfo: parsed.ticketInfo ?? null,
        vehicleNumber: parsed.vehicleNumber ?? null,
        price: parsed.price ?? null,
        createdAt: parsed.createdAt ?? null,
        isSubscriber: !!parsed.isSubscriber,
        qrData: cachedQr ?? null,
        qrType: cachedQr ? 'image' : null,
        gateNumber: parsed.gateNumber ?? this.gatePeripheral?.gateNumber ?? '---',
        isExitGate: !!parsed.isExitGate,
        qrPrinterName: parsed.qrPrinterName ?? this.gateConnectionInfo?.qrPrinterName?.trim() ?? null,
        receiptPrinterName:
          parsed.receiptPrinterName ?? this.gateConnectionInfo?.receiptPrinterName?.trim() ?? null,
        printQrRequired:
          typeof parsed.printQrRequired === 'boolean'
            ? parsed.printQrRequired
            : pendingKinds.includes('qr'),
        printReceiptRequired:
          typeof parsed.printReceiptRequired === 'boolean'
            ? parsed.printReceiptRequired
            : pendingKinds.includes('receipt'),
      };

      this.activePrintContext = recoveredContext;
      this.activePrintRecovery = {
        context: recoveredContext,
        retryJobs: [],
        pendingDocumentKinds: pendingKinds,
        succeededJobNames: [],
        outcomeState: recoveredState,
        message: recoveredMessage,
        preparationIssues: prepIssues,
      };
      this.issuanceUiState = recoveredState;
      this.printRetryAvailable = true;
      this.printErrorMessage = recoveredMessage;
      this.cdr.markForCheck();
    } catch {
      this.clearPrintRecoveryState();
    }
  }

  private handleDashboardTicketAdded(event: {
    ticketId: string | number;
    entryRequestId?: string | null;
    isAutomatic?: boolean;
    gateId?: string;
  }): void {
    const ticketKey = String(event?.ticketId ?? '').trim();
    if (ticketKey && this.seenTicketAddedIds.has(ticketKey)) {
      return;
    }
    if (ticketKey) {
      this.seenTicketAddedIds.add(ticketKey);
    }

    const currentGateId = String(this.auth.getGateId() ?? '');
    if (event?.gateId && currentGateId && String(event.gateId) !== currentGateId) {
      return;
    }

    if (
      event?.entryRequestId &&
      this.activeEntryRequest?.entryRequestId &&
      String(event.entryRequestId).toLowerCase() ===
        String(this.activeEntryRequest.entryRequestId).toLowerCase()
    ) {
      this.refreshActiveEntryRequest();
      return;
    }

    if (
      event?.entryRequestId &&
      this.automaticEntryRequest?.entryRequestId &&
      String(event.entryRequestId).toLowerCase() ===
        String(this.automaticEntryRequest.entryRequestId).toLowerCase()
    ) {
      this.refreshAutomaticEntryRequest();
      return;
    }

    // Refresh entry tickets list for automatic visitor entries (including null vehicle number)
    this.loadEntryTicketsForCurrentMode();
  }

  private handleAddTicketFailure(
    context: string,
    err: any,
    vehicleNumber?: string | null,
    cardNumber?: string | null,
  ): void {
    console.error(context, err);

    const message = this.errorExtractor.extractErrorMessage(err, this.t('create_ticket_failed'));

    this.currentIssuedQr = null;
    this.currentIssuedQrType = null;
    this.lastIssuedTicketId = null;
    this.lastIssuedTicketInfo = null;
    this.lastIssuedPrice = null;
    this.lastIssuedCreatedAt = null;
    this._cashierCollected = false;
    this.collectingCashierCash = false;
    this.openGateLoading = false;
    this.lastOpenGateResponse = null;
    this.openGateError = message;
    this.adding = false;
    this.issuanceUiState = 'Idle';

    if (vehicleNumber) {
      this.autoCreatedLprVehicleNumbers.delete(this.vehicleIdentityKey(vehicleNumber));
    }
    if (cardNumber) {
      this.autoCreatedCardNumbers.delete(this.normalizeCardNumber(cardNumber));
    }

    if (this.lprMembershipStatus === 'subscriber') {
      this.lprMembershipStatus = 'error';
    }

    if (this.cardMembershipStatus === 'member' || this.cardMembershipStatus === 'checking') {
      this.cardMembershipStatus = 'error';
    }

    if (this.isMissingVehicleNumberError(message)) {
      this.showMissingLprVehicleHint = true;
      this.requestLprPlateFocus();
    }

    this.toast.error(message);
  }

  private isMissingVehicleNumberError(message: string): boolean {
    const normalized = String(message ?? '').toLowerCase();
    return (
      normalized.includes('vehicle number') ||
      normalized.includes('vehicle is required') ||
      normalized.includes('plate') ||
      normalized.includes('رقم المركبة') ||
      normalized.includes('رقم السيارة')
    );
  }

  retryOpenGate(): void {
    // PR #10: If an active EntryRequest exists, never call Gate/open — use EntryRequest status/retry API
    if (this.activeEntryRequest?.entryRequestId) {
      if (isEntryRequestInFlight(this.activeEntryRequest)) {
        this.refreshActiveEntryRequest();
      } else if (this.activeEntryRequest.retryAllowed) {
        this.retryActiveEntryRequest();
      }
      return;
    }

    const current = this.lastOpenGateResponse;

    // Legacy historical pending ticket recovery path
    if (current?.operationId && isInFlightGateOperationStatus(current.status)) {
      this.openGateLoading = true;
      this.gateOperationStore.refreshOperation(current.operationId).subscribe({
        next: (refreshed) => {
          if (refreshed) {
            this.applyEntryGateOperation(refreshed);
          }
        },
        complete: () => {
          this.openGateLoading = false;
        },
      });
      return;
    }

    // Legacy historical pending ticket only (requires existing ticketId)
    if (this.lastIssuedTicketId && this.lastIssuedEntryConfirmationStatus === 'Pending') {
      this.openGateAfterTicketCreate();
    }
  }

  private openGateAfterTicketCreate(): void {
    const controllerId = this.gatePeripheralFacade.controlId(this.gateConnectionInfo);
    const ticketId = this.lastIssuedTicketId ? String(this.lastIssuedTicketId).trim() : '';

    if (!controllerId || !ticketId) {
      this.openGateError = this.t('open_gate_failed');
      this.toast.warn(this.t('open_gate_failed'));
      return;
    }

    this.openGateLoading = true;
    this.openGateError = null;
    this.lastOpenGateResponse = null;

    this.gateOperationSvc
      .openGate({
        controllerId,
        ticketId,
        operationType: 'Entry',
        requestId: generateGateRequestId(),
      })
      .subscribe({
        next: (httpRes) => {
          if (httpRes.body) {
            const op = this.gateOperationStore.upsertOperation(httpRes.body, true);
            this.applyEntryGateOperation(op, httpRes.status);
          }
        },
        error: (err) => {
          console.error('OpenGate error', err);
          // Retain original TicketId, payment, and QR — never re-issue ticket
          this.openGateError = this.errorExtractor.extractErrorMessage(
            err,
            this.t('open_gate_failed'),
          );
          this.toast.error(this.openGateError);
        },
        complete: () => {
          this.openGateLoading = false;
        },
      });
  }

  private handleEntryGateOperationUpdate(op: GateOperationResponse): void {
    // Do not interpret Manual / Exit / B2 Button Lock operations as ticket issuance
    if (op.operationType !== 'Entry') return;

    const currentGateId = String(this.auth.getGateId() ?? '');
    if (op.gateId && currentGateId && String(op.gateId).toLowerCase() !== currentGateId.toLowerCase()) {
      return;
    }

    // PR #10: If this gate operation belongs to the active manual EntryRequest, refresh authoritative state
    const activeReq = this.activeEntryRequest;
    if (
      activeReq?.entryRequestId &&
      ((op.entryRequestId &&
        String(op.entryRequestId).toLowerCase() ===
          String(activeReq.entryRequestId).toLowerCase()) ||
        (activeReq.operationId &&
          String(op.operationId).toLowerCase() === String(activeReq.operationId).toLowerCase()))
    ) {
      this.refreshActiveEntryRequest();
      return;
    }

    // Bug #5: Recognize same-gate automatic visitor entry operations carrying entryRequestId
    if (op.entryRequestId) {
      const opStateKey = `${op.operationId}:${op.status}`;
      if (this.seenAutomaticOpStates.has(opStateKey)) {
        return;
      }
      this.seenAutomaticOpStates.add(opStateKey);
      this.inspectAutomaticEntryRequest(op.entryRequestId);
      return;
    }

    const matchesCurrentOp =
      this.lastOpenGateResponse?.operationId &&
      this.lastOpenGateResponse.operationId === op.operationId;
    const matchesCurrentTicket =
      this.lastIssuedTicketId &&
      op.ticketId &&
      String(this.lastIssuedTicketId).toLowerCase() === String(op.ticketId).toLowerCase();

    if (!matchesCurrentOp && !matchesCurrentTicket) return;

    this.applyEntryGateOperation(op);
    this.cdr.markForCheck();
  }

  private applyEntryGateOperation(op: GateOperationResponse, httpStatus?: number): void {
    this.lastOpenGateResponse = op;

    if (op.status === 'Completed') {
      this.openGateError = null;
      this.lastIssuedEntryConfirmationStatus = 'Confirmed';
      if (!this.confirmedEntryOperationIds.has(op.operationId)) {
        this.confirmedEntryOperationIds.add(op.operationId);
        this.toast.success(
          this.i18n.current === 'ar' ? 'تم تأكيد الدخول بنجاح' : 'Entry confirmed',
        );
        this.loadEntryTicketsForCurrentMode();
      }
      return;
    }

    if (httpStatus === 202 || isInFlightGateOperationStatus(op.status)) {
      this.openGateError = null;
      this.lastIssuedEntryConfirmationStatus = 'Pending';
      this.gateOperationStore.startPolling(op.operationId);
      return;
    }

    if (isFailedGateOperationStatus(op.status)) {
      this.gateOperationStore.stopPolling(op.operationId);
      this.openGateLoading = false;
      this.openGateError =
        op.status === 'TimedOut'
          ? this.i18n.current === 'ar'
            ? 'انتهت مهلة انتظار البوابة — يمكنك المحاولة مرة أخرى'
            : 'Gate command timed out — you can try again'
          : this.i18n.current === 'ar'
            ? 'فشل تنفيذ أمر فتح البوابة'
            : 'Gate execution failed';
      this.toast.error(this.openGateError);
      return;
    }

    if (isUncertainGateOutcome(op.status)) {
      this.openGateError =
        this.i18n.current === 'ar'
          ? 'حالة تنفيذ أمر البوابة غير معروفة'
          : 'Gate execution outcome unknown';
      this.toast.warn(this.openGateError);
    }
  }

  // =======================
  // Printing
  // =======================
  private createIsolatedPrintContext(
    issued: EntryRequestResponse,
    contextId: string,
  ): IsolatedTicketPrintContext {
    const isSubscriber = !!issued.isSubscriber;
    return {
      contextId,
      entryRequestId: issued.entryRequestId ?? null,
      ticketId: this.lastIssuedTicketId ?? issued.ticketId ?? 'unknown',
      ticketInfo: this.lastIssuedTicketInfo,
      vehicleNumber: this.lastIssuedVehicleNumber,
      price: this.lastIssuedPrice,
      createdAt: this.lastIssuedCreatedAt,
      isSubscriber,
      qrData: this.currentIssuedQr,
      qrType: this.currentIssuedQrType,
      gateNumber: this.gatePeripheral?.gateNumber ?? '---',
      isExitGate: this.gatePeripheral?.gateType === GateType.Exit,
      qrPrinterName: this.gateConnectionInfo?.qrPrinterName?.trim() || null,
      receiptPrinterName: this.gateConnectionInfo?.receiptPrinterName?.trim() || null,
      printQrRequired: !isSubscriber && this.printQrEnabled,
      printReceiptRequired: this.printReceiptEnabled,
    };
  }

  private buildFallbackPrintContextFromCurrentTicket(): IsolatedTicketPrintContext {
    const contextId = this.activeIssuanceContextId ?? generateGateRequestId();
    const isSubscriber = !!this.activeEntryRequest?.isSubscriber;
    return {
      contextId,
      entryRequestId: this.activeEntryRequest?.entryRequestId ?? null,
      ticketId: this.lastIssuedTicketId ?? 'unknown',
      ticketInfo: this.lastIssuedTicketInfo,
      vehicleNumber: this.lastIssuedVehicleNumber,
      price: this.lastIssuedPrice,
      createdAt: this.lastIssuedCreatedAt,
      isSubscriber,
      qrData: this.currentIssuedQr,
      qrType: this.currentIssuedQrType,
      gateNumber: this.gatePeripheral?.gateNumber ?? '---',
      isExitGate: this.gatePeripheral?.gateType === GateType.Exit,
      qrPrinterName: this.gateConnectionInfo?.qrPrinterName?.trim() || null,
      receiptPrinterName: this.gateConnectionInfo?.receiptPrinterName?.trim() || null,
      printQrRequired: !isSubscriber && this.printQrEnabled,
      printReceiptRequired: this.printReceiptEnabled,
    };
  }

  private evaluatePreparationIssues(
    context: IsolatedTicketPrintContext,
    kindsFilter?: PrintDocumentKind[],
  ): PrintPreparationIssue[] {
    const issues: PrintPreparationIssue[] = [];
    const checkQr = context.printQrRequired && (!kindsFilter || kindsFilter.includes('qr'));
    const checkReceipt =
      context.printReceiptRequired && (!kindsFilter || kindsFilter.includes('receipt'));

    if (checkQr) {
      if (!context.qrPrinterName) {
        issues.push('missing_qr_printer');
      } else if (!context.qrData || context.qrType !== 'image') {
        issues.push('invalid_qr_data');
      }
    }

    if (checkReceipt && !context.receiptPrinterName) {
      issues.push('missing_receipt_printer');
    }

    return issues;
  }

  private formatPreparationIssueMessage(issues: PrintPreparationIssue[]): string {
    if (issues.includes('invalid_qr_data')) {
      return this.t('issuance_print_qr_invalid');
    }
    if (issues.includes('missing_qr_printer') || issues.includes('missing_receipt_printer')) {
      return this.t('issuance_print_config_missing');
    }
    return this.t('issuance_toast_print_failed');
  }

  private inferJobKind(job: LocalPrintJobRequest): PrintDocumentKind {
    return /^QR-/i.test(job.jobName || '') ? 'qr' : 'receipt';
  }

  private resolveJobOutcome(result: PrintJobExecutionResult): PrintJobOutcome {
    if (result.success) return 'succeeded';
    if (result.outcome === 'unknown' || result.outcome === 'failed') {
      return result.outcome;
    }
    if (result.outcomeUncertain === true) {
      return 'unknown';
    }
    if (result.error !== undefined && result.error !== null) {
      return classifyPrintError(result.error).outcome;
    }
    return 'failed';
  }

  private buildJobsFromContext(
    context: IsolatedTicketPrintContext,
    kindsFilter?: PrintDocumentKind[],
  ): LocalPrintJobRequest[] {
    const printQrEnabled =
      context.printQrRequired && (!kindsFilter || kindsFilter.includes('qr'));
    const printReceiptEnabled =
      context.printReceiptRequired && (!kindsFilter || kindsFilter.includes('receipt'));

    return this.ticketPrint.buildEntryIssuedTicketJobs({
      printQrEnabled,
      printReceiptEnabled,
      currentIssuedQr: context.qrData,
      currentIssuedQrType: context.qrType,
      lastIssuedTicketId: context.ticketId,
      lastIssuedTicketInfo: context.ticketInfo,
      lastIssuedVehicleNumber: context.vehicleNumber,
      lastIssuedPrice: context.price,
      lastIssuedCreatedAt: context.createdAt,
      gateNumber: context.gateNumber,
      isExitGate: context.isExitGate,
      qrPrinterName: context.qrPrinterName,
      receiptPrinterName: context.receiptPrinterName,
    });
  }

  private startCoordinatedPostIssuancePrinting(context: IsolatedTicketPrintContext): void {
    const anyPrintingRequired = context.printQrRequired || context.printReceiptRequired;

    // 6.4: Printing intentionally disabled or subscriber without required documents -> immediate success
    if (!anyPrintingRequired) {
      this.issuanceUiState = 'Completed';
      this.issuanceCompletedWithoutPrint = true;
      this.failedPrintJobs = [];
      this.printRetryAvailable = false;
      this.printErrorMessage = null;
      this.activePrintRecovery = null;
      this.clearPrintRecoveryState();
      this.toast.success(this.t('issuance_state_completed_no_print'));
      this.cdr.markForCheck();
      return;
    }

    // Transition immediately to PreparingPrint (no artificial delay)
    this.issuanceUiState = 'PreparingPrint';
    this.issuanceCompletedWithoutPrint = false;
    this.cdr.markForCheck();

    const prepIssues = this.evaluatePreparationIssues(context);
    const jobs = this.buildJobsFromContext(context);

    // Required printing cannot be constructed (missing printer config or invalid required QR data)
    if (!jobs.length) {
      const warningMessage = this.formatPreparationIssueMessage(prepIssues);
      const pendingKinds: PrintDocumentKind[] = [];
      if (context.printQrRequired) pendingKinds.push('qr');
      if (context.printReceiptRequired) pendingKinds.push('receipt');

      const recovery: PrintRecoveryRecord = {
        context,
        retryJobs: [],
        pendingDocumentKinds: pendingKinds,
        succeededJobNames: [],
        outcomeState: 'PrintFailed',
        message: warningMessage,
        preparationIssues: prepIssues,
      };
      this.activePrintRecovery = recovery;
      this.failedPrintJobs = [];
      this.printRetryAvailable = true;
      this.printErrorMessage = warningMessage;
      this.issuanceUiState = 'PrintFailed';
      this.persistPrintRecoveryState(context, {
        inProgress: false,
        outcomeState: 'PrintFailed',
        pendingDocumentKinds: pendingKinds,
        failedJobNames: [],
        preparationIssues: prepIssues,
        message: warningMessage,
      });
      this.toast.warn(warningMessage);
      this.cdr.markForCheck();
      return;
    }

    this.printTicketDocuments(jobs, {
      context,
      isRetry: false,
      isPreviousRecovery: false,
      preparationIssues: prepIssues,
    });
  }

  private executePrintRecoveryRetry(
    record: PrintRecoveryRecord,
    isPreviousRecovery: boolean,
  ): void {
    // Refresh only printer names from current gateConnectionInfo if originally missing;
    // never alter original ticketId, ticketInfo, QR data, price, or createdAt.
    const refreshedContext: IsolatedTicketPrintContext = {
      ...record.context,
      qrPrinterName:
        record.context.qrPrinterName ?? this.gateConnectionInfo?.qrPrinterName?.trim() ?? null,
      receiptPrinterName:
        record.context.receiptPrinterName ??
        this.gateConnectionInfo?.receiptPrinterName?.trim() ??
        null,
    };

    const kindsFilter =
      record.pendingDocumentKinds.length > 0 ? record.pendingDocumentKinds : undefined;

    let jobsToSubmit = record.retryJobs;
    let prepIssues: PrintPreparationIssue[] = [];

    if (!jobsToSubmit.length) {
      prepIssues = this.evaluatePreparationIssues(refreshedContext, kindsFilter);
      jobsToSubmit = this.buildJobsFromContext(refreshedContext, kindsFilter);
    }

    if (!jobsToSubmit.length) {
      const warningMessage = this.formatPreparationIssueMessage(
        prepIssues.length ? prepIssues : record.preparationIssues,
      );
      this.toast.warn(warningMessage);
      if (!isPreviousRecovery) {
        this.printErrorMessage = warningMessage;
        this.issuanceUiState = 'PrintFailed';
      }
      this.cdr.markForCheck();
      return;
    }

    this.printTicketDocuments(jobsToSubmit, {
      context: refreshedContext,
      isRetry: true,
      isPreviousRecovery,
      preparationIssues: prepIssues,
      previouslySucceededJobNames: record.succeededJobNames,
    });
  }

  printTicketDocuments(
    jobsOverride?: LocalPrintJobRequest[],
    options?: {
      context?: IsolatedTicketPrintContext;
      isRetry?: boolean;
      isPreviousRecovery?: boolean;
      preparationIssues?: PrintPreparationIssue[];
      previouslySucceededJobNames?: string[];
    },
  ): void {
    const context = options?.context ?? this.buildFallbackPrintContextFromCurrentTicket();
    const isRetry = options?.isRetry ?? false;
    const isPreviousRecovery = options?.isPreviousRecovery ?? false;
    const prepIssues = options?.preparationIssues ?? [];
    const previouslySucceededJobNames = options?.previouslySucceededJobNames ?? [];

    if (!jobsOverride && !this.printQrEnabled && !this.printReceiptEnabled) {
      this.toast.warn(this.t('select_print_option'));
      return;
    }

    const jobs = jobsOverride ?? this.buildJobsFromContext(context);

    if (!jobs.length) {
      this.toast.warn(this.t('select_print_option'));
      return;
    }

    const authContextKey = this.currentAuthContextKey();
    const isActiveContext = !isPreviousRecovery && context.contextId === this.activeIssuanceContextId;

    if (isRetry) {
      this.reprintingActive = true;
    } else if (isActiveContext) {
      this.issuanceUiState = 'SubmittingPrint';
    }

    const pendingKinds = Array.from(new Set(jobs.map((j) => this.inferJobKind(j))));
    if (isActiveContext) {
      this.persistPrintRecoveryState(context, {
        inProgress: true,
        outcomeState: 'PrintOutcomeUnknown',
        pendingDocumentKinds: pendingKinds,
        failedJobNames: jobs.map((j) => j.jobName),
        preparationIssues: prepIssues,
        message: this.t('issuance_toast_print_unknown'),
      });
    }
    this.cdr.markForCheck();

    this.ticketPrint.printHtmlJobsDetailed(jobs).subscribe({
      next: (results) => {
        if (!this.isSameAuthContext(authContextKey)) return;
        if (isRetry) {
          this.reprintingActive = false;
        }
        this.applyPrintExecutionResults(results, {
          context,
          isRetry,
          isPreviousRecovery,
          preparationIssues: prepIssues,
          previouslySucceededJobNames,
        });
      },
      error: (err) => {
        if (!this.isSameAuthContext(authContextKey)) return;
        if (isRetry) {
          this.reprintingActive = false;
        }
        console.error('[printEntryIssuedTicket] Print jobs failed', err);
        const classification = classifyPrintError(err);
        const syntheticResults: PrintJobExecutionResult[] = jobs.map((job) => ({
          job,
          success: false,
          outcome: classification.outcome,
          error: err,
          errorCode: classification.code,
          phase: classification.phase,
          submittedToPrinter: classification.submittedToPrinter,
          outcomeUncertain: classification.outcomeUncertain,
        }));
        this.applyPrintExecutionResults(syntheticResults, {
          context,
          isRetry,
          isPreviousRecovery,
          preparationIssues: prepIssues,
          previouslySucceededJobNames,
        });
      },
    });
  }

  private applyPrintExecutionResults(
    results: PrintJobExecutionResult[],
    opts: {
      context: IsolatedTicketPrintContext;
      isRetry: boolean;
      isPreviousRecovery: boolean;
      preparationIssues: PrintPreparationIssue[];
      previouslySucceededJobNames: string[];
    },
  ): void {
    const { context, isRetry, isPreviousRecovery, preparationIssues, previouslySucceededJobNames } =
      opts;

    const succeededResults = results.filter((r) => this.resolveJobOutcome(r) === 'succeeded');
    const unknownResults = results.filter((r) => this.resolveJobOutcome(r) === 'unknown');
    const failedResults = results.filter((r) => this.resolveJobOutcome(r) === 'failed');

    const retryJobs = [...failedResults.map((r) => r.job), ...unknownResults.map((r) => r.job)];
    const allSucceededNames = Array.from(
      new Set([...previouslySucceededJobNames, ...succeededResults.map((r) => r.job.jobName)]),
    );
    const hasPrepFailure = preparationIssues.length > 0;
    const isStillActiveTicket =
      !isPreviousRecovery && context.contextId === this.activeIssuanceContextId;

    // 1. All required documents succeeded
    if (retryJobs.length === 0 && !hasPrepFailure) {
      if (isStillActiveTicket) {
        this.issuanceUiState = 'Completed';
        this.issuanceCompletedWithoutPrint = false;
        this.failedPrintJobs = [];
        this.printRetryAvailable = false;
        this.printErrorMessage = null;
        this.activePrintRecovery = null;
        if (!this.previousUnresolvedPrintRecovery) {
          this.clearPrintRecoveryState();
        }
        this.toast.success(
          isRetry ? this.t('printing_sent') : this.t('issuance_state_completed'),
        );
      } else if (
        this.previousUnresolvedPrintRecovery?.context.contextId === context.contextId
      ) {
        this.previousUnresolvedPrintRecovery = null;
        if (!this.activePrintRecovery) {
          this.clearPrintRecoveryState();
        }
        this.toast.success(this.t('printing_sent'));
      }
      this.cdr.markForCheck();
      return;
    }

    // 2. Determine failure vs partial failure vs unknown outcome
    let outcomeState: 'PrintFailed' | 'PartialPrintFailure' | 'PrintOutcomeUnknown';
    let message: string;

    if (unknownResults.length > 0) {
      outcomeState = 'PrintOutcomeUnknown';
      message = this.t('issuance_toast_print_unknown');
    } else if (allSucceededNames.length > 0) {
      outcomeState = 'PartialPrintFailure';
      message =
        retryJobs.length === 0 && hasPrepFailure
          ? this.formatPreparationIssueMessage(preparationIssues)
          : this.t('issuance_state_partial_print_failed');
    } else {
      outcomeState = 'PrintFailed';
      message =
        retryJobs.length === 0 && hasPrepFailure
          ? this.formatPreparationIssueMessage(preparationIssues)
          : this.t('issuance_toast_print_failed');
    }

    const pendingKinds = Array.from(new Set(retryJobs.map((j) => this.inferJobKind(j))));
    if (preparationIssues.includes('missing_qr_printer') || preparationIssues.includes('invalid_qr_data')) {
      if (!pendingKinds.includes('qr')) pendingKinds.push('qr');
    }
    if (preparationIssues.includes('missing_receipt_printer')) {
      if (!pendingKinds.includes('receipt')) pendingKinds.push('receipt');
    }

    const recoveryRecord: PrintRecoveryRecord = {
      context,
      retryJobs,
      pendingDocumentKinds: pendingKinds,
      succeededJobNames: allSucceededNames,
      outcomeState,
      message,
      preparationIssues,
    };

    this.persistPrintRecoveryState(context, {
      inProgress: false,
      outcomeState,
      pendingDocumentKinds: pendingKinds,
      failedJobNames: retryJobs.map((j) => j.jobName),
      preparationIssues,
      message,
    });

    if (isStillActiveTicket) {
      this.issuanceUiState = outcomeState;
      this.failedPrintJobs = retryJobs;
      this.printRetryAvailable = true;
      this.printErrorMessage = message;
      this.activePrintRecovery = recoveryRecord;
      this.toast.warn(message);
    } else {
      // Isolated update: delayed response for an earlier ticket must NOT overwrite the current ticket
      this.previousUnresolvedPrintRecovery = recoveryRecord;
      this.toast.warn(message);
    }

    this.cdr.markForCheck();
  }

  private printCollectSummaryReceipt(summary: CollectDailyTicketsResponse): void {
    const job = this.ticketPrint.buildEntryCollectSummaryJob({
      summary,
      receiptPrinterName: this.gateConnectionInfo?.receiptPrinterName,
      printReceiptEnabled: this.printReceiptEnabled,
      gateNumber: this.getCollectionGateNumber(),
      gateTypeLabel: this.getCollectionGateTypeLabel(),
    });

    if (!job) {
      this.toast.warn(this.t('collect_receipt_printer_missing'));
      return;
    }

    this.ticketPrint.printHtmlJobs([job]).subscribe({
      next: () => this.toast.success(this.t('printing_sent')),
      error: (err) => {
        console.error('[printCollectSummaryReceipt] Print failed', err);
        this.toast.error(this.t('printing_failed'));
      },
    });
  }

  getCollectionGateNumber(): string | number {
    return this.gatePeripheral?.gateNumber ?? this.auth.getGateData()?.gateNumber ?? '---';
  }

  getCollectionGateTypeLabel(): string {
    const gateType = this.gatePeripheral?.gateType ?? this.auth.getGateData()?.gateType ?? null;
    const numericGateType = Number(gateType);

    if (numericGateType === GateType.Exit) return this.t('gate_type_exit');
    if (numericGateType === GateType.Entrance) return this.t('gate_type_entry');

    return '---';
  }

  private resetIssuedTicketOutput(): void {
    this.currentIssuedQr = null;
    this.currentIssuedQrType = null;
    this.lastIssuedTicketId = null;
    this.lastIssuedTicketInfo = null;
    this.lastIssuedPrice = null;
    this.lastIssuedCreatedAt = null;
    this.lastIssuedVehicleNumber = null;
    this._cashierCollected = false;
    this.collectingCashierCash = false;
  }

  qrDataUrl(text: string): string {
    return `data:text/plain,${encodeURIComponent(text)}`;
  }

  // =======================
  // Supervisor daily collect
  // =======================
  collectDailyForGate(): void {
    if (this.useFinanceV2Settlement || this.showFinanceV2SettlementModal) {
      this.openFinanceV2SettlementModal();
      return;
    }
    if (this.collectLoading) return;

    this.collectLoading = true;
    this.collectSummary = null;

    this.ticketsSvc
      .collectEnterTickets()
      .pipe(
        finalize(() => {
          this.collectLoading = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res) => {
          this.collectSummary = res;
          this.toast.success(this.t('admit_done'));
          this.printCollectSummaryReceipt(res);
          this.loadEntryTicketsForCurrentMode();
        },
        error: (err) => {
          this.handleBackendError('collectDailyForGate error', err);
          this.collectSummary = null;
        },
      });
  }

  submitSupervisorCollect(): void {
    const user = this.supervisorUsername.trim();
    const pwd = this.supervisorPassword;
    const gateId = this.auth.getGateId();
    const gateData = this.auth.getGateData();
    const gateType = GateType.Entrance;
    const gateNumber = gateData?.gateNumber ?? null;

    if (!user || !pwd) {
      this.supervisorCollectError = this.t('enter_supervisor_creds');
      return;
    }

    if (!gateId) {
      this.supervisorCollectError = this.t('choose_gate');
      return;
    }

    if (!gateNumber || Number(gateNumber) <= 0) {
      this.supervisorCollectError = this.t('choose_gate');
      return;
    }

    this.supervisorCollectError = null;
    this.supervisorCollectLoading = true;
    this.collectSummary = null;
    this.supervisorCollectToken = null;

    this.ticketsSvc
      .startEntryCollectAsSupervisor({
        userName: user,
        password: pwd,
        gateId,
        gateType,
        gateNumber,
      })
      .subscribe({
        next: (session) => {
          this.supervisorCollectToken = session.token;
          this.collectSummary = session.summary;
          if (!session.summary.totalTicketsCollected) {
            this.toast.warn(this.t('no_uncollected_tickets'));
          }
        },
        error: (err) => {
          if (err?.status === 403) {
            const msg = this.t('incorrect_credentials');
            this.supervisorCollectError = msg;
            this.toast.error(msg);
          } else {
            this.handleBackendError('submitSupervisorCollect error', err);
            this.supervisorCollectError = this.errorExtractor.extractErrorMessage(
              err,
              this.t('supervisor_login_failed'),
            );
          }
          this.supervisorCollectLoading = false;
        },
        complete: () => {
          this.supervisorCollectLoading = false;
        },
      });
  }

  confirmSupervisorCollection(): void {
    if (this.useFinanceV2Settlement || this.showFinanceV2SettlementModal) return;
    if (!this.supervisorCollectToken || this.supervisorCollectLoading) return;

    this.supervisorCollectError = null;
    this.supervisorCollectLoading = true;

    this.ticketsSvc
      .collectEnterTicketsWithSupervisorToken(this.supervisorCollectToken)
      .pipe(
        finalize(() => {
          this.supervisorCollectLoading = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res) => {
          this.collectSummary = res;
          this.toast.success(this.t('admit_done'));
          this.printCollectSummaryReceipt(res);
          this.loadEntryTicketsForCurrentMode();
        },
        error: (err) => {
          this.handleBackendError('collectEnterTicketsWithSupervisorToken error', err);
          this.supervisorCollectError = this.errorExtractor.extractErrorMessage(
            err,
            this.t('supervisor_login_failed'),
          );
        },
      });
  }

  onCollectClick(): void {
    if (this.loading || this.collectLoading || this.supervisorCollectLoading) return;

    if (this.useFinanceV2Settlement) {
      this.openFinanceV2SettlementModal();
      return;
    }

    if (this.isSupervisor) {
      this.loadUncollectedEnterTicketsForCollect(() => this.collectDailyForGate());
      return;
    }

    this.openSupervisorCollectModal();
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
    this.loadEntryTicketsForCurrentMode();
  }

  openSupervisorCollectModal(): void {
    this.supervisorUsername = '';
    this.supervisorPassword = '';
    this.supervisorCollectError = null;
    this.collectSummary = null;
    this.supervisorCollectToken = null;
    this.showSupervisorCollectModal = true;
  }

  closeSupervisorCollectModal(): void {
    if (this.supervisorCollectLoading) return;

    this.showSupervisorCollectModal = false;
    this.supervisorUsername = '';
    this.supervisorPassword = '';
    this.supervisorCollectError = null;
    this.collectSummary = null;
    this.supervisorCollectToken = null;
  }

  finishSupervisorCollect(): void {
    if (this.supervisorCollectLoading) return;
    this.closeSupervisorCollectModal();
  }

  // =======================
  // Scan / admit
  // =======================
  selectAll(el: HTMLInputElement): void {
    setTimeout(() => el.select(), 0);
  }

  onScanEnter(): void {
    const code = this.scanBuffer?.trim();
    if (!code) return;
    this.fetchTicketByQr(code);
  }

  fetchTicketByQr(code: string): void {
    this.scanning = true;
    this.scannedTicket = null;

    // جاهز لو حبيت تفعل Endpoint بعدين
    // this.ticketsSvc.getTicketByQr(code).subscribe({
    //   next: (t) => (this.scannedTicket = t),
    //   error: (err) => {
    //     this.handleBackendError('getTicketByQr error', err);
    //   },
    //   complete: () => {
    //     this.scanning = false;
    //   },
    // });
  }

  collect(t: TicketDetailsDto): void {
    this.collecting = true;

    this.ticketsSvc.collect(t.id).subscribe({
      next: () => {
        this.toast.success(this.t('admit_done'));
        this.loadEntryTicketsForCurrentMode();
      },
      error: (err) => {
        this.handleBackendError('collect error', err);
      },
      complete: () => {
        this.collecting = false;
      },
    });
  }

  // =======================
  // Collect from table
  // =======================
  collectTicketFromTable(_ticketId: string): void {
    // Finance V2: Never mark a ticket as cashier-collected locally without server-confirmed payment evidence.
    this.toast.warn(this.t('payment_server_evidence_required'));
    this.loadEntryTicketsForCurrentMode();
  }

  // =======================
  // Card summary
  // =======================
  loadCardSummary(cardNumber?: string): void {
    const cn = (cardNumber ?? this.cardNumber)?.trim().toUpperCase();
    if (!cn) {
      this.toast.warn(this.t('enter_card_first'));
      return;
    }

    this.loadingCardSummary = true;

    this.ticketsSvc.getCardSummary(cn).subscribe({
      next: (summary) => {
        if (!summary) {
          this.cardSummary = null;
          this.toast.warn(this.t('no_card_summary'));
        } else {
          this.cardSummary = summary;
        }
      },
      error: (err) => {
        this.handleBackendError('getCardSummary error', err);
        this.cardSummary = null;
      },
      complete: () => {
        this.loadingCardSummary = false;
      },
    });
  }

  clearCardSummary(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();

    if (this.cardMembershipCheckTimer) {
      clearTimeout(this.cardMembershipCheckTimer);
    }

    this.cardSummary = null;
    this.cardNumber = '';
    this.scanBuffer = '';
    this.cardMembershipStatus = 'idle';
    this.lastCheckedCardNumber = '';
  }

  // =======================
  // NFC read card
  // =======================
  async readCard(): Promise<void> {
    if (this.readingCard()) return;
    this.readingCard.set(true);

    try {
      const uid = await this.nfc.readUID();
      const normalized = String(uid).trim().toUpperCase();

      this.cardNumber = normalized;
      this.checkCardMembershipAndCreate(normalized);
    } catch (err: any) {
      console.error(err);
      // ده Error محلي (NFC) مش من الباك
      this.toast.error(err?.message || this.t('nfc_read_error'));
    } finally {
      this.readingCard.set(false);
    }
  }

  private resetTicketPreview(): void {
    this.lastIssuedTicketId = null;
    this.lastIssuedTicketInfo = null;
    this.lastIssuedPrice = null;
    this.lastIssuedCreatedAt = null;
    this._cashierCollected = false;
    this.collectingCashierCash = false;
  }

  // =======================
  // Cashier collect confirmation
  // =======================
  confirmCashier(): void {
    this.confirmCashierCollection();
  }

  confirmCashierCollection(): void {
    // Finance V2: Remove local-only payment confirmation; payment status comes exclusively from authoritative backend evidence.
    this.toast.warn(this.t('payment_server_evidence_required'));
    this.loadEntryTicketsForCurrentMode();
  }

  // =======================
  // Real-time search handlers
  // =======================
  onSearchTickets(query: string): void {
    if (!query?.trim()) {
      this.searchResults = [];
      return;
    }

    this.searchingTickets = true;

    this.ticketsSvc.searchTickets(query).subscribe({
      next: (results) => {
        this.searchResults = results;
      },
      error: (err) => {
        this.handleBackendError('searchTickets error', err);
      },
      complete: () => {
        this.searchingTickets = false;
      },
    });
  }

  onTicketSelected(ticket: TicketDto): void {
    this.searchResults = [];

    const identifier = ticket.ticketNumber || String(ticket.id);
    const summaryText = ticket.info ? ` - ${ticket.info}` : '';

    this.lastIssuedTicketId = ticket.id ?? null;
    this.lastIssuedTicketInfo = ticket.info ?? null;
    this.lastIssuedPrice = ticket.price ?? null;
    this.lastIssuedCreatedAt = ticket.time ?? null;
    this.lastIssuedVehicleNumber = ticket.plate ?? null;
    this._cashierCollected = ticket.isCollectedByCashier ?? false;

    this.currentIssuedQr = null;
    this.currentIssuedQrType = null;

    // Show Details Modal
    this.selectedTicketForModal = ticket;
    this.showTicketDetailsModal = true;

    if (this._cashierCollected) {
      this.toast.warn(
        this.i18n.current === 'ar'
          ? `التذكرة ${identifier} تم تحصيلها مسبقًا${summaryText}`
          : `Ticket ${identifier} was already collected${summaryText}`,
      );
    } else {
      this.toast.success(
        this.i18n.current === 'ar'
          ? `تم اختيار التذكرة: ${identifier}${summaryText}`
          : `Selected ticket: ${identifier}${summaryText}`,
      );
    }
  }

  private markTicketAsCashierCollected(ticketId: string | number): void {
    const idStr = String(ticketId);

    this.tickets = this.tickets.map((t) =>
      String(t.id) === idStr ? { ...t, isCollectedByCashier: true } : t,
    );

    this.applyFilters();
  }

  gates(): string[] {
    return Array.from(new Set(this.tickets.map((t) => t.gate))).sort();
  }

  applyFilters(): void {
    const q = this.q.trim().toLowerCase();

    this.filtered = this.tickets.filter((t) => {
      const info = t.info?.toLowerCase() ?? '';
      const ticketNumber = String(t.ticketNumber ?? '').toLowerCase();

      const okQ =
        !q ||
        t.plate.toLowerCase().includes(q) ||
        String(t.id).toLowerCase().includes(q) ||
        ticketNumber.includes(q) ||
        info.includes(q);

      const okA = !this.action || t.action === this.action;
      const okG = !this.gate || t.gate === this.gate;
      return okQ && okA && okG;
    });
  }

  closeTicketDetailsModal(): void {
    this.showTicketDetailsModal = false;
    this.selectedTicketForModal = null;
    this.modalPrinting = false;
  }

  printSelectedModalTicket(ticket: TicketDto): void {
    if (!ticket || this.modalPrinting) return;

    const qrPrinterName = this.gateConnectionInfo?.qrPrinterName?.trim() || null;
    const receiptPrinterName = this.gateConnectionInfo?.receiptPrinterName?.trim() || null;
    const canPrintQr = this.printQrEnabled && !!qrPrinterName;
    const canPrintReceipt = this.printReceiptEnabled && !!receiptPrinterName;

    if (!canPrintQr && !canPrintReceipt) {
      this.toast.warn(this.t('select_print_option'));
      return;
    }

    const ticketCode = ticket.ticketNumber || String(ticket.id ?? '');
    const qrImg = canPrintQr
      ? this.ticketPrint.resolveTicketQrImage({
          qrCode: ticket.qrCode,
          ticketId: ticket.id,
          ticketNumber: ticketCode,
        })
      : null;

    const jobs = this.ticketPrint.buildEntryIssuedTicketJobs({
      printQrEnabled: canPrintQr,
      printReceiptEnabled: canPrintReceipt,
      currentIssuedQr: qrImg,
      currentIssuedQrType: qrImg ? 'image' : null,
      lastIssuedTicketId: ticket.id ?? null,
      lastIssuedTicketInfo: ticketCode || ticket.info || null,
      lastIssuedVehicleNumber: ticket.plate || ticket.plateNumber || ticket.info || null,
      lastIssuedPrice: ticket.price ?? null,
      lastIssuedCreatedAt: ticket.time ?? null,
      gateNumber: ticket.gate || this.gatePeripheral?.gateNumber || '---',
      isExitGate: this.gatePeripheral?.gateType === GateType.Exit,
      qrPrinterName,
      receiptPrinterName,
    });

    if (!jobs.length) {
      this.toast.warn(this.t('select_print_option'));
      return;
    }

    this.modalPrinting = true;
    this.cdr.markForCheck();

    this.ticketPrint.printHtmlJobs(jobs).subscribe({
      next: () => {
        this.modalPrinting = false;
        this.toast.success(this.t('printing_sent'));
        this.cdr.markForCheck();
      },
      error: (err) => {
        console.error('[printSelectedModalTicket] Print jobs failed', err);
        this.modalPrinting = false;
        this.toast.error(this.t('printing_failed'));
        this.cdr.markForCheck();
      },
    });
  }

  private loadEntryTicketsForCurrentMode(ticketNumber: string = ''): void {
    if (this.isSupervisor) {
      this.loadUncollectedEnterTickets();
      return;
    }

    this.loadTicketsForEntry(ticketNumber);
  }

  private loadUncollectedEnterTicketsForCollect(afterLoad: () => void): void {
    this.loadUncollectedEnterTickets((count) => {
      if (count <= 0) {
        this.toast.warn(this.t('no_uncollected_tickets'));
        return;
      }

      afterLoad();
    });
  }

  private loadUncollectedEnterTickets(afterLoad?: (count: number) => void): void {
    this.loading = true;

    this.ticketsSvc
      .getUncollectedEnterTickets()
      .pipe(
        finalize(() => {
          this.loading = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res) => {
          this.totalPriceToday = res.totalPrice ?? 0;

          this.tickets = (res.items ?? []).sort(
            (a: TicketDto, b: TicketDto) => new Date(b.time).getTime() - new Date(a.time).getTime(),
          );

          this.applyFilters();
          afterLoad?.(res.totalTicketsCount ?? this.tickets.length);
        },
        error: (err) => {
          this.handleBackendError('loadUncollectedEnterTickets error', err);
          this.tickets = [];
          this.totalPriceToday = 0;
          this.applyFilters();
        },
      });
  }

  private loadTicketsForEntry(ticketNumber: string = ''): void {
    this.loading = true;

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    this.ticketsSvc
      .getTicketsForEntry(startOfDay.toISOString(), ticketNumber)
      .pipe(
        finalize(() => {
          this.loading = false;
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (res) => {
          this.totalPriceToday = res.totalPrice ?? 0;

          this.tickets = (res.items ?? []).sort(
            (a: TicketDto, b: TicketDto) => new Date(b.time).getTime() - new Date(a.time).getTime(),
          );

          // Finance V2: Always rely on server-returned payment flags; never overwrite with local state
          this.applyFilters();
        },
        error: (err) => {
          this.handleBackendError('loadTicketsForEntry error', err);
          this.tickets = [];
          this.applyFilters();
        },
      });
  }
}
