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
      }
      .atd-grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 0.55rem;
        margin: 0;
        align-items: start;
      }
      .atd-panel {
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        padding: 0.35rem 0.7rem;
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .atd-row {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 0.65rem;
        padding: 0.3rem 0;
        border-bottom: 1px dashed #edf2f7;
      }
      .atd-row:last-child {
        border-bottom: 0;
      }
      .atd-label {
        font-size: 0.68rem;
        font-weight: 700;
        color: #64748b;
        margin: 0;
        flex-shrink: 0;
      }
      .atd-value {
        font-size: 0.75rem;
        font-weight: 800;
        color: #10243b;
        margin: 0;
        text-align: end;
        overflow-wrap: anywhere;
      }
      .atd-mono {
        font-family: var(--ticket-font-mono, ui-monospace, monospace);
        font-variant-numeric: tabular-nums;
      }
      .atd-muted {
        font-size: 0.67rem;
        font-weight: 600;
        color: #64748b;
      }
      .atd-pill {
        display: inline-flex;
        align-items: center;
        padding: 0.06rem 0.42rem;
        border-radius: 999px;
        background: #ecfdf5;
        color: #047857;
        font-size: 0.64rem;
        font-weight: 800;
      }
      @media (max-width: 991.98px) {
        .atd-grid {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
  template: `
    <dl class="atd-grid">
      <div class="atd-panel">
        <div class="atd-row">
          <dt class="atd-label">{{ 'v2Identity' | t }}</dt>
          <dd class="atd-value">
            <bdi class="atd-mono">{{ ticket.ticketNumber }}</bdi>
            ·
            <bdi class="atd-mono atd-muted">{{ ticket.ticketId }}</bdi>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">{{ (ticket.isSubscriber ? 'v2Member' : 'v2Visitor') | t }}</dt>
          <dd class="atd-value">
            <bdi>{{ ticket.vehicleNumber || '—' }}</bdi> ·
            <bdi class="atd-mono">{{ ticket.cardNumber || '—' }}</bdi>
          </dd>
        </div>
      </div>
      <div class="atd-panel">
        <div class="atd-row">
          <dt class="atd-label">{{ 'v2Entry' | t }} {{ ticket.entryGateNumber }}</dt>
          <dd class="atd-value">
            <bdi class="atd-mono atd-muted">{{ ticket.entryGateId }}</bdi>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">{{ 'startDate' | t }}</dt>
          <dd class="atd-value">
            <bdi class="atd-mono">{{ ticket.startDate.replace('T', ' ') }}</bdi>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">{{ 'v2Confirmed' | t }}</dt>
          <dd class="atd-value">
            <bdi class="atd-mono">{{ confirmed }}</bdi>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">{{ 'v2Validity' | t }}</dt>
          <dd class="atd-value d-inline-flex align-items-center justify-content-end flex-wrap gap-1">
            <bdi class="atd-mono">{{ ticket.validExitDate }}</bdi>
            <span>·</span>
            <span class="atd-pill">{{ 'v2Active' | t }}</span>
          </dd>
        </div>
      </div>
      <div class="atd-panel">
        <div class="atd-row">
          <dt class="atd-label">
            {{ 'v2Base' | t }} · {{ ticket.pricingMode ? ('v2' + ticket.pricingMode | t) : '—' }}
          </dt>
          <dd class="atd-value">
            @if (ticket.basePriceCalculated) {
              <bdi class="atd-mono">{{ ticket.basePrice | number: '1.2-2' }}</bdi> ·
              {{ 'v2Calculated' | t }}
            } @else {
              {{ 'v2Unknown' | t }}
            }
            · {{ 'v2' + ticket.basePaymentStatus | t }}
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">{{ 'v2Recorded' | t }}</dt>
          <dd class="atd-value">
            <bdi class="atd-mono">{{ ticket.sanctionAmount | number: '1.2-2' }}</bdi>
          </dd>
        </div>
        <div class="atd-row">
          <dt class="atd-label">{{ 'v2PaidSanctions' | t }}</dt>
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
