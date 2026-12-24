import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { AuthService } from '../../../Services/Auth/auth-service';
import { DashboardHubService } from '../../../Services/OverView/dashboard-hub.service';
import { LanguageService } from '../../../Services/i18n/language-service';
import { GateBalance } from './gate-balance';

describe('Gate outstanding balance', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<GateBalance>;
  let panel: GateBalance;
  const sessionChanged$ = new Subject<void>();
  const archived = new Subject<void>();
  const reconnected = new Subject<void>();
  const summary = {
    gateId: 'a',
    currency: 'EGP',
    totalOutstandingAmount: 5000,
    totalPaymentCount: 26,
    settlementEligibleAmount: 4800,
    reviewAmount: 200,
    employees: [
      { employeeUserId: 'first', employeeName: 'Loay', paymentCount: 10, outstandingAmount: 3000 },
      {
        employeeUserId: 'second',
        employeeName: 'Mohamed',
        paymentCount: 15,
        outstandingAmount: 1800,
      },
      { employeeUserId: null, employeeName: null, paymentCount: 1, outstandingAmount: 200 },
    ],
    transactions: {
      pageNumber: 1,
      pageSize: 25,
      totalItems: 26,
      filteredOutstandingAmount: 5000,
      data: [
        {
          sourceRecordId: 'id-1',
          source: 'Archive',
          amount: 50,
          businessDate: '2025-12-15',
          settlementEligible: true,
        },
        {
          sourceRecordId: 'id-2',
          source: 'PendingEntry',
          lifecycleStatus: 'AttemptFailed',
          amount: 200,
          ambiguous: true,
        },
      ],
    },
  };
  const request = () => http.expectOne((r) => r.url.endsWith('/Finance/gate-outstanding-balance'));
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            userId: 'u',
            getGateId: () => 'a',
            getGateData: () => ({ gateNumber: 1 }),
            sessionChanged$,
          },
        },
        {
          provide: DashboardHubService,
          useValue: {
            ticketExited$: archived,
            reconnected$: reconnected,
            ticketAdded$: new Subject(),
          },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(LanguageService).set('en');
    fixture = TestBed.createComponent(GateBalance);
    panel = fixture.componentInstance;
    panel.expanded = true;
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture.destroy();
    http.verify();
  });

  it('preserves entrance totals when the server includes V2 category fields', () => {
    request().flush({ ...summary, baseAmount: 5000, baseCount: 26, sanctionAmount: 0, sanctionCount: 0 });
    fixture.detectChanges();
    expect(panel.balance?.totalOutstandingAmount).toBe(5000);
    expect(fixture.nativeElement.textContent).toContain('5,000.00');
  });

  it('displays unified entrance balance with tickets, new memberships, and renewals without double counting (WP F)', () => {
    request().flush({
      gateId: 'a',
      currency: 'EGP',
      totalOutstandingAmount: 5000,
      totalPaymentCount: 6,
      settlementEligibleAmount: 5000,
      settlementEligibleCount: 6,
      reviewAmount: 0,
      reviewCount: 0,
      baseAmount: 2300,
      baseCount: 2,
      sanctionAmount: 0,
      sanctionCount: 0,
      membershipAmount: 2700,
      membershipCount: 4,
      newMembershipAmount: 1800,
      newMembershipCount: 2,
      renewalAmount: 900,
      renewalCount: 2,
      employees: [
        {
          employeeUserId: 'louay',
          employeeName: 'Louay',
          paymentCount: 3,
          outstandingAmount: 2000,
          settlementEligibleAmount: 2000,
          reviewAmount: 0,
          baseAmount: 1000,
          baseCount: 1,
          sanctionAmount: 0,
          sanctionCount: 0,
          membershipAmount: 1000,
          membershipCount: 2,
          newMembershipAmount: 700,
          newMembershipCount: 1,
          renewalAmount: 300,
          renewalCount: 1,
          settlementEligibleCount: 3,
          reviewCount: 0,
        },
        {
          employeeUserId: 'mohamed',
          employeeName: 'Mohamed',
          paymentCount: 3,
          outstandingAmount: 3000,
          settlementEligibleAmount: 3000,
          reviewAmount: 0,
          baseAmount: 1300,
          baseCount: 1,
          sanctionAmount: 0,
          sanctionCount: 0,
          membershipAmount: 1700,
          membershipCount: 2,
          newMembershipAmount: 1100,
          newMembershipCount: 1,
          renewalAmount: 600,
          renewalCount: 1,
          settlementEligibleCount: 3,
          reviewCount: 0,
        },
      ],
      transactions: {
        pageNumber: 1,
        pageSize: 25,
        employeeUserId: null,
        totalItems: 4,
        filteredOutstandingAmount: 5000,
        data: [
          {
            sourceRecordId: 't-102',
            ticketId: 't-102',
            entryRequestId: null,
            ticketNumber: '102',
            vehicleNumber: 'CAR 1',
            cardNumber: null,
            employeeUserId: 'louay',
            employeeName: 'Louay',
            paymentGateId: 'a',
            paymentConfirmedAtUtc: '2026-12-22T12:30:00Z',
            businessDate: '2026-12-22',
            legacyDate: false,
            amount: 100,
            pricingMode: 'Enter',
            category: 'Base',
            source: 'Ticket',
            lifecycleStatus: 'Active',
            settled: false,
            ambiguous: false,
            settlementEligible: true,
            membershipId: null,
            membershipTransactionId: null,
            membershipAction: null,
            memberName: null,
          },
          {
            sourceRecordId: 'm-1',
            ticketId: null,
            entryRequestId: null,
            ticketNumber: null,
            vehicleNumber: 'CAR 2',
            cardNumber: null,
            employeeUserId: 'louay',
            employeeName: 'Louay',
            paymentGateId: 'a',
            paymentConfirmedAtUtc: '2026-12-22T14:45:00Z',
            businessDate: '2026-12-22',
            legacyDate: false,
            amount: 700,
            pricingMode: null,
            category: 'Membership',
            source: 'Membership',
            lifecycleStatus: null,
            settled: false,
            ambiguous: false,
            settlementEligible: true,
            membershipId: 'mem-a',
            membershipTransactionId: 'm-1',
            membershipAction: 'Creation',
            memberName: 'Member A',
          },
          {
            sourceRecordId: 'm-2',
            ticketId: null,
            entryRequestId: null,
            ticketNumber: null,
            vehicleNumber: 'CAR 3',
            cardNumber: null,
            employeeUserId: 'mohamed',
            employeeName: 'Mohamed',
            paymentGateId: 'a',
            paymentConfirmedAtUtc: '2026-12-23T08:00:00Z',
            businessDate: '2026-12-23',
            legacyDate: false,
            amount: 600,
            pricingMode: null,
            category: 'Membership',
            source: 'Membership',
            lifecycleStatus: null,
            settled: false,
            ambiguous: false,
            settlementEligible: true,
            membershipId: 'mem-b',
            membershipTransactionId: 'm-2',
            membershipAction: 'Renewal',
            memberName: 'Member B',
          },
        ],
      },
    });
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('5,000.00');
    expect(text).toContain('2,300.00');
    expect(text).toContain('2,700.00');
    expect(text).toContain('1,800.00');
    expect(text).toContain('900.00');
    expect(text).toContain('Louay');
    expect(text).toContain('Mohamed');
    expect(text).toContain('New Membership');
    expect(text).toContain('Renewal');
    expect(text).toContain('Member A');
    expect(text).toContain('Member B');
  });

  it('keeps server totals while filtering, shows previous dates, pending review and unknown owners', () => {
    request().flush(summary);
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    for (const label of [
      '5,000.00',
      '2025-12-15',
      'Unattributed',
      'Needs review',
      'Archive',
      'Pending',
    ]) {
      expect(text).toContain(label);
    }
    panel.changePage(1, 'first');
    const detail = request();
    expect(detail.request.params.get('employeeUserId')).toBe('first');
    detail.flush({
      ...summary,
      transactions: { ...summary.transactions, filteredOutstandingAmount: 3000 },
    });
    expect(panel.balance?.totalOutstandingAmount).toBe(5000);
    expect(panel.balance?.transactions.filteredOutstandingAmount).toBe(3000);
    TestBed.inject(LanguageService).set('ar');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('غير منسوب');
    expect(fixture.nativeElement.textContent).toContain('أرشيف');
    expect(fixture.nativeElement.textContent).toContain('فشلت المحاولة');
  });

  it('coalesces notifications and refetches the first page after settlement', fakeAsync(() => {
    request().flush(summary);
    panel.changePage(2);
    const slow = request();
    archived.next();
    reconnected.next();
    tick(250);
    http.expectNone(() => true);
    slow.flush({ ...summary, transactions: { ...summary.transactions, data: [] } });
    const first = request();
    expect(first.request.params.get('pageNumber')).toBe('1');
    first.flush({
      ...summary,
      totalOutstandingAmount: 2000,
      employees: summary.employees.slice(1),
    });
    expect(panel.balance?.totalOutstandingAmount).toBe(2000);
    expect(panel.balance?.employees[0].employeeName).toBe('Mohamed');
  }));

  it('corrects an invalid filter and clears data on outage and lost authorization', () => {
    request().flush(summary);
    panel.changePage(1, 'invalid');
    request().flush(null, { status: 422, statusText: 'Invalid filter' });
    const corrected = request();
    expect(corrected.request.params.has('employeeUserId')).toBeFalse();
    corrected.flush(null, { status: 503, statusText: 'Unavailable' });
    expect(panel.balance).toBeUndefined();
    expect(panel.error).toBe('unavailable');
    panel.refresh();
    request().flush(null, { status: 403, statusText: 'Forbidden' });
    expect(panel.error).toBe('forbidden');
    expect(panel.balance).toBeUndefined();
  });

  it('cancels obsolete filter results and logout work', () => {
    const first = request();
    panel.changePage(1, 'second');
    expect(first.cancelled).toBeTrue();
    const filtered = request();
    sessionChanged$.next();
    expect(filtered.cancelled).toBeTrue();
    expect(panel.balance).toBeUndefined();
  });
});
