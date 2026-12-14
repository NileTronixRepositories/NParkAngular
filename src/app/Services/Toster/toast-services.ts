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
      this.warn(
        lang === 'ar'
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
      'Validation.PricingScheme.Exit.DuplicatePosition': 'يوجد تكرار في أرقام ترتيب شرائح الخروج.',
      'Configuration.PricingSchema.Missing': 'إعدادات التعريفة غير مكتملة.',
      'EnterPriceSchema.InvalidForEnterTicket': 'التعريفة المختارة غير صالحة لتذكرة الدخول.',
      EntryRequestNotFound: 'طلب الدخول غير موجود أو انتهت صلاحيته.',
      EntryClientRequestConflict: 'يوجد تعارض في طلب الدخول مع محاولة سابقة. يرجى التحقق من حالة الطلب.',
      EntryAttemptInProgress: 'يوجد محاولة دخول قيد التنفيذ بالفعل لهذا الطلب.',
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
      'Validation.PricingScheme.Exit.DuplicatePosition': 'Duplicate positions are not allowed in the exit pricing order.',
      'Configuration.PricingSchema.Missing': 'Pricing configuration is missing.',
      'EnterPriceSchema.InvalidForEnterTicket': 'The selected pricing scheme is not valid for entrance tickets.',
      EntryRequestNotFound: 'Entry request was not found or has expired.',
      EntryClientRequestConflict: 'This entry request conflicts with a previous request. Please check the request status.',
      EntryAttemptInProgress: 'An entry attempt is already in progress for this request.',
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
