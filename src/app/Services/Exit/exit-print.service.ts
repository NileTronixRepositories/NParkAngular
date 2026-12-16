import { Injectable } from '@angular/core';
import { SanctionDto } from '../../Domain/Sanction/sanction.models';
import { CreateTicketExceedTransactionResponse } from '../../Domain/TicketExceedTransaction/ticket-exceed-transaction.models';

export interface ExitExceedPrintTicketContext {
  uniqueCode?: string | null;
  vehicleNumber?: string | null;
  cardNumber?: string | null;
}

@Injectable({
  providedIn: 'root',
})
export class ExitPrintService {
  buildExceedQrTicketHtml(
    response: CreateTicketExceedTransactionResponse,
    qrImage: string,
    ticket: ExitExceedPrintTicketContext | null,
    gateNumber: string | number | null | undefined,
  ): string {
    const resolvedGateNumber = gateNumber ?? '---';
    const ticketInfo = response.ticketInfo || ticket?.uniqueCode || response.ticketId;
    const vehicleNumber = ticket?.vehicleNumber?.trim() || '---';
    const createdAt = this.formatDateParts(response.createdAt, 'ar');

    return `
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>تذكرة خروج</title>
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
          @page { margin: 0; size: 80mm auto; }
          body {
            margin: 0;
            padding: 0;
            width: 80mm;
            direction: rtl;
            background: #fff;
            overflow: hidden;
          }
          .rotation-wrapper {
            width: 80mm;
            padding: 2mm;
            transform: rotate(90deg);
            transform-origin: top left;
            position: absolute;
            top: 0;
            left: 80mm;
            height: 80mm;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .ticket-wrapper {
            width: 76mm;
            border: 0.8mm solid #000;
            padding: 2mm;
            display: flex;
            flex-direction: column;
            gap: 1mm;
          }
          .header-line {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 2mm;
            font-size: 15px;
            border-bottom: 0.3mm dashed #000;
            padding-bottom: 1.5mm;
            margin-bottom: 1mm;
          }
          .header-code {
            direction: ltr;
            white-space: nowrap;
          }
          .main-row {
            display: flex;
            width: 100%;
            gap: 2mm;
            align-items: center;
            justify-content: space-between;
          }
          .info-side {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 1.5mm;
          }
          .info-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 1.5mm;
            font-size: 13px;
          }
          .info-item--top {
            align-items: flex-start;
          }
          .label {
            white-space: nowrap;
            flex-shrink: 0;
          }
          .value {
            text-align: left;
            direction: ltr;
            font-size: 13px;
            white-space: nowrap;
          }
          .value-stack {
            display: flex;
            flex-direction: column;
            align-items: flex-end;
            direction: rtl;
            unicode-bidi: isolate;
            line-height: 1.15;
            font-size: 12px;
            white-space: nowrap;
          }
          .qr-side {
            width: 28mm;
            height: 28mm;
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
            font-size: 12px;
            border-top: 0.3mm dashed #000;
            padding-top: 1mm;
            margin-top: 1mm;
          }
        </style>
      </head>
      <body>
        <div class="rotation-wrapper">
          <div class="ticket-wrapper">
            <div class="header-line">
              <span>تذكرة خروج:</span>
              <span class="header-code">${this.escapeHtml(ticketInfo)}</span>
            </div>

            <div class="main-row">
              <div class="info-side">
                <div class="info-item info-item--top">
                  <span class="label">التاريخ:</span>
                  <span class="value-stack">
                    <span>${this.escapeHtml(createdAt.date)}</span>
                    ${createdAt.time ? `<span>${this.escapeHtml(createdAt.time)}</span>` : ''}
                  </span>
                </div>
                <div class="info-item">
                  <span class="label">البوابة:</span>
                  <span class="value">${this.escapeHtml(String(resolvedGateNumber))}</span>
                </div>
                <div class="info-item">
                  <span class="label">السيارة:</span>
                  <span class="value">${this.escapeHtml(vehicleNumber)}</span>
                </div>
                <div class="info-item">
                  <span class="label">الإجمالي:</span>
                  <span class="value">${Number(response.totalPriceAfterExceed ?? 0).toFixed(2)} ج.م</span>
                </div>
              </div>

              <div class="qr-side">
                <img src="${this.escapeHtml(qrImage)}" alt="QR" />
              </div>
            </div>

            <div class="footer-line">www.niletronix.com</div>
          </div>
        </div>
      </body>
    </html>`;
  }

  buildExceedReceiptHtml(
    response: CreateTicketExceedTransactionResponse,
    allSanctions: SanctionDto[],
    ticket: ExitExceedPrintTicketContext | null,
    gateNumber: string | number | null | undefined,
  ): string {
    const resolvedGateNumber = gateNumber ?? '---';
    const gateTypeLabel = 'خروج';
    const createdAtParts = this.formatDateParts(response.createdAt, 'ar');
    const createdAt = createdAtParts.time
      ? `${createdAtParts.date} ${createdAtParts.time}`
      : createdAtParts.date;
    const cardNumber = ticket?.cardNumber?.trim();
    const cardNumberRow = cardNumber
      ? `
          <div class="receipt-row">
            <span class="receipt-label">رقم الكارت:</span>
            <span class="receipt-value">${this.escapeHtml(cardNumber)}</span>
          </div>
        `
      : '';
    const sanctions = allSanctions.filter((sanction) => response.sanctionIds?.includes(sanction.id));
    const sanctionRows = sanctions.length
      ? sanctions
          .map(
            (sanction) => `
              <div class="receipt-row">
                <span class="receipt-label receipt-label--wrap"><bdi>${this.escapeHtml(sanction.name)}</bdi></span>
                <span class="receipt-value">${Number(sanction.amount || 0).toFixed(2)} ج.م</span>
              </div>
            `,
          )
          .join('')
      : `
          <div class="receipt-row">
            <span class="receipt-label">الغرامات</span>
            <span class="receipt-value">${Number(response.exceedAmount ?? 0).toFixed(2)} ج.م</span>
          </div>
        `;

    return `
    <html dir="rtl" lang="ar">
      <head>
        <meta charset="utf-8" />
        <title>NPark Exceed Receipt</title>
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            color: #000 !important;
            font-family: Tahoma, Arial, sans-serif !important;
            font-weight: 900 !important;
            line-height: 1.3;
            text-rendering: geometricPrecision;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          @page { margin: 0; size: 80mm auto; }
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
          .receipt-title { font-size: 22px; font-weight: 900; }
          .receipt-subtitle { font-size: 14px; margin-top: 0.5mm; }
          .receipt-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 2mm;
            font-size: 15px;
            font-weight: 900;
            padding: 1mm 0;
            border-bottom: 0.2mm solid #000;
          }
          .receipt-label {
            font-weight: 900;
            white-space: nowrap;
            flex-shrink: 0;
          }
          .receipt-label--wrap {
            white-space: normal;
            flex: 1;
            min-width: 0;
            text-align: right;
          }
          .receipt-value {
            font-weight: 900;
            direction: ltr;
            text-align: left;
            white-space: nowrap;
            flex-shrink: 0;
          }
          .receipt-value--datetime {
            font-size: 14px;
            direction: rtl;
            unicode-bidi: isolate;
          }
          .total-section {
            margin-top: 1mm;
            background: #f0f0f0;
            padding: 2mm;
            border: 0.6mm solid #000;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 2mm;
          }
          .total-label { font-size: 18px; font-weight: 900; white-space: nowrap; }
          .total-value { font-size: 22px; font-weight: 900; direction: ltr; white-space: nowrap; }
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
            <div class="receipt-title">إيصال مخالفات</div>
            <div class="receipt-subtitle">NPark Management System</div>
          </div>

          <div class="receipt-row">
            <span class="receipt-label">كود التذكرة:</span>
            <span class="receipt-value">${this.escapeHtml(ticket?.uniqueCode || response.ticketInfo || response.ticketId)}</span>
          </div>
          <div class="receipt-row">
            <span class="receipt-label">رقم السيارة:</span>
            <span class="receipt-value">${this.escapeHtml(ticket?.vehicleNumber?.trim() || '---')}</span>
          </div>
          ${cardNumberRow}
          <div class="receipt-row">
            <span class="receipt-label">رقم البوابة:</span>
            <span class="receipt-value">${this.escapeHtml(String(resolvedGateNumber))}</span>
          </div>
          <div class="receipt-row">
            <span class="receipt-label">نوع البوابة:</span>
            <span class="receipt-value">${this.escapeHtml(gateTypeLabel)}</span>
          </div>
          <div class="receipt-row">
            <span class="receipt-label">وقت العملية:</span>
            <span class="receipt-value receipt-value--datetime">${this.escapeHtml(createdAt)}</span>
          </div>

          ${sanctionRows}

          <div class="receipt-row">
            <span class="receipt-label">سعر التذكرة:</span>
            <span class="receipt-value">${Number(response.ticketPrice ?? 0).toFixed(2)} ج.م</span>
          </div>
          <div class="receipt-row">
            <span class="receipt-label">إجمالي المخالفات:</span>
            <span class="receipt-value">${Number(response.exceedAmount ?? 0).toFixed(2)} ج.م</span>
          </div>

          <div class="total-section">
            <span class="total-label">الإجمالي:</span>
            <span class="total-value">${Number(response.totalPriceAfterExceed ?? 0).toFixed(2)} ج.م</span>
          </div>

          <div class="receipt-footer">
            شكراً لزيارتكم<br />
            www.niletronix.com
          </div>
        </div>
      </body>
    </html>`;
  }

  private formatDateParts(
    isoValue: string | null | undefined,
    locale: 'ar' | 'en',
  ): { date: string; time: string } {
    const raw = isoValue ? new Date(isoValue) : new Date();
    if (Number.isNaN(raw.getTime())) {
      return { date: String(isoValue ?? ''), time: '' };
    }

    const pad = (n: number): string => String(n).padStart(2, '0');
    const date = `${pad(raw.getDate())}/${pad(raw.getMonth() + 1)}/${raw.getFullYear()}`;
    const hours24 = raw.getHours();
    const hours12 = hours24 % 12 || 12;
    const minutes = pad(raw.getMinutes());
    const period =
      locale === 'ar' ? (hours24 >= 12 ? 'م' : 'ص') : hours24 >= 12 ? 'PM' : 'AM';

    return {
      date,
      time: `${pad(hours12)}:${minutes} ${period}`,
    };
  }

  private escapeHtml(value: string): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}
