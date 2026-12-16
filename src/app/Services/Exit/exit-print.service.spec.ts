import { TestBed } from '@angular/core/testing';
import { ExitPrintService } from './exit-print.service';
import { CreateTicketExceedTransactionResponse } from '../../Domain/TicketExceedTransaction/ticket-exceed-transaction.models';
import { SanctionDto } from '../../Domain/Sanction/sanction.models';

describe('ExitPrintService', () => {
  let service: ExitPrintService;

  const baseResponse: CreateTicketExceedTransactionResponse = {
    ticketExceedTransactionId: 'tx-1',
    ticketId: 'ticket-1',
    exceedAmount: 50,
    exceedPrice: 50,
    ticketPrice: 10,
    totalPriceAfterExceed: 60,
    paidAmount: 60,
    outstandingAmount: 0,
    validExitDate: '2026-12-16T17:00:00',
    gateId: 'gate-2',
    userCollectId: 'user-1',
    superVisorCollectorId: null,
    sanctionIds: ['s-1'],
    paymentStatus: 'Paid',
    paymentConfirmedAtUtc: null,
    createdAt: '2026-12-16T16:35:00',
    qrCode: null,
    ticketInfo: '048AD9F273',
  };

  const sanctions: SanctionDto[] = [
    {
      id: 's-1',
      name: '[DEMO] تجاوز يوم الخروج',
      amount: 50,
    } as SanctionDto,
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ExitPrintService);
  });

  it('builds Exit QR ticket in Arabic RTL with exact backend values and non-overlapping stacked date/time', () => {
    const html = service.buildExceedQrTicketHtml(
      baseResponse,
      'data:image/png;base64,abc',
      { uniqueCode: '048AD9F2', vehicleNumber: 'ج ح ه 222', cardNumber: null },
      2,
    );

    expect(html).toContain('<html dir="rtl" lang="ar">');
    expect(html).toContain('تذكرة خروج:');
    expect(html).toContain('التاريخ:');
    expect(html).toContain('البوابة:');
    expect(html).toContain('السيارة:');
    expect(html).toContain('الإجمالي:');
    expect(html).toContain('048AD9F273');
    expect(html).toContain('16/12/2026');
    expect(html).toContain('04:35 م');
    expect(html).toContain('ج ح ه 222');
    expect(html).toContain('60.00 ج.م');
    expect(html).not.toContain('Created:');
    expect(html).not.toContain('EGP');
    expect(html).toContain('min-width: 0;');
  });

  it('builds Exceed receipt in RTL with exact backend values, nowrap values, and hides empty card row', () => {
    const html = service.buildExceedReceiptHtml(
      baseResponse,
      sanctions,
      { uniqueCode: '048AD9F2', vehicleNumber: 'ج ح ه 222', cardNumber: null },
      2,
    );

    expect(html).toContain('<html dir="rtl" lang="ar">');
    expect(html).toContain('048AD9F2');
    expect(html).toContain('16/12/2026 04:35 م');
    expect(html).toContain('<bdi>[DEMO] تجاوز يوم الخروج</bdi>');
    expect(html).toContain('50.00 ج.م');
    expect(html).toContain('10.00 ج.م');
    expect(html).toContain('60.00 ج.م');
    expect(html).not.toContain('رقم الكارت:');
  });

  it('renders card number row on Exceed receipt when backend provides a card number', () => {
    const html = service.buildExceedReceiptHtml(
      baseResponse,
      sanctions,
      { uniqueCode: '048AD9F2', vehicleNumber: 'ج ح ه 222', cardNumber: 'CARD-99' },
      2,
    );

    expect(html).toContain('رقم الكارت:');
    expect(html).toContain('CARD-99');
  });
});
