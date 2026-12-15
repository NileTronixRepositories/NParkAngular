import { Component, OnDestroy, OnInit, computed, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { LanguageService } from '../../Services/i18n/language-service';
import { I18N_DICT } from '../../Services/i18n/i18n.tokens';
import { REPORTS_I18N } from './reports.i18n';
import { ReportsService } from '../../Services/Reports/reports.service';
import { ReportTicketsResponse } from '../../Domain/Reports/reports.model';
import { ReportsTourService } from '../../Services/Reports/reports-tour.service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { AuthService } from '../../Services/Auth/auth-service';
import { environment } from '../../Shared/environment/environment';
import { getCairoTodayDateOnly } from '../../Domain/finance/finance.models';
import { MembershipReportsSectionComponent } from './components/membership-reports-section/membership-reports-section';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

type ReportDatePreset = 'today' | 'yesterday' | 'last7' | 'month' | 'custom';

function shiftIsoDate(dateOnly: string, deltaDays: number): string {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

@Component({
  selector: 'app-reports-component',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, TranslatePipePipe, MembershipReportsSectionComponent],
  templateUrl: './reports-component.html',
  styleUrls: ['./reports-component.css'],
  providers: [
    {
      provide: I18N_DICT,
      useValue: REPORTS_I18N,
    },
  ],
})
export class ReportsComponent implements OnInit, OnDestroy {
  private readonly reportsService = inject(ReportsService);
  public readonly lang = inject(LanguageService);
  private readonly dict = inject(I18N_DICT);
  private readonly tourService = inject(ReportsTourService);
  private readonly toastService = inject(ToastServices);
  private readonly auth = inject(AuthService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly attachmentSafeUrlCache = new Map<string, SafeResourceUrl>();

  activeSection = signal<'parking' | 'membership'>('parking');

  get canViewMembershipFinance(): boolean {
    return this.auth.hasPermission('ViewMembershipFinance');
  }

  switchReportSection(section: 'parking' | 'membership'): void {
    if (section === 'membership' && !this.canViewMembershipFinance) {
      this.toastService.error(
        this.lang.isRTL()
          ? 'ليس لديك صلاحية ViewMembershipFinance لعرض تقارير الاشتراكات المالية.'
          : 'Access denied. ViewMembershipFinance permission is required.',
      );
      return;
    }
    this.activeSection.set(section);
  }

  reports = signal<ReportTicketsResponse[]>([]);
  loading = signal<boolean>(false);
  selectedTicket = signal<ReportTicketsResponse | null>(null);

  // Client-side Pagination
  pageNumber = signal<number>(1);
  pageSize = signal<number>(10);
  totalPages = computed(() => Math.max(1, Math.ceil(this.reports().length / this.pageSize())));
  pagedReports = computed(() => {
    const start = (this.pageNumber() - 1) * this.pageSize();
    return this.reports().slice(start, start + this.pageSize());
  });
  rangeStart = computed(() =>
    this.reports().length ? (this.pageNumber() - 1) * this.pageSize() + 1 : 0,
  );
  rangeEnd = computed(() => Math.min(this.pageNumber() * this.pageSize(), this.reports().length));
  hasPrev = computed(() => this.pageNumber() > 1);
  hasNext = computed(() => this.pageNumber() < this.totalPages());

  totalTicketRevenue = computed(() =>
    this.reports().reduce((sum, r) => sum + Number(r.price ?? 0), 0),
  );
  totalExceedRevenue = computed(() =>
    this.reports().reduce((sum, r) => sum + Number(r.exceedPrice ?? 0), 0),
  );

  // Filters
  dateFrom = '';
  dateTo = '';
  filterSearchTerm = '';

  get activeDatePreset(): ReportDatePreset {
    const from = this.dateFrom.trim();
    const to = this.dateTo.trim();
    if (!from || !to) return 'custom';
    const today = getCairoTodayDateOnly();
    if (from === today && to === today) return 'today';
    const yesterday = shiftIsoDate(today, -1);
    if (from === yesterday && to === yesterday) return 'yesterday';
    if (from === shiftIsoDate(today, -6) && to === today) return 'last7';
    if (from === `${today.slice(0, 7)}-01` && to === today) return 'month';
    return 'custom';
  }

  applyDatePreset(preset: Exclude<ReportDatePreset, 'custom'>): void {
    const today = getCairoTodayDateOnly();
    switch (preset) {
      case 'today':
        this.dateFrom = today;
        this.dateTo = today;
        break;
      case 'yesterday': {
        const yesterday = shiftIsoDate(today, -1);
        this.dateFrom = yesterday;
        this.dateTo = yesterday;
        break;
      }
      case 'last7':
        this.dateFrom = shiftIsoDate(today, -6);
        this.dateTo = today;
        break;
      case 'month':
        this.dateFrom = `${today.slice(0, 7)}-01`;
        this.dateTo = today;
        break;
    }
    this.onSearch();
  }

  ngOnInit(): void {
    // Optionally load today's reports or leave empty until search
  }

  ngOnDestroy(): void {
    this.tourService.cancelTour();
  }

  changePageSize(size: number): void {
    this.pageSize.set(size);
    this.pageNumber.set(1);
  }

  firstPage(): void {
    this.pageNumber.set(1);
  }

  prevPage(): void {
    if (this.hasPrev()) this.pageNumber.update((p) => p - 1);
  }

  nextPage(): void {
    if (this.hasNext()) this.pageNumber.update((p) => p + 1);
  }

  lastPage(): void {
    this.pageNumber.set(this.totalPages());
  }

  startTour(): void {
    this.tourService.startTour();
  }

  onSearch(): void {
    if (!this.dateFrom || !this.dateTo) {
      this.toastService.warn(
        this.lang.isRTL()
          ? 'يرجى اختيار تاريخ البداية والنهاية'
          : 'Please select both from and to dates',
      );
      return;
    }

    this.loading.set(true);
    this.reportsService.getReport(this.dateFrom, this.dateTo, this.filterSearchTerm).subscribe({
      next: (data) => {
        this.reports.set(data);
        this.pageNumber.set(1);
        this.loading.set(false);

        if (data.length > 0) {
          this.toastService.success(
            this.lang.isRTL()
              ? `تم العثور على ${data.length} تذكرة`
              : `Found ${data.length} tickets`,
          );
        } else {
          this.toastService.warn(
            this.lang.isRTL() ? 'لا توجد نتائج مطابقة' : 'No matching results found',
          );
        }
      },
      error: () => {
        // Global interceptor handles the toast message
        this.loading.set(false);
      },
    });
  }

  onClear(): void {
    this.dateFrom = '';
    this.dateTo = '';
    this.filterSearchTerm = '';
    this.reports.set([]);
    this.pageNumber.set(1);
    this.closeTicketDetails();
  }

  openTicketDetails(ticket: ReportTicketsResponse): void {
    this.selectedTicket.set(ticket);
  }

  closeTicketDetails(): void {
    this.selectedTicket.set(null);
  }

  onTicketRowKeydown(event: KeyboardEvent, ticket: ReportTicketsResponse): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    this.openTicketDetails(ticket);
  }

  attachmentPath(
    attachment: { imagePath?: string; filePath?: string; path?: string } | null | undefined,
  ): string {
    return attachment?.imagePath ?? attachment?.filePath ?? attachment?.path ?? '';
  }

  attachmentUrl(path: string | null | undefined): string {
    const value = String(path ?? '').trim();
    if (!value) return '';
    if (/^https?:\/\//i.test(value)) return value;

    const origin = environment.baseUrl.replace(/\/api\/?$/i, '').replace(/\/$/, '');
    return `${origin}/${value.replace(/^\/+/, '')}`;
  }

  attachmentSafeUrl(path: string | null | undefined): SafeResourceUrl {
    const url = this.attachmentUrl(path);
    const cached = this.attachmentSafeUrlCache.get(url);
    if (cached) return cached;

    const safeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(url);
    this.attachmentSafeUrlCache.set(url, safeUrl);
    return safeUrl;
  }

  isPdfAttachment(path: string | null | undefined): boolean {
    return String(path ?? '')
      .toLowerCase()
      .split('?')[0]
      .endsWith('.pdf');
  }

  statusLabel(ticket: ReportTicketsResponse): string {
    const status = ticket.ticketStatus.trim().toLowerCase();
    if (status === 'insideparking' || status === 'inside') {
      return this.lang.translate(this.dict as any, 'insideParking');
    }
    if (status === 'exited' || status === 'exit') {
      return this.lang.translate(this.dict as any, 'exited');
    }
    if (ticket.ticketStatus) return ticket.ticketStatus;
    return ticket.isInsideParking
      ? this.lang.translate(this.dict as any, 'insideParking')
      : this.lang.translate(this.dict as any, 'exited');
  }

  vehicleNumberLabel(ticket: ReportTicketsResponse): string {
    return ticket.vehicleNumber?.trim() || this.lang.translate(this.dict as any, 'noVehicleNumber');
  }

  ticketNumberLabel(ticket: ReportTicketsResponse): string {
    return (
      ticket.ticketNumber || ticket.ticketId || this.lang.translate(this.dict as any, 'unavailable')
    );
  }

  entryGateLabel(ticket: ReportTicketsResponse): string | number {
    return ticket.entryGateNumber ?? this.lang.translate(this.dict as any, 'noEntryGate');
  }

  exitGateLabel(ticket: ReportTicketsResponse): string | number {
    if (ticket.exitGateNumber !== null && ticket.exitGateNumber !== undefined)
      return ticket.exitGateNumber;
    if (!ticket.exitDate || ticket.isInsideParking) return this.notExitedYetLabel();
    return this.lang.translate(this.dict as any, 'noExitGate');
  }

  collectorNameLabel(ticket: ReportTicketsResponse): string {
    return ticket.collectorName?.trim() || this.lang.translate(this.dict as any, 'noCollector');
  }

  createdByUserNameLabel(ticket: ReportTicketsResponse): string {
    return ticket.createdByUserName?.trim() || this.lang.translate(this.dict as any, 'noCreatedBy');
  }

  moneyLabel(value: number | null | undefined): string {
    const amount = Number(value ?? 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

    return `${amount} ${this.lang.translate(this.dict as any, 'egp')}`;
  }

  exportExcel(): void {
    const data = this.reports();
    if (data.length === 0) return;

    const t = (k: string) => this.lang.translate(this.dict as any, k);
    const isAr = this.lang.current === 'ar';
    const locale = isAr ? 'ar-EG' : 'en-US';
    const periodLabel = this.reportPeriodLabel(t, locale);

    const exportData = data.map((r) => ({
      [t('ticketNumber')]: this.ticketNumberLabel(r),
      [t('vehicleNumber')]: this.vehicleNumberLabel(r),
      [t('enterDate')]: this.formatReportDate(r.enterDate, isAr ? 'ar-EG' : 'en-US'),
      [t('exitDate')]: this.formatReportDate(
        r.exitDate,
        isAr ? 'ar-EG' : 'en-US',
        t('notExitedYet'),
      ),
      [t('ticketStatus')]: this.statusLabel(r),
      [t('entryGateNumber')]: this.entryGateLabel(r),
      [t('exitGateNumber')]: this.exitGateLabel(r),
      [t('isSubscribed')]: r.isSubscribed ? t('subscriber') : t('visitor'),
      [t('price')]: this.exportMoneyLabel(r.price, t),
      [t('exceedPrice')]: this.exportMoneyLabel(r.exceedPrice, t),
      [t('collectorName')]: this.collectorNameLabel(r),
      [t('createdByUserName')]: this.createdByUserNameLabel(r),
    }));

    const worksheet = XLSX.utils.aoa_to_sheet([[t('reports')], [periodLabel], []]);
    XLSX.utils.sheet_add_json(worksheet, exportData, {
      origin: 'A4',
      skipHeader: false,
    });

    if (isAr) {
      worksheet['!dir'] = 'rtl';
    }

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, t('reports'));

    XLSX.writeFile(workbook, `Reports_${new Date().getTime()}.xlsx`);
  }

  async previewPdf(): Promise<void> {
    const data = this.reports();
    if (data.length === 0) return;

    const t = (k: string) => this.lang.translate(this.dict as any, k);
    const isAr = this.lang.current === 'ar';
    const locale = isAr ? 'ar-EG' : 'en-US';
    const fileName = `Reports_${new Date().getTime()}.pdf`;

    const viewer = window.open('', '_blank');
    if (!viewer) {
      this.toastService.error(
        this.lang.isRTL()
          ? 'يرجى السماح بالنوافذ المنبثقة لعرض ملف PDF.'
          : 'Please allow popups to preview the PDF.',
      );
      return;
    }

    viewer.document.write(
      `<html><head><title>${fileName}</title></head><body style="font-family: Arial, sans-serif; padding: 24px;">Loading PDF...</body></html>`,
    );
    viewer.document.close();

    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const container = this.createPdfContainer(data, t, isAr, locale);

    try {
      doc.setProperties({ title: fileName });
      document.body.appendChild(container);
      await document.fonts?.ready;
      await new Promise((resolve) => requestAnimationFrame(resolve));

      const canvas = await html2canvas(container, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        width: 1120,
        height: container.scrollHeight,
        windowWidth: 1120,
        windowHeight: container.scrollHeight,
      });

      this.addCanvasToPdf(doc, canvas);
      const url = URL.createObjectURL(doc.output('blob'));
      viewer.location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      viewer.close();
      this.toastService.error(
        this.lang.isRTL() ? 'تعذر إنشاء ملف PDF.' : 'Failed to create the PDF.',
      );
    } finally {
      container.remove();
    }
  }

  exportPdf(): void {
    void this.previewPdf();
  }

  private createPdfContainer(
    data: ReportTicketsResponse[],
    t: (key: string) => string,
    isAr: boolean,
    locale: string,
  ): HTMLElement {
    const dir = isAr ? 'rtl' : 'ltr';
    const align = isAr ? 'right' : 'left';
    const periodLabel = this.reportPeriodLabel(t, locale);
    const rows = data
      .map(
        (r) => `
          <tr>
            <td class="mono">${this.escapeHtml(this.ticketNumberLabel(r))}</td>
            <td>${this.escapeHtml(this.vehicleNumberLabel(r))}</td>
            <td class="date">${this.escapeHtml(this.formatReportDate(r.enterDate, locale))}</td>
            <td class="date">${this.escapeHtml(this.formatReportDate(r.exitDate, locale, t('notExitedYet')))}</td>
            <td>${this.escapeHtml(this.statusLabel(r))}</td>
            <td>${this.escapeHtml(this.entryGateLabel(r))}</td>
            <td>${this.escapeHtml(this.exitGateLabel(r))}</td>
            <td>${this.escapeHtml(r.isSubscribed ? t('subscriber') : t('visitor'))}</td>
            <td>${this.escapeHtml(this.collectorNameLabel(r))}</td>
            <td>${this.escapeHtml(this.createdByUserNameLabel(r))}</td>
            <td class="money">${this.escapeHtml(this.exportMoneyLabel(r.price, t))}</td>
            <td class="money exceed-money">${this.escapeHtml(this.exportMoneyLabel(r.exceedPrice, t))}</td>
          </tr>
        `,
      )
      .join('');

    const container = document.createElement('div');
    container.setAttribute('dir', dir);
    container.style.position = 'fixed';
    container.style.left = '0';
    container.style.top = '0';
    container.style.zIndex = '-1';
    container.style.pointerEvents = 'none';
    container.style.width = '1120px';
    container.style.background = '#ffffff';
    container.style.color = '#172033';
    container.style.fontFamily = "'Cairo', 'Arial', 'Tahoma', sans-serif";
    container.innerHTML = `
      <style>
        .pdf-report {
          box-sizing: border-box;
          width: 1120px;
          padding: 18px 18px;
          background: #fff;
          direction: ${dir};
          font-family: 'Cairo', 'Arial', 'Tahoma', sans-serif;
        }
        .pdf-report * { box-sizing: border-box; }
        .pdf-title {
          margin: 0 0 6px;
          text-align: center;
          font-size: 22px;
          font-weight: 800;
          line-height: 1.4;
          color: #111827;
        }
        .pdf-period {
          margin: 0 0 16px;
          text-align: center;
          font-size: 13px;
          font-weight: 700;
          color: #475569;
        }
        .pdf-table {
          width: 100%;
          border-collapse: collapse;
          table-layout: fixed;
          font-size: 11px;
          direction: ${dir};
        }
        .pdf-table th,
        .pdf-table td {
          border-bottom: 1px solid #dfe4ea;
          padding: 8px 6px;
          text-align: ${align};
          vertical-align: middle;
          overflow-wrap: anywhere;
        }
        .pdf-table th {
          background: #f3f6fa;
          color: #111827;
          font-weight: 800;
        }
        .pdf-table tr:nth-child(even) td { background: #fbfcfe; }
        .pdf-table .date,
        .pdf-table .mono {
          direction: ltr;
          unicode-bidi: plaintext;
          font-family: 'Cairo', 'Arial', 'Tahoma', sans-serif;
        }
        .pdf-table .money {
          direction: ltr;
          unicode-bidi: plaintext;
          font-weight: 800;
        }
        .pdf-table .exceed-money {
          color: #b91c1c;
        }
      </style>
      <section class="pdf-report">
        <h1 class="pdf-title">${this.escapeHtml(t('reports'))}</h1>
        <p class="pdf-period">${this.escapeHtml(periodLabel)}</p>
        <table class="pdf-table">
          <thead>
            <tr>
              <th>${this.escapeHtml(t('ticketNumber'))}</th>
              <th>${this.escapeHtml(t('vehicleNumber'))}</th>
              <th>${this.escapeHtml(t('enterDate'))}</th>
              <th>${this.escapeHtml(t('exitDate'))}</th>
              <th>${this.escapeHtml(t('ticketStatus'))}</th>
              <th>${this.escapeHtml(t('entryGateNumber'))}</th>
              <th>${this.escapeHtml(t('exitGateNumber'))}</th>
              <th>${this.escapeHtml(t('isSubscribed'))}</th>
              <th>${this.escapeHtml(t('collectorName'))}</th>
              <th>${this.escapeHtml(t('createdByUserName'))}</th>
              <th>${this.escapeHtml(t('price'))}</th>
              <th>${this.escapeHtml(t('exceedPrice'))}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </section>
    `;

    return container;
  }

  private addCanvasToPdf(doc: jsPDF, canvas: HTMLCanvasElement): void {
    const margin = 20;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const targetWidth = pageWidth - margin * 2;
    const targetHeight = pageHeight - margin * 2;
    const pixelsPerPage = Math.floor((targetHeight * canvas.width) / targetWidth);

    let sourceY = 0;
    let pageIndex = 0;

    while (sourceY < canvas.height) {
      const sliceHeight = Math.min(pixelsPerPage, canvas.height - sourceY);
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = canvas.width;
      pageCanvas.height = sliceHeight;

      const ctx = pageCanvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
      ctx.drawImage(canvas, 0, sourceY, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);

      if (pageIndex > 0) {
        doc.addPage();
      }

      const slicePdfHeight = (sliceHeight * targetWidth) / canvas.width;
      doc.addImage(
        pageCanvas.toDataURL('image/jpeg', 0.95),
        'JPEG',
        margin,
        margin,
        targetWidth,
        slicePdfHeight,
      );

      sourceY += sliceHeight;
      pageIndex += 1;
    }
  }

  notExitedYetLabel(): string {
    return this.lang.translate(this.dict as any, 'notExitedYet');
  }

  private formatReportDate(
    value: string | Date | null | undefined,
    locale: string,
    emptyLabel?: string,
  ): string {
    const fallback = emptyLabel ?? this.lang.translate(this.dict as any, 'unavailable');
    if (!value) return fallback;

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return fallback;

    return date.toLocaleString(locale);
  }

  private exportMoneyLabel(value: number | null | undefined, t: (key: string) => string): string {
    return `${Number(value ?? 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} ${t('egp')}`;
  }

  private reportPeriodLabel(t: (key: string) => string, locale: string): string {
    const from = this.formatFilterDate(this.dateFrom, locale);
    const to = this.formatFilterDate(this.dateTo, locale);
    return `${t('reportPeriod')}: ${t('dateFrom')} ${from} - ${t('dateTo')} ${to}`;
  }

  private formatFilterDate(value: string, locale: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return this.formatReportDate(value, locale);

    const [, year, month, day] = match;
    return new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString(locale);
  }

  private escapeHtml(value: unknown): string {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}
