import { Component, EventEmitter, Input, OnDestroy, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LanguageService } from '../../../Services/i18n/language-service';
import { CollectDailyTicketsResponse, TicketDto } from '../../../Domain/tickets/tickets.model';
import { CollectExceedTransactionsResponse } from '../../../Domain/TicketExceedTransaction/ticket-exceed-transaction.models';
import { ExitGateSettlementResult } from '../../../Domain/tickets/exit-settlement.models';

@Component({
  selector: 'app-supervisor-modal-block-component',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './supervisor-modal-block-component.html',
  styleUrl: './supervisor-modal-block-component.css',
})
export class SupervisorModalBlockComponent implements OnDestroy {
  private readonly i18n = inject(LanguageService);

  @Input() show = false;
  @Input() loading = false;
  @Input() error: string | null = null;
  @Input() username = '';
  @Input() password = '';
  @Input() summary: CollectDailyTicketsResponse | null = null;
  @Input() exceedSummary: CollectExceedTransactionsResponse | null = null;
  @Input() settlementResult: ExitGateSettlementResult | null = null;
  @Input() readyToCollect = false;
  @Input() previewTickets: TicketDto[] = [];
  @Input() previewTotalAmount: number | null = null;
  @Input() gateNumber: string | number | null = null;
  @Input() gateType: string | number | null = null;

  @Output() usernameChange = new EventEmitter<string>();
  @Output() passwordChange = new EventEmitter<string>();
  @Output() submit = new EventEmitter<void>();
  @Output() collect = new EventEmitter<void>();
  @Output() close = new EventEmitter<void>();

  showPassword = false;

  togglePassword(): void {
    this.showPassword = !this.showPassword;
  }

  private readonly dict: Record<string, Record<string, string>> = {
    ar: {
      supervisor_login: 'دخول المشرف',
      pleaseLoginToProceed: 'يرجى تسجيل الدخول كمشرف للمتابعة والتحصيل.',
      supervisor_username: 'اسم مستخدم المشرف',
      supervisor_password: 'كلمة مرور المشرف',
      confirm: 'تأكيد',
      cancel: 'إلغاء',
      logout: 'تسجيل خروج',
      collection_summary: 'ملخص التحصيل',
      gate_number: 'رقم البوابة',
      gate_type: 'نوع البوابة',
      gate_type_entry: 'دخول',
      gate_type_exit: 'خروج',
      total_amount: 'إجمالي المبلغ',
      total_tickets: 'عدد التذاكر',
      ticket: 'التذكرة',
      ticket_id: 'معرف التذكرة',
      source: 'المصدر',
      start_date: 'وقت الدخول',
      end_date: 'وقت الخروج',
      vehicle_number: 'رقم المركبة',
      card_number: 'رقم الكارت',
      subscriber: 'مشترك',
      exit_gate: 'بوابة الخروج',
      yes: 'نعم',
      no: 'لا',
      amount: 'المبلغ',
      total_exceed: 'إجمالي الغرامات',
      total_transactions: 'عدد المعاملات',
      transaction: 'المعاملة',
      created_at: 'تاريخ المعاملة',
      collected_at: 'وقت التحصيل',
      ticket_price: 'سعر التذكرة',
      old_exceed: 'غرامات سابقة',
      total_after_exceed: 'الإجمالي بعد الغرامة',
      ready_to_collect: 'جاهز للتحصيل',
      collect_now: 'تحصيل',
      confirm_collection: 'تأكيد التحصيل',
      close_summary: 'إغلاق',
      preview_exit_total: 'إجمالي تذاكر الخروج اليوم',
      preview_exit_count: 'تذاكر الخروج اليوم',
      preview_ticket_col: 'التذكرة / المركبة',
      preview_time_col: 'الوقت',
      preview_scope_note:
        'سيتم تحصيل المدفوعات الأساسية ومعاملات الغرامات المتاحة على هذه البوابة وعرض الملخص المؤكد.',
      preview_empty_note:
        'لا توجد تذاكر خروج مسجلة في القائمة اليوم. عند التأكيد سيتم فحص وتحصيل أي مبالغ أو غرامات معلّقة على البوابة.',
      responsible_user: 'المسؤول',
      base_tx_id: 'معرّف معاملة التذاكر',
      exceed_tx_id: 'معرّف معاملة الغرامات',
      copied: 'تم النسخ',
      copy_tx_id: 'نسخ',
      no_tickets_to_collect: 'لا توجد تذاكر للتحصيل',
      total_payments: 'إجمالي المدفوعات',
      pending_entry_payments: 'مدفوعات دخول معلّقة (لم تصدر تذكرة)',
      entry_request_ref: 'مرجع طلب الدخول',
      confirmed_at: 'وقت التأكيد',
      entry_status: 'حالة الدخول',
      payment_received_no_ticket: 'تم استلام المبلغ — لم تصدر تذكرة بعد',
      currency: 'ج.م',
      confirmed_total: 'إجمالي المحصّل المؤكّد',
      base_settlement: 'المدفوعات الأساسية للتذاكر',
      exceed_settlement: 'مدفوعات الغرامات / التجاوز',
      transaction_id: 'معرّف المعاملة',
      status_collected: 'تم التحصيل',
      status_partial: 'تحصيل جزئي',
      status_empty: 'لا توجد مبالغ للتحصيل',
      status_failed: 'فشل التحصيل',
      empty_settlement_info: 'لا توجد مدفوعات أساسية أو غرامات متاحة للتحصيل لهذه البوابة.',
      base_empty_info: 'لا توجد تذاكر أساسية متاحة للتحصيل',
      exceed_empty_info: 'لا توجد معاملات غرامات متاحة للتحصيل',
      uncertain_network_hint:
        'تعذر تأكيد نتيجة جزء من التحصيل بسبب انقطاع الاتصال. راجع التقارير قبل إعادة المحاولة.',
    },
    en: {
      supervisor_login: 'Supervisor Login',
      pleaseLoginToProceed: 'Please log in as a supervisor to proceed with collection.',
      supervisor_username: 'Supervisor Username',
      supervisor_password: 'Supervisor Password',
      confirm: 'Confirm',
      cancel: 'Cancel',
      logout: 'Logout',
      collection_summary: 'Collection summary',
      gate_number: 'Gate number',
      gate_type: 'Gate type',
      gate_type_entry: 'Entry',
      gate_type_exit: 'Exit',
      total_amount: 'Total amount',
      total_tickets: 'Total tickets',
      ticket: 'Ticket',
      ticket_id: 'Ticket ID',
      source: 'Source',
      start_date: 'Start date',
      end_date: 'End date',
      vehicle_number: 'Vehicle number',
      card_number: 'Card number',
      subscriber: 'Subscriber',
      exit_gate: 'Exit gate',
      yes: 'Yes',
      no: 'No',
      amount: 'Amount',
      total_exceed: 'Total exceed',
      total_transactions: 'Transactions',
      transaction: 'Transaction',
      created_at: 'Created at',
      collected_at: 'Collected at',
      ticket_price: 'Ticket price',
      old_exceed: 'Old exceed',
      total_after_exceed: 'Total after exceed',
      ready_to_collect: 'Ready to collect',
      collect_now: 'Collect',
      confirm_collection: 'Confirm Collection',
      close_summary: 'Close',
      preview_exit_total: "Today's exit tickets total",
      preview_exit_count: "Today's exit tickets",
      preview_ticket_col: 'Ticket / Vehicle',
      preview_time_col: 'Time',
      preview_scope_note:
        'All eligible base ticket payments and sanction transactions for this gate will be settled together.',
      preview_empty_note:
        'No exit tickets are listed for today yet. Confirming will still check and settle any pending payments or sanctions for this gate.',
      responsible_user: 'Cashier',
      base_tx_id: 'Tickets Tx ID',
      exceed_tx_id: 'Sanctions Tx ID',
      copied: 'Copied',
      copy_tx_id: 'Copy',
      no_tickets_to_collect: 'No tickets to collect',
      total_payments: 'Total payments',
      pending_entry_payments: 'Pending entry payments (no ticket issued)',
      entry_request_ref: 'Entry request',
      confirmed_at: 'Confirmed at',
      entry_status: 'Entry status',
      payment_received_no_ticket: 'Payment received — ticket not yet issued',
      currency: 'EGP',
      confirmed_total: 'Total confirmed collected',
      base_settlement: 'Base parking payments',
      exceed_settlement: 'Sanction / exceed payments',
      transaction_id: 'Transaction ID',
      status_collected: 'Collected',
      status_partial: 'Partially Collected',
      status_empty: 'Nothing to Collect',
      status_failed: 'Collection Failed',
      empty_settlement_info:
        'There are no base payments or exceed transactions available to collect for this gate.',
      base_empty_info: 'No base parking payments to collect',
      exceed_empty_info: 'No exceed transactions to collect',
      uncertain_network_hint:
        'A settlement outcome could not be confirmed due to a network interruption. Verify reports before retrying.',
    },
  };

  t(key: string): string {
    return this.i18n.translate(this.dict as any, key);
  }

  copiedTxId: string | null = null;
  private copiedTimer?: ReturnType<typeof setTimeout>;

  get isSummaryMode(): boolean {
    return !!(this.summary || this.exceedSummary || this.readyToCollect || this.settlementResult);
  }

  get isExitPreviewMode(): boolean {
    return !!(this.readyToCollect && !this.summary && !this.exceedSummary && !this.settlementResult);
  }

  get hasPreviewTickets(): boolean {
    return (this.previewTickets?.length ?? 0) > 0;
  }

  get effectivePreviewTotal(): number {
    if (this.previewTotalAmount !== null && this.previewTotalAmount !== undefined) {
      return Number(this.previewTotalAmount) || 0;
    }
    return (this.previewTickets ?? []).reduce((sum, item) => sum + Number(item?.price ?? 0), 0);
  }

  get hasTicketVehicleColumn(): boolean {
    return (this.summary?.ticketCollectDetails ?? []).some((t) => !!t.vehicleNumber);
  }

  get hasTicketCardColumn(): boolean {
    return (this.summary?.ticketCollectDetails ?? []).some((t) => !!t.cardNumber);
  }

  get hasTicketStartDateColumn(): boolean {
    return (this.summary?.ticketCollectDetails ?? []).some((t) => !!t.startDate);
  }

  get hasTicketCollectedAtColumn(): boolean {
    return (
      !this.hasTicketStartDateColumn &&
      (this.summary?.ticketCollectDetails ?? []).some((t) => !!t.collectedAt)
    );
  }

  get hasTicketResponsibleColumn(): boolean {
    return (this.summary?.ticketCollectDetails ?? []).some((t) => !!t.responsibleUserName);
  }

  get isCompactTicketTable(): boolean {
    const visibleCols =
      2 +
      (this.hasTicketVehicleColumn ? 1 : 0) +
      (this.hasTicketCardColumn ? 1 : 0) +
      (this.hasTicketStartDateColumn || this.hasTicketCollectedAtColumn ? 1 : 0) +
      (this.hasTicketResponsibleColumn ? 1 : 0);
    return visibleCols <= 4;
  }

  copyTransactionId(value: string | null | undefined): void {
    const text = String(value ?? '').trim();
    if (!text) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    this.copiedTxId = text;
    if (this.copiedTimer) clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => {
      this.copiedTxId = null;
    }, 1800);
  }

  get showGateContext(): boolean {
    return this.hasGateNumber || this.gateType !== null;
  }

  get hasGateNumber(): boolean {
    return this.gateNumber !== null && this.gateNumber !== undefined && this.gateNumber !== '';
  }

  get gateNumberLabel(): string {
    return this.hasGateNumber ? String(this.gateNumber) : '--';
  }

  get gateTypeLabel(): string {
    const numericGateType = Number(this.gateType);

    if (numericGateType === 1) return this.t('gate_type_entry');
    if (numericGateType === 2) return this.t('gate_type_exit');

    return '--';
  }

  ngOnDestroy(): void {
    if (this.copiedTimer) {
      clearTimeout(this.copiedTimer);
    }
  }

  onSubmit(): void {
    this.submit.emit();
  }

  onCollect(): void {
    this.collect.emit();
  }

  onClose(): void {
    if (!this.loading) {
      this.close.emit();
    }
  }

  onUsernameChange(val: string): void {
    this.usernameChange.emit(val);
  }

  onPasswordChange(val: string): void {
    this.passwordChange.emit(val);
  }
}
