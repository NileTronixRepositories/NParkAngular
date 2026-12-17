import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';
import { AuthService } from '../../Services/Auth/auth-service';
import { I18N_DICT } from '../../Services/i18n/i18n.tokens';
import { EXITGATE_I18N } from './exitgate.i18n';
import { ExitGateBalanceComponent } from './exit-gate-balance';

describe('Exit gate balance and settlement access', () => {
  const gateId = 'exit';
  const totals = {
    baseAmount: 40,
    baseCount: 1,
    sanctionAmount: 50,
    sanctionCount: 2,
    settlementEligibleAmount: 65,
    reviewAmount: 25,
  };
  const summary = {
    ...totals,
    gateId,
    currency: 'EGP',
    totalOutstandingAmount: 90,
    totalPaymentCount: 3,
    employees: [
      {
        ...totals,
        employeeUserId: 'emp',
        employeeName: 'A',
        paymentCount: 3,
        outstandingAmount: 90,
      },
    ],
    transactions: {
      pageNumber: 1,
      pageSize: 25,
      totalItems: 3,
      filteredOutstandingAmount: 90,
      data: ['Base', 'Sanction', 'Sanction'].map((category, index) => ({
        category,
        ticketId: 'original',
        paymentGateId: gateId,
        sourceRecordId: String(index),
        amount: index ? 25 : 40,
        source: index ? 'Sanction' : 'Archive',
        businessDate: '2026-12-12',
        employeeUserId: index === 2 ? null : 'emp',
        ambiguous: index === 2,
        settlementEligible: index !== 2,
      })),
    },
  };
  const setup = () => {
    const refresh = new Subject<void>();
    TestBed.configureTestingModule({
      imports: [ExitGateBalanceComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: I18N_DICT, useValue: EXITGATE_I18N },
        {
          provide: AuthService,
          useValue: { activeToken: () => 'jwt', sessionChanged$: new Subject() },
        },
      ],
    });
    const fixture = TestBed.createComponent(ExitGateBalanceComponent);
    const panel = fixture.componentInstance;
    panel.gateId = gateId;
    panel.refresh = refresh;
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const read = () => http.expectOne((r) => r.url.endsWith('/Finance/gate-outstanding-balance'));
    return { fixture, panel, refresh, read, http };
  };

  it('preserves independent sanctions and gate totals with an employee filter and emits only a settlement intent', () => {
    const { fixture, panel, read, http } = setup();
    const first = read();
    expect(first.request.params.get('pageSize')).toBe('25');
    first.flush(summary);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('details tbody tr').length).toBe(3);
    expect(fixture.nativeElement.textContent).toContain('2026-12-12');
    panel.filter('emp');
    const next = read();
    expect(next.request.params.get('employeeUserId')).toBe('emp');
    next.flush({
      ...summary,
      transactions: {
        ...summary.transactions,
        employeeUserId: 'emp',
        filteredOutstandingAmount: 65,
      },
    });
    expect(panel.result()?.totalOutstandingAmount).toBe(90);
    const emit = spyOn(panel.settle, 'emit');
    fixture.nativeElement.querySelector('button.btn-primary').click();
    expect(emit).toHaveBeenCalledTimes(1);
    http.verify();
  });

  it('distinguishes unavailable, stale and confirmed balances', () => {
    const { panel, read, refresh, http } = setup();
    read().flush(null, { status: 500, statusText: 'Failed' });
    expect(panel.result()).toBeNull();
    expect(panel.failed()).toBeTrue();
    refresh.next();
    read().flush(summary);
    refresh.next();
    read().flush({ ...summary, gateId: 'wrong' });
    expect(panel.result()?.totalOutstandingAmount).toBe(90);
    expect(panel.failed()).toBeTrue();
    http.verify();
  });

  it('renders unattributed rows with non-zero amount, falls back from empty page 2, and clears on session change', () => {
    const refresh = new Subject<void>();
    const sessionChanged$ = new Subject<void>();
    TestBed.configureTestingModule({
      imports: [ExitGateBalanceComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: I18N_DICT, useValue: EXITGATE_I18N },
        {
          provide: AuthService,
          useValue: { activeToken: () => 'jwt', sessionChanged$ },
        },
      ],
    });
    const fixture = TestBed.createComponent(ExitGateBalanceComponent);
    const panel = fixture.componentInstance;
    panel.gateId = gateId;
    panel.refresh = refresh;
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const read = () => http.expectOne((r) => r.url.endsWith('/Finance/gate-outstanding-balance'));

    read().flush({
      ...summary,
      employees: [
        ...summary.employees,
        {
          ...totals,
          employeeUserId: null,
          employeeName: null,
          paymentCount: 1,
          outstandingAmount: 25,
          baseAmount: 0,
          baseCount: 0,
          sanctionAmount: 25,
          sanctionCount: 1,
          settlementEligibleAmount: 0,
          reviewAmount: 25,
        },
      ],
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('25.00');
    expect(fixture.nativeElement.textContent).toContain('Archive');

    panel.go(2);
    const page2 = read();
    expect(page2.request.params.get('pageNumber')).toBe('2');
    page2.flush({
      ...summary,
      transactions: { ...summary.transactions, pageNumber: 2, data: [] },
    });
    const fallback = read();
    expect(fallback.request.params.get('pageNumber')).toBe('1');
    sessionChanged$.next();
    expect(fallback.cancelled).toBeTrue();
    expect(panel.result()).toBeNull();
    http.verify();
  });
});
