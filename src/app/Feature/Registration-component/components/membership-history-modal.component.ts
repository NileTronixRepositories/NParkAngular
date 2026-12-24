import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MembershipHistoryItem } from '../../../Domain/Membership/membership-finance.models';
import { ParkingMembershipDto, normalizeOptionalCardNumber } from '../../../Domain/registration/registration-model';
import { LanguageService } from '../../../Services/i18n/language-service';
import { MembershipFinanceService } from '../../../Services/Membership/membership-finance.service';
import {
  formatCairoWallClock,
  formatEgp,
  formatSubscriptionDuration,
  formatUtcInCairo,
} from '../../../Services/Membership/membership-date.util';
import { ErrorExtractorService } from '../../../Services/Shared/error-extractor.service';

@Component({
  selector: 'app-membership-history-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div
      class="mf-modal-backdrop"
      role="dialog"
      aria-modal="true"
      [attr.dir]="lang.dir()"
      (click)="onClose()"
    >
      <section class="mf-modal-card mf-modal-card--wide" (click)="$event.stopPropagation()">
        <header class="mf-modal-header">
          <div class="d-flex align-items-center gap-2 min-w-0">
            <span class="mf-icon-badge" aria-hidden="true">
              <i class="fa-solid fa-clock-rotate-left"></i>
            </span>
            <div class="min-w-0">
              <h5 class="mb-0 fw-bold">
                {{ lang.isRTL() ? 'سجل الاشتراك' : 'Membership History' }}
              </h5>
              <div class="x-small text-muted text-truncate">
                {{ membership.name }} ·
                <span [class.mono]="hasAssignedCard" [attr.dir]="hasAssignedCard ? 'ltr' : null">
                  {{ memberCardDisplay }}
                </span> ·
                {{ membership.vehicleNumber }}
              </div>
            </div>
          </div>

          <button
            type="button"
            class="mf-close-btn"
            (click)="onClose()"
            [attr.aria-label]="lang.isRTL() ? 'إغلاق' : 'Close'"
          >
            <i class="fa-solid fa-xmark"></i>
          </button>
        </header>

        <!-- Filter Bar -->
        <div class="history-filters">
          <div class="filter-field">
            <label class="x-small fw-bold text-secondary">{{ lang.isRTL() ? 'من' : 'From' }}</label>
            <input type="date" class="form-control form-control-sm" [(ngModel)]="fromDate" />
          </div>
          <div class="filter-field">
            <label class="x-small fw-bold text-secondary">{{ lang.isRTL() ? 'إلى' : 'To' }}</label>
            <input type="date" class="form-control form-control-sm" [(ngModel)]="toDate" />
          </div>
          <div class="filter-field filter-field--sm">
            <label class="x-small fw-bold text-secondary">
              {{ lang.isRTL() ? 'حجم الصفحة' : 'Page Size' }}
            </label>
            <select
              class="form-select form-select-sm"
              [ngModel]="pageSize()"
              (ngModelChange)="onPageSizeChange($event)"
            >
              <option [ngValue]="10">10</option>
              <option [ngValue]="25">25</option>
              <option [ngValue]="50">50</option>
              <option [ngValue]="100">100</option>
            </select>
          </div>
          <div class="filter-actions">
            <button
              type="button"
              class="btn btn-primary btn-sm fw-bold"
              [disabled]="loading()"
              (click)="applyFilters()"
            >
              <i class="fa-solid fa-filter me-1"></i>
              {{ lang.isRTL() ? 'تطبيق' : 'Apply' }}
            </button>
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              [disabled]="loading()"
              (click)="clearFilters()"
            >
              {{ lang.isRTL() ? 'مسح' : 'Clear' }}
            </button>
          </div>
        </div>

        <div class="mf-modal-body">
          @if (loading()) {
            <div class="text-center py-5">
              <div class="spinner-border spinner-border-sm text-primary"></div>
            </div>
          } @else if (errorMessage()) {
            <div class="alert alert-danger small mb-0" role="alert">
              <i class="fa-solid fa-circle-exclamation me-1"></i>
              {{ errorMessage() }}
            </div>
          } @else if (items().length === 0) {
            <div class="legacy-empty-state">
              <i class="fa-solid fa-clock-rotate-left fs-2 text-muted mb-2"></i>
              <p class="mb-0 fw-semibold text-secondary">
                {{
                  lang.isRTL()
                    ? 'لا يوجد سجل اشتراك مسجل. قد يكون هذا الاشتراك قد تم إنشاؤه قبل تفعيل نظام تسجيل العمليات المالية.'
                    : 'No recorded membership history is available. This membership may have been created before financial history tracking was introduced.'
                }}
              </p>
            </div>
          } @else {
            <div class="table-responsive">
              <table class="table table-sm table-hover align-middle mb-0 history-table">
                <thead>
                  <tr>
                    <th>{{ lang.isRTL() ? 'العملية' : 'Operation' }}</th>
                    <th>{{ lang.isRTL() ? 'تاريخ العملية' : 'Operation Date' }}</th>
                    <th>{{ lang.isRTL() ? 'الباقة السابقة' : 'Previous Plan' }}</th>
                    <th>{{ lang.isRTL() ? 'الباقة المختارة' : 'Selected Plan' }}</th>
                    <th>{{ lang.isRTL() ? 'السعر التاريخي' : 'Historical Price' }}</th>
                    <th>{{ lang.isRTL() ? 'المدة' : 'Duration' }}</th>
                    <th>{{ lang.isRTL() ? 'الانتهاء السابق' : 'Prev. Expiration' }}</th>
                    <th>{{ lang.isRTL() ? 'بداية الفترة' : 'Period Start' }}</th>
                    <th>{{ lang.isRTL() ? 'الانتهاء الجديد' : 'New Expiration' }}</th>
                    <th>{{ lang.isRTL() ? 'الموظف المسؤول' : 'Employee' }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (row of items(); track row.historyId) {
                    <tr>
                      <td>
                        <span
                          class="mf-pill"
                          [ngClass]="
                            row.action === 2 ? 'mf-pill--indigo' : 'mf-pill--emerald'
                          "
                        >
                          {{
                            row.action === 2
                              ? (lang.isRTL() ? 'تجديد اشتراك' : 'Renewal')
                              : (lang.isRTL() ? 'إنشاء اشتراك' : 'Creation')
                          }}
                        </span>
                      </td>
                      <td class="mono x-small" dir="ltr">
                        <div>{{ formatPerformedAt(row.performedAtUtc) }}</div>
                        <div class="text-muted">{{ row.businessDate }}</div>
                      </td>
                      <td class="small text-muted">
                        {{ row.previousPricingSchemeName || '—' }}
                      </td>
                      <td class="small fw-bold">{{ row.pricingSchemeName }}</td>
                      <td class="mono small fw-bold" dir="ltr">
                        {{ formatAmount(row.pricingSchemePrice) }}
                        @if (!row.transactionId) {
                          <span class="badge bg-light text-secondary border ms-1">
                            {{ lang.isRTL() ? 'مجاني' : 'Free' }}
                          </span>
                        }
                      </td>
                      <td class="small">{{ formatDuration(row) }}</td>
                      <td class="mono x-small text-muted" dir="ltr">
                        {{ row.previousEndDate ? formatWallClock(row.previousEndDate) : '—' }}
                      </td>
                      <td class="mono x-small" dir="ltr">
                        {{ formatWallClock(row.periodStartDate) }}
                      </td>
                      <td class="mono x-small fw-semibold text-success" dir="ltr">
                        {{ formatWallClock(row.newEndDate) }}
                      </td>
                      <td class="small">{{ row.performedByName || '—' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>

        <footer class="mf-modal-footer justify-content-between flex-wrap gap-2">
          <div class="x-small text-muted fw-semibold">
            {{ lang.isRTL() ? 'الإجمالي' : 'Total' }}:
            <b class="text-dark mono">{{ totalItems() }}</b>
            — {{ lang.isRTL() ? 'صفحة' : 'Page' }}
            <b class="text-dark mono">{{ pageNumber() }}</b> /
            <b class="text-dark mono">{{ totalPages() }}</b>
          </div>

          <div class="d-flex align-items-center gap-2">
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              [disabled]="!hasPrev() || loading()"
              (click)="prevPage()"
            >
              {{ lang.isRTL() ? 'السابق' : 'Prev' }}
            </button>
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              [disabled]="!hasNext() || loading()"
              (click)="nextPage()"
            >
              {{ lang.isRTL() ? 'التالي' : 'Next' }}
            </button>
            <button type="button" class="btn btn-primary btn-sm px-3" (click)="onClose()">
              {{ lang.isRTL() ? 'إغلاق' : 'Close' }}
            </button>
          </div>
        </footer>
      </section>
    </div>
  `,
  styles: [
    `
      .mf-modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.58);
        backdrop-filter: blur(2px);
        z-index: 1075;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 1rem;
      }
      .mf-modal-card--wide {
        width: 100%;
        max-width: 1120px;
        background: #ffffff;
        border-radius: 16px;
        box-shadow: 0 22px 52px rgba(15, 23, 42, 0.28);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        max-height: 90vh;
      }
      .mf-modal-header {
        padding: 0.95rem 1.25rem;
        border-bottom: 1px solid #e2e8f0;
        background: linear-gradient(135deg, #eef2ff 0%, #f8fafc 100%);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
      }
      .mf-icon-badge {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        background: #e0e7ff;
        color: #4338ca;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 1rem;
        flex-shrink: 0;
      }
      .mf-close-btn {
        border: none;
        background: #f1f5f9;
        color: #475569;
        width: 32px;
        height: 32px;
        border-radius: 8px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }
      .history-filters {
        padding: 0.75rem 1.25rem;
        border-bottom: 1px solid #e2e8f0;
        background: #f8fafc;
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 0.75rem;
      }
      .filter-field {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
        min-width: 145px;
      }
      .filter-field--sm {
        min-width: 110px;
      }
      .filter-actions {
        display: flex;
        gap: 0.45rem;
      }
      .mf-modal-body {
        padding: 1rem 1.25rem;
        overflow-y: auto;
        flex: 1;
      }
      .mf-modal-footer {
        padding: 0.8rem 1.25rem;
        border-top: 1px solid #e2e8f0;
        background: #f8fafc;
        display: flex;
        align-items: center;
      }
      .history-table th {
        font-size: 0.74rem;
        font-weight: 800;
        color: #475569;
        background: #f8fafc;
        white-space: nowrap;
      }
      .legacy-empty-state {
        text-align: center;
        padding: 2.5rem 1.5rem;
        max-width: 560px;
        margin: 0 auto;
      }
      .mf-pill {
        display: inline-flex;
        align-items: center;
        padding: 0.16rem 0.6rem;
        border-radius: 999px;
        font-size: 0.72rem;
        font-weight: 800;
        white-space: nowrap;
      }
      .mf-pill--emerald {
        background: #dcfce7;
        color: #166534;
      }
      .mf-pill--indigo {
        background: #e0e7ff;
        color: #3730a3;
      }
      .mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      }
      .x-small {
        font-size: 0.75rem;
      }
    `,
  ],
})
export class MembershipHistoryModalComponent implements OnInit {
  public readonly lang = inject(LanguageService);
  private readonly financeSvc = inject(MembershipFinanceService);
  private readonly errorExtractor = inject(ErrorExtractorService);

  @Input({ required: true }) membership!: ParkingMembershipDto;
  @Output() closed = new EventEmitter<void>();

  loading = signal(false);
  errorMessage = signal<string | null>(null);
  items = signal<MembershipHistoryItem[]>([]);
  pageNumber = signal(1);
  pageSize = signal(25);
  totalItems = signal(0);

  fromDate = '';
  toDate = '';

  totalPages = computed(() => Math.max(1, Math.ceil(this.totalItems() / this.pageSize())));
  hasPrev = computed(() => this.pageNumber() > 1);
  hasNext = computed(() => this.pageNumber() < this.totalPages());

  ngOnInit(): void {
    this.loadHistory();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.onClose();
  }

  loadHistory(): void {
    if (!this.membership?.id) return;
    this.loading.set(true);
    this.errorMessage.set(null);

    this.financeSvc
      .getMembershipHistory(this.membership.id, {
        from: this.fromDate || undefined,
        to: this.toDate || undefined,
        pageNumber: this.pageNumber(),
        pageSize: this.pageSize(),
      })
      .subscribe({
        next: (page) => {
          this.items.set(page.data);
          this.totalItems.set(page.totalItems);
          this.pageNumber.set(page.pageNumber);
          this.loading.set(false);
        },
        error: (err) => {
          this.loading.set(false);
          this.errorMessage.set(
            this.errorExtractor.extractErrorMessage(
              err,
              this.lang.isRTL()
                ? 'تعذر تحميل سجل الاشتراك.'
                : 'Failed to load membership history.',
            ),
          );
        },
      });
  }

  applyFilters(): void {
    this.pageNumber.set(1);
    this.loadHistory();
  }

  clearFilters(): void {
    this.fromDate = '';
    this.toDate = '';
    this.pageNumber.set(1);
    this.loadHistory();
  }

  onPageSizeChange(size: number): void {
    this.pageSize.set(Math.min(100, Math.max(1, Number(size) || 25)));
    this.pageNumber.set(1);
    this.loadHistory();
  }

  prevPage(): void {
    if (!this.hasPrev()) return;
    this.pageNumber.update((p) => p - 1);
    this.loadHistory();
  }

  nextPage(): void {
    if (!this.hasNext()) return;
    this.pageNumber.update((p) => p + 1);
    this.loadHistory();
  }

  onClose(): void {
    this.closed.emit();
  }

  formatAmount(amount: number): string {
    return formatEgp(amount, this.lang.current);
  }

  formatDuration(item: MembershipHistoryItem): string {
    return formatSubscriptionDuration(item.durationType, item.durationValue, this.lang.current);
  }

  formatPerformedAt(utcIso: string): string {
    return formatUtcInCairo(utcIso, true);
  }

  get hasAssignedCard(): boolean {
    return normalizeOptionalCardNumber(this.membership?.cardNumber) !== null;
  }

  get memberCardDisplay(): string {
    return (
      normalizeOptionalCardNumber(this.membership?.cardNumber) ??
      (this.lang.isRTL() ? 'غير مرتبط بكارت' : 'Not assigned')
    );
  }

  formatWallClock(raw: string): string {
    return formatCairoWallClock(raw, true);
  }
}
