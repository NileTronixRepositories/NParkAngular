import { Component, Input, Output, EventEmitter } from '@angular/core';
import { CommonModule } from '@angular/common';

import { TicketDto } from '../../../Domain/tickets/tickets.model';

@Component({
  selector: 'app-tickets-table-block-component',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './tickets-table-block-component.html',
  styleUrl: './tickets-table-block-component.css',
})
export class TicketsTableBlockComponent {
  @Input({ required: true }) t!: (key: string) => string;
  @Input() tickets: TicketDto[] = [];

  ngOnChanges(): void {
    this.page = Math.min(this.page, this.pagesCount);
  }
  @Input() loading = false;

  @Output() ticketSelected = new EventEmitter<TicketDto>();

  page = 1;
  pageSize = 10;
  today = new Date();


  get pageItems(): TicketDto[] {
    const start = (this.page - 1) * this.pageSize;
    return this.tickets.slice(start, start + this.pageSize);
  }

  get pagesCount(): number {
    return Math.max(1, Math.ceil(this.tickets.length / this.pageSize));
  }

  get rangeStart(): number {
    return this.tickets.length ? (this.page - 1) * this.pageSize + 1 : 0;
  }

  get rangeEnd(): number {
    return this.tickets.length ? Math.min(this.page * this.pageSize, this.tickets.length) : 0;
  }

}
