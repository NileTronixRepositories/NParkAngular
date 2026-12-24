import { Injectable } from '@angular/core';
import { SessionHub } from '../Gate/session-hub';
import { environment } from '../../Shared/environment/environment';
import { Subject, Observable } from 'rxjs';
import {
  TicketAddedNotification,
  TicketExitedNotification,
} from '../../Domain/OverView/dashboard-notifications.model';
import {
  GateOperationResponse,
  normalizeGateOperationResponse,
} from '../../Domain/Gate/gate-operation.models';

@Injectable({ providedIn: 'root' })
export class DashboardHubService extends SessionHub {
  protected get url() {
    return environment.hubUrl;
  }
  private readonly invalidated = new Subject<{eventId: string; occurredAtUtc: string; affectedSections: string[]}>();
  readonly invalidated$ = this.invalidated.asObservable();
  private readonly balance = new Subject<void>();
  private readonly active = new Subject<void>();
  readonly gateBalanceChanged$ = this.balance.asObservable();
  readonly activeTicketsChanged$ = this.active.asObservable();
  private readonly ticketAddedSubject = new Subject<TicketAddedNotification>();
  private readonly ticketExitedSubject = new Subject<TicketExitedNotification>();
  private readonly gateOperationStatusChangedSubject = new Subject<GateOperationResponse>();

  readonly ticketAdded$: Observable<TicketAddedNotification> =
    this.ticketAddedSubject.asObservable();
  readonly ticketExited$: Observable<TicketExitedNotification> =
    this.ticketExitedSubject.asObservable();
  readonly gateOperationStatusChanged$: Observable<GateOperationResponse> =
    this.gateOperationStatusChangedSubject.asObservable();

  notifyGateBalanceChanged(): void {
    this.balance.next();
  }
  protected register(on: (name: string, listener: (data: any) => void) => void): void {
    on('DashboardInvalidated', data => {
      if (Array.isArray(data?.affectedSections)) this.invalidated.next(data);
    });
    on('GateBalanceChanged', () => this.balance.next());
    on('ActiveTicketsChanged', () => this.active.next());
    on('TicketAdded', (data: any) => {
      if (!data) return;
      this.ticketAddedSubject.next({
        ticketId: data.ticketId ?? data.TicketId,
        entryRequestId: data.entryRequestId ?? data.EntryRequestId ?? null,
        isAutomatic: Boolean(data.isAutomatic ?? data.IsAutomatic),
        gateId: String(data.gateId ?? data.GateId ?? ''),
        gateNumber: Number(data.gateNumber ?? data.GateNumber ?? 0),
        enterDate: String(data.startDate ?? data.enterDate ?? data.EnterDate ?? ''),
        hour: Number(data.hour ?? data.Hour ?? 0),
      });
    });

    on('TicketExited', (data: any) => {
      if (!data) return;
      const rawPrice = data.price ?? data.Price;
      const rawHour = data.hour ?? data.Hour;
      this.ticketExitedSubject.next({
        ticketId: data.ticketId ?? data.TicketId,
        gateId: String(data.gateId ?? data.GateId ?? ''),
        userId: data.userId ?? data.UserId ?? null,
        source: data.source ?? data.Source ?? null,
        gateNumber: data.gateNumber ?? data.GateNumber ?? '',
        exitDate: String(data.exitDate ?? data.ExitDate ?? ''),
        hour: rawHour !== undefined && rawHour !== null ? Number(rawHour) : undefined,
        price: rawPrice !== undefined && rawPrice !== null ? Number(rawPrice) : undefined,
      });
    });

    on('GateOperationStatusChanged', (data: any) => {
      if (!data) return;
      try {
        this.gateOperationStatusChangedSubject.next(normalizeGateOperationResponse(data));
      } catch {
        /* Ignore malformed notifications. REST resync remains available. */
      }
    });
  }
}
