import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, catchError, map, throwError } from 'rxjs';
import { environment } from '../../Shared/environment/environment';
import {
  EntranceCashierTicketsReportResponse,
  EntryPaymentSummary,
  ReportTicketsResponse,
  SupervisorActiveTicketCollection,
  SupervisorApiCollectorSummary,
  SupervisorArchivedTicketCollection,
  SupervisorCollectionsReportResponse,
  SupervisorExceedCollection,
  SupervisorTicketCollectorSummary,
} from '../../Domain/Reports/reports.model';
import { fromMinorUnits, toMinorUnits } from '../../Domain/finance/finance.models';
import { normalizeEntryPaymentSummary } from '../../Domain/tickets/tickets.model';

@Injectable({
  providedIn: 'root',
})
export class ReportsService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.baseUrl;
  private readonly ticketUrl = `${this.baseUrl}/Ticket`;

  getReport(
    fromDate: string,
    toDate: string,
    searchTerm: string = '',
  ): Observable<ReportTicketsResponse[]> {
    const normalizedSearchTerm = searchTerm.trim();
    const params = new HttpParams()
      .set('FromDate', fromDate)
      .set('ToDate', toDate)
      .set('SearchTerm', normalizedSearchTerm);

    return this.http.get<ReportTicketsResponse[]>(`${this.ticketUrl}/Report`, { params }).pipe(
      map((items) => (items ?? []).map((item) => this.normalizeReportTicket(item as any))),
      catchError((err) => {
        console.error('[ReportsService] getReport failed', err);
        return throwError(() => err);
      }),
    );
  }

  getEntranceCashierTicketsReport(
    userId: string,
    from: string,
    to: string,
  ): Observable<EntranceCashierTicketsReportResponse> {
    const params = new HttpParams().set('from', from).set('to', to);

    return this.http
      .get<EntranceCashierTicketsReportResponse>(
        `${this.baseUrl}/reports/entrance-cashiers/${userId}/tickets`,
        { params },
      )
      .pipe(
        map((report: any): EntranceCashierTicketsReportResponse => {
          const rawPending = report?.pendingEntryPayments ?? report?.PendingEntryPayments ?? [];
          const pendingEntryPayments: EntryPaymentSummary[] = Array.isArray(rawPending)
            ? rawPending.map((item: any) => normalizeEntryPaymentSummary(item))
            : [];
          const summary = report?.summary ?? {};
          const confirmedBasePaidToCashier =
            summary?.confirmedBasePaidToCashier ?? summary?.ConfirmedBasePaidToCashier;
          const pendingEntryTicketsCount =
            summary?.pendingEntryTicketsCount ?? summary?.PendingEntryTicketsCount;
          const acknowledgedExitPendingArchiveCount =
            summary?.acknowledgedExitPendingArchiveCount ??
            summary?.AcknowledgedExitPendingArchiveCount;

          return {
            ...report,
            summary: {
              ...summary,
              pendingEntryTicketsCount:
                pendingEntryTicketsCount !== undefined && pendingEntryTicketsCount !== null
                  ? Number(pendingEntryTicketsCount)
                  : undefined,
              acknowledgedExitPendingArchiveCount:
                acknowledgedExitPendingArchiveCount !== undefined &&
                acknowledgedExitPendingArchiveCount !== null
                  ? Number(acknowledgedExitPendingArchiveCount)
                  : undefined,
              confirmedBasePaidToCashier:
                confirmedBasePaidToCashier !== undefined && confirmedBasePaidToCashier !== null
                  ? Number(confirmedBasePaidToCashier)
                  : undefined,
            },
            insideParkTickets: report?.insideParkTickets ?? [],
            outsideParkTickets: report?.outsideParkTickets ?? [],
            pendingEntryPayments,
          };
        }),
        catchError((err) => {
          console.error('[ReportsService] getEntranceCashierTicketsReport failed', err);
          return throwError(() => err);
        }),
      );
  }

  getSupervisorCollectionsReport(
    supervisorId: string,
    from: string,
    to: string,
  ): Observable<SupervisorCollectionsReportResponse> {
    const params = new HttpParams().set('fromDate', from).set('toDate', to);

    return this.http
      .get<any>(
        `${this.baseUrl}/reports/supervisors/${supervisorId}/collection-report`,
        { params },
      )
      .pipe(
        map((report) => this.normalizeSupervisorCollectionsReport(report)),
        catchError((err) => {
          console.error('[ReportsService] getSupervisorCollectionsReport failed', err);
          return throwError(() => err);
        }),
      );
  }

  getSupervisorCurrentCollections(
    supervisorId: string,
    from: string,
    to: string,
  ): Observable<SupervisorCollectionsReportResponse> {
    const params = new HttpParams().set('from', from).set('to', to);

    return this.http
      .get<any>(
        `${this.baseUrl}/reports/supervisors/${encodeURIComponent(supervisorId)}/collections`,
        { params },
      )
      .pipe(
        map((report: any): SupervisorCollectionsReportResponse => {
          const rawPending = report?.pendingEntryPayments ?? report?.PendingEntryPayments ?? [];
          const rawSettled =
            report?.settledPendingEntryPayments ?? report?.SettledPendingEntryPayments ?? [];
          const pendingEntryPayments: EntryPaymentSummary[] = Array.isArray(rawPending)
            ? rawPending.map((item: any) => normalizeEntryPaymentSummary(item))
            : [];
          const settledPendingEntryPayments: EntryPaymentSummary[] = Array.isArray(rawSettled)
            ? rawSettled.map((item: any) => normalizeEntryPaymentSummary(item))
            : [];
          const summary = report?.summary ?? {};

          const rawCollectors = Array.isArray(report?.ticketCollectorsSummary)
            ? report.ticketCollectorsSummary
            : [];
          const supervisorCollectorTotals: SupervisorApiCollectorSummary[] = [];
          const perCashierCollectors: SupervisorTicketCollectorSummary[] = [];
          for (const item of rawCollectors) {
            if (!item || typeof item !== 'object') continue;
            const hasCashierId =
              item.responsibleUserId !== undefined || item.ResponsibleUserId !== undefined;
            if (hasCashierId) {
              perCashierCollectors.push({
                responsibleUserId: this.string(item, 'responsibleUserId', 'ResponsibleUserId'),
                responsibleUserName:
                  this.value<string | null>(item, 'responsibleUserName', 'ResponsibleUserName') ??
                  null,
                enterTicketsCount: this.number(item, 'enterTicketsCount', 'EnterTicketsCount'),
                exitTicketsCount: this.number(item, 'exitTicketsCount', 'ExitTicketsCount'),
                exceedTransactionsCount: this.number(
                  item,
                  'exceedTransactionsCount',
                  'ExceedTransactionsCount',
                ),
                totalItemsCount: this.number(item, 'totalItemsCount', 'TotalItemsCount'),
                enterTicketsAmount: this.number(item, 'enterTicketsAmount', 'EnterTicketsAmount'),
                exitTicketsAmount: this.number(item, 'exitTicketsAmount', 'ExitTicketsAmount'),
                exceedAmount: this.number(item, 'exceedAmount', 'ExceedAmount'),
                totalAmount: this.number(item, 'totalAmount', 'TotalAmount'),
              });
            } else {
              supervisorCollectorTotals.push({
                collectorId: this.string(item, 'collectorId', 'CollectorId'),
                collectorName: this.string(item, 'collectorName', 'CollectorName'),
                activeTicketsCount: this.number(item, 'activeTicketsCount', 'ActiveTicketsCount'),
                archivedTicketsCount: this.number(
                  item,
                  'archivedTicketsCount',
                  'ArchivedTicketsCount',
                ),
                totalTicketsCount: this.number(item, 'totalTicketsCount', 'TotalTicketsCount'),
                activeTicketsAmount: this.number(
                  item,
                  'activeTicketsAmount',
                  'ActiveTicketsAmount',
                ),
                archivedTicketsAmount: this.number(
                  item,
                  'archivedTicketsAmount',
                  'ArchivedTicketsAmount',
                ),
                totalAmount: this.number(item, 'totalAmount', 'TotalAmount'),
              });
            }
          }

          return {
            ...report,
            summary: {
              ...summary,
              pendingEntryPaymentsCount: Number(
                summary?.pendingEntryPaymentsCount ??
                  summary?.PendingEntryPaymentsCount ??
                  pendingEntryPayments.length,
              ),
              pendingEntryPaymentsAmount: Number(
                summary?.pendingEntryPaymentsAmount ??
                  summary?.PendingEntryPaymentsAmount ??
                  pendingEntryPayments.reduce((acc, item) => acc + item.amount, 0),
              ),
              settledPendingEntryPaymentsCount: Number(
                summary?.settledPendingEntryPaymentsCount ??
                  summary?.SettledPendingEntryPaymentsCount ??
                  settledPendingEntryPayments.length,
              ),
              settledPendingEntryPaymentsAmount: Number(
                summary?.settledPendingEntryPaymentsAmount ??
                  summary?.SettledPendingEntryPaymentsAmount ??
                  settledPendingEntryPayments.reduce((acc, item) => acc + item.amount, 0),
              ),
            },
            pendingExceedSummaryIsGlobal: !!(
              report?.pendingExceedSummaryIsGlobal ??
              report?.PendingExceedSummaryIsGlobal ??
              report?.summary?.pendingExceedSummaryIsGlobal ??
              true
            ),
            outstandingScope:
              report?.outstandingScope ?? report?.OutstandingScope ?? null,
            outstandingGateId:
              report?.outstandingGateId ?? report?.OutstandingGateId ?? null,
            collectionTransactions: report?.collectionTransactions ?? [],
            ticketCollectorsSummary: perCashierCollectors,
            supervisorCollectorTotals,
            activeTicketCollections: report?.activeTicketCollections ?? [],
            archivedTicketCollections: report?.archivedTicketCollections ?? [],
            supervisorExceedCollections: report?.supervisorExceedCollections ?? [],
            pendingExceedCollections: report?.pendingExceedCollections ?? [],
            pendingEntryPayments,
            settledPendingEntryPayments,
          };
        }),
        catchError((err) => {
          console.error('[ReportsService] getSupervisorCurrentCollections failed', err);
          return throwError(() => err);
        }),
      );
  }

  private normalizeSupervisorCollectionsReport(report: any): SupervisorCollectionsReportResponse {
    const transactions = Array.isArray(report?.transactions) ? report.transactions : [];
    const baseTicketTransactions = transactions.filter(
      (item: any) =>
        this.isTransactionType(item, 1, 'EnterTickets') ||
        this.isTransactionType(item, 3, 'ExitTickets') ||
        this.isTransactionType(item, 4, 'ParkingBatch'),
    );
    const exceedTransactions = transactions.filter(
      (item: any) =>
        this.isTransactionType(item, 2, 'ExceedTransactions') ||
        this.isTransactionType(item, 4, 'ParkingBatch'),
    );

    const activeTicketCollections: SupervisorActiveTicketCollection[] = [];
    const archivedTicketCollections: SupervisorArchivedTicketCollection[] = [];
    const supervisorExceedCollections: SupervisorExceedCollection[] = [];
    const rawPendingEntryPayments =
      report?.pendingEntryPayments ?? report?.PendingEntryPayments ?? [];
    const rawSettledPendingEntryPayments =
      report?.settledPendingEntryPayments ?? report?.SettledPendingEntryPayments ?? [];
    const pendingEntryPayments: EntryPaymentSummary[] = Array.isArray(rawPendingEntryPayments)
      ? rawPendingEntryPayments.map((item: any) => normalizeEntryPaymentSummary(item))
      : [];
    const settledPendingEntryPayments: EntryPaymentSummary[] = Array.isArray(
      rawSettledPendingEntryPayments,
    )
      ? rawSettledPendingEntryPayments.map((item: any) => normalizeEntryPaymentSummary(item))
      : [];

    baseTicketTransactions.forEach((transaction: any) => {
      const isParkingBatch = this.isTransactionType(transaction, 4, 'ParkingBatch');
      const tickets = this.transactionTickets(transaction);
      tickets.forEach((ticket: any) => {
        const itemType = this.string(ticket, 'financialItemType', 'FinancialItemType').toLowerCase();
        if (isParkingBatch && (itemType === 'exceedpayment' || itemType === 'sanction')) {
          return;
        }
        const source = this.string(ticket, 'source', 'Source').toLowerCase();
        const isPendingEntryPayment = source === 'pendingentrypayment';
        if (isPendingEntryPayment) {
          if (!rawSettledPendingEntryPayments.length) {
            settledPendingEntryPayments.push(
              normalizeEntryPaymentSummary({
                entryRequestId:
                  this.string(ticket, 'entryRequestId', 'EntryRequestId') ||
                  this.string(ticket, 'sourceRecordId', 'SourceRecordId') ||
                  this.string(ticket, 'itemId', 'ItemId'),
                paymentSourceId:
                  this.string(ticket, 'sourceRecordId', 'SourceRecordId') ||
                  this.string(ticket, 'itemId', 'ItemId'),
                cashierId:
                  this.value<string | null>(ticket, 'responsibleUserId', 'ResponsibleUserId') ??
                  null,
                cashierName:
                  this.value<string | null>(ticket, 'responsibleUserName', 'ResponsibleUserName') ??
                  null,
                gateId:
                  this.value<string | null>(ticket, 'paymentGateId', 'PaymentGateId') ??
                  this.value<string | null>(transaction, 'gateId', 'GateId') ??
                  null,
                amount: this.number(ticket, 'amountCollected', 'AmountCollected'),
                confirmedAtUtc:
                  this.string(ticket, 'ticketStartDate', 'startDate', 'TicketStartDate') ||
                  this.string(transaction, 'collectedAt', 'CollectedAt'),
                settledBy:
                  this.value<string | null>(transaction, 'collectedBy', 'CollectedBy') ?? null,
                settledByName:
                  this.value<string | null>(transaction, 'collectedByName', 'CollectedByName') ??
                  null,
                settledAt: this.string(transaction, 'collectedAt', 'CollectedAt'),
                entryStatus: 'AttemptFailed',
              }),
            );
          }
          return;
        }
        const isArchive = source.includes('archive');
        const itemId = this.string(ticket, 'itemId', 'ItemId');
        const sourceRecordId = this.string(ticket, 'sourceRecordId', 'SourceRecordId');
        const responsibleUserId =
          this.value<string | null>(ticket, 'responsibleUserId', 'ResponsibleUserId') ?? null;
        const baseTicket: SupervisorActiveTicketCollection = {
          itemId: itemId || undefined,
          sourceRecordId: sourceRecordId || undefined,
          financialItemType: 'BaseTicketPayment',
          ticketId: this.string(
            ticket,
            'ticketIdSnapshot',
            'ticketId',
            'TicketIdSnapshot',
            'TicketId',
          ),
          uniqueCode: this.string(ticket, 'ticketUniqueCode', 'uniqueCode', 'TicketUniqueCode'),
          startDate: this.string(ticket, 'ticketStartDate', 'startDate', 'TicketStartDate'),
          collectedDate: this.string(transaction, 'collectedAt', 'CollectedAt'),
          collectorName:
            this.value<string | null>(ticket, 'responsibleUserName', 'ResponsibleUserName') ??
            null,
          responsibleCashierId: responsibleUserId,
          paymentGateId:
            this.value<string | null>(ticket, 'paymentGateId', 'PaymentGateId') ?? null,
          collectionAmount: this.number(ticket, 'amountCollected', 'AmountCollected'),
          vehicleNumber:
            this.value<string | null>(ticket, 'vehicleNumber', 'VehicleNumber') ?? null,
          isSubscriber: this.boolean(ticket, 'isSubscriber', 'IsSubscriber'),
          cardNumber: this.value<string | null>(ticket, 'cardNumber', 'CardNumber') ?? null,
          gateNumber: this.gateLabel(transaction, ticket, 'ticketGateId', 'TicketGateId'),
        };

        if (isArchive) {
          archivedTicketCollections.push({
            ...baseTicket,
            endDate: this.value<string | null>(ticket, 'ticketEndDate', 'TicketEndDate') ?? null,
            exitGateNumber: this.gateLabel(transaction, ticket, 'ticketExitGateId', 'TicketExitGateId'),
          });
          return;
        }

        activeTicketCollections.push(baseTicket);
      });
    });

    exceedTransactions.forEach((transaction: any) => {
      const isParkingBatch = this.isTransactionType(transaction, 4, 'ParkingBatch');
      const tickets = this.transactionTickets(transaction);
      tickets.forEach((ticket: any) => {
        const itemType = this.string(ticket, 'financialItemType', 'FinancialItemType').toLowerCase();
        if (isParkingBatch && itemType !== 'exceedpayment' && itemType !== 'sanction') {
          return;
        }
        const originalPrice = this.number(ticket, 'originalPrice', 'OriginalPrice');
        const amountCollected = this.number(
          ticket,
          'amountCollected',
          'AmountCollected',
          'exceedAmount',
          'ExceedAmount',
        );
        const itemId = this.string(ticket, 'itemId', 'ItemId');
        const sourceRecordId = this.string(ticket, 'sourceRecordId', 'SourceRecordId');
        supervisorExceedCollections.push({
          itemId: itemId || undefined,
          sourceRecordId: sourceRecordId || undefined,
          financialItemType: 'ExceedPayment',
          transactionId:
            sourceRecordId ||
            itemId ||
            this.string(transaction, 'transactionId', 'TransactionId'),
          ticketUniqueCode: this.string(ticket, 'ticketUniqueCode', 'TicketUniqueCode'),
          ticketStartDate: this.string(ticket, 'ticketStartDate', 'TicketStartDate'),
          ticketEndDate: this.value<string | null>(ticket, 'ticketEndDate', 'TicketEndDate') ?? null,
          exceedAmount: amountCollected,
          ticketPrice: originalPrice,
          ticketOldExceedPrice: 0,
          totalPriceAfterExceed: originalPrice + amountCollected,
          vehicleNumber:
            this.value<string | null>(ticket, 'vehicleNumber', 'VehicleNumber') ?? null,
          exceedCreatedByName:
            this.value<string | null>(ticket, 'responsibleUserName', 'ResponsibleUserName') ?? null,
          supervisorCollectorName:
            this.value<string | null>(transaction, 'collectedByName', 'CollectedByName') ?? null,
          supervisorCollectedAt: this.string(transaction, 'collectedAt', 'CollectedAt'),
          createdAt: null,
          gateNumber: this.gateLabel(transaction, ticket, 'ticketGateId', 'TicketGateId'),
        });
      });
    });

    const collectionTransactions = transactions.map((transaction: any) => {
      const seenItemKeys = new Set<string>();
      const rawTickets = this.transactionTickets(transaction);
      const uniqueTickets = rawTickets
        .map((ticket: any) => ({
          itemId: this.string(ticket, 'itemId', 'ItemId'),
          sourceRecordId: this.string(ticket, 'sourceRecordId', 'SourceRecordId'),
          financialItemType: this.string(ticket, 'financialItemType', 'FinancialItemType'),
          responsibleUserId:
            this.value<string | null>(ticket, 'responsibleUserId', 'ResponsibleUserId') ?? null,
          responsibleUserName:
            this.value<string | null>(ticket, 'responsibleUserName', 'ResponsibleUserName') ?? null,
          source: this.string(ticket, 'source', 'Source'),
          ticketIdSnapshot: this.string(ticket, 'ticketIdSnapshot', 'TicketIdSnapshot'),
          ticketUniqueCode: this.string(ticket, 'ticketUniqueCode', 'TicketUniqueCode'),
          ticketStartDate: this.string(ticket, 'ticketStartDate', 'TicketStartDate'),
          ticketEndDate:
            this.value<string | null>(ticket, 'ticketEndDate', 'TicketEndDate') ?? null,
          originalPrice: this.number(ticket, 'originalPrice', 'OriginalPrice'),
          exceedAmount: this.number(ticket, 'exceedAmount', 'ExceedAmount'),
          amountCollected: this.number(ticket, 'amountCollected', 'AmountCollected'),
          vehicleNumber:
            this.value<string | null>(ticket, 'vehicleNumber', 'VehicleNumber') ?? null,
          cardNumber: this.value<string | null>(ticket, 'cardNumber', 'CardNumber') ?? null,
          isSubscriber: this.boolean(ticket, 'isSubscriber', 'IsSubscriber'),
          ticketGateId: this.value<string | null>(ticket, 'ticketGateId', 'TicketGateId') ?? null,
          ticketExitGateId:
            this.value<string | null>(ticket, 'ticketExitGateId', 'TicketExitGateId') ?? null,
        }))
        .filter((t) => {
          if (!t.sourceRecordId) return true;
          const key = `${t.financialItemType.toLowerCase()}:${t.sourceRecordId.toLowerCase()}`;
          if (seenItemKeys.has(key)) return false;
          seenItemKeys.add(key);
          return true;
        });

      const lines = this.transactionLines(transaction).map((line: any) => ({
        responsibleUserId:
          this.value<string | null>(line, 'responsibleUserId', 'ResponsibleUserId') ?? null,
        responsibleUserName:
          this.value<string | null>(line, 'responsibleUserName', 'ResponsibleUserName') ?? null,
        itemsCount: this.number(line, 'itemsCount', 'ItemsCount'),
        totalAmount: this.number(line, 'totalAmount', 'TotalAmount'),
      }));

      return {
        transactionId: this.string(transaction, 'transactionId', 'TransactionId'),
        transactionTypeId: this.number(transaction, 'transactionTypeId', 'TransactionTypeId'),
        transactionType: this.string(transaction, 'transactionType', 'TransactionType'),
        gateId: this.value<string | null>(transaction, 'gateId', 'GateId') ?? null,
        gateName: this.value<string | number | null>(transaction, 'gateName', 'GateName') ?? null,
        collectedBy: this.value<string | null>(transaction, 'collectedBy', 'CollectedBy') ?? null,
        collectedByName:
          this.value<string | null>(transaction, 'collectedByName', 'CollectedByName') ?? null,
        collectedAt: this.string(transaction, 'collectedAt', 'CollectedAt'),
        totalItemsCollected: this.number(transaction, 'totalItemsCollected', 'TotalItemsCollected'),
        totalAmountCollected: this.number(transaction, 'totalAmountCollected', 'TotalAmountCollected'),
        lines,
        tickets: uniqueTickets,
      };
    });

    const enterTicketsCount =
      this.nullableNumber(report, 'totalEnterTicketsCollected', 'TotalEnterTicketsCollected') ?? 0;
    const enterTicketsAmount =
      this.nullableNumber(report, 'totalEnterTicketsAmount', 'TotalEnterTicketsAmount') ?? 0;
    const exitTicketsCount =
      this.nullableNumber(report, 'totalExitTicketsCollected', 'TotalExitTicketsCollected') ?? 0;
    const exitTicketsAmount =
      this.nullableNumber(report, 'totalExitTicketsAmount', 'TotalExitTicketsAmount') ?? 0;
    const exceedCount =
      this.nullableNumber(
        report,
        'totalExceedTransactionsCollected',
        'TotalExceedTransactionsCollected',
      ) ?? supervisorExceedCollections.length;
    const exceedAmount =
      this.nullableNumber(report, 'totalExceedAmount', 'TotalExceedAmount') ??
      this.sumBy(supervisorExceedCollections, 'exceedAmount');
    const totalAmountCollected =
      this.nullableNumber(report, 'totalAmountCollected', 'TotalAmountCollected') ??
      enterTicketsAmount + exitTicketsAmount + exceedAmount;

    return {
      supervisor: {
        supervisorId: this.string(report, 'supervisorId', 'SupervisorId'),
        supervisorName: this.string(report, 'supervisorName', 'SupervisorName'),
        username: '',
        roleId: '',
        roleNameEn: 'Supervisor',
        roleNameAr: 'مشرف',
      },
      period: {
        from: this.string(report, 'fromDate', 'FromDate'),
        to: this.string(report, 'toDate', 'ToDate'),
      },
      summary: {
        collectionTransactionsCount:
          this.nullableNumber(report, 'totalCollectionTransactions', 'TotalCollectionTransactions') ??
          collectionTransactions.length,
        totalItemsCollected:
          this.nullableNumber(report, 'totalItemsCollected', 'TotalItemsCollected') ??
          activeTicketCollections.length +
            archivedTicketCollections.length +
            supervisorExceedCollections.length,
        totalAmountCollected,
        totalEnterTicketsCollected: enterTicketsCount,
        totalEnterTicketsAmount: enterTicketsAmount,
        totalExitTicketsCollected: exitTicketsCount,
        totalExitTicketsAmount: exitTicketsAmount,
        ticketCollectionsCount:
          enterTicketsCount + exitTicketsCount ||
          activeTicketCollections.length + archivedTicketCollections.length,
        activeTicketCollectionsCount: activeTicketCollections.length,
        archivedTicketCollectionsCount: archivedTicketCollections.length,
        activeTicketCollectionsAmount: this.sumBy(activeTicketCollections, 'collectionAmount'),
        archivedTicketCollectionsAmount: this.sumBy(archivedTicketCollections, 'collectionAmount'),
        ticketCollectionsAmount:
          enterTicketsAmount + exitTicketsAmount ||
          this.sumBy(activeTicketCollections, 'collectionAmount') +
            this.sumBy(archivedTicketCollections, 'collectionAmount'),
        supervisorExceedCollectionsCount: exceedCount,
        supervisorExceedCollectionsAmount: exceedAmount,
        pendingExceedCollectionsCount: 0,
        pendingExceedCollectionsAmount: 0,
        pendingEntryPaymentsCount:
          this.nullableNumber(report, 'pendingEntryPaymentsCount', 'PendingEntryPaymentsCount') ??
          pendingEntryPayments.length,
        pendingEntryPaymentsAmount:
          this.nullableNumber(report, 'pendingEntryPaymentsAmount', 'PendingEntryPaymentsAmount') ??
          pendingEntryPayments.reduce((acc, item) => acc + item.amount, 0),
        settledPendingEntryPaymentsCount:
          this.nullableNumber(
            report,
            'settledPendingEntryPaymentsCount',
            'SettledPendingEntryPaymentsCount',
          ) ?? settledPendingEntryPayments.length,
        settledPendingEntryPaymentsAmount:
          this.nullableNumber(
            report,
            'settledPendingEntryPaymentsAmount',
            'SettledPendingEntryPaymentsAmount',
          ) ?? settledPendingEntryPayments.reduce((acc, item) => acc + item.amount, 0),
        grandTotalCollectionsAmount: totalAmountCollected,
      },
      collectionTransactions,
      ticketCollectorsSummary: this.buildSupervisorCollectorsSummary(
        transactions,
        enterTicketsCount,
        exitTicketsCount,
      ),
      activeTicketCollections,
      archivedTicketCollections,
      supervisorExceedCollections,
      pendingExceedCollections: [],
      pendingEntryPayments,
      settledPendingEntryPayments,
    };
  }

  private buildSupervisorCollectorsSummary(
    transactions: any[],
    reportEnterCount = 0,
    reportExitCount = 0,
  ): SupervisorTicketCollectorSummary[] {
    const mapByUser = new Map<string, SupervisorTicketCollectorSummary>();
    const reportHasOnlyExitBase = reportEnterCount === 0 && reportExitCount > 0;

    const getOrCreateRow = (
      responsibleUserId: string,
      responsibleUserName: string | null,
    ): SupervisorTicketCollectorSummary => {
      const key = responsibleUserId || responsibleUserName || 'unknown';
      const existing = mapByUser.get(key);
      if (existing) {
        if (!existing.responsibleUserName && responsibleUserName) {
          existing.responsibleUserName = responsibleUserName;
        }
        return existing;
      }
      const created: SupervisorTicketCollectorSummary = {
        responsibleUserId: key,
        responsibleUserName,
        enterTicketsCount: 0,
        exitTicketsCount: 0,
        exceedTransactionsCount: 0,
        totalItemsCount: 0,
        enterTicketsAmount: 0,
        exitTicketsAmount: 0,
        exceedAmount: 0,
        totalAmount: 0,
      };
      mapByUser.set(key, created);
      return created;
    };

    const addMoney = (current: number, delta: number): number =>
      fromMinorUnits(toMinorUnits(current) + toMinorUnits(delta));

    transactions.forEach((transaction) => {
      const isEnter = this.isTransactionType(transaction, 1, 'EnterTickets');
      const isExceed = this.isTransactionType(transaction, 2, 'ExceedTransactions');
      const isExit = this.isTransactionType(transaction, 3, 'ExitTickets');
      const isParkingBatch = this.isTransactionType(transaction, 4, 'ParkingBatch');

      if (isParkingBatch) {
        const rawTickets = this.transactionTickets(transaction);
        if (rawTickets.length > 0) {
          const seenItemKeys = new Set<string>();
          const txGateId = this.string(transaction, 'gateId', 'GateId').trim().toLowerCase();

          rawTickets.forEach((ticket) => {
            const itemType = this.string(
              ticket,
              'financialItemType',
              'FinancialItemType',
            ).toLowerCase();
            const sourceRecordId = this.string(ticket, 'sourceRecordId', 'SourceRecordId')
              .trim()
              .toLowerCase();
            if (sourceRecordId) {
              const dedupKey = `${itemType}:${sourceRecordId}`;
              if (seenItemKeys.has(dedupKey)) return;
              seenItemKeys.add(dedupKey);
            }

            const responsibleUserId = this.string(
              ticket,
              'responsibleUserId',
              'ResponsibleUserId',
            ).trim();
            const responsibleUserName =
              this.value<string | null>(ticket, 'responsibleUserName', 'ResponsibleUserName') ??
              null;
            const amount = this.number(ticket, 'amountCollected', 'AmountCollected');
            const row = getOrCreateRow(responsibleUserId, responsibleUserName);

            if (itemType === 'exceedpayment' || itemType === 'sanction') {
              row.exceedTransactionsCount += 1;
              row.exceedAmount = addMoney(row.exceedAmount, amount);
            } else {
              const source = this.string(ticket, 'source', 'Source').toLowerCase();
              const entryGateId = this.string(ticket, 'ticketGateId', 'TicketGateId')
                .trim()
                .toLowerCase();
              const exitGateId = this.string(ticket, 'ticketExitGateId', 'TicketExitGateId')
                .trim()
                .toLowerCase();

              let isExitBase = false;
              if (source === 'pendingentrypayment') {
                isExitBase = false;
              } else if (txGateId && entryGateId) {
                isExitBase = txGateId !== entryGateId;
              } else if (txGateId && exitGateId) {
                isExitBase = txGateId === exitGateId;
              } else {
                isExitBase = reportHasOnlyExitBase;
              }

              if (isExitBase) {
                row.exitTicketsCount = (row.exitTicketsCount ?? 0) + 1;
                row.exitTicketsAmount = addMoney(row.exitTicketsAmount ?? 0, amount);
              } else {
                row.enterTicketsCount += 1;
                row.enterTicketsAmount = addMoney(row.enterTicketsAmount, amount);
              }
            }

            row.totalItemsCount += 1;
            row.totalAmount = addMoney(row.totalAmount, amount);
          });
          return;
        }
      }

      const lines = this.transactionLines(transaction);
      lines.forEach((line) => {
        const responsibleUserId = this.string(line, 'responsibleUserId', 'ResponsibleUserId').trim();
        const responsibleUserName =
          this.value<string | null>(line, 'responsibleUserName', 'ResponsibleUserName') ?? null;
        const itemsCount = this.number(line, 'itemsCount', 'ItemsCount');
        const totalAmount = this.number(line, 'totalAmount', 'TotalAmount');
        const row = getOrCreateRow(responsibleUserId, responsibleUserName);

        if (isEnter) {
          row.enterTicketsCount += itemsCount;
          row.enterTicketsAmount = addMoney(row.enterTicketsAmount, totalAmount);
        }

        if (isExit) {
          row.exitTicketsCount = (row.exitTicketsCount ?? 0) + itemsCount;
          row.exitTicketsAmount = addMoney(row.exitTicketsAmount ?? 0, totalAmount);
        }

        if (isExceed) {
          row.exceedTransactionsCount += itemsCount;
          row.exceedAmount = addMoney(row.exceedAmount, totalAmount);
        }

        row.totalItemsCount += itemsCount;
        row.totalAmount = addMoney(row.totalAmount, totalAmount);
      });
    });

    return Array.from(mapByUser.values());
  }

  private isTransactionType(transaction: any, id: number, name: string): boolean {
    return (
      this.number(transaction, 'transactionTypeId', 'TransactionTypeId') === id ||
      this.string(transaction, 'transactionType', 'TransactionType').toLowerCase() ===
        name.toLowerCase()
    );
  }

  private transactionTickets(transaction: any): any[] {
    const tickets = this.value<any[]>(transaction, 'tickets', 'Tickets');
    return Array.isArray(tickets) ? tickets : [];
  }

  private transactionLines(transaction: any): any[] {
    const lines = this.value<any[]>(transaction, 'lines', 'Lines');
    return Array.isArray(lines) ? lines : [];
  }

  private gateLabel(transaction: any, ticket: any, ...ticketKeys: string[]): string | number | null {
    const gateName = this.value<string | number | null>(transaction, 'gateName', 'GateName');
    if (gateName !== null && gateName !== undefined && String(gateName).trim()) return gateName;

    const ticketGate = this.value<string | number | null>(ticket, ...ticketKeys);
    if (ticketGate !== null && ticketGate !== undefined && String(ticketGate).trim()) return ticketGate;

    return null;
  }

  private sumBy<T extends Record<string, any>>(items: T[], key: keyof T): number {
    return items.reduce((total, item) => total + Number(item[key] ?? 0), 0);
  }

  private normalizeReportTicket(item: any): ReportTicketsResponse {
    return {
      ticketId: this.string(item, 'ticketId', 'TicketId', 'id', 'Id'),
      enterDate: this.string(item, 'enterDate', 'EnterDate', 'startDate', 'StartDate'),
      exitDate: this.value<string | null>(item, 'exitDate', 'ExitDate', 'endDate', 'EndDate') ?? null,
      vehicleNumber:
        this.value<string | null>(item, 'vehicleNumber', 'VehicleNumber', 'plate', 'Plate') ?? null,
      isSubscribed: this.boolean(item, 'isSubscribed', 'IsSubscribed', 'isSubscriber', 'IsSubscriber'),
      price: this.number(item, 'price', 'Price'),
      collectorName: this.string(item, 'collectorName', 'CollectorName'),
      ticketNumber: this.string(item, 'ticketNumber', 'TicketNumber'),
      exceedPrice: this.number(item, 'exceedPrice', 'ExceedPrice'),
      isInsideParking: this.boolean(item, 'isInsideParking', 'IsInsideParking'),
      ticketStatus: this.string(item, 'ticketStatus', 'TicketStatus'),
      createdByUserId: this.string(item, 'createdByUserId', 'CreatedByUserId'),
      createdByUserName: this.string(item, 'createdByUserName', 'CreatedByUserName'),
      entryGateNumber: this.nullableNumber(item, 'entryGateNumber', 'EntryGateNumber'),
      exitGateNumber: this.nullableNumber(item, 'exitGateNumber', 'ExitGateNumber'),
      attachments: this.attachments(item),
    };
  }

  private attachments(item: any): ReportTicketsResponse['attachments'] {
    const value = this.value<any[]>(item, 'attachments', 'Attachments');
    return Array.isArray(value) ? value : [];
  }

  private string(source: any, ...keys: string[]): string {
    return String(this.value(source, ...keys) ?? '');
  }

  private number(source: any, ...keys: string[]): number {
    return Number(this.value(source, ...keys) ?? 0);
  }

  private nullableNumber(source: any, ...keys: string[]): number | null {
    const value = this.value(source, ...keys);
    if (value === null || value === undefined || value === '') return null;
    const num = Number(value);
    return Number.isNaN(num) ? null : num;
  }

  private boolean(source: any, ...keys: string[]): boolean {
    const value = this.value(source, ...keys);
    return value === true || value === 'true' || value === 1 || value === '1';
  }

  private value<T = any>(source: any, ...keys: string[]): T | undefined {
    for (const key of keys) {
      if (source?.[key] !== undefined) return source[key] as T;
    }
    return undefined;
  }
}
