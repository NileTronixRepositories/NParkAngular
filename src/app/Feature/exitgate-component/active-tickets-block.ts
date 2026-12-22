import { Component, Input, inject } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import {
  ActiveTicketDto,
  ActiveTicketsPage,
  ActiveTicketsService,
} from '../../Services/Tickets/active-tickets.service';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { ExitPageRead } from './exit-page-read';

@Component({
  selector: 'app-active-ticket-details',
  imports: [TranslatePipePipe, DecimalPipe],
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
        container-type: inline-size;
        white-space: normal;
      }
      .atd-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        margin: 0;
        background: #fafbfd;
      }
      .atd-section {
        padding: 0.55rem 0.85rem;
        border-inline-end: 1px solid #eef2f7;
        display: flex;
        flex-direction: column;
        gap: 0.1rem;
        min-width: 0;
      }
      .atd-section:last-child {
        border-inline-end: 0;
      }
      .atd-row {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 0.2rem 0.65rem;
        padding: 0.28rem 0;
        border-bottom: 1px dashed #e9eef5;
        min-width: 0;
      }
      .atd-row:last-child {
        border-bottom: 0;
      }
      .atd-label {
        font-size: 0.69rem;
        font-weight: 700;
        color: #64748b;
        margin: 0;
        display: inline-flex;
        align-items: center;
        gap: 0.34rem;
        flex-shrink: 0;
        line-height: 1.45;
      }
      .atd-label i {
        color: #2b4c7e;
        font-size: 0.66rem;
        width: 13px;
        text-align: center;
      }
      .atd-value {
        font-size: 0.74rem;
        font-weight: 800;
        color: #10243b;
        margin: 0;
        text-align: end;
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 0.12rem;
        min-width: 0;
        max-width: 100%;
        overflow-wrap: anywhere;
        line-height: 1.45;
      }
      .atd-value--inline {
        flex-direction: row;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 0.3rem;
      }
      .atd-mono {
        font-family: var(--ticket-font-mono, ui-monospace, monospace);
        font-variant-numeric: tabular-nums;
      }
      .atd-id-sub {
        font-size: 0.65rem;
        font-weight: 600;
        color: #64748b;
        background: #eef2f7;
        padding: 0.06rem 0.38rem;
        border-radius: 5px;
        word-break: break-all;
        max-width: 100%;
      }
      .atd-pill {
        display: inline-flex;
        align-items: center;
        padding: 0.06rem 0.44rem;
        border-radius: 999px;
        background: #ecfdf5;
        color: #047857;
        font-size: 0.64rem;
        font-weight: 800;
      }
      @container (max-width: 780px) {
        .atd-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .atd-section {
          padding: 0.48rem 0.72rem;
        }
        .atd-section:nth-child(2) {
          border-inline-end: 0;
        }
        .atd-section:nth-child(3) {
          grid-column: 1 / -1;
          border-inline-end: 0;
          border-top: 1px solid #eef2f7;
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 0 0.75rem;
          padding-block: 0.35rem;
        }
        .atd-section:nth-child(3) .atd-row {
          flex-direction: column;
          align-items: flex-start;
          border-bottom: 0;
          padding: 0.15rem 0;
        }
        .atd-section:nth-child(3) .atd-value {
          align-items: flex-start;
          text-align: start;
        }
        .atd-section:nth-child(3) .atd-value--inline {
          justify-content: flex-start;
        }
      }
      @container (max-width: 480px) {
        .atd-grid {
          grid-template-columns: minmax(0, 1fr);
        }
        .atd-section {
          padding: 0.45rem 0.68rem;
          border-inline-end: 0;
          border-bottom: 1px solid #e3e9f1;
        }
        .atd-section:nth-child(3) {
          grid-column: auto;
          border-top: 0;
          border-bottom: 0;
          display: flex;
          flex-direction: column;
        }
        .atd-section:nth-child(3) .atd-row {
          flex-direction: row;
          align-items: flex-start;
          border-bottom: 1px dashed #e9eef5;
          padding: 0.28rem 0;
        }
        .atd-section:nth-child(3) .atd-row:last-child {
          border-bottom: 0;
        }
        .atd-section:nth-child(3) .atd-value {
          align-items: flex-end;
          text-align: end;
        }
        .atd-section:nth-child(3) .atd-value--inline {
          justify-content: flex-end;
        }
      }
    `,
  ],
  template: `
    <dl class="atd-grid">
      <div class="atd-section">
        <div class="atd-row">
          <dt class="atd-label">
            <i class="fa-solid fa-ticket" aria-hidden="true"></i>
            <span>{{ 'v2Identity' | t }}</span>
          </dt>
          <dd class="atd-value">
            <bdi class="atd-mono">{{ ticket.ticketNumber }}</bdi>
            <bdi class="atd-mono atd-id-sub" dir="ltr">{{ ticket.ticketId }}</bdi>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">
            <i
              class="fa-solid"
              [class.fa-id-badge]="ticket.isSubscriber"
              [class.fa-user]="!ticket.isSubscriber"
              aria-hidden="true"
            ></i>
            <span>{{ (ticket.isSubscriber ? 'v2Member' : 'v2Visitor') | t }}</span>
          </dt>
          <dd class="atd-value atd-value--inline">
            <bdi>{{ ticket.vehicleNumber || '—' }}</bdi>
            <span aria-hidden="true">·</span>
            <bdi class="atd-mono">{{ ticket.cardNumber || '—' }}</bdi>
          </dd>
        </div>
      </div>

      <div class="atd-section">
        <div class="atd-row">
          <dt class="atd-label">
            <i class="fa-solid fa-door-open" aria-hidden="true"></i>
            <span>{{ 'v2Entry' | t }} {{ ticket.entryGateNumber }}</span>
          </dt>
          <dd class="atd-value">
            <bdi class="atd-mono atd-id-sub" dir="ltr">{{ ticket.entryGateId }}</bdi>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">
            <i class="fa-regular fa-clock" aria-hidden="true"></i>
            <span>{{ 'startDate' | t }}</span>
          </dt>
          <dd class="atd-value" [attr.title]="ticket.startDate.replace('T', ' ')">
            <bdi class="atd-mono">{{ ticket.startDate.replace('T', ' ').slice(0, 19) }}</bdi>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">
            <i class="fa-solid fa-circle-check" aria-hidden="true"></i>
            <span>{{ 'v2Confirmed' | t }}</span>
          </dt>
          <dd class="atd-value">
            <bdi class="atd-mono">{{ confirmed }}</bdi>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">
            <i class="fa-regular fa-calendar-check" aria-hidden="true"></i>
            <span>{{ 'v2Validity' | t }}</span>
          </dt>
          <dd class="atd-value atd-value--inline">
            <bdi class="atd-mono">{{ ticket.validExitDate }}</bdi>
            <span aria-hidden="true">·</span>
            <span class="atd-pill">{{ 'v2Active' | t }}</span>
          </dd>
        </div>
      </div>

      <div class="atd-section">
        <div class="atd-row">
          <dt class="atd-label">
            <i class="fa-solid fa-coins" aria-hidden="true"></i>
            <span>
              {{ 'v2Base' | t }} · {{ ticket.pricingMode ? ('v2' + ticket.pricingMode | t) : '—' }}
            </span>
          </dt>
          <dd class="atd-value atd-value--inline">
            @if (ticket.basePriceCalculated) {
              <bdi class="atd-mono">{{ ticket.basePrice | number: '1.2-2' }}</bdi>
              <span>· {{ 'v2Calculated' | t }}</span>
            } @else {
              <span>{{ 'v2Unknown' | t }}</span>
            }
            <span>· {{ 'v2' + ticket.basePaymentStatus | t }}</span>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">
            <i class="fa-solid fa-gavel" aria-hidden="true"></i>
            <span>{{ 'v2Recorded' | t }}</span>
          </dt>
          <dd class="atd-value">
            <bdi class="atd-mono">{{ ticket.sanctionAmount | number: '1.2-2' }}</bdi>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">
            <i class="fa-solid fa-receipt" aria-hidden="true"></i>
            <span>{{ 'v2PaidSanctions' | t }}</span>
          </dt>
          <dd class="atd-value">
            <bdi class="atd-mono">{{ ticket.paidSanctionAmount | number: '1.2-2' }}</bdi>
          </dd>
        </div>
      </div>
    </dl>
  `,
})
export class ActiveTicketDetailsComponent {
  @Input({ required: true }) ticket!: ActiveTicketDto;
  private readonly cairo = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  get confirmed(): string {
    const value = Date.parse(this.ticket.entryConfirmedAtUtc ?? '');
    return Number.isFinite(value) ? this.cairo.format(value) : '—';
  }
}

@Component({
  selector: 'app-active-tickets',
  imports: [ActiveTicketDetailsComponent, TranslatePipePipe, DecimalPipe],
  templateUrl: './active-tickets-block.html',
  styleUrl: './active-tickets-block.css',
})
export class ActiveTicketsBlockComponent extends ExitPageRead<ActiveTicketsPage> {
  private readonly service = inject(ActiveTicketsService);
  search = '';
  selected: string | null = null;

  filter(value: string): void {
    this.search = value;
    this.selected = null;
    this.go(1, value ? 400 : 0);
  }

  protected override onReset(): void {
    this.selected = null;
  }

  protected read() {
    return this.service.getPage(this.search, this.page);
  }
  protected empty(page: ActiveTicketsPage) {
    return !page.data.length;
  }
}
