import { Component, DestroyRef, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, Validators, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';

import {
  DurationType,
  EnterPricingSchemaUpdateDto,
  ExitPricingSchemaAddDto,
  ExitPricingSchemaUpdateDto,
  PricingSchemaAddDto,
  PricingSchemaRow,
  PricingSchemaUpdateRequest,
  PricingSchemeType,
  SubscriptionPricingSchemaAddDto,
  SubscriptionPricingSchemaUpdateDto,
} from '../../Domain/Subscription-type/subscription-type.models';

import { SubscriptionType } from '../../Services/subscription-type/subscription-type';
import { LanguageService, AppLang } from '../../Services/i18n/language-service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { AltaeriffaTourService } from '../../Services/AltaeriffaTour/Altaeriffa-tour.service';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';

type PricingFormShape = {
  id: FormControl<string | null>;
  name: FormControl<string>;
  durationType: FormControl<DurationType>;
  startTime: FormControl<string | null>;
  endTime: FormControl<string | null>;
  price: FormControl<number | null>;
  totalHours: FormControl<number | null>;
  totalDays: FormControl<number | null>;
};

@Component({
  selector: 'app-Altaeriffa-component',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterModule, TranslatePipePipe],
  templateUrl: './Altaeriffa-component.html',
  styleUrl: './Altaeriffa-component.css',
  providers: [
    {
      provide: I18N_DICT,
      useValue: <I18nDict>{
        ar: {
          title: 'إدارة التعريفات',
          helpTour: 'شرح الواجهة',
        },
        en: {
          title: 'Pricing Management',
          helpTour: 'Help Tour',
        },
      },
    },
  ],
})
export class AltaeriffaComponent implements OnInit, OnDestroy {
  private fb = inject(FormBuilder);
  private destroyRef = inject(DestroyRef);
  private api = inject(SubscriptionType);
  private toast = inject(ToastServices);
  private altaeriffaTourService = inject(AltaeriffaTourService);

  public readonly DurationType = DurationType;
  public readonly PricingSchemeType = PricingSchemeType;

  // ===== i18n =====
  public i18n = inject(LanguageService);
  private dict: Record<AppLang, Record<string, string>> = {
    ar: {
      title: 'إدارة التعريفات',
      subtitle: 'إدارة تعريفات الدخول والاشتراكات وشرائح التحصيل عند الخروج',
      add: 'إضافة',
      edit: 'تعديل',
      category_label: 'فئة التعريفة',
      cat_all: 'الكل',
      cat_entrance: 'تعريفة التحصيل عند الدخول',
      cat_subscription: 'تعريفة الاشتراك',
      cat_exit: 'تعريفة التحصيل عند الخروج',
      badge_entrance: 'دخول',
      badge_subscription: 'اشتراك',
      badge_exit: 'خروج',
      badge_unknown: 'غير محدد',
      category_readonly_hint: 'لا يمكن تغيير فئة التعريفة أثناء التعديل. لإنشاء فئة أخرى أضف تعريفة جديدة.',
      invalid_category_edit: 'فئة هذه التعريفة غير صالحة أو غير مدعومة للتعديل.',
      field_name: 'اسم التعريفة',
      name_placeholder_entrance: 'مثال: سيارة ملاكي / شاحنة',
      name_placeholder_subscription: 'مثال: اشتراك شهري / اشتراك سنوي',
      name_placeholder_exit: 'مثال: الساعة الأولى / الساعات الإضافية',
      name_required: 'الاسم مطلوب (حد أدنى حرفين).',
      duration_type: 'نوع المدة',
      hours: 'بالساعات',
      days: 'بالأيام',
      year: 'سنة ميلادية',
      hours_short: 'ساعة',
      days_short: 'يوم',
      year_short: 'سنة',
      from: 'من الساعة',
      to: 'إلى الساعة',
      total_hours: 'عدد الساعات',
      total_hours_required: 'عدد الساعات مطلوب (1 على الأقل).',
      total_days: 'عدد الأيام',
      total_days_required: 'عدد الأيام مطلوب (1 على الأقل).',
      price_label: 'السعر (ج.م)',
      entrance_price_label: 'سعر الدخول الثابت (ج.م)',
      price_required: 'السعر مطلوب ويجب أن يكون 0 أو أكثر.',
      entrance_price_required: 'سعر الدخول مطلوب ويجب أن يكون أكبر من 0.',
      time_window_required: 'وقت البداية والنهاية مطلوبان، ويجب أن يكون وقت النهاية بعد وقت البداية.',
      reset: 'إعادة ضبط',
      save: 'حفظ',
      list_title: 'قائمة التعريفات',
      search_placeholder: 'بحث بالاسم...',
      col_index: '#',
      col_name: 'الاسم',
      col_category: 'الفئة',
      col_details: 'المدة / الفترة',
      col_price: 'السعر',
      col_actions: 'إجراءات',
      edit_action: 'تعديل',
      delete_action: 'حذف',
      empty_search: 'لا توجد تعريفات مطابقة.',
      load_error: 'تعذر تحميل قائمة التعريفات.',
      retry: 'إعادة المحاولة',
      page: 'صفحة',
      of: 'من',
      next: 'التالي',
      prev: 'السابق',
      confirm_delete: 'هل أنت متأكد من حذف هذه التعريفة؟',
      errors_title: 'أخطاء في البيانات:',
      err_name: 'الاسم مطلوب (حرفين على الأقل)',
      err_price: 'السعر مطلوب ويجب أن يكون 0 أو أكثر',
      err_enter_price: 'سعر الدخول مطلوب ويجب أن يكون أكبر من 0',
      err_days: 'عدد الأيام مطلوب ويجب أن يكون 1 أو أكثر',
      err_hours: 'عدد الساعات مطلوب ويجب أن يكون 1 أو أكثر',
      err_time_needed: 'وقت البداية والنهاية مطلوبان',
      err_time_order: 'يجب أن يكون وقت النهاية بعد وقت البداية في نفس اليوم',
      loading: 'جاري التحميل…',
      total_label: 'إجمالي',
      added_success: 'تم إنشاء التعريفة بنجاح',
      updated_success: 'تم تعديل التعريفة بنجاح',
      deleted_success: 'تم حذف التعريفة بنجاح',
      currency: 'ج.م',
    },
    en: {
      title: 'Pricing Management',
      subtitle: 'Manage Entrance, Subscription, and Exit pricing schemes',
      add: 'Add',
      edit: 'Edit',
      category_label: 'Pricing Category',
      cat_all: 'All Pricing Schemes',
      cat_entrance: 'Entrance Pricing',
      cat_subscription: 'Subscription Pricing',
      cat_exit: 'Exit Pricing',
      badge_entrance: 'Entrance',
      badge_subscription: 'Subscription',
      badge_exit: 'Exit',
      badge_unknown: 'Unknown',
      category_readonly_hint:
        'Category cannot be changed while editing. Create a new scheme for another category.',
      invalid_category_edit: 'This pricing scheme has an unsupported or missing category.',
      field_name: 'Scheme Name',
      name_placeholder_entrance: 'e.g., Private Car / Truck',
      name_placeholder_subscription: 'e.g., Monthly Subscription / Annual Pass',
      name_placeholder_exit: 'e.g., First Hour / Additional Hours',
      name_required: 'Name is required (min 2 chars).',
      duration_type: 'Duration Type',
      hours: 'Hours',
      days: 'Days',
      year: 'One Calendar Year',
      hours_short: 'hr',
      days_short: 'days',
      year_short: 'Year',
      from: 'Start Time',
      to: 'End Time',
      total_hours: 'Duration (Hours)',
      total_hours_required: 'Hours must be at least 1.',
      total_days: 'Total Days',
      total_days_required: 'Days must be at least 1.',
      price_label: 'Price (EGP)',
      entrance_price_label: 'Fixed Entrance Price (EGP)',
      price_required: 'Price is required and must be ≥ 0.',
      entrance_price_required: 'Entrance price must be greater than 0.',
      time_window_required: 'Start and end times are required, and end time must be later than start time.',
      reset: 'Reset',
      save: 'Save',
      list_title: 'Pricing Schemes',
      search_placeholder: 'Search by name...',
      col_index: '#',
      col_name: 'Name',
      col_category: 'Category',
      col_details: 'Duration / Window',
      col_price: 'Price',
      col_actions: 'Actions',
      edit_action: 'Edit',
      delete_action: 'Delete',
      empty_search: 'No matching pricing schemes.',
      load_error: 'Failed to load pricing schemes.',
      retry: 'Retry',
      page: 'Page',
      of: 'of',
      next: 'Next',
      prev: 'Prev',
      confirm_delete: 'Are you sure you want to delete this pricing scheme?',
      errors_title: 'Validation errors:',
      err_name: 'Name is required (min 2 chars).',
      err_price: 'Price must be ≥ 0.',
      err_enter_price: 'Entrance price must be greater than 0.',
      err_days: 'Total days must be ≥ 1.',
      err_hours: 'Total hours must be ≥ 1.',
      err_time_needed: 'Start time and end time are required.',
      err_time_order: 'End time must be later than start time on the same day.',
      loading: 'Loading…',
      total_label: 'Total',
      added_success: 'Pricing scheme created successfully',
      updated_success: 'Pricing scheme updated successfully',
      deleted_success: 'Pricing scheme deleted successfully',
      currency: 'EGP',
    },
  };

  startTour() {
    this.altaeriffaTourService.startTour();
  }

  t = (key: string) => this.i18n.translate(this.dict, key);
  dir = computed(() => this.i18n.dir());
  isRTL = computed(() => this.i18n.isRTL());

  // ===== Paging & Server-side Filtering =====
  page = signal(1);
  pageSize = signal(10);
  totalPages = signal(1);
  totalItems = signal(0);
  hasPrev = computed(() => this.page() > 1);
  hasNext = signal(false);

  loading = signal(false);
  loadError = signal<string | null>(null);
  saving = signal(false);
  rows = signal<PricingSchemaRow[]>([]);
  query = signal<string>('');
  activeCategoryFilter = signal<PricingSchemeType | null>(null);

  selectedCategory = signal<PricingSchemeType>(PricingSchemeType.Entrance);
  mobileSheetOpen = signal(false);
  private editingRowId = signal<string | null>(null);
  private listRequestSeq = 0;

  form = this.fb.group<PricingFormShape>({
    id: this.fb.control<string | null>(null),
    name: this.fb.control<string>('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(2)],
    }),
    durationType: this.fb.control<DurationType>(DurationType.Days, { nonNullable: true }),
    startTime: this.fb.control<string | null>('00:00'),
    endTime: this.fb.control<string | null>('23:59'),
    price: this.fb.control<number | null>(null, {
      validators: [Validators.required, Validators.min(0.01)],
    }),
    totalHours: this.fb.control<number | null>(null),
    totalDays: this.fb.control<number | null>(null),
  });

  // ===== Lifecycle =====
  ngOnInit(): void {
    this.applyCategoryRules();
    this.loadRows();

    this.form.controls.durationType.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.selectedCategory() === PricingSchemeType.Subscription) {
          this.applyCategoryRules();
        }
      });
  }

  ngOnDestroy(): void {
    this.altaeriffaTourService.cancelTour();
  }

  // ===== Category & Filter Controls =====
  setCategoryFilter(category: PricingSchemeType | null): void {
    if (this.activeCategoryFilter() === category) return;
    this.activeCategoryFilter.set(category);
    this.page.set(1);
    this.loadRows();
  }

  onSearch(q: string): void {
    this.query.set(q);
    this.page.set(1);
    this.loadRows();
  }

  clearSearch(): void {
    if (!this.query()) return;
    this.query.set('');
    this.page.set(1);
    this.loadRows();
  }

  selectCategory(category: PricingSchemeType): void {
    if (this.editingRowId()) return;
    if (this.selectedCategory() === category) return;

    const preservedName = this.form.controls.name.value;
    this.selectedCategory.set(category);

    // Clear incompatible fields on category switch
    this.form.patchValue(
      {
        name: preservedName,
        price: null,
        durationType:
          category === PricingSchemeType.Exit ? DurationType.Hours : DurationType.Days,
        totalDays: category === PricingSchemeType.Subscription ? 30 : null,
        totalHours: category === PricingSchemeType.Exit ? 1 : null,
        startTime: category === PricingSchemeType.Subscription ? '00:00' : null,
        endTime: category === PricingSchemeType.Subscription ? '23:59' : null,
      },
      { emitEvent: false },
    );

    this.form.markAsUntouched();
    this.applyCategoryRules();
  }

  openMobileSheet(category?: PricingSchemeType): void {
    if (!this.editingRowId() && category) {
      this.selectCategory(category);
    }
    this.mobileSheetOpen.set(true);
  }

  closeMobileSheet(): void {
    this.mobileSheetOpen.set(false);
  }

  // ===== Helpers =====
  editingId(): string | null {
    return this.editingRowId();
  }

  isEntranceCategory(): boolean {
    return this.selectedCategory() === PricingSchemeType.Entrance;
  }

  isSubscriptionCategory(): boolean {
    return this.selectedCategory() === PricingSchemeType.Subscription;
  }

  isExitCategory(): boolean {
    return this.selectedCategory() === PricingSchemeType.Exit;
  }

  isDays(): boolean {
    return this.form.controls.durationType.value === DurationType.Days;
  }

  isHours(): boolean {
    return this.form.controls.durationType.value === DurationType.Hours;
  }

  isYear(): boolean {
    return this.form.controls.durationType.value === DurationType.Year;
  }

  setSubscriptionDuration(mode: DurationType): void {
    if (!this.isSubscriptionCategory()) return;
    this.form.controls.durationType.setValue(mode, { emitEvent: true });
    if (mode === DurationType.Days && !this.form.controls.totalDays.value) {
      this.form.controls.totalDays.setValue(30, { emitEvent: false });
    } else if (mode === DurationType.Hours && !this.form.controls.totalHours.value) {
      this.form.controls.totalHours.setValue(8, { emitEvent: false });
    }
    if (!this.form.controls.startTime.value) {
      this.form.controls.startTime.setValue(mode === DurationType.Hours ? '09:00' : '00:00', {
        emitEvent: false,
      });
    }
    if (!this.form.controls.endTime.value) {
      this.form.controls.endTime.setValue(mode === DurationType.Hours ? '17:00' : '23:59', {
        emitEvent: false,
      });
    }
    this.applyCategoryRules();
  }

  categoryLabel(type: PricingSchemeType | null | undefined): string {
    switch (type) {
      case PricingSchemeType.Entrance:
        return this.t('badge_entrance');
      case PricingSchemeType.Subscription:
        return this.t('badge_subscription');
      case PricingSchemeType.Exit:
        return this.t('badge_exit');
      default:
        return this.t('badge_unknown');
    }
  }

  categoryFullLabel(type: PricingSchemeType): string {
    switch (type) {
      case PricingSchemeType.Entrance:
        return this.t('cat_entrance');
      case PricingSchemeType.Subscription:
        return this.t('cat_subscription');
      case PricingSchemeType.Exit:
        return this.t('cat_exit');
    }
  }

  namePlaceholder(): string {
    if (this.isEntranceCategory()) return this.t('name_placeholder_entrance');
    if (this.isExitCategory()) return this.t('name_placeholder_exit');
    return this.t('name_placeholder_subscription');
  }

  rowDetailsLabel(r: PricingSchemaRow): string {
    if (r.pricingSchemeType === PricingSchemeType.Entrance) {
      return '—';
    }
    if (r.pricingSchemeType === PricingSchemeType.Exit) {
      return r.totalHours ? `${r.totalHours} ${this.t('hours_short')}` : this.t('hours_short');
    }
    if (r.pricingSchemeType === PricingSchemeType.Subscription) {
      const dur =
        r.durationType === DurationType.Days
          ? `${r.totalDays ?? ''} ${this.t('days_short')}`.trim()
          : r.durationType === DurationType.Hours
            ? `${r.totalHours ?? ''} ${this.t('hours_short')}`.trim()
            : this.t('year_short');
      if (r.startTime && r.endTime) {
        return `${dur} (${this.toHmForInput(r.startTime)} → ${this.toHmForInput(r.endTime)})`;
      }
      return dur;
    }
    return '—';
  }

  isTimeWindowInvalid(): boolean {
    if (!this.isSubscriptionCategory()) return false;
    const start = this.toHms(this.form.controls.startTime.value);
    const end = this.toHms(this.form.controls.endTime.value);
    if (!start || !end) return true;
    return end <= start;
  }

  private toHms(t?: string | null): string | null {
    if (!t) return null;
    const trimmed = String(t).trim();
    if (/^\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
    if (/^\d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
    return null;
  }

  private toHmForInput(t?: string | null): string {
    if (!t) return '';
    const m = String(t).trim().match(/^(\d{2}):(\d{2})(?::\d{2})?$/);
    return m ? `${m[1]}:${m[2]}` : '';
  }

  // ===== Validation Rules =====
  private applyCategoryRules(): void {
    const cat = this.selectedCategory();
    const dt = this.form.controls.durationType.value;

    this.form.controls.startTime.clearValidators();
    this.form.controls.endTime.clearValidators();
    this.form.controls.totalDays.clearValidators();
    this.form.controls.totalHours.clearValidators();

    if (cat === PricingSchemeType.Entrance) {
      this.form.controls.price.setValidators([Validators.required, Validators.min(0.01)]);
      this.form.controls.startTime.setValue(null, { emitEvent: false });
      this.form.controls.endTime.setValue(null, { emitEvent: false });
      this.form.controls.totalDays.setValue(null, { emitEvent: false });
      this.form.controls.totalHours.setValue(null, { emitEvent: false });
    } else if (cat === PricingSchemeType.Exit) {
      this.form.controls.durationType.setValue(DurationType.Hours, { emitEvent: false });
      this.form.controls.price.setValidators([Validators.required, Validators.min(0)]);
      this.form.controls.totalHours.setValidators([Validators.required, Validators.min(1)]);
      this.form.controls.totalDays.setValue(null, { emitEvent: false });
      this.form.controls.startTime.setValue(null, { emitEvent: false });
      this.form.controls.endTime.setValue(null, { emitEvent: false });
    } else {
      // Subscription
      this.form.controls.price.setValidators([Validators.required, Validators.min(0)]);
      this.form.controls.startTime.setValidators([Validators.required]);
      this.form.controls.endTime.setValidators([Validators.required]);

      if (dt === DurationType.Days) {
        this.form.controls.totalDays.setValidators([Validators.required, Validators.min(1)]);
        this.form.controls.totalHours.setValue(null, { emitEvent: false });
      } else if (dt === DurationType.Hours) {
        this.form.controls.totalHours.setValidators([Validators.required, Validators.min(1)]);
        this.form.controls.totalDays.setValue(null, { emitEvent: false });
      } else {
        this.form.controls.totalDays.setValue(null, { emitEvent: false });
        this.form.controls.totalHours.setValue(null, { emitEvent: false });
      }
    }

    this.form.controls.startTime.updateValueAndValidity({ emitEvent: false });
    this.form.controls.endTime.updateValueAndValidity({ emitEvent: false });
    this.form.controls.totalDays.updateValueAndValidity({ emitEvent: false });
    this.form.controls.totalHours.updateValueAndValidity({ emitEvent: false });
    this.form.controls.price.updateValueAndValidity({ emitEvent: false });
  }

  // ===== CRUD =====
  loadRows(): void {
    const seq = ++this.listRequestSeq;
    this.loading.set(true);
    this.loadError.set(null);

    this.api
      .list(this.page(), this.pageSize(), this.query(), this.activeCategoryFilter())
      .subscribe({
        next: (res) => {
          if (seq !== this.listRequestSeq) return;
          this.rows.set(res.data ?? []);
          this.totalItems.set(res.totalItems ?? 0);
          this.totalPages.set(Math.max(1, res.totalPages ?? 1));
          this.hasNext.set(!!res.hasNextPage);
          this.loading.set(false);
        },
        error: (err) => {
          if (seq !== this.listRequestSeq) return;
          this.rows.set([]);
          this.totalItems.set(0);
          this.totalPages.set(1);
          this.hasNext.set(false);
          this.loading.set(false);
          this.loadError.set(this.t('load_error'));
          this.toast.fromProblem(err);
        },
      });
  }

  goPrev(): void {
    if (!this.hasPrev()) return;
    this.page.update((p) => p - 1);
    this.loadRows();
  }

  goNext(): void {
    if (!this.hasNext()) return;
    this.page.update((p) => p + 1);
    this.loadRows();
  }

  resetForm(): void {
    this.editingRowId.set(null);
    const cat = this.selectedCategory();
    this.form.reset({
      id: null,
      name: '',
      durationType: cat === PricingSchemeType.Exit ? DurationType.Hours : DurationType.Days,
      startTime: cat === PricingSchemeType.Subscription ? '00:00' : null,
      endTime: cat === PricingSchemeType.Subscription ? '23:59' : null,
      price: null,
      totalHours: cat === PricingSchemeType.Exit ? 1 : null,
      totalDays: cat === PricingSchemeType.Subscription ? 30 : null,
    });
    this.mobileSheetOpen.set(false);
    this.applyCategoryRules();
  }

  cancelEdit(): void {
    this.resetForm();
  }

  public normalizeId(obj: any): string | null {
    const v = obj?.id ?? obj?.Id ?? obj?.pricingSchemaId ?? obj?.PricingSchemaId ?? null;
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    return s.length ? s : null;
  }

  edit(r: PricingSchemaRow): void {
    if (!r.pricingSchemeType) {
      this.toast.warn(this.t('invalid_category_edit'));
      return;
    }

    const id = this.normalizeId(r);
    if (!id) return;

    this.editingRowId.set(id);
    this.selectedCategory.set(r.pricingSchemeType);

    if (r.pricingSchemeType === PricingSchemeType.Entrance) {
      this.form.setValue({
        id,
        name: r.name ?? '',
        durationType: DurationType.Days,
        startTime: null,
        endTime: null,
        price: r.price ?? null,
        totalHours: null,
        totalDays: null,
      });
    } else if (r.pricingSchemeType === PricingSchemeType.Exit) {
      this.form.setValue({
        id,
        name: r.name ?? '',
        durationType: DurationType.Hours,
        startTime: null,
        endTime: null,
        price: r.price ?? null,
        totalHours: r.totalHours ?? 1,
        totalDays: null,
      });
    } else {
      const dt = r.durationType ?? DurationType.Days;
      this.form.setValue({
        id,
        name: r.name ?? '',
        durationType: dt,
        startTime: this.toHmForInput(r.startTime) || '00:00',
        endTime: this.toHmForInput(r.endTime) || '23:59',
        price: r.price ?? null,
        totalHours: dt === DurationType.Hours ? (r.totalHours ?? 1) : null,
        totalDays: dt === DurationType.Days ? (r.totalDays ?? 1) : null,
      });
    }

    this.applyCategoryRules();
    this.mobileSheetOpen.set(true);
  }

  save(): void {
    this.applyCategoryRules();
    this.form.markAllAsTouched();

    if (!this.validateCurrentForm()) return;

    const isEdit = !!this.editingRowId();
    const cat = this.selectedCategory();
    const v = this.form.getRawValue();
    this.saving.set(true);

    if (isEdit) {
      const dto = this.buildUpdateRequest();
      this.api.update(dto).subscribe({
        next: (res) => {
          this.saving.set(false);
          this.resetForm();
          this.loadRows();
          this.toast.fromSuccess(res, this.t('updated_success'));
        },
        error: (err) => {
          this.saving.set(false);
          this.toast.fromProblem(err);
        },
      });
      return;
    }

    if (cat === PricingSchemeType.Entrance) {
      this.api
        .createEnterPriceSchema({
          name: (v.name ?? '').trim(),
          salary: Number(v.price ?? 0),
        })
        .subscribe({
          next: (res) => {
            this.saving.set(false);
            this.page.set(1);
            this.resetForm();
            this.loadRows();
            this.toast.fromSuccess(res, this.t('added_success'));
          },
          error: (err) => {
            this.saving.set(false);
            this.toast.fromProblem(err);
          },
        });
      return;
    }

    const dto = this.buildAddDto();
    this.api.add(dto).subscribe({
      next: (res) => {
        this.saving.set(false);
        this.page.set(1);
        this.resetForm();
        this.loadRows();
        this.toast.fromSuccess(res, this.t('added_success'));
      },
      error: (err) => {
        this.saving.set(false);
        this.toast.fromProblem(err);
      },
    });
  }

  remove(r: PricingSchemaRow): void {
    if (!confirm(this.t('confirm_delete'))) return;
    const id = this.normalizeId(r);
    if (!id) return;

    this.api.delete(id).subscribe({
      next: (res) => {
        if (this.editingRowId() === id) {
          this.resetForm();
        }
        this.page.set(1);
        this.loadRows();
        this.toast.fromSuccess(res, this.t('deleted_success'));
      },
      error: (err) => {
        this.toast.fromProblem(err);
      },
    });
  }

  private validateCurrentForm(): boolean {
    const errors: string[] = [];
    const cat = this.selectedCategory();
    const v = this.form.getRawValue();

    if (!v.name || v.name.trim().length < 2) {
      errors.push(this.t('err_name'));
    }

    if (cat === PricingSchemeType.Entrance) {
      if (v.price === null || v.price === undefined || Number(v.price) <= 0) {
        errors.push(this.t('err_enter_price'));
      }
    } else if (cat === PricingSchemeType.Exit) {
      if (v.price === null || v.price === undefined || Number(v.price) < 0) {
        errors.push(this.t('err_price'));
      }
      if (!v.totalHours || Number(v.totalHours) < 1) {
        errors.push(this.t('err_hours'));
      }
    } else {
      // Subscription
      if (v.price === null || v.price === undefined || Number(v.price) < 0) {
        errors.push(this.t('err_price'));
      }
      if (v.durationType === DurationType.Days && (!v.totalDays || Number(v.totalDays) < 1)) {
        errors.push(this.t('err_days'));
      }
      if (v.durationType === DurationType.Hours && (!v.totalHours || Number(v.totalHours) < 1)) {
        errors.push(this.t('err_hours'));
      }
      const start = this.toHms(v.startTime);
      const end = this.toHms(v.endTime);
      if (!start || !end) {
        errors.push(this.t('err_time_needed'));
      } else if (end <= start) {
        errors.push(this.t('err_time_order'));
      }
    }

    if (errors.length > 0) {
      this.toast.warn(errors.join(' — '), this.t('errors_title'));
      return false;
    }

    return this.form.valid;
  }

  private buildAddDto(): PricingSchemaAddDto {
    const v = this.form.getRawValue();
    if (this.selectedCategory() === PricingSchemeType.Exit) {
      return {
        name: v.name.trim(),
        pricingSchemeType: PricingSchemeType.Exit,
        durationType: DurationType.Hours,
        totalHours: Number(v.totalHours ?? 1),
        price: Number(v.price ?? 0),
        isRepeated: true,
        isEnterPriceSchema: false,
      } satisfies ExitPricingSchemaAddDto;
    }

    const dto: SubscriptionPricingSchemaAddDto = {
      name: v.name.trim(),
      pricingSchemeType: PricingSchemeType.Subscription,
      durationType: v.durationType,
      price: Number(v.price ?? 0),
      startTime: this.toHms(v.startTime) ?? '00:00:00',
      endTime: this.toHms(v.endTime) ?? '23:59:59',
      isRepeated: false,
      isEnterPriceSchema: false,
    };

    if (v.durationType === DurationType.Days) {
      dto.totalDays = Number(v.totalDays ?? 1);
    } else if (v.durationType === DurationType.Hours) {
      dto.totalHours = Number(v.totalHours ?? 1);
    }

    return dto;
  }

  private buildUpdateRequest(): PricingSchemaUpdateRequest {
    const id = this.editingRowId();
    if (!id) {
      throw new Error('Cannot update without a valid id');
    }

    const v = this.form.getRawValue();
    const cat = this.selectedCategory();

    if (cat === PricingSchemeType.Entrance) {
      return {
        id,
        name: v.name.trim(),
        price: Number(v.price ?? 0),
        pricingSchemeType: PricingSchemeType.Entrance,
        isEnterPriceSchema: true,
      } satisfies EnterPricingSchemaUpdateDto;
    }

    if (cat === PricingSchemeType.Exit) {
      return {
        id,
        name: v.name.trim(),
        pricingSchemeType: PricingSchemeType.Exit,
        durationType: DurationType.Hours,
        totalHours: Number(v.totalHours ?? 1),
        price: Number(v.price ?? 0),
        isRepeated: true,
        isEnterPriceSchema: false,
      } satisfies ExitPricingSchemaUpdateDto;
    }

    const dto: SubscriptionPricingSchemaUpdateDto = {
      id,
      name: v.name.trim(),
      pricingSchemeType: PricingSchemeType.Subscription,
      durationType: v.durationType,
      price: Number(v.price ?? 0),
      startTime: this.toHms(v.startTime) ?? '00:00:00',
      endTime: this.toHms(v.endTime) ?? '23:59:59',
      isRepeated: false,
      isEnterPriceSchema: false,
    };

    if (v.durationType === DurationType.Days) {
      dto.totalDays = Number(v.totalDays ?? 1);
    } else if (v.durationType === DurationType.Hours) {
      dto.totalHours = Number(v.totalHours ?? 1);
    }

    return dto;
  }
}
