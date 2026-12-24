import { PricingCatalog, PricingContractError, currentPlanLabel, pricingLabel } from '../../Domain/Pricing/pricing-tree';
import { PricingTree } from '../../Shared/pricing-tree/pricing-tree';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { PagedResult } from '../../Domain/PageResult/PagedResult';
import {
  CreateMembershipRequest,
  DocumentItem,
  MembershipProfile,
  MembershipReceipt,
  ParkingMembershipDto,
  PlateGroup,
  SubscriptionPlan,
  VehicleImageDto,
  normalizeOptionalCardNumber,
} from '../../Domain/registration/registration-model';
import {
  FinancialOperationState,
  PendingFinancialOperationRecord,
} from '../../Domain/Membership/membership-finance.models';
import { Registrationservice } from '../../Services/registration/registrationservice';
import { createMembershipPurchase } from '../../Services/Membership/membership-purchase';
import { NfcReaderService } from '../../Services/registration/nfc-reader.service';
import { AuthService } from '../../Services/Auth/auth-service';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Subject, Subscription, debounceTime, finalize, map, merge, switchMap } from 'rxjs';
import { DashboardHubService } from '../../Services/OverView/dashboard-hub.service';
import { MembershipFinanceService } from '../../Services/Membership/membership-finance.service';
import {
  MembershipRecoveryService,
  isUncertainFinancialOutcome,
} from '../../Services/Membership/membership-recovery.service';
import {
  formatCairoWallClock,
  formatEgp,
  formatSubscriptionDuration,
  isCairoDateExpired,
} from '../../Services/Membership/membership-date.util';
import { LanguageService } from '../../Services/i18n/language-service';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { ToastServices } from '../../Services/Toster/toast-services';
import { RegistrationTourService } from '../../Services/registration/registration-tour.service';
import { SafePipe } from '../../Pipes/safe.pipe';
import { ScanFileMessage, ScanHubService } from '../../Services/Gate/scan-hub.service';
import { AmbirScannerError, AmbirScannerService } from '../../Services/Gate/ambir-scanner.service';
import { ScannerAttachmentService } from '../../Services/Gate/scanner-attachment.service';
import { DomSanitizer } from '@angular/platform-browser';
import { ErrorExtractorService } from '../../Services/Shared/error-extractor.service';
import { environment } from '../../Shared/environment/environment';
import { MembershipReceiptModalComponent } from './components/membership-receipt-modal.component';
import { MembershipRenewModalComponent } from './components/membership-renew-modal.component';
import { MembershipHistoryModalComponent } from './components/membership-history-modal.component';

interface FrozenCreateSubmission extends CreateMembershipRequest {
  planName: string;
}

@Component({
  selector: 'app-registration-component',
  standalone: true,
  imports: [
    PricingTree,
    CommonModule,
    ReactiveFormsModule,
    TranslatePipePipe,
    SafePipe,
    MembershipReceiptModalComponent,
    MembershipRenewModalComponent,
    MembershipHistoryModalComponent,
  ],
  templateUrl: './registration-component.html',
  styleUrl: './registration-component.css',
  providers: [
    {
      provide: I18N_DICT,
      useValue: <I18nDict>(<unknown>{
        ar: {
          // ===== Page header =====
          registrationTitle: 'إدارة الاشتراكات',
          registrationSubtitle: 'تسجيل اشتراك جديد، تعديل بيانات المشتركين، وتجديد الاشتراكات',

          // ===== Form: subscriber =====
          subscriberCard: 'بيانات المشترك',
          newBadge: 'جديد',
          plateNumber: 'رقم السيارة',
          plateIncomplete: 'برجاء استكمال خانات لوحة السيارة (1–20 حرفاً)',
          subscriberName: 'اسم المشترك',
          namePlaceholder: 'أدخل اسم المشترك بالكامل',
          nameRequired: 'الاسم مطلوب (1 إلى 100 حرف)',
          phone: 'رقم التليفون',
          phonePlaceholder: 'مثال: 01012345678',
          phoneInvalid: 'رقم الهاتف يجب أن يبدأ بـ 01 ويتكون من 11 رقماً',
          nationalId: 'الرقم القومي',
          nationalIdPlaceholder: 'مثال: 29801011234567',
          nationalIdInvalid: 'الرقم القومي يجب أن يتكون من 14 رقماً',

          // ===== subscription type =====
          subscriptionType: 'باقة الاشتراك وتأكيد الدفع',
          profileSummaryTitle: 'ملخص الاشتراك الحالي (للقراءة فقط)',
          membershipIdLabel: 'معرّف الاشتراك',
          currentPlanLabel: 'الباقة الحالية',
          currentExpiryLabel: 'تاريخ الانتهاء الحالي',
          profileEditNotice:
            'تعديل البيانات يحفظ بيانات المشترك فقط دون تغيير الباقة أو تاريخ الانتهاء. لتغيير الباقة أو التمديد استخدم إجراء تجديد الاشتراك.',
          loadingSchemas: 'جاري التحميل…',
          chooseSubscription: 'اختر باقة الاشتراك',
          chooseSubscriptionPlaceholder: '— اختر باقة الاشتراك —',
          schemaRequired: 'اختيار باقة اشتراك صالحة مطلوب',
          noSubscriptionPlans: 'لا توجد باقات اشتراك متاحة حالياً.',
          schemasLoadFailed: 'تعذر تحميل باقات الاشتراك.',
          retry: 'إعادة المحاولة',
          subscriptionFee: 'رسوم الاشتراك',
          subscriptionDuration: 'مدة الاشتراك',
          paymentConfirmLabel: 'أؤكد استلام كامل قيمة الاشتراك من العميل',
          paymentConfirmRequired: 'يجب تأكيد استلام كامل قيمة الاشتراك قبل إنشاء الاشتراك.',
          freePlanNotice:
            'هذه الباقة مجانية (0.00 ج.م). سيتم تسجيل إنشاء الاشتراك بدون معاملة مالية.',

          // ===== card data =====
          cardData: 'بيانات الكارت',
          cardNumber: 'رقم الكارت (اختياري)',
          cardNotAssigned: 'غير مرتبط بكارت',
          cardPlaceholder: 'اختياري — اتركه فارغاً للاشتراك بدون كارت',
          cardOptionalHint: 'اختياري: يمكن إنشاء الاشتراك بدون كارت NFC. القارئ يملأ الحقل فقط دون إرسال تلقائي.',
          cardEditAssignedHint: 'اترك الحقل كما هو للاحتفاظ بالكارت الحالي أو أدخل كارت جديد للاستبدال. إزالة الكارت المرتبط غير مدعومة.',
          cardEditUnassignedHint: 'لا يوجد كارت مرتبط حالياً. يمكنك إضافة كارت NFC الآن أو ترك الحقل فارغاً.',
          cardInvalid: 'رقم الكارت لا يمكن أن يتجاوز 100 حرف.',
          cardDuplicateError: 'رقم كارت NFC مستخدم بالفعل لمشترك آخر.',
          readCard: 'قراءة الكارت',
          reading: 'جاري القراءة…',
          readCardTitle: 'قراءة UID من القارئ',
          readCardError: 'تعذر قراءة الكارت. تأكد من تشغيل قارئ الـ NFC.',

          // ===== documents =====
          documents: 'المستندات والمرفقات',
          filesCount: 'ملف',
          uploadDocs: 'رفع مستندات',
          scanCamera: 'مسح بالمـاسـح/الكاميرا',
          deleteDoc: 'حذف',
          noDocs: 'لا توجد مستندات مرفوعة بعد.',
          notPreviewable: 'لا يمكن معاينة هذا النوع هنا. يمكنك تنزيله لفتحه محلياً.',
          download: 'تنزيل الملف',
          close: 'إغلاق',
          scanner_ready: 'الماسح جاهز',
          save_to_pc: 'حفظ على الجهاز',
          start_scan: 'بدء المسح',
          scanning_document: 'جاري المسح…',
          ambir_scan_unavailable:
            'خدمة الماسح الضوئي غير متاحة. تأكد من تشغيل Ambir Web Connect واعتماد شهادة HTTPS وسماح المتصفح بالوصول المحلي.',
          ambir_scan_busy:
            'الماسح الضوئي مشغول حالياً أو قيد المسح. يرجى الانتظار والمحاولة مرة أخرى.',
          ambir_scan_disconnected:
            'الماسح الضوئي غير متصل أو غير متعرف عليه. تحقق من توصيل الجهاز.',
          ambir_scan_no_paper: 'لا يوجد مستند في الماسح الضوئي. ضع المستند وحاول مرة أخرى.',
          ambir_scan_paper_jam:
            'يوجد انحشار ورق في الماسح الضوئي. أزل الورق العالق وحاول مرة أخرى.',
          ambir_scan_cancelled: 'تم إلغاء عملية المسح الضوئي.',
          ambir_scan_timeout: 'انتهت مهلة المسح الضوئي. تحقق من الماسح وحاول مرة أخرى.',
          ambir_scan_empty: 'لم يرجع الماسح الضوئي أي صور.',
          ambir_scan_invalid_image: 'أرجع الماسح الضوئي بيانات صورة غير صالحة أو غير مدعومة.',
          ambir_scan_partial_invalid: 'تعذر معالجة بعض الصفحات الممسوحة وتم تخطيها.',
          ambir_scan_failed: 'فشل مسح المستند ضوئياً. يرجى المحاولة مرة أخرى.',

          // ===== preview overlay =====
          previewCloseAria: 'إغلاق',

          // ===== submit =====
          saving: 'جاري الحفظ...',
          saveSubscription: 'إنشاء الاشتراك وتأكيد الدفع',
          saveFreeSubscription: 'إنشاء الاشتراك المجاني',
          savedOk: 'تم إنشاء الاشتراك بنجاح',
          saveFail: 'تعذر حفظ الاشتراك. تأكد من البيانات وحاول مرة أخرى.',

          // ===== list =====
          memberships: 'الاشتراكات',
          searchPlaceholder: 'ابحث بالاسم، الهاتف، الرقم القومي، رقم المركبة، أو رقم الكارت…',
          clearSearch: 'مسح البحث',
          noReadPermission: 'ليس لديك صلاحية عرض قائمة الاشتراكات (ReadMemberships).',
          pageSize: 'حجم الصفحة',
          nameCol: 'الاسم',
          phoneCol: 'الهاتف',
          nidCol: 'الرقم القومي',
          vehicleNumberCol: 'رقم المركبة',
          cardNoCol: 'رقم الكارت',
          planCol: 'الباقة',
          endDateCol: 'تاريخ الانتهاء',
          statusCol: 'الحالة',
          statusActive: 'نشط',
          statusExpired: 'منتهي الصلاحية',
          createdAtCol: 'تاريخ الإنشاء',
          noData: 'لا توجد بيانات',
          total: 'إجمالي',
          page: 'صفحة',
          of: 'من',
          first: 'الأولى',
          prev: 'السابق',
          next: 'التالي',
          last: 'الأخيرة',

          // ===== actions =====
          actionsCol: 'إجراءات',
          edit: 'تعديل بيانات المشترك',
          renew: 'تجديد الاشتراك',
          history: 'سجل الاشتراك',
          deleteAction: 'حذف',
          cancelEdit: 'إلغاء التعديل',
          deleteConfirm: 'هل أنت متأكد من حذف هذا الاشتراك؟',
          deleteSuccess: 'تم حذف الاشتراك بنجاح',
          deleteFailed: 'فشل في حذف الاشتراك.',
          updateSuccess: 'تم تحديث بيانات المشترك بنجاح دون تغيير الباقة أو تاريخ الانتهاء.',
          updateFailed: 'فشل في تحديث بيانات المشترك.',
          updateSubscription: 'حفظ بيانات المشترك',

          // ===== recovery =====
          unknownOutcomeTitle: 'نتيجة العملية غير مؤكدة',
          unknownOutcomeMessage:
            'تعذر التأكد من نتيجة العملية. لا تقم بتحصيل المبلغ مرة أخرى. يرجى استرجاع العملية الأصلية قبل بدء عملية مالية جديدة.',
          replayOriginalBtn: 'استرجاع / إعادة إرسال العملية الأصلية',
          verifyInHistoryBtn: 'التحقق في السجل المالي',
          verifyingHistory: 'جاري التحقق...',
          unrecoverableNotice:
            'تعذر التأكد من نتيجة العملية السابقة قبل إعادة تحميل الصفحة، ولم تعد المرفقات الأصلية متاحة لإعادة الإرسال التلقائي. لا تقم بتحصيل المبلغ مرة أخرى؛ يرجى التحقق في السجل المالي باستخدام معرّف الطلب أو مراجعة المشرف.',
          unrecoverableNotFoundMsg:
            'لم يتم العثور على معرّف الطلب في السجل المالي بعد. عدم وجوده في الصفحة المعروضة لا يثبت فشل العملية؛ تبقى العملية معلقة للمراجعة الآمنة.',
          unrecoverableNoFinancePermMsg:
            'لا يمتلك حسابك صلاحية السجل المالي العام. لا تقم بتحصيل المبلغ مرة أخرى؛ قم بنسخ معرّف الطلب ومراجعة المشرف أو المسؤول للتحقق من نتيجة العملية قبل إنشاء اشتراك جديد.',
          copyRequestIdBtn: 'نسخ معرّف الطلب',
          requestIdCopied: 'تم نسخ معرّف الطلب',
          unrecoverableVerifiedSuccess:
            'تم التحقق من نجاح العملية الأصلية في السجل المالي. تم تحديث قائمة الاشتراكات وإغلاق التنبيه بأمان.',
          pendingRenewalBadge: 'تجديد بانتظار الاسترجاع',
          editUnknownNotice:
            'تعذر تأكيد نتيجة تعديل بيانات المشترك. يرجى إعادة تحميل بيانات الاشتراك الحالية ومراجعة التغييرات قبل إعادة الإرسال.',
          reloadProfileBtn: 'إعادة تحميل بيانات الاشتراك',

          // ===== plate helpers =====
          plateExampleNumbers: '5678',
          plateExampleLetters: 'أ ب ج',

          // ===== misc =====
          loading: 'جاري التحميل…',
          helpTour: 'جولة إرشادية',
        },
        en: {
          helpTour: 'Help Tour',
          // ===== Page header =====
          registrationTitle: 'Membership Management',
          registrationSubtitle: 'Create new memberships, edit profiles, renew, and review history',

          // ===== Form: subscriber =====
          subscriberCard: 'Subscriber Details',
          newBadge: 'New',
          plateNumber: 'Vehicle Plate Number',
          plateIncomplete: 'Please enter a valid vehicle number (1–20 chars).',
          subscriberName: 'Member Name',
          namePlaceholder: 'Enter the member’s full name',
          nameRequired: 'Name is required (1–100 characters).',
          phone: 'Phone Number',
          phonePlaceholder: 'e.g., 01012345678',
          phoneInvalid: 'Egyptian phone format required: 01 followed by 9 digits.',
          nationalId: 'National ID',
          nationalIdPlaceholder: 'e.g., 29801011234567',
          nationalIdInvalid: 'National ID must be exactly 14 digits.',

          // ===== subscription type =====
          subscriptionType: 'Subscription Plan & Payment',
          profileSummaryTitle: 'Current Subscription (Read-Only)',
          membershipIdLabel: 'Membership ID',
          currentPlanLabel: 'Current Plan',
          currentExpiryLabel: 'Current Expiration',
          profileEditNotice:
            'Profile editing updates subscriber information only and preserves the existing plan and expiration date. Use Renew to change plans or extend validity.',
          loadingSchemas: 'Loading…',
          chooseSubscription: 'Subscription Plan',
          chooseSubscriptionPlaceholder: '— Select a subscription plan —',
          schemaRequired: 'A valid subscription plan is required.',
          noSubscriptionPlans: 'No subscription plans are currently available.',
          schemasLoadFailed: 'Failed to load subscription plans.',
          retry: 'Retry',
          subscriptionFee: 'Subscription Fee',
          subscriptionDuration: 'Subscription Duration',
          paymentConfirmLabel:
            'I confirm that the full subscription fee has been received from the customer.',
          paymentConfirmRequired:
            'Explicit payment confirmation is required before submitting a paid membership.',
          freePlanNotice:
            'This is a free plan (0.00 EGP). Creation history will be recorded without creating a positive financial transaction.',

          // ===== card data =====
          cardData: 'Card Data',
          cardNumber: 'Card Number (Optional)',
          cardNotAssigned: 'Not assigned',
          cardPlaceholder: 'Optional — leave blank for cardless membership',
          cardOptionalHint: 'Optional: memberships can be created without an NFC card. Reading a card populates this field without auto-submitting.',
          cardEditAssignedHint: 'Leave unchanged to keep the current card, or enter a new card to replace it. Removing an assigned card is not supported.',
          cardEditUnassignedHint: 'No card is currently assigned. Enter a card number to assign one, or leave blank.',
          cardInvalid: 'Card number must be at most 100 characters.',
          cardDuplicateError: 'This NFC card number is already assigned to another member.',
          readCard: 'Read Card',
          reading: 'Reading…',
          readCardTitle: 'Read UID from reader',
          readCardError: 'Could not read card. Make sure the NFC reader is running.',

          // ===== documents =====
          documents: 'Attachments',
          filesCount: 'file(s)',
          uploadDocs: 'Upload documents',
          scanCamera: 'Scan by camera',
          deleteDoc: 'Delete',
          noDocs: 'No attachments added yet.',
          notPreviewable: 'Preview is not available. You can download and open locally.',
          download: 'Download',
          close: 'Close',
          scanner_ready: 'Scanner ready',
          save_to_pc: 'Save to PC',
          start_scan: 'Start Scan',
          scanning_document: 'Scanning...',
          ambir_scan_unavailable:
            'Document scanner service is unavailable. Make sure Ambir Web Connect is running, the local HTTPS certificate is trusted, and browser local access is allowed.',
          ambir_scan_busy:
            'Document scanner is busy or already scanning. Please wait and try again.',
          ambir_scan_disconnected:
            'Document scanner is disconnected or not detected. Check the scanner connection.',
          ambir_scan_no_paper:
            'No document detected in the scanner feeder. Insert a document and try again.',
          ambir_scan_paper_jam: 'Paper jam detected in the scanner. Clear the scanner and try again.',
          ambir_scan_cancelled: 'Document scan was cancelled.',
          ambir_scan_timeout: 'Document scan timed out. Please check the scanner and try again.',
          ambir_scan_empty: 'No scanned images were returned by the scanner.',
          ambir_scan_invalid_image: 'The scanner returned invalid or unsupported image data.',
          ambir_scan_partial_invalid: 'Some scanned pages could not be processed and were skipped.',
          ambir_scan_failed: 'Failed to scan document. Please try again.',

          // ===== preview overlay =====
          previewCloseAria: 'Close',

          // ===== submit =====
          saving: 'Saving...',
          saveSubscription: 'Create Membership & Confirm Payment',
          saveFreeSubscription: 'Create Free Membership',
          savedOk: 'Membership created successfully',
          saveFail: 'Failed to save membership. Check input and try again.',

          // ===== list =====
          memberships: 'Memberships',
          searchPlaceholder: 'Search by name, phone, national ID, vehicle number, or NFC card…',
          clearSearch: 'Clear search',
          noReadPermission: 'You do not have permission to view memberships (ReadMemberships).',
          pageSize: 'Page size',
          nameCol: 'Member Name',
          phoneCol: 'Phone',
          nidCol: 'National ID',
          vehicleNumberCol: 'Vehicle Number',
          cardNoCol: 'Card Number',
          planCol: 'Subscription Plan',
          endDateCol: 'Expiration Date',
          statusCol: 'Status',
          statusActive: 'Active',
          statusExpired: 'Expired',
          createdAtCol: 'Created At',
          noData: 'No memberships found',
          total: 'Total',
          page: 'Page',
          of: 'of',
          first: 'First',
          prev: 'Prev',
          next: 'Next',
          last: 'Last',

          // ===== actions =====
          actionsCol: 'Actions',
          edit: 'Edit Membership',
          renew: 'Renew',
          history: 'Membership History',
          deleteAction: 'Delete',
          cancelEdit: 'Cancel Edit',
          deleteConfirm: 'Are you sure you want to delete this membership?',
          deleteSuccess: 'Membership deleted successfully',
          deleteFailed: 'Failed to delete membership.',
          updateSuccess: 'Member profile updated. Plan and expiration were preserved.',
          updateFailed: 'Failed to update member profile.',
          updateSubscription: 'Save Profile Changes',

          // ===== recovery =====
          unknownOutcomeTitle: 'Operation Outcome Unconfirmed',
          unknownOutcomeMessage:
            'The operation outcome could not be confirmed. Do not collect payment again. Recover the original operation before starting another financial request.',
          replayOriginalBtn: 'Recover / Replay Original Request',
          verifyInHistoryBtn: 'Check Financial History',
          verifyingHistory: 'Checking...',
          unrecoverableNotice:
            'An unresolved membership creation was interrupted before browser reload and its original attachments can no longer be reconstructed automatically. Do not collect payment again. Verify the original Request ID in financial history or escalate to a supervisor before starting another creation.',
          unrecoverableNotFoundMsg:
            'The Request ID was not matched in the queried financial history. An empty or unmatched search does not prove the original request failed; the recovery lock remains active.',
          unrecoverableNoFinancePermMsg:
            'Your session does not have global financial history access. Do not charge the customer again; copy the Request ID and escalate to a supervisor or administrator to confirm the original outcome before creating a new membership.',
          copyRequestIdBtn: 'Copy Request ID',
          requestIdCopied: 'Request ID copied',
          unrecoverableVerifiedSuccess:
            'Original membership creation was authoritatively matched in financial history. The list has been refreshed and recovery is complete.',
          pendingRenewalBadge: 'Renewal Pending Recovery',
          editUnknownNotice:
            'The profile update outcome could not be confirmed. Reload the current membership profile and attachments before deciding to resubmit.',
          reloadProfileBtn: 'Reload Current Profile',

          // ===== plate helpers =====
          plateExampleNumbers: '5678',
          plateExampleLetters: 'A B C',

          // ===== misc =====
          loading: 'Loading…',
        },
      }),
    },
  ],
})
export class RegistrationComponent implements OnInit, OnDestroy {
  // ===== DI =====
  private fb = inject(FormBuilder);
  private svc = inject(Registrationservice);
  private nfc = inject(NfcReaderService);
  public lang = inject(LanguageService);
  private toast = inject(ToastServices);
  private dict = inject<I18nDict>(I18N_DICT as any);
  private regTour = inject(RegistrationTourService);
  private scanHub = inject(ScanHubService);
  private ambirScanner = inject(AmbirScannerService);
  private scannerAttachment = inject(ScannerAttachmentService);
  private sanitizer = inject(DomSanitizer);
  private cdr = inject(ChangeDetectorRef);
  private auth = inject(AuthService);
  private router = inject(Router);
  private errorExtractor = inject(ErrorExtractorService);
  private recoverySvc = inject(MembershipRecoveryService);
  private financeSvc = inject(MembershipFinanceService);
  private dashboardHub = inject(DashboardHubService);
  private hubSubscriptions = new Subscription();
  private listLoadSub?: Subscription;
  private pricingLoadSub?: Subscription;
  private ambirScanSub?: Subscription;
  private searchTrigger$ = new Subject<void>();
  private activeAuthContextKey = '';

  // ===== Permissions =====
  get canRead(): boolean {
    return this.auth.hasPermission('ReadMemberships');
  }

  get canCreate(): boolean {
    return this.auth.hasPermission('CreateMemberships');
  }

  get canEdit(): boolean {
    return this.auth.hasPermission('UpdateMemberships');
  }

  get canRenew(): boolean {
    return this.auth.hasPermission('RenewMemberships');
  }

  get canViewHistory(): boolean {
    return this.auth.hasPermission('ReadMembershipHistory');
  }

  get canVerifyInGlobalFinance(): boolean {
    return this.auth.hasPermission('ViewMembershipFinance');
  }

  get isEntranceCashier(): boolean {
    return this.auth.role === 'EntranceCashier';
  }

  get activeGateNumber(): number | null {
    return this.auth.getGateData()?.gateNumber ?? null;
  }

  goToEntryGate(): void {
    void this.router.navigate(['/tickets/entry']);
  }

  get canUseAmbirScanner(): boolean {
    if (!this.ambirScanner.isEnabled() || !this.auth.isLoggedIn()) {
      return false;
    }
    return this.isEditing() ? this.canEdit : this.canCreate;
  }

  // ===== State (list/paging/search) =====
  loading = signal(false);
  pageNumber = signal(1);
  pageSize = signal(10);
  searchText = signal('');

  result = signal<PagedResult<ParkingMembershipDto> | null>(null);
  rows = computed(() => this.result()?.data ?? []);
  hasNext = computed(() => !!this.result()?.hasNextPage);
  hasPrev = computed(() => !!this.result()?.hasPreviousPage);
  totalItems = computed(() => this.result()?.totalItems ?? 0);
  totalPages = computed(() => Math.max(1, this.result()?.totalPages ?? 1));

  // ===== State (form & financial safety) =====
  saving = signal(false);
  createOpState = signal<FinancialOperationState>('Idle');
  frozenCreate = signal<FrozenCreateSubmission | null>(null);
  unrecoverableCreateRecord = signal<PendingFinancialOperationRecord | null>(null);
  verifyingCreation = signal(false);
  creationVerificationNote = signal<string | null>(null);
  editOutcomeUncertain = signal(false);
  paymentConfirmed = signal(false);
  selectedPlanId = signal<string | null>(null);
  private lastSelectedPlanQuoteKey: string | null = null;

  documents = signal<DocumentItem[]>([]);
  previewOpen = signal(false);
  currentPreview = signal<DocumentItem | null>(null);

  catalog = signal<PricingCatalog<SubscriptionPlan> | null>(null);
  loadingSchemas = signal(false);
  schemasError = signal<string | null>(null);

  readingCard = signal(false);
  ambirScanLoading = signal(false);
  ambirScanError = signal<string | null>(null);

  scannedFile = signal<{
    name: string;
    url: string;
    safeUrl?: any;
    type: string;
    bytes: any;
  } | null>(null);

  // ===== Edit mode state (Profile-only) =====
  editingMembership = signal<ParkingMembershipDto | null>(null);
  editingId = computed(() => this.editingMembership()?.id ?? null);
  isEditing = computed(() => !!this.editingMembership());
  removedRemoteIds = signal<string[]>([]);

  // ===== Modals (Receipt, Renew, History) =====
  activeReceipt = signal<{
    receipt: MembershipReceipt;
    mode: 'create' | 'renew';
    memberName: string;
    planName: string;
  } | null>(null);
  renewTarget = signal<ParkingMembershipDto | null>(null);
  historyTarget = signal<ParkingMembershipDto | null>(null);

  // ===== Form & Validators (initialized before reactive validity signals) =====
  form: FormGroup = this.fb.group({
    cardNo: [null as string | null, [Validators.maxLength(100)]],
    pricingSchemaId: [null as string | null, [Validators.required]],
    plate: this.fb.group(
      { p1: [''], p2: [''], p3: [''], p4: [''] },
      { validators: [(group: AbstractControl) => this.plateRequiredValidator(group)] },
    ),
    subscriberName: ['', [Validators.required, Validators.pattern(/\S/), Validators.maxLength(100)]],
    phone: ['', [Validators.required, Validators.pattern(/^01\d{9}$/)]],
    nationalId: ['', [Validators.required, Validators.pattern(/^\d{14}$/)]],
  });

  // Reactive bridge between Angular Reactive Forms and Signals (FE-01)
  private readonly formValidityEvents = toSignal(
    merge(this.form.statusChanges, this.form.valueChanges).pipe(map(() => this.form.valid)),
    { initialValue: this.form.valid },
  );
  private readonly formValidityRevision = signal(0);

  readonly formValid = computed(() => {
    this.formValidityEvents();
    this.formValidityRevision();
    return this.form.valid;
  });

  // ===== Selected Plan & Financial Lock Computations =====
  selectedPlan = computed<SubscriptionPlan | null>(() => {
    const id = this.selectedPlanId();
    if (!id) return null;
    return this.catalog()?.byId.get(id) ?? null;
  });

  selectedPlanLabel = computed<string>(() => {
    const plan = this.selectedPlan();
    if (!plan) return '';
    return pricingLabel(plan.name, this.catalog()?.parentById.get(plan.id)?.name);
  });

  isFreeSelectedPlan = computed(() => {
    const plan = this.selectedPlan();
    return !!plan && Number(plan.price ?? 0) === 0;
  });

  hasUnresolvedCreate = computed(
    () => this.createOpState() === 'OutcomeUnknown' || !!this.unrecoverableCreateRecord(),
  );

  isCreateFrozen = computed(
    () => this.createOpState() === 'Submitting' || this.hasUnresolvedCreate(),
  );

  canSubmitCreate = computed(() => {
    if (this.isEditing() || !this.canCreate) return false;
    if (this.saving() || this.isCreateFrozen() || this.loadingSchemas()) return false;
    if (!this.formValid()) return false;
    const plan = this.selectedPlan();
    if (!plan) return false;
    if (plan.price > 0 && !this.paymentConfirmed()) return false;
    return true;
  });

  canSubmitEdit = computed(() => {
    if (!this.isEditing() || !this.canEdit) return false;
    if (this.saving() || this.editOutcomeUncertain()) return false;
    return this.formValid();
  });

  syncFormValidity(): void {
    this.formValidityRevision.update((v) => v + 1);
  }

  ngOnInit(): void {
    this.activeAuthContextKey = this.currentAuthContextKey();
    if (this.canCreate || this.canRenew || this.canRead) {
      this.loadPricingSchemas();
    }
    if (this.canRead) {
      this.load();
    }
    this.checkUnresolvedCreationRecovery();

    // Debounced server-side search trigger (cancels stale requests via switchMap)
    this.hubSubscriptions.add(
      this.searchTrigger$.pipe(debounceTime(250)).subscribe(() => {
        if (this.canRead) {
          this.load();
        }
      }),
    );

    // Clear duplicateCard error when user edits cardNo
    this.hubSubscriptions.add(
      this.form.get('cardNo')!.valueChanges.subscribe(() => {
        const ctrl = this.form.get('cardNo');
        if (ctrl?.errors?.['duplicateCard']) {
          const { duplicateCard: _, ...rest } = ctrl.errors;
          ctrl.setErrors(Object.keys(rest).length ? rest : null);
        }
      }),
    );

    // React to plan selection changes to reset payment confirmation
    this.hubSubscriptions.add(
      this.form.get('pricingSchemaId')!.valueChanges.subscribe((planId) => {
        const normalized = planId ? String(planId) : null;
        this.selectedPlanId.set(normalized);
        this.onSelectedPlanChanged(normalized);
      }),
    );

    this.hubSubscriptions.add(
      this.auth.sessionChanged$?.subscribe(() => {
        this.handleAuthContextChanged();
      }),
    );

    // Initialize scanner hub connection
    void this.scanHub
      .start()
      .then(() => {
        const gateId = this.auth.getGateId();
        if (gateId) {
          void Promise.resolve(this.scanHub.joinStation(gateId.toString())).catch(() => undefined);
        }
      })
      .catch(() => undefined);

    // Subscribe to scan events
    this.hubSubscriptions.add(
      this.scanHub.scan$.subscribe((msg) => {
        this.handleScannedFile(msg);
      }),
    );
  }

  ngOnDestroy(): void {
    this.listLoadSub?.unsubscribe();
    this.pricingLoadSub?.unsubscribe();
    this.cancelAmbirScan();
    this.revokeAllDocumentBlobUrls();
    this.regTour.cancelTour();
    this.hubSubscriptions.unsubscribe();
  }

  private handleAuthContextChanged(): void {
    this.listLoadSub?.unsubscribe();
    this.pricingLoadSub?.unsubscribe();
    this.cancelAmbirScan();
    this.activeAuthContextKey = this.currentAuthContextKey();

    // Clear stale membership data whenever actor, gate, or permissions change
    this.result.set(null);
    this.catalog.set(null);
    this.editingMembership.set(null);
    this.renewTarget.set(null);
    this.historyTarget.set(null);
    this.activeReceipt.set(null);
    this.frozenCreate.set(null);
    this.unrecoverableCreateRecord.set(null);
    this.creationVerificationNote.set(null);
    this.searchText.set('');
    this.pageNumber.set(1);
    this.reset();

    if (this.auth.isLoggedIn()) {
      this.checkUnresolvedCreationRecovery();
      if (this.canCreate || this.canRenew || this.canRead) {
        this.loadPricingSchemas();
      }
      if (this.canRead) {
        this.load();
      }
    }
  }

  private clearProtectedStateOnForbidden(): void {
    this.listLoadSub?.unsubscribe();
    this.result.set(null);
    this.editingMembership.set(null);
    this.renewTarget.set(null);
    this.historyTarget.set(null);
    this.activeReceipt.set(null);
  }

  copyPendingRequestId(requestId: string): void {
    if (!requestId) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(requestId)
        .then(() => this.toast.success(this.t('requestIdCopied')))
        .catch(() => undefined);
    }
  }

  private checkUnresolvedCreationRecovery(): void {
    const pending = this.recoverySvc.getPendingForCurrentActor('create');
    if (pending.length > 0 && !this.frozenCreate()) {
      this.unrecoverableCreateRecord.set(pending[pending.length - 1]);
    }
  }

  /**
   * Authoritatively searches backend membership history for the exact unresolved requestId.
   * Recovery metadata is ONLY cleared when an exact matching requestId is confirmed by the backend.
   */
  verifyUnresolvedCreation(): void {
    if (this.verifyingCreation()) return;

    const pendingRequestId =
      this.frozenCreate()?.requestId ?? this.unrecoverableCreateRecord()?.requestId ?? null;
    if (!pendingRequestId) return;

    if (!this.auth.hasPermission('ViewMembershipFinance')) {
      const msg = this.t('unrecoverableNoFinancePermMsg');
      this.creationVerificationNote.set(msg);
      this.toast.warn(msg);
      return;
    }

    this.verifyingCreation.set(true);
    this.creationVerificationNote.set(null);

    this.financeSvc
      .getMembershipHistoryReport({ pageNumber: 1, pageSize: 100 })
      .subscribe({
        next: (page) => {
          this.verifyingCreation.set(false);
          const matched = page.data.find((item) => item.requestId === pendingRequestId);

          if (matched) {
            this.recoverySvc.clearPending(pendingRequestId);
            this.frozenCreate.set(null);
            this.unrecoverableCreateRecord.set(null);
            this.createOpState.set('Succeeded');
            this.creationVerificationNote.set(null);
            this.toast.success(this.t('unrecoverableVerifiedSuccess'));
            this.reset();
            this.load();
            return;
          }

          // Absence from queried page does NOT prove failure — keep recovery lock active!
          const msg = this.t('unrecoverableNotFoundMsg');
          this.creationVerificationNote.set(msg);
          this.toast.warn(msg);
        },
        error: () => {
          this.verifyingCreation.set(false);
          const msg = this.t('unrecoverableNotFoundMsg');
          this.creationVerificationNote.set(msg);
          this.toast.warn(msg);
        },
      });
  }

  hasPendingRenewalFor(membershipId: string): boolean {
    return this.recoverySvc.hasPendingForCurrentActor('renew', membershipId);
  }

  private onSelectedPlanChanged(planId: string | null): void {
    if (this.isEditing() || this.isCreateFrozen()) return;
    const plan = planId ? this.catalog()?.byId.get(planId) ?? null : null;
    this.lastSelectedPlanQuoteKey = plan ? this.buildPlanQuoteKey(plan) : null;
    // Always reset payment confirmation whenever selected plan changes
    this.paymentConfirmed.set(false);
    this.createOpState.set(plan ? 'AwaitingConfirmation' : 'Idle');
  }

  private buildPlanQuoteKey(plan: SubscriptionPlan): string {
    return `${plan.id}|${plan.price}|${plan.durationType}|${plan.durationValue}`;
  }

  onPaymentConfirmChange(checked: boolean): void {
    if (this.isCreateFrozen()) return;
    this.paymentConfirmed.set(checked);
  }

  private handleScannedFile(msg: ScanFileMessage): void {
    if (!this.auth.isLoggedIn() || !this.isSameAuthContext(this.activeAuthContextKey)) {
      return;
    }
    const attached = this.attachScannedMessage(msg, true);
    if (attached) {
      this.toast.success(this.t('scanner_ready') + ': ' + msg.fileName);
    }
  }

  startAmbirScan(): void {
    if (
      this.ambirScanLoading() ||
      this.isCreateFrozen() ||
      this.saving() ||
      this.hubSubscriptions.closed ||
      !this.canUseAmbirScanner
    ) {
      return;
    }

    const contextKey = this.currentScanContextKey();
    this.ambirScanLoading.set(true);
    this.ambirScanError.set(null);
    this.cdr.markForCheck();

    this.ambirScanSub?.unsubscribe();
    this.ambirScanSub = this.ambirScanner
      .scan()
      .pipe(
        finalize(() => {
          this.ambirScanLoading.set(false);
          this.cdr.markForCheck();
        }),
      )
      .subscribe({
        next: (result) => {
          if (
            this.hubSubscriptions.closed ||
            !this.auth.isLoggedIn() ||
            !this.isSameScanContext(contextKey)
          ) {
            return;
          }

          let attachedCount = 0;
          let invalidCount = result.skippedInvalidCount;

          for (const page of result.pages) {
            const attached = this.attachScannedMessage(
              {
                fileName: page.fileName,
                contentType: page.contentType,
                bytes: page.base64Data,
              },
              false,
            );
            if (attached) {
              attachedCount += 1;
            } else {
              invalidCount += 1;
            }
          }

          if (attachedCount === 0) {
            const message = this.t('ambir_scan_invalid_image');
            this.ambirScanError.set(message);
            this.toast.error(message);
            this.cdr.markForCheck();
            return;
          }

          this.ambirScanError.set(null);
          if (invalidCount > 0) {
            this.toast.warn(this.t('ambir_scan_partial_invalid'));
          }
          this.cdr.markForCheck();
        },
        error: (err) => {
          if (
            this.hubSubscriptions.closed ||
            !this.auth.isLoggedIn() ||
            !this.isSameScanContext(contextKey)
          ) {
            return;
          }
          const message = this.mapAmbirScannerError(err);
          this.ambirScanError.set(message);
          this.toast.error(message);
          this.cdr.markForCheck();
        },
      });
  }

  private attachScannedMessage(msg: ScanFileMessage, showToastOnError: boolean): boolean {
    if (!msg?.fileName?.trim() || !this.hasScanPayloadBytes(msg.bytes)) {
      if (showToastOnError) this.toast.error(this.t('ambir_scan_invalid_image'));
      return false;
    }

    try {
      const attachment = this.scannerAttachment.fromScanMessage(msg);
      if (!attachment.size) {
        this.scannerAttachment.revokeUrl(attachment.url);
        if (showToastOnError) this.toast.error(this.t('ambir_scan_invalid_image'));
        return false;
      }

      const previousPreviewUrl = this.scannedFile()?.url;
      if (
        previousPreviewUrl?.startsWith('blob:') &&
        !this.documents().some((doc) => doc.dataUrl === previousPreviewUrl)
      ) {
        this.scannerAttachment.revokeUrl(previousPreviewUrl);
      }

      this.scannedFile.set({
        name: attachment.name,
        url: attachment.url,
        safeUrl: attachment.safeUrl,
        type: attachment.type,
        bytes: attachment.bytes,
      });

      const doc: DocumentItem = {
        name: attachment.name,
        mime: attachment.type,
        size: attachment.size,
        dataUrl: attachment.url,
        isImage: attachment.type.startsWith('image/'),
        file: attachment.file,
      };

      this.documents.set([...this.documents(), doc]);
      this.cdr.markForCheck();
      return true;
    } catch {
      if (showToastOnError) this.toast.error(this.t('ambir_scan_invalid_image'));
      return false;
    }
  }

  private hasScanPayloadBytes(bytes: unknown): boolean {
    if (typeof bytes === 'string') return bytes.trim().length > 0;
    if (bytes instanceof ArrayBuffer) return bytes.byteLength > 0;
    if (ArrayBuffer.isView(bytes)) return bytes.byteLength > 0;
    if (Array.isArray(bytes)) return bytes.length > 0;
    return false;
  }

  private mapAmbirScannerError(err: unknown): string {
    if (err instanceof AmbirScannerError) {
      switch (err.code) {
        case 'service_unavailable':
        case 'invalid_config':
          return this.t('ambir_scan_unavailable');
        case 'busy':
        case 'scan_in_progress':
          return this.t('ambir_scan_busy');
        case 'disconnected':
          return this.t('ambir_scan_disconnected');
        case 'no_paper':
          return this.t('ambir_scan_no_paper');
        case 'paper_jam':
          return this.t('ambir_scan_paper_jam');
        case 'cancelled':
          return this.t('ambir_scan_cancelled');
        case 'timeout':
          return this.t('ambir_scan_timeout');
        case 'empty_response':
          return this.t('ambir_scan_empty');
        case 'invalid_image':
          return this.t('ambir_scan_invalid_image');
        default:
          return this.t('ambir_scan_failed');
      }
    }
    return this.t('ambir_scan_failed');
  }

  private cancelAmbirScan(): void {
    this.ambirScanSub?.unsubscribe();
    this.ambirScanSub = undefined;
    this.ambirScanLoading.set(false);
    this.ambirScanError.set(null);
  }

  private currentAuthContextKey(): string {
    const perms = this.auth.permissions.slice().sort().join(',');
    return `${String(this.auth.userId ?? '')}::${String(this.auth.getGateId() ?? '')}::${perms}`;
  }

  private isSameAuthContext(expectedKey: string): boolean {
    return (
      !this.hubSubscriptions.closed &&
      (!expectedKey || this.currentAuthContextKey() === expectedKey)
    );
  }

  private currentScanContextKey(): string {
    return `${this.currentAuthContextKey()}::${String(this.editingId() ?? 'create')}`;
  }

  private isSameScanContext(expectedKey: string): boolean {
    return !this.hubSubscriptions.closed && this.currentScanContextKey() === expectedKey;
  }

  private revokeAllDocumentBlobUrls(): void {
    const urls = new Set<string>();
    for (const doc of this.documents()) {
      if (doc.dataUrl?.startsWith('blob:')) {
        urls.add(doc.dataUrl);
      }
    }
    const previewUrl = this.scannedFile()?.url;
    if (previewUrl?.startsWith('blob:')) {
      urls.add(previewUrl);
    }
    for (const url of urls) {
      this.scannerAttachment.revokeUrl(url);
    }
    this.scannedFile.set(null);
  }

  // ===== i18n helper =====
  private t(key: string): string {
    return this.lang.translate(this.dict, key);
  }

  // ===== Data =====
  selectPlan(id: string) {
    if (this.isEditing() || this.isCreateFrozen() || this.loadingSchemas() ||
        !this.catalog()?.byId.has(id) || this.selectedPlanId() === id) return;
    const control = this.form.controls['pricingSchemaId'];
    control.setValue(id);
    control.markAsTouched();
    control.markAsDirty();
  }

  loadPricingSchemas() {
    if (this.loadingSchemas()) return;
    this.pricingLoadSub?.unsubscribe();
    this.loadingSchemas.set(true);
    this.schemasError.set(null);
    const contextKey = this.currentAuthContextKey();
    this.pricingLoadSub = this.svc.getSubscriptionTree().subscribe({
      next: (catalog) => {
        if (!this.isSameAuthContext(contextKey)) return;
        this.catalog.set(catalog);
        this.loadingSchemas.set(false);

        // If a selected plan's price or duration changed after refresh, reset payment confirmation
        const currentId = this.selectedPlanId();
        if (!this.isEditing() && !this.isCreateFrozen() && currentId) {
          const updated = catalog.byId.get(currentId);
          if (!updated) {
            this.form.get('pricingSchemaId')?.setValue(null);
            this.paymentConfirmed.set(false);
          } else {
            const nextKey = this.buildPlanQuoteKey(updated);
            if (this.lastSelectedPlanQuoteKey && this.lastSelectedPlanQuoteKey !== nextKey) {
              this.paymentConfirmed.set(false);
            }
            this.lastSelectedPlanQuoteKey = nextKey;
          }
        }
      },
      error: (err) => {
        if (!this.isSameAuthContext(contextKey)) return;
        this.catalog.set(null);
        this.schemasError.set(err instanceof PricingContractError
          ? err.localized(this.lang.isRTL()) : this.t('schemasLoadFailed'));
        if (!(err instanceof PricingContractError)) this.toast.fromProblem(err);
        this.loadingSchemas.set(false);
      },
    });
  }

  onSearchInput(value: string): void {
    this.searchText.set(value);
    this.pageNumber.set(1);
    this.searchTrigger$.next();
  }

  submitSearch(): void {
    if (!this.canRead) return;
    this.pageNumber.set(1);
    this.load();
  }

  clearSearch(): void {
    if (!this.searchText()) return;
    this.searchText.set('');
    this.pageNumber.set(1);
    if (this.canRead) {
      this.load();
    }
  }

  load() {
    if (!this.canRead) {
      this.result.set(null);
      this.loading.set(false);
      return;
    }
    this.listLoadSub?.unsubscribe();
    this.loading.set(true);
    const contextKey = this.currentAuthContextKey();
    const activeSearch = this.searchText().trim();
    this.listLoadSub = this.svc
      .getMemberships(this.pageNumber(), this.pageSize(), activeSearch || undefined)
      .subscribe({
        next: (res) => {
          if (!this.isSameAuthContext(contextKey)) return;
          this.result.set(res);
          // Keep renewTarget synced with a fresh object reference so signal inputs react (FE-04)
          const activeRenew = this.renewTarget();
          if (activeRenew) {
            const refreshed = (res?.data ?? []).find((m) => m.id === activeRenew.id);
            if (refreshed) {
              this.renewTarget.set({ ...refreshed });
            }
          }
          // Keep editingMembership synced if reconciling uncertain PUT outcome
          const activeEdit = this.editingMembership();
          if (activeEdit && this.editOutcomeUncertain()) {
            const refreshed = (res?.data ?? []).find((m) => m.id === activeEdit.id);
            if (refreshed) {
              this.editOutcomeUncertain.set(false);
              this.populateEditForm(refreshed);
            }
          }
        },
        error: (err) => {
          if (!this.isSameAuthContext(contextKey)) return;
          console.error(err);
          const status = Number(err?.status ?? 0);
          const codes = this.errorExtractor.extractErrorCodes(err);
          if (status === 401 || status === 403 || codes.includes('Membership.Forbidden')) {
            this.clearProtectedStateOnForbidden();
          }
          this.toast.fromProblem(err);
          this.loading.set(false);
        },
        complete: () => this.loading.set(false),
      });
  }

  // ===== Paging actions =====
  first() {
    if (this.pageNumber() === 1) return;
    this.pageNumber.set(1);
    this.load();
  }
  prev() {
    if (!this.hasPrev()) return;
    this.pageNumber.set(this.pageNumber() - 1);
    this.load();
  }
  next() {
    if (!this.hasNext()) return;
    this.pageNumber.set(this.pageNumber() + 1);
    this.load();
  }
  last() {
    const lastPage = this.totalPages();
    if (!lastPage || this.pageNumber() === lastPage) return;
    this.pageNumber.set(lastPage);
    this.load();
  }
  changePageSize(size: number) {
    this.pageSize.set(size);
    this.pageNumber.set(1);
    this.load();
  }

  // ===== Validators =====
  plateRequiredValidator(group: AbstractControl) {
    const joined = this.joinPlate(group.value as PlateGroup);
    if (!joined) return { required: true };
    if (joined.length > 20) return { maxlength: true };
    return null;
  }

  // ===== NFC read =====
  async readCard() {
    if (this.readingCard() || this.isCreateFrozen()) return;
    this.readingCard.set(true);
    try {
      const uid = await this.nfc.readUID();
      // Trim outer whitespace, normalize blank to null, preserve leading zeros & original casing;
      // populate the optional card field WITHOUT auto-submitting the financial operation.
      const normalized = normalizeOptionalCardNumber(uid);
      this.form.get('cardNo')?.setValue(normalized);
      this.form.get('cardNo')?.markAsDirty();
      this.form.get('cardNo')?.markAsTouched();
      this.form.get('cardNo')?.updateValueAndValidity();
      this.toast.success(this.t('readCard'));
    } catch (err: any) {
      console.error(err);
      const msg = err?.message || this.t('readCardError');
      this.toast.error(msg);
    } finally {
      this.readingCard.set(false);
    }
  }

  // ===== Documents (upload/preview) =====
  openScanner(inputEl: HTMLInputElement) {
    if (this.isCreateFrozen()) return;
    try {
      inputEl.click();
    } catch {}
  }

  async onPickDocuments(ev: Event) {
    if (this.isCreateFrozen()) return;
    const files = (ev.target as HTMLInputElement).files;
    if (!files || !files.length) return;

    const addeds: DocumentItem[] = [];
    for (const f of Array.from(files)) {
      const dataUrl = await fileToDataUrl(f);
      addeds.push({
        name: f.name,
        mime: f.type || 'application/octet-stream',
        size: f.size,
        dataUrl,
        isImage: isImageMime(f.type),
        file: f,
      });
    }
    this.documents.set([...this.documents(), ...addeds]);
    (ev.target as HTMLInputElement).value = '';
  }

  openPreview(d: DocumentItem) {
    this.currentPreview.set(d);
    this.previewOpen.set(true);
    queueMicrotask(() => {
      const overlay = document.querySelector('.preview-overlay') as HTMLElement | null;
      overlay?.focus();
    });
  }
  closePreview(_: MouseEvent) {
    this.previewOpen.set(false);
    this.currentPreview.set(null);
  }
  forceClose() {
    this.previewOpen.set(false);
    this.currentPreview.set(null);
  }

  removeDocument(index: number) {
    if (this.isCreateFrozen()) return;
    const arr = [...this.documents()];
    const doc = arr[index];
    if (!doc) return;
    if (doc.remoteId) {
      this.removedRemoteIds.set([...this.removedRemoteIds(), doc.remoteId]);
    }
    if (doc.dataUrl?.startsWith('blob:')) {
      this.scannerAttachment.revokeUrl(doc.dataUrl);
      if (this.scannedFile()?.url === doc.dataUrl) {
        this.scannedFile.set(null);
      }
    }
    arr.splice(index, 1);
    this.documents.set(arr);
  }

  // ===== Plate helpers =====
  private normalizeLetters(raw: string): string {
    if (!raw) return '';
    const letters =
      raw
        .replace(/\s+/g, '')
        .toUpperCase()
        .match(/[A-Z\u0621-\u064A]/g) ?? [];
    return letters.join(' ');
  }

  formatLetters(ctrl: 'p2') {
    const group = this.form.get('plate');
    if (!group) return;
    const c = group.get(ctrl);
    const val = (c?.value ?? '') as string;
    const formatted = this.normalizeLetters(val);
    if (formatted !== val) {
      c?.setValue(formatted, { emitEvent: false });
      c?.markAsDirty();
    }
  }

  private joinPlate(plate: PlateGroup): string {
    const p1 = (plate?.p1 ?? '').toString().trim();
    const p2 = this.normalizeLetters(plate?.p2 ?? '');
    const p4 = (plate?.p4 ?? '').toString().trim();
    return [p1, p2, p4].filter(Boolean).join(' ');
  }

  // ===== Submit (Create OR Profile-Only Edit) =====
  save() {
    if (this.saving()) return;

    if (this.isEditing()) {
      this.submitProfileUpdate();
    } else {
      this.submitMembershipCreation();
    }
  }

  private membershipProfile(): MembershipProfile {
    const v = this.form.getRawValue();
    return {
      memberName: String(v.subscriberName ?? '').trim(),
      phone: String(v.phone ?? '').trim(),
      nationalId: String(v.nationalId ?? '').trim(),
      vehicleNumber: this.joinPlate(v.plate),
      cardNumber: normalizeOptionalCardNumber(v.cardNo),
      files: this.documents().flatMap((doc) => (doc.file ? [doc.file] : [])),
    };
  }

  private submitMembershipCreation(): void {
    if (!this.canCreate) {
      this.toast.error(
        this.lang.isRTL()
          ? 'ليس لديك صلاحية إنشاء اشتراك.'
          : 'You do not have permission to create memberships.',
      );
      return;
    }

    if (this.isCreateFrozen() || this.loadingSchemas()) return;

    this.form.markAllAsTouched();
    this.form.get('plate')?.markAllAsTouched();
    if (this.form.invalid) return;

    const plan = this.selectedPlan();
    if (!plan) {
      this.form.get('pricingSchemaId')?.setErrors({ required: true });
      this.toast.warn(this.t('schemaRequired'));
      return;
    }

    if (plan.price > 0 && !this.paymentConfirmed()) {
      this.toast.warn(this.t('paymentConfirmRequired'));
      return;
    }

    const submission: FrozenCreateSubmission = {
      ...this.membershipProfile(),
      ...createMembershipPurchase(plan, this.paymentConfirmed()),
      planName: plan.name,
    };

    this.frozenCreate.set(submission);
    // Store only non-sensitive metadata (NEVER nationalId, phone, or binary files)
    this.recoverySvc.savePending({
      kind: 'create',
      requestId: submission.requestId,
      summaryLabel: submission.planName,
      amount: submission.expectedAmount,
      canReplayFromStorage: false,
    });

    this.dispatchCreation(submission, false);
  }

  replayFrozenCreation(): void {
    const submission = this.frozenCreate();
    if (!submission || this.saving()) return;
    this.dispatchCreation(submission, true);
  }

  private dispatchCreation(submission: FrozenCreateSubmission, isReplay: boolean): void {
    this.saving.set(true);
    this.createOpState.set('Submitting');

    this.svc.addMembership(submission, true).subscribe({
      next: (receipt) => {
        this.saving.set(false);
        this.recoverySvc.clearPending(submission.requestId);
        this.frozenCreate.set(null);
        this.createOpState.set('Succeeded');

        if (!isReplay) {
          this.toast.success(this.t('savedOk'));
        }

        this.activeReceipt.set({
          receipt,
          mode: 'create',
          memberName: submission.memberName,
          planName: submission.planName,
        });

        this.dashboardHub.notifyGateBalanceChanged();
        this.reset();
        this.load();
      },
      error: (err) => {
        this.saving.set(false);
        const status = Number(err?.status ?? 0);
        const codes = this.errorExtractor.extractErrorCodes(err);

        if (codes.includes('Membership.Forbidden')) {
          this.clearProtectedStateOnForbidden();
          this.toast.fromProblem(err);
          return;
        }

        if (isUncertainFinancialOutcome(err, codes)) {
          this.createOpState.set('OutcomeUnknown');
          this.toast.warn(this.t('unknownOutcomeMessage'));
          return;
        }

        // Definitive rejection -> clear pending recovery & UUID, require fresh confirmation if quote changed
        this.recoverySvc.clearPending(submission.requestId);
        this.frozenCreate.set(null);
        this.unrecoverableCreateRecord.set(null);
        this.creationVerificationNote.set(null);
        this.createOpState.set('DefinitivelyRejected');

        if (codes.includes('Membership.CardNumberAlreadyExists')) {
          const cardCtrl = this.form.get('cardNo');
          cardCtrl?.setErrors({ ...(cardCtrl.errors ?? {}), duplicateCard: true });
          cardCtrl?.markAsTouched();
        }

        if (
          codes.includes('Membership.PriceMismatch') ||
          codes.includes('Membership.DurationMismatch') ||
          codes.includes('Membership.DurationRequired') ||
          codes.includes('PricingScheme.Subscription.Required') ||
          codes.includes('PricingScheme.NotFound')
        ) {
          this.paymentConfirmed.set(false);
          this.loadPricingSchemas();
        }

        if (status === 401 || status === 403) {
          this.clearProtectedStateOnForbidden();
        }

        this.toast.fromProblem(err);
      },
    });
  }

  private submitProfileUpdate(): void {
    if (!this.canEdit) {
      this.toast.error(
        this.lang.isRTL()
          ? 'ليس لديك صلاحية تعديل بيانات المشتركين.'
          : 'You do not have permission to edit memberships.',
      );
      return;
    }

    const editing = this.editingMembership();
    if (!editing) return;

    this.form.markAllAsTouched();
    this.form.get('plate')?.markAllAsTouched();
    if (this.form.invalid) return;

    this.saving.set(true);
    this.editOutcomeUncertain.set(false);

    const profile = this.membershipProfile();
    const existingCard = normalizeOptionalCardNumber(editing.cardNumber);
    // Retain existing card by omitting cardNumber when unchanged or cleared (removal is not supported)
    const effectiveCardForUpdate =
      profile.cardNumber !== null && profile.cardNumber !== existingCard
        ? profile.cardNumber
        : null;

    const request = {
      ...profile,
      cardNumber: effectiveCardForUpdate,
      id: editing.id,
      removeAttachmentIds: this.removedRemoteIds(),
    };
    this.svc.updateMembership(request, true).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.success(this.t('updateSuccess'));
        this.editingMembership.set(null);
        this.reset();
        this.load();
      },
      error: (err) => {
        this.saving.set(false);
        const status = err?.status ?? 0;
        const codes = this.errorExtractor.extractErrorCodes(err);

        if (status === 401 || status === 403 || codes.includes('Membership.Forbidden')) {
          this.clearProtectedStateOnForbidden();
          this.toast.fromProblem(err);
          return;
        }

        if (status === 0 || status === 502 || status === 503 || status === 504) {
          // Uncertain PUT outcome: reload profile & attachments before resubmitting
          this.editOutcomeUncertain.set(true);
          this.toast.warn(this.t('editUnknownNotice'));
          return;
        }

        if (codes.includes('Membership.CardNumberAlreadyExists')) {
          const cardCtrl = this.form.get('cardNo');
          cardCtrl?.setErrors({ ...(cardCtrl.errors ?? {}), duplicateCard: true });
          cardCtrl?.markAsTouched();
        }

        if (codes.includes('Membership.NotFound')) {
          this.editingMembership.set(null);
          this.reset();
          this.load();
        }

        this.toast.fromProblem(err);
      },
    });
  }

  reloadEditingProfile(): void {
    this.load();
  }

  reset() {
    this.cancelAmbirScan();
    this.revokeAllDocumentBlobUrls();
    this.editOutcomeUncertain.set(false);
    this.paymentConfirmed.set(false);
    this.selectedPlanId.set(null);
    this.lastSelectedPlanQuoteKey = null;
    this.createOpState.set('Idle');
    this.frozenCreate.set(null);

    // Restore required validator on pricingSchemaId for Create mode
    const planCtrl = this.form.get('pricingSchemaId');
    planCtrl?.setValidators([Validators.required]);
    planCtrl?.updateValueAndValidity({ emitEvent: false });

    this.form.reset({
      pricingSchemaId: null,
      cardNo: null,
      subscriberName: '',
      phone: '',
      nationalId: '',
      plate: { p1: '', p2: '', p3: '', p4: '' },
    });
    this.documents.set([]);
    this.removedRemoteIds.set([]);
    this.previewOpen.set(false);
    this.currentPreview.set(null);
    this.syncFormValidity();
  }

  hasErr(ctrlName: string, err?: string) {
    const c = this.form.get(ctrlName);
    if (!c) return false;
    return err ? !!(c.touched && c.errors?.[err]) : !!(c.touched && c.invalid);
  }

  humanSize(bytes: number) {
    if (bytes < 1024) return `${bytes} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(1)} KB`;
    const mb = kb / 1024;
    return `${mb.toFixed(1)} MB`;
  }

  // ===== CRUD & Lifecycle Actions =====
  editMembership(row: ParkingMembershipDto) {
    if (!this.canEdit) {
      this.toast.error(
        this.lang.isRTL()
          ? 'ليس لديك صلاحية تعديل بيانات المشتركين.'
          : 'You do not have permission to edit memberships.',
      );
      return;
    }

    if (this.createOpState() === 'Submitting' || !!this.frozenCreate()) {
      this.toast.warn(this.t('unknownOutcomeMessage'));
      return;
    }

    this.editOutcomeUncertain.set(false);
    this.populateEditForm(row);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private populateEditForm(row: ParkingMembershipDto): void {
    this.cancelAmbirScan();
    this.revokeAllDocumentBlobUrls();
    this.editingMembership.set(row);
    this.paymentConfirmed.set(false);
    this.removedRemoteIds.set([]);

    // Remove plan validator in profile-only Edit mode so legacy unavailable plans stay editable
    const planCtrl = this.form.get('pricingSchemaId');
    planCtrl?.clearValidators();
    planCtrl?.setValue(null, { emitEvent: false });
    planCtrl?.updateValueAndValidity({ emitEvent: false });

    const vehicleNum = row.vehicleNumber || '';
    const parts = vehicleNum.split(' ').filter(Boolean);
    const numbers: string[] = [];
    const letters: string[] = [];

    for (const part of parts) {
      if (/^\d+$/.test(part)) {
        numbers.push(part);
      } else {
        letters.push(part);
      }
    }

    this.form.patchValue({
      subscriberName: row.name,
      phone: row.phone,
      nationalId: row.nationalId,
      cardNo: normalizeOptionalCardNumber(row.cardNumber),
      plate: {
        p1: '',
        p2: letters.join(' '),
        p3: '',
        p4: numbers.join(''),
      },
    });

    this.documents.set(this.mapRemoteDocuments(row));
    this.syncFormValidity();
  }

  openRenewModal(row: ParkingMembershipDto): void {
    if (!this.canRenew) {
      this.toast.error(
        this.lang.isRTL()
          ? 'ليس لديك صلاحية تجديد الاشتراكات.'
          : 'You do not have permission to renew memberships.',
      );
      return;
    }
    this.renewTarget.set(row);
  }

  closeRenewModal(): void {
    this.renewTarget.set(null);
  }

  onRenewalReloadRequested(event: { plans?: boolean; memberships?: boolean }): void {
    if (event.plans) this.loadPricingSchemas();
    if (event.memberships) this.load();
  }

  onMembershipRenewed(event: { receipt: MembershipReceipt; planName: string }): void {
    const member = this.renewTarget();
    this.renewTarget.set(null);
    this.activeReceipt.set({
      receipt: event.receipt,
      mode: 'renew',
      memberName: member?.name ?? '',
      planName: event.planName,
    });
    this.dashboardHub.notifyGateBalanceChanged();
    this.load();
  }

  openHistoryModal(row: ParkingMembershipDto): void {
    if (!this.canViewHistory) {
      this.toast.error(
        this.lang.isRTL()
          ? 'ليس لديك صلاحية عرض سجل الاشتراك.'
          : 'You do not have permission to view membership history.',
      );
      return;
    }
    this.historyTarget.set(row);
  }

  closeHistoryModal(): void {
    this.historyTarget.set(null);
  }

  closeReceiptModal(): void {
    this.activeReceipt.set(null);
  }

  cancelEdit() {
    this.editingMembership.set(null);
    this.reset();
  }

  startRegistrationTour() {
    this.regTour.startTour();
  }

  // ===== Presentation Helpers =====
  planNameForRow(row: ParkingMembershipDto): string {
    return currentPlanLabel(row, this.catalog());
  }

  isMembershipExpired(row: ParkingMembershipDto): boolean {
    return isCairoDateExpired(row.endDate);
  }

  formatCardDisplay(cardNumber: string | null | undefined): string {
    return normalizeOptionalCardNumber(cardNumber) ?? this.t('cardNotAssigned');
  }

  hasAssignedCard(cardNumber: string | null | undefined): boolean {
    return normalizeOptionalCardNumber(cardNumber) !== null;
  }

  formatEndDate(raw: string | null | undefined): string {
    return formatCairoWallClock(raw, true);
  }

  formatAmount(amount: number | null | undefined): string {
    return formatEgp(amount, this.lang.current);
  }

  formatPlanDuration(plan: SubscriptionPlan): string {
    return formatSubscriptionDuration(plan.durationType, plan.durationValue, this.lang.current);
  }

  private mapRemoteDocuments(row: ParkingMembershipDto): DocumentItem[] {
    const remoteFiles = row.vehicleImage ?? row.vehicleImages ?? row.attachments ?? [];
    return remoteFiles
      .map((file) => this.mapRemoteDocument(file))
      .filter((file): file is DocumentItem => !!file);
  }

  private mapRemoteDocument(file: VehicleImageDto): DocumentItem | null {
    const filePath = file.filePath ?? file.imagePath ?? file.path ?? file.url ?? file.fileUrl;
    if (!filePath) return null;

    const apiOrigin = new URL(environment.baseUrl).origin;
    const fullUrl = filePath.startsWith('http')
      ? filePath
      : `${apiOrigin}/${filePath.replace(/^\//, '')}`;

    const fileName = file.fileName ?? file.name ?? filePath.split('/').pop() ?? 'document';
    const mimeType = file.contentType ?? file.mimeType ?? mimeFromFileName(fileName);

    return {
      name: fileName,
      mime: mimeType,
      size: 0,
      dataUrl: fullUrl,
      isImage: mimeType.startsWith('image/'),
      file: null,
      remoteId: file.id,
    };
  }
}

/* ===== Helpers (file utils) ===== */
function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function isImageMime(mime: string) {
  return !!mime && mime.startsWith('image/');
}

function mimeFromFileName(fileName: string) {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'txt') return 'text/plain';
  if (ext === 'doc') return 'application/msword';
  if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (ext === 'xls') return 'application/vnd.ms-excel';
  if (ext === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return 'application/octet-stream';
}
