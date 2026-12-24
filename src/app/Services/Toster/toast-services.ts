import { inject, Injectable, signal } from '@angular/core';
import { LanguageService, AppLang } from '../i18n/language-service';
import { ErrorExtractorService } from '../Shared/error-extractor.service';

export type ToastTone = 'success' | 'warn' | 'error' | 'info';

export interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  message: string;
  duration: number;
  leaving?: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class ToastServices {
  private readonly lang = inject(LanguageService);
  private readonly errorExtractor = inject(ErrorExtractorService);
  private readonly handledErrors = new WeakSet<object>();

  private nextId = 1;
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly remainingMs = new Map<number, number>();
  private readonly startedAt = new Map<number, number>();

  private readonly _toasts = signal<ToastItem[]>([]);
  readonly toasts = this._toasts.asReadonly();

  private readonly defaultTitles: Record<
    AppLang,
    {
      success: string;
      warn: string;
      error: string;
      info: string;
      unexpected: string;
      unknown: string;
    }
  > = {
    ar: {
      success: 'تم بنجاح',
      warn: 'تنبيه',
      error: 'خطأ',
      info: 'معلومة',
      unexpected: 'حدث خطأ غير متوقع',
      unknown: 'خطأ غير معروف',
    },
    en: {
      success: 'Success',
      warn: 'Warning',
      error: 'Error',
      info: 'Info',
      unexpected: 'Unexpected error occurred',
      unknown: 'Unknown error',
    },
  };

  private currentLang(): AppLang {
    return this.lang.current ?? 'ar';
  }

  // ================== BASIC TOASTS ==================
  success(message: string, title?: string, duration = 4000): void {
    const lang = this.currentLang();
    this.push('success', message, title ?? this.defaultTitles[lang].success, duration);
  }

  warn(message: string, title?: string, duration = 4500): void {
    const lang = this.currentLang();
    this.push('warn', message, title ?? this.defaultTitles[lang].warn, duration);
  }

  error(message: string, title?: string, duration = 5000): void {
    const lang = this.currentLang();
    this.push('error', message, title ?? this.defaultTitles[lang].error, duration);
  }

  info(message: string, title?: string, duration = 4000): void {
    const lang = this.currentLang();
    this.push('info', message, title ?? this.defaultTitles[lang].info, duration);
  }

  dismiss(id: number): void {
    this.clearTimer(id);
    this.remainingMs.delete(id);
    this.startedAt.delete(id);

    this._toasts.update((list) =>
      list.map((item) => (item.id === id ? { ...item, leaving: true } : item)),
    );

    setTimeout(() => {
      this._toasts.update((list) => list.filter((item) => item.id !== id));
    }, 220);
  }

  pause(id: number): void {
    const timer = this.timers.get(id);
    if (!timer) return;
    clearTimeout(timer);
    this.timers.delete(id);

    const started = this.startedAt.get(id);
    const currentRemaining = this.remainingMs.get(id) ?? 0;
    if (started != null) {
      const elapsed = Date.now() - started;
      this.remainingMs.set(id, Math.max(400, currentRemaining - elapsed));
    }
  }

  resume(id: number): void {
    const remaining = this.remainingMs.get(id);
    if (remaining == null || this.timers.has(id)) return;
    this.scheduleDismiss(id, remaining);
  }

  private push(tone: ToastTone, rawMessage: string, title: string, duration: number): void {
    const message = String(rawMessage ?? '').trim();
    if (!message) return;

    // Prevent exact duplicate active toasts
    const exists = this._toasts().some(
      (item) => !item.leaving && item.tone === tone && item.title === title && item.message === message,
    );
    if (exists) return;

    const id = this.nextId++;
    const item: ToastItem = { id, tone, title, message, duration };

    this._toasts.update((list) => [item, ...list].slice(0, 5));
    this.remainingMs.set(id, duration);
    this.scheduleDismiss(id, duration);
  }

  private scheduleDismiss(id: number, ms: number): void {
    this.clearTimer(id);
    this.startedAt.set(id, Date.now());
    const timer = setTimeout(() => this.dismiss(id), ms);
    this.timers.set(id, timer);
  }

  private clearTimer(id: number): void {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
  }

  // ================== UNIFIED ERROR HANDLER ==================
  fromProblem(err: any): void {
    const lang = this.currentLang();
    const t = this.defaultTitles[lang];

    if (!err) {
      this.error(t.unexpected, t.error);
      return;
    }

    if (typeof err === 'object') {
      if (this.handledErrors.has(err)) {
        return;
      }
      this.handledErrors.add(err);
    }

    const status = err?.status;
    // Always prioritize the exact localized message returned by the backend server
    const backendMessage = this.extractBackendMessage(err);

    if (status === 401) {
      this.warn(
        backendMessage ||
          (lang === 'ar'
            ? 'انتهت الجلسة، يرجى تسجيل الدخول مرة أخرى.'
            : 'Your session has expired. Please sign in again.'),
      );
      return;
    }

    if (backendMessage) {
      this.error(backendMessage, t.error);
      return;
    }

    if (status === 403) {
      this.error(
        lang === 'ar'
          ? 'ليس لديك صلاحية لتنفيذ هذا الإجراء'
          : 'You are not allowed to perform this action',
        t.error,
      );
      return;
    }

    if (status === 429) {
      const retryAfter = err?.headers?.get?.('Retry-After') ?? err?.error?.errors?.[0]?.retryAfter;
      this.warn(
        retryAfter
          ? lang === 'ar'
            ? `تم تجاوز الحد المسموح من الطلبات. يرجى الانتظار ${retryAfter} ثانية ثم المحاولة.`
            : `Too many requests. Please wait ${retryAfter} seconds before trying again.`
          : lang === 'ar'
            ? 'تم تجاوز الحد المسموح من الطلبات، حاول لاحقاً'
            : 'Too many requests. Please try again later.',
      );
      return;
    }

    // Network error
    if (status === 0) {
      this.error(lang === 'ar' ? 'لا يوجد اتصال بالخادم' : 'Cannot connect to server', t.error);
      return;
    }

    // 5xx
    if (status >= 500) {
      this.error(lang === 'ar' ? 'حدث خطأ في الخادم' : 'Server error occurred', t.error);
      return;
    }

    // 404
    if (status === 404) {
      this.error(
        lang === 'ar' ? 'لم يتم العثور على البيانات المطلوبة' : 'Requested resource not found',
        t.error,
      );
      return;
    }

    this.error(t.unexpected, t.error);
  }

  // ================== UNIFIED SUCCESS HANDLER ==================
  fromSuccess(res: any, fallback?: string): void {
    const lang = this.currentLang();
    const t = this.defaultTitles[lang];

    const message = this.errorExtractor.extractSuccessMessage(res, fallback);
    if (message && message.trim()) {
      this.success(message, t.success);
    }
  }

  private readonly errorCodeMessages: Record<AppLang, Record<string, string>> = {
    ar: {
      'Validation.PricingScheme.Type.Invalid': 'نوع التعريفة المحدد غير صالح.',
      'Validation.PricingScheme.Type.Mismatch': 'نوع التعريفة لا يتطابق مع البيانات المدخلة.',
      'Validation.PricingScheme.Fields.Invalid': 'بعض حقول التعريفة غير صالحة أو غير متوافقة مع النوع المحدد.',
      'Validation.PricingScheme.Price.Invalid': 'قيمة السعر غير صالحة.',
      'PricingScheme.Type.Immutable': 'لا يمكن تغيير فئة التعريفة بعد إنشائها. يرجى إنشاء تعريفة جديدة.',
      'PricingScheme.Type.Mismatch': 'فئة التعريفة غير متوافقة مع هذه العملية.',
      'PricingScheme.Fields.Invalid': 'حقول التعريفة غير صالحة لهذه الفئة.',
      'PricingScheme.Price.Invalid': 'قيمة السعر غير صالحة.',
      'PricingScheme.Subscription.Required': 'يرجى اختيار باقة اشتراك صالحة.',
      'PricingScheme.Exit.Required': 'يرجى اختيار تعريفة خروج بالساعة صالحة لكل ترتيب.',
      'PricingScheme.Exit.InvalidConfiguration': 'إعدادات تسعير الخروج غير صالحة. يرجى مراجعة ترتيب شرائح الخروج.',
      'PricingScheme.Exit.OrderBusy': 'يتم تحديث ترتيب شرائح الخروج حالياً من مستخدم آخر. يرجى التحديث وإعادة المحاولة.',
      'PricingScheme.Exit.OrderSaveFailed': 'تعذر حفظ ترتيب شرائح الخروج. تم الحفاظ على الترتيب السابق.',
      'PricingScheme.Update.Failed': 'تعذر تحديث التعريفة. يرجى المحاولة مرة أخرى.',
      'PricingScheme.NotFound': 'التعريفة المطلوبة غير موجودة أو تم حذفها.',
      'PricingSchema.NotFound': 'التعريفة المطلوبة غير موجودة أو تم حذفها.',
      'PricingSchema.NotConfigured': 'إعدادات تسعير الخروج غير مهيأة. يرجى مراجعة إعدادات التسعير.',
      'Membership.NotFound': 'لم يتم العثور على الاشتراك المطلوب.',
      'Membership.EmployeeNotFound': 'لم يتم العثور على الموظف المحدد. يرجى تحديث قائمة الموظفين.',
      'Membership.SettlementNotFound': 'لم يتم العثور على سجل التحصيل المطلوب.',
      'Membership.Phone.Exists': 'رقم الهاتف مسجل بالفعل لمشترك آخر.',
      'Membership.NationalId.Exists': 'الرقم القومي مسجل بالفعل لمشترك آخر.',
      'Membership.CardNumberAlreadyExists': 'رقم كارت NFC مستخدم بالفعل لمشترك آخر.',
      'Membership.IdentityInUse': 'بيانات المركبة أو الكارت مرتبطة حالياً بعملية دخول أو تذكرة نشطة. لا يمكن التعديل الآن.',
      'Membership.PaymentConfirmationRequired': 'يجب تأكيد استلام كامل قيمة الاشتراك من العميل قبل الإرسال.',
      'Membership.RequestIdRequired': 'معرّف الطلب المالي مطلوب لإتمام العملية.',
      'Membership.DurationRequired': 'مدة الاشتراك المطلوبة غير محددة. يرجى إعادة تحميل باقات الاشتراك.',
      'Membership.DurationInvalid': 'مدة الاشتراك المختارة غير صالحة.',
      'Membership.ExpectedEndDateRequired': 'تاريخ انتهاء الاشتراك الحالي مطلوب. يرجى تحديث بيانات الاشتراك.',
      'Membership.PriceMismatch': 'تم تحديث سعر باقة الاشتراك. يرجى مراجعة السعر الجديد وإعادة تأكيد الدفع.',
      'Membership.DurationMismatch': 'تم تحديث مدة باقة الاشتراك. يرجى مراجعة المدة الجديدة وإعادة تأكيد الدفع.',
      'Membership.RenewalConflict': 'تغيرت حالة أو تاريخ انتهاء الاشتراك. يرجى تحديث البيانات وإعادة تأكيد التجديد.',
      'Membership.PlanChangeRequiresRenewal': 'لا يمكن تغيير باقة الاشتراك أثناء تعديل البيانات. يرجى استخدام إجراء تجديد الاشتراك.',
      'Membership.RequestIdConflict': 'يوجد تعارض مع معرّف عملية سابقة. لا تقم بتحصيل المبلغ مرة أخرى واسترجع العملية الأصلية.',
      'Membership.InvalidSelection': 'المعاملات المختارة للتحصيل غير صالحة. يرجى مراجعة التحديد.',
      'Membership.InvalidFilter': 'معايير التصفية أو ترقيم الصفحات غير صالحة.',
      'Membership.SettlementConfirmationRequired': 'يجب إجراء معاينة تحصيل صالحة وتأكيد استلام المبلغ قبل الإرسال.',
      'Membership.TransactionAlreadySettled': 'تم تسليم بعض المعاملات المختارة مسبقاً. يرجى تحديث قائمة المعاملات.',
      'Membership.SettlementConflict': 'تعارض في حالة التحصيل. يرجى تحديث القائمة وإعادة المعاينة.',
      'Membership.SettlementAmountMismatch': 'تغير إجمالي مبلغ التحصيل. يرجى طلب معاينة جديدة.',
      'Membership.ConcurrencyConflict': 'حدث تعارض متزامن أثناء حفظ العملية. يمكنك إعادة المحاولة بنفس العملية الأصلية.',
      'Membership.WriteFailed': 'تعذر تأكيد حفظ العملية المالية. لا تقم بتحصيل المبلغ مرة أخرى وقم بمراجعة أو استرجاع العملية.',
      'Membership.Forbidden': 'ليس لديك صلاحية للوصول إلى هذا الإجراء أو هذا النطاق.',
      'Validation.PricingScheme.Exit.DuplicatePosition': 'يوجد تكرار في أرقام ترتيب شرائح الخروج.',
      'Configuration.PricingSchema.Missing': 'إعدادات التعريفة غير مكتملة.',
      'EnterPriceSchema.InvalidForEnterTicket': 'التعريفة المختارة غير صالحة لتذكرة الدخول.',
      EntryRequestNotFound: 'طلب الدخول غير موجود أو انتهت صلاحيته.',
      EntryClientRequestConflict: 'يوجد تعارض في طلب الدخول مع محاولة سابقة. يرجى التحقق من حالة الطلب.',
      EntryAttemptInProgress: 'يوجد محاولة دخول قيد التنفيذ بالفعل لهذا الطلب.',
      ParkingFull: 'الموقف ممتلئ. لا يمكن السماح بدخول جديد.',
      EntryCapacityBusy: 'يجري التحقق من السعة لطلب آخر. حاول لاحقاً بنفس الطلب.',
      EntryCapacityUnavailable: 'تعذر التحقق من السعة. تواصل مع المسؤول قبل إعادة المحاولة.',
      EntryResourceReserved: 'المورد أو المركبة محجوزة حالياً لطلب دخول آخر قيد التنفيذ.',
      EntryControllerChanged: 'تغيرت وحدة التحكم الخاصة بالبوابة. يرجى التحقق من إعدادات البوابة.',
      EntryCaptureUnavailable: 'تعذر الوصول إلى بيانات الالتقاط أو الكاميرا الخاصة بالبوابة.',
      EntrySubscriberIdentityMismatch: 'بيانات المشترك غير متطابقة مع الكارت أو رقم المركبة.',
      EntryNotAuthorized: 'غير مصرح لك بمتابعة أو إعادة محاولة طلب الدخول هذا.',
      'Validation.EntryClientRequestIdRequired': 'معرّف طلب الدخول مطلوب.',
      EntryAttemptRequestIdRequired: 'معرّف محاولة إعادة الفتح مطلوب.',
      EntryInvalidImage: 'الصورة المرفقة غير صالحة. يرجى التحقق من الملف وإعادة المحاولة.',
      GateOperationPending: 'عملية البوابة لا تزال قيد الانتظار.',
      GateRequestIdConflict:
        'يوجد تعارض في معرّف طلب البوابة مع عملية سابقة. يرجى التحقق من حالة العملية قبل إعادة المحاولة.',
      GateExecutionFailed: 'تعذر تنفيذ أمر فتح البوابة على وحدة التحكم.',
      GateBusy: 'البوابة مشغولة حالياً بعملية أخرى. يرجى الانتظار قليلاً.',
      GateRejected: 'رفضت وحدة التحكم أمر فتح البوابة.',
      GateDispatchTimeout: 'انتهت مهلة إرسال أمر فتح البوابة إلى وحدة التحكم.',
      GateAckTimeout: 'انتهت مهلة انتظار تأكيد استجابة البوابة (ACK).',
      GateDeliveryUnknown: 'حالة وصول أمر فتح البوابة غير مؤكدة. يرجى التحقق من الحارة قبل إعادة المحاولة.',
      GateOperationNotFound: 'عملية البوابة المطلوبة غير موجودة.',
      GateFreshRequestRequired: 'يلزم إنشاء طلب جديد لإعادة تنفيذ أمر البوابة.',
      'Gate.InvalidRequest': 'بيانات طلب البوابة غير صالحة.',
      'Gate.NotFound': 'لم يتم العثور على البوابة المحددة.',
      'Gate.Occupied': 'البوابة مشغولة حالياً بواسطة مستخدم آخر.',
      'Gate.ConcurrencyConflict': 'حدث تعارض متزامن في حالة البوابة. يرجى التحديث وإعادة المحاولة.',
      'Gate.RoleMismatch': 'نوع البوابة لا يتوافق مع صلاحيات دورك الحالي.',
      'Gate.Forbidden': 'غير مصرح بالوصول إلى بيانات هذه البوابة.',
      'Auth.InvalidCredentials': 'اسم المستخدم أو كلمة المرور غير صحيحة.',
      'Auth.SupervisorLogin.Unexpected': 'حدث خطأ غير متوقع أثناء تسجيل دخول المشرف المؤقت.',
      'Configuration.GateForbidden': 'غير مصرح بقراءة إعدادات التشغيل لهذه البوابة.',
      'Configuration.OperationalUnavailable': 'إعدادات التشغيل غير متاحة حالياً لهذه البوابة.',
      'Finance.Forbidden': 'ليس لديك الصلاحية المالية المطلوبة لهذا الإجراء أو النطاق.',
      'Finance.InvalidFilter': 'معايير التصفية أو الترقيم المالي غير صالحة.',
      'Finance.InvalidSelection': 'المعاملات المحددة للتسوية غير صالحة.',
      'Finance.ConfirmationRequired': 'معرّف الطلب والمبلغ الإجمالي المعتمد مطلوبان للتأكيد.',
      'Finance.Unavailable': 'بعض المعاملات المحددة لم تعد متاحة للتسوية. تم تحديث البيانات.',
      'Finance.AlreadySettled': 'تمت تسوية بعض المعاملات المحددة بالفعل.',
      'Finance.TotalChanged': 'تغيّر الإجمالي المالي. يرجى إعادة المعاينة قبل التأكيد.',
      'Finance.SelectionChanged': 'تغيّرت المعاملات المتاحة. يرجى إعادة التحميل والمعاينة.',
      'Finance.RequestConflict': 'معرّف الطلب مرتبط بعملية مالية مختلفة. تحقق من الطلب الأصلي.',
      'Finance.NotFound': 'لم يتم العثور على إيصال التسوية المطلوب.',
      'Finance.DrawerSnapshotChanged': 'تغيّرت معاملات خزينة البوابة بعد المعاينة. يرجى مراجعة المعاينة المحدثة وإعادة التأكيد.',
      'Finance.DrawerAmountChanged': 'تغيّر إجمالي خزينة البوابة بعد المعاينة. يرجى مراجعة المبلغ الجديد وإعادة التأكيد.',
      'Finance.NoOutstandingPayments': 'لا توجد مدفوعات مستحقة في خزينة البوابة للتسوية.',
      'Finance.DrawerRequiresReview': 'توجد مدفوعات تتطلب مراجعة في خزينة البوابة. تم إيقاف التسوية الكاملة حتى حلها.',
      'Finance.WholeDrawerRequired': 'تتطلب هذه البوابة تسوية كامل الخزينة الموحدة في عملية تسليم واحدة.',
      'Finance.SettlementConcurrencyConflict': 'حدث تعارض متزامن أثناء التسوية. يرجى التحقق من نتيجة الطلب الأصلي قبل إعادة المحاولة.',
      'Finance.SettlementFailed': 'تعذر تأكيد إتمام التسوية. تم حفظ بيانات الاسترجاع للتحقق من الطلب الأصلي.',
      'Dashboard.InvalidFilter': 'معايير التصفية المرسلة غير صالحة.',
      'ActiveTickets.Invalid': 'معايير البحث أو الترقيم للتذاكر النشطة غير صالحة.',
      'Database.Unavailable': 'قاعدة البيانات غير متاحة مؤقتاً. يرجى المحاولة مرة أخرى بعد قليل.',
    },
    en: {
      'Validation.PricingScheme.Type.Invalid': 'The selected pricing category is invalid.',
      'Validation.PricingScheme.Type.Mismatch': 'The pricing category does not match the submitted fields.',
      'Validation.PricingScheme.Fields.Invalid': 'One or more pricing fields are invalid for this category.',
      'Validation.PricingScheme.Price.Invalid': 'The pricing amount is invalid.',
      'PricingScheme.Type.Immutable': 'Changing an existing pricing scheme category is not allowed. Please create a new scheme.',
      'PricingScheme.Type.Mismatch': 'The pricing scheme category is incompatible with this operation.',
      'PricingScheme.Fields.Invalid': 'Pricing scheme fields are invalid for this category.',
      'PricingScheme.Price.Invalid': 'The pricing amount is invalid.',
      'PricingScheme.Subscription.Required': 'Please select a valid subscription pricing scheme.',
      'PricingScheme.Exit.Required': 'Select a valid hourly exit pricing scheme for each order position.',
      'PricingScheme.Exit.InvalidConfiguration': 'Exit pricing configuration is invalid. Please review the exit pricing order.',
      'PricingScheme.Exit.OrderBusy': 'Exit pricing order is currently being updated by another administrator. Refreshing current order.',
      'PricingScheme.Exit.OrderSaveFailed': 'Failed to save exit pricing order. Your previously saved configuration was preserved.',
      'PricingScheme.Update.Failed': 'Failed to update the pricing scheme. Please try again.',
      'PricingScheme.NotFound': 'The requested pricing scheme was not found or was deleted.',
      'PricingSchema.NotFound': 'The requested pricing scheme was not found or was deleted.',
      'PricingSchema.NotConfigured': 'Exit pricing is not configured. Please review the exit pricing configuration.',
      'Membership.NotFound': 'The requested membership was not found.',
      'Membership.EmployeeNotFound': 'The selected employee was not found. Please refresh the selection.',
      'Membership.SettlementNotFound': 'The requested settlement record was not found.',
      'Membership.Phone.Exists': 'This phone number is already registered to another member.',
      'Membership.NationalId.Exists': 'This national ID is already registered to another member.',
      'Membership.CardNumberAlreadyExists': 'This NFC card number is already assigned to another member.',
      'Membership.IdentityInUse': 'This vehicle or card identity is currently tied to an active entry or parking session and cannot be modified right now.',
      'Membership.PaymentConfirmationRequired': 'You must explicitly confirm receipt of the full subscription fee.',
      'Membership.RequestIdRequired': 'A valid financial request identifier is required.',
      'Membership.DurationRequired': 'Subscription duration is missing. Please reload the subscription plans.',
      'Membership.DurationInvalid': 'The selected subscription duration is invalid.',
      'Membership.ExpectedEndDateRequired': 'Current membership expiration date is required. Please reload the membership.',
      'Membership.PriceMismatch': 'The subscription price has changed. Please review the updated price and reconfirm payment.',
      'Membership.DurationMismatch': 'The subscription duration has changed. Please review the updated duration and reconfirm.',
      'Membership.RenewalConflict': 'The membership expiration has changed. Please reload the membership and reconfirm renewal.',
      'Membership.PlanChangeRequiresRenewal': 'Changing the subscription plan is not allowed during profile editing. Please use the Renew action.',
      'Membership.RequestIdConflict': 'This request ID conflicts with an earlier operation. Do not collect payment again; recover the original operation.',
      'Membership.InvalidSelection': 'The selected transactions are invalid. Please check your selection.',
      'Membership.InvalidFilter': 'The report filters or pagination parameters are invalid.',
      'Membership.SettlementConfirmationRequired': 'A valid settlement preview and request identifier are required.',
      'Membership.TransactionAlreadySettled': 'One or more selected transactions have already been settled. Please refresh the list.',
      'Membership.SettlementConflict': 'A settlement conflict occurred. Please refresh outstanding transactions and preview again.',
      'Membership.SettlementAmountMismatch': 'The settlement total has changed. Please request a new preview.',
      'Membership.ConcurrencyConflict': 'A concurrency conflict occurred. Retry or recover using the original operation.',
      'Membership.WriteFailed': 'Could not confirm saving the financial operation. Do not collect payment again; review or recover the original operation.',
      'Membership.Forbidden': 'Access denied. You do not have the required permission or session scope.',
      'Validation.PricingScheme.Exit.DuplicatePosition': 'Duplicate positions are not allowed in the exit pricing order.',
      'Configuration.PricingSchema.Missing': 'Pricing configuration is missing.',
      'EnterPriceSchema.InvalidForEnterTicket': 'The selected pricing scheme is not valid for entrance tickets.',
      EntryRequestNotFound: 'Entry request was not found or has expired.',
      EntryClientRequestConflict: 'This entry request conflicts with a previous request. Please check the request status.',
      EntryAttemptInProgress: 'An entry attempt is already in progress for this request.',
      ParkingFull: 'Parking full. New admission is unavailable.',
      EntryCapacityBusy: 'Another admission is in progress. Try again later with the same request.',
      EntryCapacityUnavailable: 'Capacity cannot be verified. Contact an administrator before retrying.',
      EntryResourceReserved: 'The lane or vehicle is currently reserved by another in-progress entry request.',
      EntryControllerChanged: 'The gate controller configuration changed. Please verify the gate setup.',
      EntryCaptureUnavailable: 'Required gate capture or camera data is currently unavailable.',
      EntrySubscriberIdentityMismatch: 'Subscriber identity does not match the provided card or vehicle number.',
      EntryNotAuthorized: 'You are not authorized to access or retry this entry request.',
      'Validation.EntryClientRequestIdRequired': 'Client request ID is required for entry submission.',
      EntryAttemptRequestIdRequired: 'Attempt request ID is required to retry entry.',
      EntryInvalidImage: 'One or more uploaded images are invalid. Please verify the file and try again.',
      GateOperationPending: 'The gate operation is still pending.',
      GateRequestIdConflict:
        'The gate request ID conflicts with a previous operation. Please verify the operation status before retrying.',
      GateExecutionFailed: 'The gate controller failed to execute the open command.',
      GateBusy: 'The gate is currently busy with another operation. Please wait.',
      GateRejected: 'The gate controller rejected the open command.',
      GateDispatchTimeout: 'Timed out dispatching the open command to the gate controller.',
      GateAckTimeout: 'Timed out waiting for gate controller acknowledgment (ACK).',
      GateDeliveryUnknown: 'Gate command delivery is uncertain. Verify the lane before retrying.',
      GateOperationNotFound: 'The requested gate operation was not found.',
      GateFreshRequestRequired: 'A fresh request is required to open the gate again.',
      'Gate.InvalidRequest': 'The gate operation request is invalid.',
      'Gate.NotFound': 'The selected gate was not found.',
      'Gate.Occupied': 'This gate is currently occupied by another user.',
      'Gate.ConcurrencyConflict': 'Gate status changed concurrently. Please refresh and try again.',
      'Gate.RoleMismatch': 'Your role is not permitted for this gate type.',
      'Gate.Forbidden': 'Access to this gate resource is forbidden.',
      'Auth.InvalidCredentials': 'Invalid username or password.',
      'Auth.SupervisorLogin.Unexpected': 'An unexpected error occurred during temporary supervisor login.',
      'Configuration.GateForbidden': 'Access to operational configuration for this gate is forbidden.',
      'Configuration.OperationalUnavailable': 'Operational configuration is currently unavailable for this gate.',
      'Finance.Forbidden': 'You do not have permission for this financial action or scope.',
      'Finance.InvalidFilter': 'Invalid financial filter or pagination parameters.',
      'Finance.InvalidSelection': 'Invalid settlement selection.',
      'Finance.ConfirmationRequired': 'A valid request ID and expected total amount are required.',
      'Finance.Unavailable': 'Some selected transactions are no longer available for settlement.',
      'Finance.AlreadySettled': 'Some selected transactions have already been settled.',
      'Finance.TotalChanged': 'The settlement total has changed. Please request a new preview.',
      'Finance.SelectionChanged': 'Available transactions changed. Reload and preview again.',
      'Finance.RequestConflict': 'Request ID conflicts with a different settlement payload. Inspect the original request.',
      'Finance.NotFound': 'The requested settlement receipt was not found.',
      'Finance.DrawerSnapshotChanged': 'The gate drawer transactions changed after preview. Review the updated preview and confirm again.',
      'Finance.DrawerAmountChanged': 'The gate drawer total changed after preview. Review the new total and confirm again.',
      'Finance.NoOutstandingPayments': 'There are no outstanding payments in this gate drawer to settle.',
      'Finance.DrawerRequiresReview': 'This gate drawer contains payments requiring review. Whole-drawer settlement is blocked until resolved.',
      'Finance.WholeDrawerRequired': 'This gate requires unified whole-drawer settlement in a single handover.',
      'Finance.SettlementConcurrencyConflict': 'A concurrent settlement conflict occurred. Recover the original request outcome before retrying.',
      'Finance.SettlementFailed': 'Settlement confirmation failed or remained uncertain. Recovery metadata is preserved to verify the original request.',
      'Dashboard.InvalidFilter': 'Invalid filter parameters.',
      'ActiveTickets.Invalid': 'Invalid active tickets search or pagination parameters.',
      'Database.Unavailable': 'Database is temporarily unavailable. Please try again shortly.',
    },
  };

  /**
   * Resolves a localized message for a backend Problem Details / reasonCode.
   */
  getReasonMessage(code?: string | null, fallback?: string | null): string {
    const lang = this.currentLang();
    const normalized = String(code ?? '').trim();
    if (normalized) {
      const mapped = this.errorCodeMessages[lang]?.[normalized];
      if (mapped) return mapped;
    }
    const fb = String(fallback ?? '').trim();
    if (fb) return fb;
    return normalized;
  }

  // ================== PRIVATE HELPERS ==================
  private extractBackendMessage(err: any): string | null {
    const lang = this.currentLang();
    const codes = this.errorExtractor.extractErrorCodes(err);
    for (const code of codes) {
      const mapped = this.errorCodeMessages[lang]?.[code];
      if (mapped) return mapped;
    }
    const msg = this.errorExtractor.extractErrorMessage(err);
    return msg || null;
  }
}
