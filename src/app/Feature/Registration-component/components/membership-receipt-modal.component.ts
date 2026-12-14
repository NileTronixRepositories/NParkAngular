import { CommonModule } from '@angular/common';
import { Component, EventEmitter, HostListener, Input, Output, inject } from '@angular/core';
import { MembershipReceipt } from '../../../Domain/Membership/membership-finance.models';
import { LanguageService } from '../../../Services/i18n/language-service';
import { formatCairoWallClock, formatEgp } from '../../../Services/Membership/membership-date.util';

@Component({
  selector: 'app-membership-receipt-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="mf-modal-backdrop"
      role="dialog"
      aria-modal="true"
      [attr.dir]="lang.dir()"
      (click)="onClose()"
    >
      <section class="mf-modal-card mf-modal-card--receipt" (click)="$event.stopPropagation()">
        <header class="mf-modal-header mf-modal-header--success">
          <div class="d-flex align-items-center gap-2 min-w-0">
            <span class="mf-icon-badge mf-icon-badge--success" aria-hidden="true">
              <i class="fa-solid fa-circle-check"></i>
            </span>
            <div class="min-w-0">
              <h5 class="mb-0 fw-bold">
                {{
                  mode === 'renew'
                    ? (lang.isRTL() ? 'إيصال تجديد الاشتراك' : 'Membership Renewal Receipt')
                    : (lang.isRTL() ? 'إيصال إنشاء الاشتراك' : 'Membership Creation Receipt')
                }}
              </h5>
              <div class="x-small text-muted">
                {{
                  lang.isRTL()
                    ? 'تم حفظ العملية بنجاح واعتماد تواريخ الاشتراك من الخادم'
                    : 'Operation persisted successfully with authoritative server dates'
                }}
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

        <div class="mf-modal-body">
          @if (receipt) {
            <div class="receipt-highlight">
              <div>
                <div class="x-small text-muted fw-semibold">
                  {{ lang.isRTL() ? 'القيمة المؤكدة' : 'Confirmed Amount' }}
                </div>
                <div class="fs-4 fw-bold text-dark mono" dir="ltr">
                  {{ formatAmount(receipt.amount) }}
                </div>
              </div>
              <div class="d-flex flex-column align-items-end gap-1">
                <span
                  class="mf-pill"
                  [ngClass]="
                    receipt.paymentConfirmed
                      ? 'mf-pill--success'
                      : 'mf-pill--neutral'
                  "
                >
                  <i
                    class="fa-solid"
                    [ngClass]="receipt.paymentConfirmed ? 'fa-check' : 'fa-gift'"
                  ></i>
                  {{
                    receipt.paymentConfirmed
                      ? (lang.isRTL() ? 'تم تأكيد الدفع' : 'Payment Confirmed')
                      : (lang.isRTL() ? 'اشتراك مجاني' : 'Free Plan')
                  }}
                </span>
                <span class="mf-pill mf-pill--amber">
                  {{
                    receipt.settlementStatus === 'NotApplicable'
                      ? (lang.isRTL() ? 'لا يتطلب تسليم' : 'Settlement Not Applicable')
                      : (lang.isRTL() ? 'إيراد غير مسلّم للمشرف بعد' : 'Unsettled (Pending Supervisor Handover)')
                  }}
                </span>
              </div>
            </div>

            <div class="receipt-grid">
              @if (memberName) {
                <div class="receipt-row">
                  <span>{{ lang.isRTL() ? 'المشترك' : 'Member' }}</span>
                  <strong>{{ memberName }}</strong>
                </div>
              }
              <div class="receipt-row">
                <span>{{ lang.isRTL() ? 'معرّف الاشتراك' : 'Membership ID' }}</span>
                <strong class="mono" dir="ltr">{{ receipt.membershipId }}</strong>
              </div>
              <div class="receipt-row">
                <span>{{ lang.isRTL() ? 'الباقة المختارة' : 'Subscription Plan' }}</span>
                <strong>{{ planName || receipt.pricingSchemeId }}</strong>
              </div>
              @if (receipt.previousEndDate) {
                <div class="receipt-row">
                  <span>{{ lang.isRTL() ? 'تاريخ الانتهاء السابق' : 'Previous Expiration' }}</span>
                  <strong class="mono" dir="ltr">{{ formatDate(receipt.previousEndDate) }}</strong>
                </div>
              }
              <div class="receipt-row">
                <span>{{ lang.isRTL() ? 'بداية الفترة الجديدة' : 'Period Start' }}</span>
                <strong class="mono" dir="ltr">{{ formatDate(receipt.periodStartDate) }}</strong>
              </div>
              <div class="receipt-row">
                <span>{{ lang.isRTL() ? 'تاريخ الانتهاء الجديد' : 'New Expiration' }}</span>
                <strong class="mono text-success" dir="ltr">
                  {{ formatDate(receipt.newEndDate) }}
                </strong>
              </div>
              <div class="receipt-row">
                <span>{{ lang.isRTL() ? 'معرّف الطلب' : 'Request ID' }}</span>
                <strong class="mono x-small" dir="ltr">{{ receipt.requestId }}</strong>
              </div>
            </div>

            @if (receipt.amount > 0) {
              <div class="receipt-note mt-3">
                <i class="fa-solid fa-circle-info"></i>
                <span>
                  {{
                    lang.isRTL()
                      ? 'تم تأكيد دفع العميل وتفعيل الاشتراك فوراً. تسليم المبلغ للمشرف يتم كإجراء مالي مستقل لاحقاً.'
                      : 'Customer payment is confirmed and the membership is active immediately. Supervisor settlement is a separate subsequent process.'
                  }}
                </span>
              </div>
            }
          }
        </div>

        <footer class="mf-modal-footer">
          <button type="button" class="btn btn-primary btn-sm px-4 fw-bold" (click)="onClose()">
            {{ lang.isRTL() ? 'إغلاق' : 'Done' }}
          </button>
        </footer>
      </section>
    </div>
  `,
  styles: [
    `
      .mf-modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.56);
        backdrop-filter: blur(2px);
        z-index: 1080;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 1rem;
      }
      .mf-modal-card {
        width: 100%;
        max-width: 560px;
        background: #ffffff;
        border-radius: 16px;
        box-shadow: 0 20px 50px rgba(15, 23, 42, 0.28);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        max-height: 90vh;
      }
      .mf-modal-header {
        padding: 1rem 1.25rem;
        border-bottom: 1px solid #e2e8f0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
      }
      .mf-modal-header--success {
        background: linear-gradient(135deg, #ecfdf5 0%, #f8fafc 100%);
      }
      .mf-icon-badge {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 1.05rem;
        flex-shrink: 0;
      }
      .mf-icon-badge--success {
        background: #d1fae5;
        color: #059669;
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
      .mf-close-btn:hover {
        background: #e2e8f0;
        color: #0f172a;
      }
      .mf-modal-body {
        padding: 1.25rem;
        overflow-y: auto;
      }
      .mf-modal-footer {
        padding: 0.85rem 1.25rem;
        border-top: 1px solid #e2e8f0;
        background: #f8fafc;
        display: flex;
        justify-content: flex-end;
      }
      .receipt-highlight {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        padding: 0.9rem 1rem;
        border-radius: 12px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        margin-bottom: 1rem;
      }
      .receipt-grid {
        display: flex;
        flex-direction: column;
        gap: 0.55rem;
      }
      .receipt-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        padding: 0.45rem 0;
        border-bottom: 1px dashed #e2e8f0;
        font-size: 0.84rem;
      }
      .receipt-row span {
        color: #64748b;
      }
      .receipt-row strong {
        color: #0f172a;
        word-break: break-all;
      }
      .receipt-note {
        display: flex;
        align-items: flex-start;
        gap: 0.55rem;
        padding: 0.7rem 0.85rem;
        border-radius: 10px;
        background: #eff6ff;
        border: 1px solid #bfdbfe;
        color: #1e40af;
        font-size: 0.78rem;
      }
      .mf-pill {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        padding: 0.2rem 0.6rem;
        border-radius: 999px;
        font-size: 0.72rem;
        font-weight: 700;
      }
      .mf-pill--success {
        background: #dcfce7;
        color: #166534;
      }
      .mf-pill--amber {
        background: #fef3c7;
        color: #92400e;
      }
      .mf-pill--neutral {
        background: #e2e8f0;
        color: #334155;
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
export class MembershipReceiptModalComponent {
  public readonly lang = inject(LanguageService);

  @Input({ required: true }) receipt!: MembershipReceipt;
  @Input() mode: 'create' | 'renew' = 'create';
  @Input() memberName = '';
  @Input() planName = '';
  @Output() closed = new EventEmitter<void>();

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.onClose();
  }

  onClose(): void {
    this.closed.emit();
  }

  formatAmount(amount: number): string {
    return formatEgp(amount, this.lang.current);
  }

  formatDate(raw: string | null | undefined): string {
    return formatCairoWallClock(raw, true);
  }
}
