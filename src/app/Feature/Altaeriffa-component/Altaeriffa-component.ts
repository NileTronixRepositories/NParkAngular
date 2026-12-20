import { Observable, Subscription } from 'rxjs';
import { AuthService } from '../../Services/Auth/auth-service';
import { Component, DestroyRef, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, Validators, ReactiveFormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';

import {
  DurationType,
  EnterPricingSchemaUpdateDto,
  ExitPricingSchemaAddDto,
  PricingCategoryDto,
  PricingSchemaAddDto,
  PricingSchemaRow,
  PricingSchemaUpdateRequest,
  PricingSchemeType,
  SubscriptionPricingSchemaAddDto,
} from '../../Domain/Subscription-type/subscription-type.models';

import { SubscriptionType } from '../../Services/subscription-type/subscription-type';
import { LanguageService, AppLang } from '../../Services/i18n/language-service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { AltaeriffaTourService } from '../../Services/AltaeriffaTour/Altaeriffa-tour.service';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';

type PricingFormShape = {
  categoryId: FormControl<string | null>;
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
      type_label: 'نوع التعريفة',
      categories: 'إدارة الفئات',
      parent: 'الفئة الرئيسية',
      standalone: 'بدون فئة',
      all_parents: 'جميع الفئات',
      category_name: 'اسم الفئة',
      children: 'عدد التعريفات',
      no_categories: 'لا توجد فئات لهذا النوع.',
      has_children: 'انقل التعريفات أو أزل ارتباطها قبل حذف الفئة.',
      delete_category: 'هل تريد حذف هذه الفئة الفارغة؟',
      category_error: 'تعذر تحميل الفئات.',
      category_saved: 'تم تحديث الفئات.',
      denied: 'لا تملك صلاحية العرض.',
      cat_all: 'الكل',
      cat_entrance: 'تعريفة التحصيل عند الدخول',
      cat_subscription: 'تعريفة الاشتراك',
      cat_exit: 'تعريفة التحصيل عند الخروج',
      badge_entrance: 'دخول',
      badge_subscription: 'اشتراك',
      badge_exit: 'خروج',
      badge_unknown: 'غير محدد',
      type_readonly_hint: 'لا يمكن تغيير نوع التعريفة أثناء التعديل. لإنشاء نوع آخر أضف تعريفة جديدة.',
      invalid_type_edit: 'نوع هذه التعريفة غير صالحة أو غير مدعومة للتعديل.',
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
      col_type: 'النوع',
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
      type_label: 'Pricing Type',
      categories: 'Manage categories',
      parent: 'Parent category',
      standalone: 'Standalone',
      all_parents: 'All categories',
      category_name: 'Category name',
      children: 'Schemes',
      no_categories: 'No categories for this type.',
      has_children: 'Move or detach all schemes before deleting a category.',
      delete_category: 'Delete this empty category?',
      category_error: 'Could not load categories.',
      category_saved: 'Categories updated.',
      denied: 'Read permission required.',
      cat_all: 'All Pricing Schemes',
      cat_entrance: 'Entrance Pricing',
      cat_subscription: 'Subscription Pricing',
      cat_exit: 'Exit Pricing',
      badge_entrance: 'Entrance',
      badge_subscription: 'Subscription',
      badge_exit: 'Exit',
      badge_unknown: 'Unknown',
      type_readonly_hint:
        'Pricing type cannot be changed while editing. Create a new scheme for another pricing type.',
      invalid_type_edit: 'This pricing scheme has an unsupported or missing type.',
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
      col_type: 'Type',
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
  readonly trackRow = (_: number, row: PricingSchemaRow) => row.id;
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
  private readonly planLink = inject(ActivatedRoute, { optional: true })?.snapshot?.queryParamMap;
  query = signal(this.planLink?.get('plan') ?? '');
  readonly linkedPlanId = this.planLink?.get('pricingSchemeId');
  activeTypeFilter = signal<PricingSchemeType | null>(null);

  selectedType = signal<PricingSchemeType>(PricingSchemeType.Entrance);
  mobileSheetOpen = signal(false);
  private editingRowId = signal<string | null>(null);
  private listRequestSeq = 0;
  private categoryRequest?: Subscription;
  private initialParent: string | null = null;
  private readonly auth = inject(AuthService);
  readonly canRead = this.auth.hasPermission('Read');
  readonly canCreate = this.auth.hasPermission('Create');
  readonly canUpdate = this.auth.hasPermission('Update');
  readonly canDelete = this.auth.hasPermission('Delete');
  readonly types = [PricingSchemeType.Entrance, PricingSchemeType.Subscription, PricingSchemeType.Exit];
  readonly categories = signal<PricingCategoryDto[]>([]);
  readonly categoriesLoading = signal(false);
  readonly categoryError = signal(false);
  readonly parentFilter = signal('');
  readonly managerType = signal(PricingSchemeType.Entrance);
  readonly renaming = signal<string | null>(null);
  readonly categoryName = new FormControl('', {
    nonNullable: true, validators: [Validators.pattern(/\S/), Validators.required, Validators.maxLength(100)],
  });
  readonly filteredParents = computed(() => this.categories().filter(c =>
    !this.activeTypeFilter() || c.pricingSchemeType === this.activeTypeFilter()));
  readonly formParents = computed(() => this.categories().filter(c => c.pricingSchemeType === this.selectedType()));
  readonly managedParents = computed(() => this.categories().filter(c => c.pricingSchemeType === this.managerType()));
  readonly busy = computed(() => this.saving() || this.categoriesLoading() || this.categoryError());

  form = this.fb.group<PricingFormShape>({
    categoryId: this.fb.control<string | null>(null),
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
    this.applyTypeRules();
    this.refresh();

    this.form.controls.durationType.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.selectedType() === PricingSchemeType.Subscription) {
          this.applyTypeRules();
        }
      });
  }

  ngOnDestroy(): void {
    this.altaeriffaTourService.cancelTour();
  }

  refresh(): void {
    if (!this.canRead) return;
    this.categoryRequest?.unsubscribe();
    this.categoriesLoading.set(true);
    this.categoryError.set(false);
    this.categoryRequest = this.api.listCategories().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: categories => {
        this.categories.set(categories);
        this.categoriesLoading.set(false);
        const exists = (id: string | null) => categories.some(c => c.id === id);
        if (this.parentFilter() && this.parentFilter() !== 'standalone' && !exists(this.parentFilter())) {
          this.setParentFilter('');
        }
        if (this.renaming() && !exists(this.renaming())) this.editCategory();
        const selected = this.form.controls.categoryId.value;
        if (selected && !exists(selected)) this.resetForm();
      },
      error: err => {
        this.categoryError.set(true);
        this.categoriesLoading.set(false);
        this.toast.fromProblem(err);
      },
    });
    this.loadRows();
  }

  editCategory(category?: PricingCategoryDto): void {
    this.renaming.set(category?.id ?? null);
    this.categoryName.reset(category?.name ?? '');
  }

  saveCategory(): void {
    const id = this.renaming();
    const pricingSchemeType = this.managerType();
    if (!this.canRead || this.busy() || this.categoryName.invalid || !this.types.includes(pricingSchemeType) ||
        !(id ? this.canUpdate : this.canCreate)) return;
    const name = this.categoryName.value.trim();
    this.write(id ? this.api.renameCategory({ id, name }) : this.api.createCategory({ name, pricingSchemeType }),
      'category_saved', () => this.editCategory());
  }

  removeCategory(category: PricingCategoryDto): void {
    if (!this.canRead || !this.canDelete || this.busy() || category.childrenCount !== 0 ||
        !confirm(this.t('delete_category'))) return;
    this.write(this.api.deleteCategory(category.id), 'category_saved', () => this.editCategory());
  }

  setParentFilter(id: string): void {
    this.parentFilter.set(id);
    this.page.set(1);
    this.loadRows();
  }

  // ===== Pricing type & filters =====
  setTypeFilter(type: PricingSchemeType | null): void {
    if (this.activeTypeFilter() === type) return;
    this.activeTypeFilter.set(type);
    this.parentFilter.set('');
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

  selectType(type: PricingSchemeType): void {
    if (this.editingRowId()) return;
    if (this.selectedType() === type) return;

    const preservedName = this.form.controls.name.value;
    this.selectedType.set(type);

    // Clear incompatible fields on type switch
    this.form.patchValue(
      {
        categoryId: null,
        name: preservedName,
        price: null,
        durationType:
          type === PricingSchemeType.Exit ? DurationType.Hours : DurationType.Days,
        totalDays: type === PricingSchemeType.Subscription ? 30 : null,
        totalHours: type === PricingSchemeType.Exit ? 1 : null,
        startTime: type === PricingSchemeType.Subscription ? '00:00' : null,
        endTime: type === PricingSchemeType.Subscription ? '23:59' : null,
      },
      { emitEvent: false },
    );

    this.form.markAsUntouched();
    this.applyTypeRules();
  }

  openMobileSheet(type?: PricingSchemeType): void {
    if (!this.editingRowId() && type) {
      this.selectType(type);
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

  isEntranceType(): boolean {
    return this.selectedType() === PricingSchemeType.Entrance;
  }

  isSubscriptionType(): boolean {
    return this.selectedType() === PricingSchemeType.Subscription;
  }

  isExitType(): boolean {
    return this.selectedType() === PricingSchemeType.Exit;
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
    if (!this.isSubscriptionType()) return;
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
    this.applyTypeRules();
  }

  typeLabel(type: PricingSchemeType | null | undefined): string {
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

  typeFullLabel(type: PricingSchemeType): string {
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
    if (this.isEntranceType()) return this.t('name_placeholder_entrance');
    if (this.isExitType()) return this.t('name_placeholder_exit');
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
    if (!this.isSubscriptionType()) return false;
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
  private applyTypeRules(): void {
    const cat = this.selectedType();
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
    if (!this.canRead) return;
    const seq = ++this.listRequestSeq;
    this.loading.set(true);
    this.loadError.set(null);

    this.api
      .list(this.page(), this.pageSize(), this.query(), this.activeTypeFilter(), this.parentFilter())
      .pipe(takeUntilDestroyed(this.destroyRef))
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
    this.initialParent = null;
    const cat = this.selectedType();
    this.form.reset({
      categoryId: null,
      name: '',
      durationType: cat === PricingSchemeType.Exit ? DurationType.Hours : DurationType.Days,
      startTime: cat === PricingSchemeType.Subscription ? '00:00' : null,
      endTime: cat === PricingSchemeType.Subscription ? '23:59' : null,
      price: null,
      totalHours: cat === PricingSchemeType.Exit ? 1 : null,
      totalDays: cat === PricingSchemeType.Subscription ? 30 : null,
    });
    this.mobileSheetOpen.set(false);
    this.applyTypeRules();
  }

  cancelEdit(): void {
    this.resetForm();
  }

  edit(r: PricingSchemaRow): void {
    if (!this.canUpdate || this.saving() || !r.id) return;
    if (!r.pricingSchemeType) {
      this.toast.warn(this.t('invalid_type_edit'));
      return;
    }

    this.editingRowId.set(r.id);
    this.selectedType.set(r.pricingSchemeType);
    this.initialParent = r.categoryId ?? null;
    const subscription = this.isSubscriptionType();
    const durationType = subscription ? r.durationType :
      this.isExitType() ? DurationType.Hours : DurationType.Days;
    this.form.reset({
      categoryId: this.initialParent,
      name: r.name,
      price: r.price,
      durationType,
      startTime: subscription ? this.toHmForInput(r.startTime) || '00:00' : null,
      endTime: subscription ? this.toHmForInput(r.endTime) || '23:59' : null,
      totalHours: durationType === DurationType.Hours ? r.totalHours ?? 1 : null,
      totalDays: subscription && durationType === DurationType.Days ? r.totalDays ?? 1 : null,
    }, { emitEvent: false });
    this.applyTypeRules();
    this.mobileSheetOpen.set(true);
  }

  save(): void {
    const id = this.editingRowId();
    if (!this.canRead || this.busy() || !(id ? this.canUpdate : this.canCreate)) return;
    this.applyTypeRules();
    this.form.markAllAsTouched();
    if (!this.validateCurrentForm()) return;

    const { categoryId, name, price } = this.form.getRawValue();
    if (categoryId !== null && !this.formParents().some(c => c.id === categoryId)) return;
    const assignment = categoryId === this.initialParent ? {} : { categoryId };
    const request = id
      ? this.api.update({ ...this.buildUpdateRequest(id), ...assignment })
      : this.isEntranceType()
        ? this.api.createEnterPriceSchema({ name: name.trim(), salary: Number(price), ...assignment })
        : this.api.add({ ...this.buildAddDto(), ...assignment });

    this.write(request, id ? 'updated_success' : 'added_success', () => {
      if (!id) this.page.set(1);
      this.resetForm();
    });
  }

  remove(r: PricingSchemaRow): void {
    if (!this.canRead || !this.canDelete || this.busy() || !r.id || !confirm(this.t('confirm_delete'))) return;
    this.write(this.api.delete(r.id), 'deleted_success', () => {
      if (this.editingRowId() === r.id) this.resetForm();
      this.page.set(1);
    });
  }

  private write(request: Observable<unknown>, message: string, done: () => void): void {
    this.saving.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        this.saving.set(false);
        done();
        this.refresh();
        this.toast.fromSuccess(result, this.t(message));
      },
      error: err => {
        this.saving.set(false);
        this.toast.fromProblem(err);
        if (err.status === 404 || err.status === 409) this.refresh();
      },
    });
  }

  private validateCurrentForm(): boolean {
    const errors: string[] = [];
    const cat = this.selectedType();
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
    if (this.selectedType() === PricingSchemeType.Exit) {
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

  private buildUpdateRequest(id: string): PricingSchemaUpdateRequest {
    if (!this.isEntranceType()) return { id, ...this.buildAddDto() };
    const { name, price } = this.form.getRawValue();
    return {
      id, name: name.trim(), price: Number(price),
      pricingSchemeType: PricingSchemeType.Entrance, isEnterPriceSchema: true,
    } satisfies EnterPricingSchemaUpdateDto;
  }
}
