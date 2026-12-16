import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';

import {
  CalculateSalaryResponse,
  CollectDailyTicketsResponse,
  ScanTicketResponse,
} from '../../Domain/tickets/tickets.model';
import {
  ParkingSettlementReceipt,
  deriveReceiptBreakdown,
} from '../../Domain/finance/finance.models';
import {
  formatBusinessDate,
  formatUtcInCairo,
} from '../Membership/membership-date.util';
import {
  LocalPrintJobRequest,
  LocalPrintService,
  PrintJobOutcome,
  classifyPrintError,
} from './local-print.service';
import { generateQrCodePngDataUrl } from './qr-code-png.util';

export interface PrintJobExecutionResult {
  job: LocalPrintJobRequest;
  success: boolean;
  outcome?: PrintJobOutcome;
  error?: unknown;
  errorCode?: string | null;
  phase?: string | null;
  submittedToPrinter?: boolean | null;
  outcomeUncertain?: boolean;
}

const QR_CACHE_STORAGE_KEY = 'npark_issued_qr_cache_v1';
const QR_CACHE_MAX_ITEMS = 60;

@Injectable({
  providedIn: 'root',
})
export class TicketPrintService {
  private readonly localPrint = inject(LocalPrintService);
  private readonly qrCache = new Map<string, string>();

  clearSession(): void {
    this.qrCache.clear();
    sessionStorage.removeItem(QR_CACHE_STORAGE_KEY);
  }

  cacheTicketQr(
    ticketId: string | number | null | undefined,
    ticketNumber: string | null | undefined,
    normalizedQrDataUrl: string | null | undefined,
  ): void {
    if (!normalizedQrDataUrl) return;
    const keys = [ticketId, ticketNumber]
      .filter((k) => k !== null && k !== undefined && String(k).trim().length > 0)
      .map((k) => String(k).trim().toLowerCase());
    if (!keys.length) return;

    for (const key of keys) {
      this.qrCache.set(key, normalizedQrDataUrl);
    }

    try {
      const existing = this.readPersistedQrCache();
      for (const key of keys) {
        existing[key] = normalizedQrDataUrl;
      }
      const entries = Object.entries(existing);
      const trimmed = Object.fromEntries(entries.slice(-QR_CACHE_MAX_ITEMS));
      sessionStorage.setItem(QR_CACHE_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors
    }
  }

  getCachedTicketQr(
    ticketId: string | number | null | undefined,
    ticketNumber: string | null | undefined,
  ): string | null {
    const keys = [ticketId, ticketNumber]
      .filter((k) => k !== null && k !== undefined && String(k).trim().length > 0)
      .map((k) => String(k).trim().toLowerCase());

    for (const key of keys) {
      const mem = this.qrCache.get(key);
      if (mem) return mem;
    }

    const persisted = this.readPersistedQrCache();
    for (const key of keys) {
      if (persisted[key]) {
        this.qrCache.set(key, persisted[key]);
        return persisted[key];
      }
    }

    return null;
  }

  resolveTicketQrImage(opts: {
    qrCode?: string | number[] | null;
    ticketId?: string | number | null;
    ticketNumber?: string | null;
  }): string | null {
    const direct = this.normalizeQrImage(opts.qrCode);
    if (direct) return direct;

    const cached = this.getCachedTicketQr(opts.ticketId, opts.ticketNumber);
    if (cached) return cached;

    const fallbackCode = (opts.ticketNumber || (opts.ticketId != null ? String(opts.ticketId) : '')).trim();
    if (!fallbackCode) return null;

    return generateQrCodePngDataUrl(fallbackCode);
  }

  private readPersistedQrCache(): Record<string, string> {
    try {
      const raw = sessionStorage.getItem(QR_CACHE_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  printHtmlJobs(jobs: LocalPrintJobRequest[]): Observable<boolean[]> {
    if (!jobs.length) return of([]);
    return forkJoin(jobs.map((job) => this.localPrint.printHtml(job)));
  }

  /**
   * Executes each print job independently and reports per-job outcome (`succeeded` | `failed` | `unknown`)
   * so callers can distinguish definitive failures from uncertain outcomes and retry only unresolved jobs.
   */
  printHtmlJobsDetailed(jobs: LocalPrintJobRequest[]): Observable<PrintJobExecutionResult[]> {
    if (!jobs.length) return of([]);
    return forkJoin(
      jobs.map((job) =>
        this.localPrint.printHtml(job).pipe(
          map((ok): PrintJobExecutionResult => ({
            job,
            success: ok === true,
            outcome: ok === true ? 'succeeded' : 'failed',
            outcomeUncertain: false,
          })),
          catchError((error) => {
            const classification = classifyPrintError(error);
            return of<PrintJobExecutionResult>({
              job,
              success: false,
              outcome: classification.outcome,
              error,
              errorCode: classification.code,
              phase: classification.phase,
              submittedToPrinter: classification.submittedToPrinter,
              outcomeUncertain: classification.outcomeUncertain,
            });
          }),
        ),
      ),
    );
  }

  normalizeQrImage(qr: string | number[] | null | undefined): string | null {
    if (!qr) return null;
    if (Array.isArray(qr)) {
      try {
        const binary = String.fromCharCode(...qr);
        return `data:image/png;base64,${btoa(binary)}`;
      } catch (err) {
        console.error('Failed to convert QR byte array to base64:', err);
        return null;
      }
    }

    const value = String(qr).trim();
    if (/^(data:image\/|blob:|https?:\/\/)/i.test(value)) return value;

    const clean = value.replace(/\s+/g, '');

    if (/^[0-9A-Fa-f]+$/.test(clean)) {
      try {
        return `data:image/png;base64,${this.hexToBase64(clean)}`;
      } catch (err) {
        console.error('Failed to convert HEX to base64:', err);
        return null;
      }
    }

    if (/^[A-Za-z0-9+/=]+$/.test(clean)) {
      return `data:image/png;base64,${clean}`;
    }

    return null;
  }

  buildEntryIssuedTicketJobs(opts: {
    printQrEnabled: boolean;
    printReceiptEnabled: boolean;
    currentIssuedQr: string | null;
    currentIssuedQrType: 'image' | 'text' | null;
    lastIssuedTicketId: string | number | null;
    lastIssuedTicketInfo: string | null;
    lastIssuedVehicleNumber: string | null;
    lastIssuedPrice: number | null;
    lastIssuedCreatedAt: string | null;
    gateNumber: string | number;
    isExitGate: boolean;
    qrPrinterName: string | null | undefined;
    receiptPrinterName: string | null | undefined;
  }): LocalPrintJobRequest[] {
    const createdAtText = this.formatEntryIssuedCreatedAt(opts.lastIssuedCreatedAt);
    const gateTypeLabel = opts.isExitGate ? 'خروج' : 'دخول';
    const dateTimeLabel = opts.isExitGate ? 'تاريخ الخروج:' : 'تاريخ الدخول:';
    const qrPrinterName = opts.qrPrinterName?.trim();
    const receiptPrinterName = opts.receiptPrinterName?.trim();
    const jobs: LocalPrintJobRequest[] = [];

    if (
      opts.printQrEnabled &&
      opts.currentIssuedQr &&
      opts.currentIssuedQrType === 'image' &&
      qrPrinterName
    ) {
      jobs.push({
        printerName: qrPrinterName,
        htmlContent: this.buildEntryQrTicketPrintHtml({
          imgSrc: opts.currentIssuedQr,
          createdAt: createdAtText,
          gateNumber: opts.gateNumber,
          gateTypeLabel,
          ticketInfo: opts.lastIssuedTicketInfo,
          vehicleNumber: opts.lastIssuedVehicleNumber,
          dateTimeLabel,
        }),
        jobName: `QR-Ticket-${opts.lastIssuedTicketId ?? 'unknown'}`,
      });
    }

    if (opts.printReceiptEnabled && receiptPrinterName) {
      jobs.push({
        printerName: receiptPrinterName,
        htmlContent: this.buildEntryFeesTicketPrintHtml({
          createdAt: createdAtText,
          gateNumber: opts.gateNumber,
          gateTypeLabel,
          ticketInfo: opts.lastIssuedTicketInfo,
          vehicleNumber: opts.lastIssuedVehicleNumber,
          price: opts.lastIssuedPrice,
          dateTimeLabel,
        }),
        jobName: `Receipt-Ticket-${opts.lastIssuedTicketId ?? 'unknown'}`,
      });
    }

    return jobs;
  }

  buildEntryCollectSummaryJob(opts: {
    summary: CollectDailyTicketsResponse;
    receiptPrinterName: string | null | undefined;
    printReceiptEnabled: boolean;
    gateNumber: string | number;
    gateTypeLabel: string;
  }): LocalPrintJobRequest | null {
    const receiptPrinterName = opts.receiptPrinterName?.trim();

    if (!receiptPrinterName || !opts.printReceiptEnabled) {
      return null;
    }

    return {
      printerName: receiptPrinterName,
      htmlContent: this.buildCompactCollectSummaryReceiptHtml(
        opts.summary,
        opts.gateNumber,
        opts.gateTypeLabel,
      ),
      jobName: `Daily-Collect-${opts.summary.gateId || 'gate'}-${opts.summary.date || Date.now()}`,
    };
  }

  buildParkingSettlementReceiptJob(opts: {
    receipt: ParkingSettlementReceipt;
    receiptPrinterName: string | null | undefined;
    printReceiptEnabled?: boolean;
    gateNumber?: string | number | null;
    gateTypeLabel?: string | null;
    employeeName?: string | null;
    supervisorName?: string | null;
  }): LocalPrintJobRequest | null {
    const receiptPrinterName = opts.receiptPrinterName?.trim();

    if (!receiptPrinterName || opts.printReceiptEnabled === false) {
      return null;
    }

    return {
      printerName: receiptPrinterName,
      htmlContent: this.buildParkingSettlementReceiptHtml(opts),
      jobName: `Parking-Settlement-${opts.receipt.settlementId || Date.now()}`,
    };
  }

  private buildParkingSettlementReceiptHtml(opts: {
    receipt: ParkingSettlementReceipt;
    gateNumber?: string | number | null;
    gateTypeLabel?: string | null;
    employeeName?: string | null;
    supervisorName?: string | null;
  }): string {
    const { receipt } = opts;
    const breakdown = deriveReceiptBreakdown(receipt);
    const items = receipt.items || [];
    const gateNumber =
      opts.gateNumber !== null && opts.gateNumber !== undefined && String(opts.gateNumber).trim()
        ? this.escapeHtml(String(opts.gateNumber).trim())
        : '---';
    const gateTypeLabel = opts.gateTypeLabel?.trim()
      ? this.escapeHtml(opts.gateTypeLabel.trim())
      : '---';
    const employeeName = this.escapeHtml(
      opts.employeeName?.trim() || this.shortReceiptRef(receipt.employeeUserId),
    );
    const supervisorName = this.escapeHtml(
      opts.supervisorName?.trim() || this.shortReceiptRef(receipt.supervisorUserId),
    );
    const businessDate = this.escapeHtml(formatBusinessDate(receipt.businessDate));
    const settledAt = this.escapeHtml(formatUtcInCairo(receipt.settledAtUtc, true));
    const shortSettlementId = this.escapeHtml(this.shortReceiptRef(receipt.settlementId));

    const itemRows = items.length
      ? `<div class="ticket-lines">
          ${items
            .map((item, index) => {
              const catLabel = item.category === 'Sanction' ? 'غرامة' : 'أساسي';
              const refText = this.escapeHtml(
                this.shortReceiptRef(item.ticketId || item.sourceRecordId),
              );
              return `
                <div class="ticket-line">
                  <span class="ticket-index">${index + 1}</span>
                  <span class="ticket-cat">${catLabel}</span>
                  <span class="ticket-ref">${refText}</span>
                  <span class="ticket-amount">${this.formatReceiptMoney(item.amount)}</span>
                </div>
              `;
            })
            .join('')}
        </div>`
      : '<div class="empty-line">لا توجد بنود</div>';

    return `
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>NPark Settlement Receipt</title>
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            color: #000 !important;
            font-family: Tahoma, Arial, sans-serif !important;
            font-weight: 900 !important;
            line-height: 1.25;
            text-rendering: geometricPrecision;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          @page {
            margin: 0;
            size: 80mm auto;
          }

          body {
            width: 80mm;
            margin: 0;
            padding: 1.5mm;
            color: #000;
            background: #fff;
            direction: rtl;
            font-family: Tahoma, Arial, sans-serif;
            font-weight: 900;
          }

          .receipt {
            width: 100%;
            border: 0.6mm solid #000;
            border-radius: 1.2mm;
            padding: 1.8mm;
          }

          .header {
            text-align: center;
            border-bottom: 0.45mm solid #000;
            padding-bottom: 1.2mm;
            margin-bottom: 1.2mm;
          }

          .title {
            font-size: 17px;
            line-height: 1.25;
          }

          .subtitle {
            margin-top: 0.5mm;
            font-size: 11px;
          }

          .meta-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 1.5mm;
            border-bottom: 0.2mm dashed #000;
            padding: 0.8mm 0;
            font-size: 12px;
          }

          .meta-label {
            white-space: nowrap;
            flex-shrink: 0;
          }

          .meta-value {
            text-align: left;
            overflow: hidden;
            text-overflow: ellipsis;
          }

          .ltr {
            direction: ltr;
            unicode-bidi: isolate;
          }

          .summary-row {
            display: flex;
            justify-content: space-between;
            gap: 1mm;
            border-bottom: 0.25mm dashed #000;
            padding: 0.9mm 0;
            font-size: 12px;
          }

          .total-box {
            margin: 1.4mm 0;
            padding: 1.8mm 2mm;
            border: 0.55mm solid #000;
            border-radius: 1mm;
            background: #f0f0f0;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 2mm;
          }

          .total-label {
            font-size: 15px;
          }

          .total-value {
            font-size: 19px;
            direction: ltr;
            white-space: nowrap;
          }

          .section-title {
            font-size: 11px;
            margin: 1mm 0 0.7mm;
          }

          .ticket-lines {
            border: 0.35mm solid #000;
            border-radius: 0.8mm;
            overflow: hidden;
          }

          .ticket-line {
            display: grid;
            grid-template-columns: 5mm 13mm minmax(24mm, 1fr) minmax(17mm, auto);
            align-items: center;
            gap: 0.8mm;
            min-height: 5.8mm;
            border-bottom: 0.2mm solid #000;
            padding: 0.65mm 0.8mm;
            font-size: 10px;
            white-space: nowrap;
          }

          .ticket-line:last-child {
            border-bottom: none;
          }

          .ticket-index {
            text-align: center;
          }

          .ticket-cat {
            text-align: right;
            overflow: hidden;
            text-overflow: ellipsis;
          }

          .ticket-ref,
          .ticket-amount {
            direction: ltr;
            text-align: left;
            overflow: hidden;
            text-overflow: ellipsis;
            font-size: 9.5px;
          }

          .empty-line {
            text-align: center;
            padding: 2mm 1mm;
            border: 0.35mm dashed #000;
            font-size: 12px;
          }

          .footer {
            text-align: center;
            font-size: 11px;
            margin-top: 1.4mm;
            padding-top: 0.9mm;
            border-top: 0.25mm dashed #000;
          }
        </style>
      </head>
      <body>
        <div class="receipt">
          <div class="header">
            <div class="title">إيصال تسوية وتحصيل</div>
            <div class="subtitle">NPark Management System</div>
          </div>

          <div class="summary-row">
            <span>رقم البوابة: <strong class="ltr">${gateNumber}</strong></span>
            <span>نوع البوابة: <strong>${gateTypeLabel}</strong></span>
          </div>

          <div class="meta-row">
            <span class="meta-label">الموظف:</span>
            <span class="meta-value">${employeeName}</span>
          </div>

          <div class="meta-row">
            <span class="meta-label">المشرف:</span>
            <span class="meta-value">${supervisorName}</span>
          </div>

          <div class="meta-row">
            <span class="meta-label">تاريخ التسوية:</span>
            <span class="meta-value ltr">${businessDate}</span>
          </div>

          <div class="meta-row">
            <span class="meta-label">وقت التسوية:</span>
            <span class="meta-value ltr">${settledAt}</span>
          </div>

          <div class="meta-row">
            <span class="meta-label">رقم التسوية:</span>
            <span class="meta-value ltr">${shortSettlementId}</span>
          </div>

          <div class="summary-row">
            <span>أساسي (${breakdown.baseCount}): <strong class="ltr">${this.formatReceiptMoney(breakdown.baseAmount)}</strong></span>
            <span>غرامات (${breakdown.sanctionCount}): <strong class="ltr">${this.formatReceiptMoney(breakdown.sanctionAmount)}</strong></span>
          </div>

          <div class="total-box">
            <span class="total-label">الإجمالي (${receipt.transactionCount}):</span>
            <span class="total-value">${this.formatReceiptMoney(receipt.totalAmount)}</span>
          </div>

          <div class="section-title">بنود الإيصال (${items.length}):</div>
          ${itemRows}

          <div class="footer">
            www.niletronix.com
          </div>
        </div>
      </body>
    </html>`;
  }

  private shortReceiptRef(id: string | null | undefined): string {
    const raw = String(id ?? '').trim();
    if (!raw) return '---';
    return raw.length > 13 ? `${raw.slice(0, 8)}...${raw.slice(-4)}` : raw;
  }

  private buildCompactCollectSummaryReceiptHtml(
    summary: CollectDailyTicketsResponse,
    gateNumberValue: string | number,
    gateTypeLabelValue: string,
  ): string {
    const details = summary.ticketCollectDetails || [];
    const gateNumber = this.escapeHtml(String(gateNumberValue));
    const gateTypeLabel = this.escapeHtml(gateTypeLabelValue);
    const ticketLines = details.length
      ? `<div class="ticket-lines">
          ${details
            .map((detail, index) => {
              const ticketNumber = this.escapeHtml(detail.ticketNumber || detail.ticketId || '---');
              const vehicleInfo = this.escapeHtml(
                detail.vehicleNumber || detail.cardNumber || detail.source || '---',
              );
              const startTime = this.formatReceiptTime(detail.startDate);
              const endTime = this.formatReceiptTime(detail.endDate);

              return `
                <div class="ticket-line">
                  <span class="ticket-index">${index + 1}</span>
                  <span class="ticket-code">${ticketNumber}</span>
                  <span class="ticket-vehicle">${vehicleInfo}</span>
                  <span class="ticket-time">${startTime}-${endTime}</span>
                  <span class="ticket-amount">${this.formatReceiptMoney(detail.price)}</span>
                </div>
              `;
            })
            .join('')}
        </div>`
      : '<div class="empty-line">&#1604;&#1575; &#1578;&#1608;&#1580;&#1583; &#1578;&#1601;&#1575;&#1589;&#1610;&#1604; &#1578;&#1584;&#1575;&#1603;&#1585;</div>';

    return `
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>NPark Receipt</title>
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            color: #000 !important;
            font-family: Tahoma, Arial, sans-serif !important;
            font-weight: 900 !important;
            line-height: 1.25;
            text-rendering: geometricPrecision;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          @page {
            margin: 0;
            size: 80mm auto;
          }

          body {
            width: 80mm;
            margin: 0;
            padding: 1.5mm;
            color: #000;
            background: #fff;
            direction: rtl;
            font-family: Tahoma, Arial, sans-serif;
            font-weight: 900;
          }

          .receipt {
            width: 100%;
            border: 0.6mm solid #000;
            border-radius: 1.2mm;
            padding: 1.5mm;
          }

          .header {
            text-align: center;
            border-bottom: 0.35mm solid #000;
            padding-bottom: 1mm;
            margin-bottom: 1mm;
          }

          .title {
            font-size: 17px;
            line-height: 1.25;
          }

          .subtitle {
            margin-top: 0.5mm;
            font-size: 11px;
          }

          .summary-row {
            display: flex;
            justify-content: space-between;
            gap: 1mm;
            border-bottom: 0.25mm dashed #000;
            padding-bottom: 1mm;
            margin-bottom: 1mm;
            font-size: 12px;
            line-height: 1.25;
          }

          .summary-row strong {
            direction: ltr;
          }

          .ticket-lines {
            border: 0.35mm solid #000;
            border-radius: 0.8mm;
            overflow: hidden;
          }

          .ticket-line {
            display: grid;
            grid-template-columns: 4.5mm minmax(14mm, 1.1fr) minmax(11mm, 0.85fr) minmax(16mm, 1fr) minmax(13mm, 0.8fr);
            align-items: center;
            gap: 0.7mm;
            min-height: 6.2mm;
            border-bottom: 0.2mm solid #000;
            padding: 0.7mm 0.6mm;
            font-size: 10px;
            line-height: 1.22;
            white-space: nowrap;
          }

          .ticket-line:last-child {
            border-bottom: none;
          }

          .ticket-index,
          .ticket-code,
          .ticket-vehicle,
          .ticket-time,
          .ticket-amount {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
          }

          .ticket-index {
            text-align: center;
          }

          .ticket-code,
          .ticket-vehicle,
          .ticket-time,
          .ticket-amount {
            direction: ltr;
            text-align: left;
          }

          .ticket-code,
          .ticket-amount {
            font-size: 9.5px;
          }

          .empty-line {
            text-align: center;
            padding: 2mm 1mm;
            border: 0.4mm dashed #000;
            font-size: 13px;
          }

          .footer {
            text-align: center;
            font-size: 11px;
            margin-top: 1mm;
            padding-top: 0.8mm;
            border-top: 0.25mm dashed #000;
          }
        </style>
      </head>
      <body>
        <div class="receipt">
          <div class="header">
            <div class="title">&#1573;&#1610;&#1589;&#1575;&#1604; &#1578;&#1581;&#1589;&#1610;&#1604;</div>
            <div class="subtitle">NPark Management System</div>
          </div>

          <div class="summary-row">
            <span>&#1585;&#1602;&#1605; &#1575;&#1604;&#1576;&#1608;&#1575;&#1576;&#1577;: <strong>${gateNumber}</strong></span>
            <span>&#1606;&#1608;&#1593; &#1575;&#1604;&#1576;&#1608;&#1575;&#1576;&#1577;: <strong>${gateTypeLabel}</strong></span>
          </div>

          <div class="summary-row">
            <span>&#1593;&#1583;&#1583; &#1575;&#1604;&#1578;&#1584;&#1575;&#1603;&#1585;: <strong>${details.length}</strong></span>
            <span>&#1575;&#1604;&#1573;&#1580;&#1605;&#1575;&#1604;&#1610;: <strong>${this.formatReceiptMoney(summary.totalAmount)}</strong></span>
          </div>

          ${ticketLines}

          <div class="footer">
            www.niletronix.com
          </div>
        </div>
      </body>
    </html>`;
  }

  private formatEntryIssuedCreatedAt(value: string | null): string {
    if (!value) return '—';

    return new Date(value).toLocaleString('ar-EG', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private buildEntryQrTicketPrintHtml(opts: {
    imgSrc: string;
    createdAt: string;
    gateNumber: string | number;
    gateTypeLabel: string;
    ticketInfo: string | null;
    vehicleNumber: string | null;
    dateTimeLabel: string;
  }): string {
    const vehicleRow = opts.vehicleNumber
      ? `
                <div class="info-item">
                  <span class="label">رقم المركبة:</span>
                  <span class="value">${this.escapeHtml(opts.vehicleNumber)}</span>
                </div>
      `
      : '';

    return `
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>NPark QR Ticket</title>
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            color: #000 !important;
            font-family: Tahoma, Arial, sans-serif !important;
            font-weight: 900 !important;
            line-height: 1.25;
            text-rendering: geometricPrecision;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          @page {
            margin: 0;
            size: 80mm auto;
          }

          body {
            margin: 0;
            padding: 0;
            font-family: Tahoma, Arial, sans-serif;
            direction: rtl;
            width: 80mm;
            height: 94mm;
            color: #000;
            background: #fff;
            font-weight: 900;
            overflow: hidden;
          }

          .rotation-wrapper {
            width: 92mm;
            height: 78mm;
            padding: 1.5mm;
            transform: rotate(90deg);
            transform-origin: top left;
            position: absolute;
            top: 1mm;
            left: 79mm; /* Move it back into view after rotation */
            display: flex;
            align-items: center;
            justify-content: center;
          }

          .ticket-wrapper {
            width: 89mm;
            border: 0.8mm solid #000;
            padding: 2.5mm 3mm;
            display: flex;
            flex-direction: column;
            gap: 2mm;
          }

          .header-line {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 3mm;
            font-size: 15px;
            font-weight: 900;
            border-bottom: 0.3mm dashed #000;
            padding-bottom: 1.8mm;
            margin-bottom: 0.8mm;
          }

          .main-row {
            display: flex;
            width: 100%;
            gap: 3.5mm;
            align-items: center;
            justify-content: space-between;
          }

          .info-side {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 2.2mm;
          }

          .info-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 3mm;
            font-size: 12.5px;
            font-weight: 900;
            line-height: 1.4;
          }

          .label {
            white-space: nowrap;
            flex-shrink: 0;
          }

          .value {
            text-align: left;
            direction: ltr;
            unicode-bidi: plaintext;
            font-size: 12.5px;
            font-weight: 900;
            white-space: nowrap;
          }

          .qr-side {
            width: 26mm;
            height: 26mm;
            flex-shrink: 0;
            display: flex;
            align-items: center;
            justify-content: center;
          }

          .qr-side img {
            width: 100%;
            height: 100%;
            display: block;
          }

          .footer-line {
            text-align: center;
            font-size: 11px;
            font-weight: 900;
            border-top: 0.3mm dashed #000;
            padding-top: 1.5mm;
            margin-top: 0.8mm;
            letter-spacing: 0.3px;
          }
        </style>
      </head>
      <body>
        <div class="rotation-wrapper">
          <div class="ticket-wrapper">
            <div class="header-line">
              <span>رقم التذكرة:</span>
              <span style="direction: ltr;">${opts.ticketInfo || '---'}</span>
            </div>

            <div class="main-row">
              <div class="info-side">
                <div class="info-item">
                  <span class="label">${opts.dateTimeLabel}</span>
                  <span class="value">${opts.createdAt}</span>
                </div>
                <div class="info-item">
                  <span class="label">رقم البوابة:</span>
                  <span class="value">${opts.gateNumber}</span>
                </div>
                <div class="info-item">
                  <span class="label">نوع البوابة:</span>
                  <span class="value">${opts.gateTypeLabel}</span>
                </div>
                ${vehicleRow}
              </div>

              <div class="qr-side">
                <img src="${opts.imgSrc}" alt="QR" />
              </div>
            </div>

            <div class="footer-line">
              <div>www.niletronix.com</div>
            </div>
          </div>
        </div>
      </body>
    </html>`;
  }

  private buildEntryFeesTicketPrintHtml(opts: {
    createdAt: string;
    gateNumber: string | number;
    gateTypeLabel: string;
    ticketInfo: string | null;
    vehicleNumber: string | null;
    price: number | null;
    dateTimeLabel: string;
  }): string {
    const priceText = opts.price !== null && opts.price !== undefined ? `${opts.price} ج.م` : '---';

    return `
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>NPark Payment Receipt</title>
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            color: #000 !important;
            font-family: Tahoma, Arial, sans-serif !important;
            font-weight: 900 !important;
            line-height: 1.28;
            text-rendering: geometricPrecision;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          @page {
            margin: 0;
            size: 80mm auto;
          }

          body {
            margin: 0;
            padding: 1mm;
            font-family: Tahoma, Arial, sans-serif;
            direction: rtl;
            width: 80mm;
            font-weight: 900;
            color: #000;
          }

          .receipt-wrap {
            width: 100%;
            display: flex;
            flex-direction: column;
            gap: 1.5mm;
            border: 0.8mm solid #000;
            padding: 2mm;
            border-radius: 1.5mm;
          }

          .receipt-header {
            text-align: center;
            border-bottom: 2px solid #000;
            padding-bottom: 1.5mm;
          }

          .receipt-title {
            font-size: 22px;
            font-weight: 900;
            color: #000;
          }

          .receipt-subtitle {
            font-size: 14px;
            font-weight: 900;
            margin-top: 0.5mm;
          }

          .receipt-body {
            display: flex;
            flex-direction: column;
            gap: 1mm;
          }

          .receipt-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 16px;
            font-weight: 900;
            padding: 1mm 0;
            border-bottom: 0.2mm solid #000;
          }

          .receipt-row:last-child {
            border-bottom: none;
          }

          .receipt-label {
            font-weight: 900;
          }

          .receipt-value {
            font-weight: 900;
          }

          .total-section {
            margin-top: 1mm;
            background: #f0f0f0;
            padding: 2mm;
            border-radius: 1mm;
            display: flex;
            justify-content: space-between;
            align-items: center;
            border: 0.6mm solid #000;
          }

          .total-label {
            font-size: 18px;
            font-weight: 900;
          }

          .total-value {
            font-size: 22px;
            font-weight: 900;
          }

          .receipt-footer {
            text-align: center;
            font-size: 12px;
            font-weight: 900;
            margin-top: 1mm;
          }
        </style>
      </head>
      <body>
        <div class="receipt-wrap">
          <div class="receipt-header">
            <div class="receipt-title">إيصال دفع</div>
            <div class="receipt-subtitle">NPark Management System</div>
          </div>
          
          <div class="receipt-body">
            <div class="receipt-row">
              <span class="receipt-label">رقم التذكرة:</span>
              <span class="receipt-value">${opts.ticketInfo ?? '---'}</span>
            </div>
            <div class="receipt-row">
              <span class="receipt-label">رقم السيارة:</span>
              <span class="receipt-value">${opts.vehicleNumber ?? '---'}</span>
            </div>
            <div class="receipt-row">
              <span class="receipt-label">رقم البوابة:</span>
              <span class="receipt-value">${opts.gateNumber}</span>
            </div>
            <div class="receipt-row">
              <span class="receipt-label">نوع البوابة:</span>
              <span class="receipt-value">${opts.gateTypeLabel}</span>
            </div>
            <div class="receipt-row">
              <span class="receipt-label">${opts.dateTimeLabel}</span>
              <span class="receipt-value" style="direction: ltr;">${opts.createdAt}</span>
            </div>
          </div>

          <div class="total-section">
            <span class="total-label">الإجمالي:</span>
            <span class="total-value">${priceText}</span>
          </div>

          <div class="receipt-footer">
            شكراً لزيارتكم<br>
            www.niletronix.com
          </div>
        </div>
      </body>
    </html>`;
  }

  printExitSummaryWindow(opts: {
    scannedTicket: ScanTicketResponse | null;
    salarySummary: CalculateSalaryResponse | null;
    currentTotalWithSanctions: number;
    t: (key: string) => string;
  }): void {
    if (!opts.scannedTicket && !opts.salarySummary) return;

    const printWindow = window.open('', '_blank', 'width=420,height=600');
    if (!printWindow) return;

    printWindow.document.open();
    printWindow.document.write(this.buildExitSummaryHtml(opts));
    printWindow.document.close();
  }

  private buildExitSummaryHtml(opts: {
    scannedTicket: ScanTicketResponse | null;
    salarySummary: CalculateSalaryResponse | null;
    currentTotalWithSanctions: number;
    t: (key: string) => string;
  }): string {
    const ticket = opts.scannedTicket;
    const salary = opts.salarySummary;
    const t = opts.t;

    return `
      <html>
        <head>
          <title>Exit Ticket</title>
          <style>
            *{box-sizing:border-box;color:#000!important;font-family:Tahoma,Arial,sans-serif!important;font-weight:900!important;line-height:1.35;text-rendering:geometricPrecision;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
            body{margin:0;padding:16px;font-family:Tahoma,Arial,sans-serif;color:#000;}
            .wrap{display:flex;flex-direction:column;gap:8px;}
            .row{display:flex;justify-content:space-between;font-size:17px;}
            .title{font-size:22px;font-weight:900;margin-bottom:8px;}
            .mono{font-family:Consolas,'Courier New',monospace!important;font-weight:900;}
          </style>
        </head>
        <body onload="window.print(); window.close();">
          <div class="wrap">
            <div class="title">${this.escapeHtml(t('exitTicket'))}</div>
            ${
              ticket
                ? `
              <div class="row"><span>${this.escapeHtml(t('id'))}</span><span class="mono">${this.escapeHtml(String(ticket.id))}</span></div>
              <div class="row"><span>${this.escapeHtml(t('plate'))}</span><span class="mono">${this.escapeHtml(ticket.ticketInfo || '')}</span></div>
              <div class="row"><span>${this.escapeHtml(t('start'))}</span><span>${this.escapeHtml(new Date(ticket.startDate).toLocaleString())}</span></div>
              <div class="row"><span>${this.escapeHtml(t('end'))}</span><span>${this.escapeHtml(new Date().toLocaleString())}</span></div>
              <div class="row"><span>${this.escapeHtml(t('totalDue'))}</span><span class="mono">${ticket.price.toFixed(2)}</span></div>
            `
                : ''
            }
            ${
              salary
                ? `
              <hr/>
              <div class="title">${this.escapeHtml(t('salary_total'))}</div>
              <div class="row"><span>${this.escapeHtml(t('salary_total'))}</span><span class="mono">${opts.currentTotalWithSanctions.toFixed(2)}</span></div>
              <div class="row"><span>${this.escapeHtml(t('salary_enter_date'))}</span><span>${this.escapeHtml(new Date(salary.enterDate).toLocaleString())}</span></div>
              <div class="row"><span>${this.escapeHtml(t('salary_exit_valid'))}</span><span>${
                salary.isExitValid ? this.escapeHtml(t('yes')) : this.escapeHtml(t('no'))
              }</span></div>
              <div class="row"><span>${this.escapeHtml(t('salary_cashier_collected'))}</span><span>${
                salary.isCollectByCashier
                  ? this.escapeHtml(t('cashierCollectedShort'))
                  : this.escapeHtml(t('cashier_not_collected'))
              }</span></div>
            `
                : ''
            }
          </div>
        </body>
      </html>
    `;
  }

  private escapeHtml(value: string): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  private formatReceiptTime(value: string | null | undefined): string {
    if (!value) return '--:--';

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return this.escapeHtml(value);

    return date.toLocaleTimeString('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private formatReceiptMoney(value: number | null | undefined): string {
    return `${Number(value || 0).toFixed(2)} &#1580;.&#1605;`;
  }

  private hexToBase64(hexString: string): string {
    const bytes: number[] = [];
    for (let i = 0; i < hexString.length; i += 2) {
      bytes.push(parseInt(hexString.substring(i, i + 2), 16));
    }
    return btoa(String.fromCharCode(...bytes));
  }
}
