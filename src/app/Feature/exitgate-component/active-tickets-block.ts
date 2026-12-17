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
  template: `
    <dl class="row row-cols-1 row-cols-md-3 g-3 mb-0 p-2">
      <div>
        <dt>{{ 'v2Identity' | t }}</dt>
        <dd>{{ ticket.ticketNumber }} · {{ ticket.ticketId }}</dd>
        <dt>{{ (ticket.isSubscriber ? 'v2Member' : 'v2Visitor') | t }}</dt>
        <dd>{{ ticket.vehicleNumber || '—' }} · {{ ticket.cardNumber || '—' }}</dd>
      </div>
      <div>
        <dt>{{ 'v2Entry' | t }} {{ ticket.entryGateNumber }}</dt>
        <dd>{{ ticket.entryGateId }}</dd>
        <dt>{{ 'startDate' | t }}</dt>
        <dd>{{ ticket.startDate.replace('T', ' ') }}</dd>
        <dt>{{ 'v2Confirmed' | t }}</dt>
        <dd>{{ confirmed }}</dd>
        <dt>{{ 'v2Validity' | t }}</dt>
        <dd>{{ ticket.validExitDate }} · {{ 'v2Active' | t }}</dd>
      </div>
      <div>
        <dt>
          {{ 'v2Base' | t }} · {{ ticket.pricingMode ? ('v2' + ticket.pricingMode | t) : '—' }}
        </dt>
        <dd>
          @if (ticket.basePriceCalculated) {
            {{ ticket.basePrice | number: '1.2-2' }} · {{ 'v2Calculated' | t }}
          } @else {
            {{ 'v2Unknown' | t }}
          }
          · {{ 'v2' + ticket.basePaymentStatus | t }}
        </dd>
        <dt>{{ 'v2Recorded' | t }}</dt>
        <dd>{{ ticket.sanctionAmount | number: '1.2-2' }}</dd>
        <dt>{{ 'v2PaidSanctions' | t }}</dt>
        <dd>{{ ticket.paidSanctionAmount | number: '1.2-2' }}</dd>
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
