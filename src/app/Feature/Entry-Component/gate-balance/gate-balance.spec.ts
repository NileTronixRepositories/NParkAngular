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
