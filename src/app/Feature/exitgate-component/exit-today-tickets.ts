import { CommonModule, DecimalPipe } from '@angular/common';
import { Component, Input, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { Observable, Subscription, auditTime, finalize } from 'rxjs';
import { TicketDto } from '../../Domain/tickets/tickets.model';
import { TicketsServices } from '../../Services/Tickets/tickets-services';
import { AuthService } from '../../Services/Auth/auth-service';
import { LanguageService } from '../../Services/i18n/language-service';
import { cairoTime } from '../../Shared/cairo-time';

/**
 * API 09 — GET /api/Ticket/GetTicketForExit
 * Displays today's archived exit tickets for the current exit gate in Supervisor monitoring mode.
 * Read-only: never executes ExitTicket or cashier collection, and never treats totalPrice as outstanding balance.
 */
@Component({
  selector: 'app-exit-today-tickets',
  standalone: true,
  imports: [CommonModule, DecimalPipe],
  styles: [
    `
      .ett-panel {
        background: var(--np-surface, #ffffff);
        border: 1px solid var(--np-border, #e3e9f1);
        border-radius: var(--np-radius, 12px);
        box-shadow: var(--np-shadow, 0 1px 4px rgba(16, 36, 59, 0.05));
        overflow: hidden;
        font-size: 0.8rem;
        color: var(--np-text, #142238);
      }
      .ett-header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        padding: 0.48rem 0.75rem;
        background: var(--np-bg, #f7f9fc);
        border-bottom: 1px solid var(--np-divider, #eef2f7);
      }
      .ett-title-group {
        display: flex;
        align-items: center;
        gap: 0.45rem;
      }
      .ett-icon {
        width: 26px;
        height: 26px;
        border-radius: 7px;
        background: #eaf0f6;
        color: var(--np-navy, #10243b);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 0.76rem;
      }
      .ett-error {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        padding: 0.5rem 0.75rem;
        border-radius: 8px;
        background: #fef2f2;
        color: #b91c1c;
        font-size: 0.75rem;
        font-weight: 700;
      }
      .ett-title {
        margin: 0;
        font-size: 0.84rem;
        font-weight: 800;
        color: #10243b;
      }
      .ett-count {
        padding: 0.12rem 0.55rem;
        border-radius: 999px;
        background: #eef2f7;
        color: #334155;
        font-size: 0.7rem;
        font-weight: 700;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }
      .ett-btn {
        height: 28px;
        padding: 0 0.68rem;
        border-radius: 8px;
        border: 1px solid #e6ecf3;
        background: #ffffff;
        color: #10243b;
        font-size: 0.73rem;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        cursor: pointer;
      }
      .ett-btn:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      .ett-body {
        padding: 0.55rem 0.85rem 0.7rem;
      }
      .ett-table-wrap {
        max-height: 290px;
        overflow: auto;
        border: 1px solid #eef2f7;
        border-radius: 8px;
      }
      .ett-table th {
        font-size: 0.71rem;
        font-weight: 800;
        color: #475569;
        background: #f8fafd;
        border-bottom: 1px solid #eef2f7;
        padding: 0.42rem 0.6rem;
        white-space: nowrap;
      }
      .ett-table td {
        font-size: 0.75rem;
        color: #1e293b;
        border-bottom: 1px solid #eef2f7;
        padding: 0.4rem 0.6rem;
      }
      .ett-mono {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-variant-numeric: tabular-nums;
      }
      .ett-pill {
        display: inline-flex;
        padding: 0.12rem 0.5rem;
        border-radius: 999px;
        font-size: 0.69rem;
        font-weight: 700;
      }
      .ett-pill--paid {
        background: #ecfdf5;
        color: #047857;
      }
      .ett-pill--unpaid {
        background: #f1f5f9;
        color: #475569;
      }
      .ett-empty {
        padding: 0.9rem;
        text-align: center;
        color: #64748b;
        font-weight: 600;
      }
    `,
  ],
  template: `
    <section class="ett-panel mt-2" [attr.dir]="lang.dir()">
      <header class="ett-header">
        <div class="ett-title-group">
          <span class="ett-icon" aria-hidden="true">
            <i class="fa-solid fa-right-from-bracket"></i>
          </span>
          <h2 class="ett-title">
            {{ lang.isRTL() ? 'تذاكر الخروج اليوم (الأرشيف)' : "Today's Exit Tickets (Archived)" }}
          </h2>
          <span class="ett-count" dir="ltr">{{ tickets().length }}</span>
        </div>

        <div class="d-inline-flex align-items-center gap-1">
          <button type="button" class="ett-btn" [disabled]="loading()" (click)="load()">
            <i class="fa-solid fa-rotate" [class.fa-spin]="loading()" aria-hidden="true"></i>
            <span>{{ lang.isRTL() ? 'تحديث' : 'Refresh' }}</span>
          </button>
          <button
            type="button"
            class="ett-btn"
            [attr.aria-expanded]="expanded()"
            (click)="expanded.set(!expanded())"
          >
            <span>{{
              expanded()
                ? lang.isRTL()
                  ? 'إخفاء'
                  : 'Hide'
                : lang.isRTL()
                  ? 'عرض'
                  : 'Show'
            }}</span>
            <i
              class="fa-solid"
              [class.fa-chevron-up]="expanded()"
              [class.fa-chevron-down]="!expanded()"
              aria-hidden="true"
            ></i>
          </button>
        </div>
      </header>

      @if (expanded()) {
        <div class="ett-body">
          @if (loadError(); as err) {
            <div class="ett-error" role="alert">
              <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
              <span>{{ err }}</span>
            </div>
          } @else if (loading() && tickets().length === 0) {
            <div class="ett-empty">
              <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>
              <span>{{ lang.isRTL() ? 'جاري التحميل...' : 'Loading...' }}</span>
            </div>
          } @else if (tickets().length === 0) {
            <div class="ett-empty">
              {{ lang.isRTL() ? 'لا توجد تذاكر خروج مسجلة اليوم.' : 'No exit tickets recorded today.' }}
            </div>
          } @else {
            <div class="table-responsive ett-table-wrap">
              <table class="table table-sm align-middle mb-0 ett-table">
                <thead>
                  <tr>
                    <th>{{ lang.isRTL() ? 'رقم التذكرة' : 'Ticket' }}</th>
                    <th>{{ lang.isRTL() ? 'المركبة / الكارت' : 'Vehicle / Card' }}</th>
                    <th>{{ lang.isRTL() ? 'وقت الخروج (القاهرة)' : 'Exit Time (Cairo)' }}</th>
                    <th class="text-end">{{ lang.isRTL() ? 'قيمة التذكرة' : 'Ticket Price' }}</th>
                    <th>{{ lang.isRTL() ? 'تحصيل العميل' : 'Customer Payment' }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of tickets(); track t.id || t.ticketNumber) {
                    <tr>
                      <td class="ett-mono fw-bold" dir="ltr">{{ t.ticketNumber || t.id }}</td>
                      <td>{{ t.plate || t.cardNumber || t.info || '—' }}</td>
                      <td class="ett-mono" dir="ltr">{{ time(t.time, lang.isRTL()) || '—' }}</td>
                      <td class="text-end ett-mono fw-bold" dir="ltr">
                        {{ t.price | number: '1.2-2' }} {{ lang.isRTL() ? 'ج.م' : 'EGP' }}
                      </td>
                      <td>
                        <span
                          class="ett-pill"
                          [class.ett-pill--paid]="t.isCollectedByCashier"
                          [class.ett-pill--unpaid]="!t.isCollectedByCashier"
                        >
                          {{
                            t.isCollectedByCashier
                              ? lang.isRTL()
                                ? 'تم التحصيل'
                                : 'Collected'
                              : lang.isRTL()
                                ? 'غير محصّل / اشتراك'
                                : 'Not Collected / Sub'
                          }}
                        </span>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>
      }
    </section>
  `,
})
export class ExitTodayTicketsComponent implements OnInit, OnDestroy {
  readonly lang = inject(LanguageService);
  private readonly ticketsSvc = inject(TicketsServices);
  private readonly auth = inject(AuthService);

  @Input() refresh?: Observable<void>;

  readonly tickets = signal<TicketDto[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly expanded = signal(false);
  readonly time = cairoTime;

  private readonly subs = new Subscription();
  private reqSub?: Subscription;
  private readonly gate = String(this.auth.getGateId() ?? '');

  ngOnInit(): void {
    this.subs.add(
      this.auth.sessionChanged$?.subscribe(() => {
        this.reqSub?.unsubscribe();
        this.tickets.set([]);
      }),
    );
    if (this.refresh) {
      this.subs.add(this.refresh.pipe(auditTime(250)).subscribe(() => this.load()));
    }
    this.load();
  }

  ngOnDestroy(): void {
    this.reqSub?.unsubscribe();
    this.subs.unsubscribe();
  }

  load(): void {
    if (!this.gate || String(this.auth.getGateId() ?? '') !== this.gate) return;
    this.reqSub?.unsubscribe();
    this.loading.set(true);
    this.loadError.set(null);
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    this.reqSub = this.ticketsSvc
      .getTicketsForExit(startOfDay.toISOString(), '')
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (res) => {
          if (String(this.auth.getGateId() ?? '') !== this.gate) return;
          const sorted = [...(res.items ?? [])].sort(
            (a, b) => Date.parse(b.time || '') - Date.parse(a.time || ''),
          );
          this.tickets.set(sorted);
        },
        error: () => {
          if (String(this.auth.getGateId() ?? '') !== this.gate) return;
          this.tickets.set([]);
          this.loadError.set(
            this.lang.isRTL()
              ? 'تعذر تحميل تذاكر الخروج اليوم. حاول التحديث مجددًا.'
              : "Could not load today's exit tickets. Try refreshing.",
          );
        },
      });
  }
}
