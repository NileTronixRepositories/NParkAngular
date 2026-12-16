import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ExitLeaf, PricingCatalog, PricingContractError, pricingLabel } from '../../Domain/Pricing/pricing-tree';
import { PricingTree } from '../../Shared/pricing-tree/pricing-tree';
import { AuthService } from '../../Services/Auth/auth-service';
import { Component, computed, DestroyRef, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CdkDropList, CdkDrag, CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';

import { VisitorServices } from './../../Services/VisitorServices/visitor-services';
import { VisitorTourService } from '../../Services/VisitorServices/visitor-tour.service';
import {
  DurationType,
  PricingSchemeType,
  RepeatedPricingDto,
} from '../../Domain/VisitorDTO/visitorPriceSchema.model';

import { LanguageService, AppLang } from '../../Services/i18n/language-service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { ErrorExtractorService } from '../../Services/Shared/error-extractor.service';

export interface PickedExitTierItem extends RepeatedPricingDto {
  _uid: string;
}

@Component({
  selector: 'app-visitor-component',
  standalone: true,
  imports: [PricingTree, CommonModule, FormsModule, CdkDropList, CdkDrag],
  templateUrl: './visitor-component.html',
  styleUrls: ['./visitor-component.css'],
})
export class VisitorComponent implements OnInit, OnDestroy {
  // ===== DI =====
  private destroyRef = inject(DestroyRef);
  private auth = inject(AuthService);
  readonly canRead = this.auth.hasPermission('Read');
  readonly canSave = this.auth.hasPermission('Create');
  private visitorServices = inject(VisitorServices);
  private toast = inject(ToastServices);
  private visitorTour = inject(VisitorTourService);
  private errorExtractor = inject(ErrorExtractorService);

  public readonly PricingSchemeType = PricingSchemeType;

  startTour() {
    this.visitorTour.startTour();
  }
  i18n = inject(LanguageService);

  // ===== i18n =====
  private dict: Record<AppLang, Record<string, string>> = {
    ar: {
      all_records: 'شرائح تسعير الخروج المتاحة',
      block1: 'بلوك 1',
      search_placeholder: 'ابحث...',
      reload: 'إعادة تحميل',
      no_results: 'لا توجد شرائح خروج متاحة',
      try_another_keyword: 'جرّب كلمة أخرى',
      details: 'التفاصيل',
      block3: 'بلوك 3',
      pricing: 'التسعير',
      price: 'السعر',
      type: 'النوع',
      total: 'عدد الساعات',
      repeated: 'نوع التعريفة',
      yes: 'خروج',
      no: 'غير متوافق',
      hint_click_update: 'اضغط على أي شريحة لعرض تفاصيلها أو أضفها لترتيب الخروج.',
      select_record: 'اختر شريحة لعرض تفاصيلها هنا.',
      selected_order: 'ترتيب شرائح الخروج',
      block2: 'بلوك 2',
      clear: 'مسح',
      drag_here: 'أضف شرائح خروج هنا لبناء الترتيب',
      add_order: 'حفظ الترتيب',
      saving: 'جاري الحفظ...',
      count: 'الترتيب',
      details_btn: 'تفاصيل',
      send_to_block2: 'إضافة للترتيب',
      hours: 'ساعات',
      days: 'أيام',
      year: 'سنة',
      unknown: 'غير معروف',
      failed_load: 'تعذر تحميل شرائح تسعير الخروج',
      failed_load_order: 'تعذر تحميل ترتيب شرائح الخروج',
      please_select_one: 'برجاء اختيار شريحة خروج واحدة على الأقل.',
      order_added: 'تم حفظ ترتيب شرائح الخروج بنجاح',
      failed_add_order: 'تعذر حفظ ترتيب شرائح الخروج. تم الحفاظ على الترتيب السابق.',
      incompatible_order_warning:
        'يحتوي الترتيب المحفوظ على شريحة غير متوافقة مع تسعير الخروج. يرجى إزالتها واختيار شرائح خروج صالحة.',
      count_label: 'الترتيب',
      visitor: 'ترتيب تسعير الخروج',
    },
    en: {
      all_records: 'Available Exit Pricing Tiers',
      block1: 'Block 1',
      search_placeholder: 'Search...',
      reload: 'Reload',
      no_results: 'No exit pricing tiers available',
      try_another_keyword: 'Try another keyword',
      details: 'Details',
      block3: 'Block 3',
      pricing: 'Pricing',
      price: 'Price',
      type: 'Duration',
      total: 'Hours',
      repeated: 'Pricing Type',
      yes: 'Exit',
      no: 'Incompatible',
      hint_click_update: 'Click any tier to inspect its details or add it to the exit order.',
      select_record: 'Select a tier to view its details here.',
      selected_order: 'Exit Pricing Order',
      block2: 'Block 2',
      clear: 'Clear',
      drag_here: 'Add exit pricing tiers here to build the order',
      add_order: 'Save Order',
      saving: 'Saving...',
      count: 'Position',
      details_btn: 'Details',
      send_to_block2: 'Add to order',
      hours: 'Hours',
      days: 'Days',
      year: 'Year',
      unknown: 'Unknown',
      failed_load: 'Failed to load exit pricing tiers',
      failed_load_order: 'Failed to load exit pricing order',
      please_select_one: 'Please select at least one exit pricing tier.',
      order_added: 'Exit pricing order saved successfully',
      failed_add_order: 'Failed to save exit pricing order. Previous order was preserved.',
      incompatible_order_warning:
        'The saved order contains an incompatible tier. Please remove it and select valid Exit pricing tiers.',
      count_label: 'Position',
      visitor: 'Exit Pricing Order',
    },
  };
  t = (k: string) => this.i18n.translate(this.dict, k);
  dir = computed(() => this.i18n.dir());
  isRTL = computed(() => this.i18n.isRTL());

  // ===== State =====
  loading = signal(false);
  saving = signal(false);
  error = signal<string | null>(null);
  orderLoading = signal(false);
  orderError = signal(false);
  catalog = signal<PricingCatalog<ExitLeaf> | null>(null);
  picked = signal<PickedExitTierItem[]>([]);
  active = signal<RepeatedPricingDto | null>(null);
  q = signal('');
  private uidCounter = 0;

  readonly locked = computed(() => !this.canSave || !this.canRead || this.saving() ||
    this.orderLoading() || this.orderError() || this.loading() || !this.catalog() || !!this.error());

  readonly orderWarning = computed(() => {
    const catalog = this.catalog();
    const invalid = this.picked().some(item => item.pricingSchemeType !== PricingSchemeType.Exit ||
      (catalog && !catalog.byId.has(item.id)));
    return invalid ? this.t('incompatible_order_warning') : null;
  });

  readonly matches = computed(() => {
    const term = this.q().trim().toLowerCase();
    const catalog = this.catalog();
    if (!term || !catalog) return null;
    return new Set(catalog.leaves.filter(item =>
      [this.label(item), item.price, item.totalHours, this.mapDuration(item.durationType)]
        .join(' ').toLowerCase().includes(term),
    ).map(item => item.id));
  });

  label(item: RepeatedPricingDto) {
    const catalog = this.catalog();
    const current = catalog?.byId.get(item.id);
    return pricingLabel(current?.name ?? item.name,
      current ? catalog?.parentById.get(item.id)?.name : item.categoryName);
  }

  ngOnInit() {
    this.fetch();
    this.loadOrder();
  }

  // ===== Helpers =====
  private toPickedItem(item: RepeatedPricingDto): PickedExitTierItem {
    this.uidCounter += 1;
    return { ...item, _uid: `${item.id}_${this.uidCounter}` };
  }

  mapDuration(d: number): string {
    switch (d) {
      case DurationType.Hours:
        return this.t('hours');
      case DurationType.Days:
        return this.t('days');
      case DurationType.Year:
        return this.t('year');
      default:
        return this.t('unknown');
    }
  }

  badgeFor(item: RepeatedPricingDto): string {
    return `${this.mapDuration(item.durationType)}${
      item.totalHours ? ' · ' + item.totalHours : ''
    }`;
  }

  isActive(item: RepeatedPricingDto): boolean {
    return this.active()?.id === item.id;
  }

  trackByUid(_: number, it: PickedExitTierItem) {
    return it._uid;
  }

  // ===== API =====
  fetch() {
    if (!this.canRead || this.loading() || this.saving()) return;
    this.loading.set(true);
    this.error.set(null);
    this.visitorServices.getExitTree().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: catalog => {
        this.catalog.set(catalog);
        const active = this.active();
        if (active) this.active.set(catalog.byId.get(active.id) ?? null);
        this.picked.update(items => items.map(item => ({ ...item, ...catalog.byId.get(item.id) })));
        this.loading.set(false);
      },
      error: err => {
        this.loading.set(false);
        this.error.set(err instanceof PricingContractError
          ? err.localized(this.isRTL()) : this.t('failed_load'));
        if (!(err instanceof PricingContractError)) this.toast.fromProblem(err);
      },
    });
  }

  loadOrder() {
    if (!this.canRead || this.orderLoading()) return;
    this.orderLoading.set(true);
    this.orderError.set(false);
    this.visitorServices.getOrder().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: order => {
        const sorted = [...order].sort((a, b) => (a.count ?? Infinity) - (b.count ?? Infinity));
        this.picked.set(sorted.map(item => this.toPickedItem(item)));
        this.orderLoading.set(false);
      },
      error: err => {
        this.orderLoading.set(false);
        this.orderError.set(true);
        this.toast.fromProblem(err);
      },
    });
  }

  submitOrder() {
    if (this.locked()) return;

    const items = this.picked();
    if (items.length === 0) {
      this.toast.warn(this.t('please_select_one'));
      return;
    }

    if (this.orderWarning()) {
      this.toast.warn(this.t('incompatible_order_warning'));
      return;
    }

    const orderSchema = items.map((p, idx) => ({
      pricingSchemaId: p.id,
      count: idx + 1,
    }));

    this.saving.set(true);
    this.visitorServices.addOrder(orderSchema).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res) => {
        this.saving.set(false);
        this.toast.fromSuccess(res, this.t('order_added'));
        this.loadOrder();
      },
      error: (err) => {
        this.saving.set(false);
        this.toast.fromProblem(err);

        const status = err?.status;
        const codes = this.errorExtractor.extractErrorCodes(err);

        if (status === 409 || codes.includes('PricingScheme.Exit.OrderBusy')) {
          // Concurrency conflict: refresh current authoritative order before retry
          this.loadOrder();
          return;
        }

        if (status === 404 || status === 422 || codes.includes('PricingScheme.Exit.Required')) {
          // Refresh available Exit schemes to identify invalid selections while preserving unsaved order
          this.fetch();
        }
      },
    });
  }

  // ===== Actions =====
  select(item: RepeatedPricingDto) {
    this.active.set(item);
  }

  /** Allow adding the same Exit pricing tier at different positions */
  addToPicked(id: string) {
    const item = this.catalog()?.byId.get(id);
    if (!item || this.locked()) return;
    this.picked.update(items => [...items, this.toPickedItem(item)]);
    this.active.set(item);
  }

  removeFromPicked(item: PickedExitTierItem) {
    if (this.locked()) return;
    const next = this.picked().filter((x) => x._uid !== item._uid);
    this.picked.set(next);
    if (this.active()?.id === item.id && !next.some((x) => x.id === item.id)) {
      this.active.set(null);
    }
  }

  dropReorder(ev: CdkDragDrop<PickedExitTierItem[]>) {
    if (this.locked()) return;
    const arr = [...this.picked()];
    moveItemInArray(arr, ev.previousIndex, ev.currentIndex);
    this.picked.set(arr);
  }

  clearPicked() {
    if (this.locked()) return;
    this.picked.set([]);
    this.active.set(null);
  }

  ngOnDestroy(): void {
    this.visitorTour.cancelTour();
  }
}
