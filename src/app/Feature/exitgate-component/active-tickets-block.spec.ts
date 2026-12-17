import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';
import { AuthService } from '../../Services/Auth/auth-service';
import { ActiveTicketsService } from '../../Services/Tickets/active-tickets.service';
import { I18N_DICT } from '../../Services/i18n/i18n.tokens';
import { EXITGATE_I18N } from './exitgate.i18n';
import { ActiveTicketsBlockComponent } from './active-tickets-block';

describe('Active tickets V2', () => {
  let http: HttpTestingController;
  const sessionChanged$ = new Subject<void>();
  const row = {
    ticketId: 'id',
    ticketNumber: '000100',
    cardNumber: '00076541',
    vehicleNumber: null,
    lifecycleStatus: 'Active',
    isSubscriber: false,
    entryGateNumber: 2,
    entryGateId: 'gate',
    startDate: '2026-12-10T23:58:00',
    entryConfirmedAtUtc: '2026-12-10T22:01:00Z',
    validExitDate: '2026-12-11',
    basePrice: 0,
    basePriceCalculated: false,
    basePaymentStatus: 'Unpaid',
    sanctionAmount: 25,
    paidSanctionAmount: 0,
    pricingMode: 'Exit',
  };
  const page = {
    currentPage: 1,
    pageSize: 25,
    totalItems: 26,
    totalPages: 2,
    hasPreviousPage: false,
    hasNextPage: true,
    data: [row],
  };
  const read = () => http.expectOne((r) => r.url.endsWith('/Ticket/TicketsInsideParkV2'));
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: I18N_DICT, useValue: EXITGATE_I18N },
        { provide: AuthService, useValue: { sessionChanged$, activeToken: () => 'token' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('keeps leading zeroes, debounces, cancels and renders read-only row details without a second API', fakeAsync(() => {
    const fixture = TestBed.createComponent(ActiveTicketsBlockComponent);
    const block = fixture.componentInstance;
    block.refresh = new Subject();
    fixture.detectChanges();
    const first = read();
    block.filter('00');
    expect(first.cancelled).toBeTrue();
    tick(300);
    block.filter('00076541');
    tick(399);
    http.expectNone(() => true);
    tick(1);
    const filtered = read();
    expect(filtered.request.params.get('searchText')).toBe('00076541');
    filtered.flush(page);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('tbody button').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('00076541');
    expect(fixture.nativeElement.textContent).toContain('2026-12-11');
    expect(fixture.nativeElement.textContent).toContain('00:01');
    expect(block.result()?.totalItems).toBe(26);
    block.go(2);
    const second = read();
    expect(second.request.params.get('pageNumber')).toBe('2');
    second.flush({ ...page, currentPage: 2, data: [] });
    const fallback = read();
    expect(fallback.request.params.get('pageNumber')).toBe('1');
    sessionChanged$.next();
    expect(fallback.cancelled).toBeTrue();
    expect(block.result()).toBeNull();
  }));

  it('rejects invalid bounds without HTTP and encodes punctuation', () => {
    const service = TestBed.inject(ActiveTicketsService);
    const bad = jasmine.createSpy('invalid');
    service.getPage('a'.repeat(201)).subscribe({ error: bad });
    service.getPage('', 0).subscribe({ error: bad });
    service.getPage('', 1, 101).subscribe({ error: bad });
    expect(bad).toHaveBeenCalledTimes(3);
    service.getPage('A+B&1').subscribe();
    const query = read();
    expect(query.request.urlWithParams).toContain('A%2BB%261');
    query.flush(page);
  });

  it('distinguishes uncalculated zero from calculated NoCharge, shows errors separately from empty, and closes details on page change', () => {
    const fixture = TestBed.createComponent(ActiveTicketsBlockComponent);
    const block = fixture.componentInstance;
    block.refresh = new Subject();
    fixture.detectChanges();

    // Initial API error must NOT show empty parking list
    read().flush(null, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(block.result()).toBeNull();
    expect(block.failed()).toBeTrue();
    expect(fixture.nativeElement.textContent).not.toContain(EXITGATE_I18N.ar['v2Empty']);
    expect(fixture.nativeElement.textContent).not.toContain(EXITGATE_I18N.en['v2Empty']);

    // Load both uncalculated zero visitor and calculated zero NoCharge subscriber
    block.reload();
    read().flush({
      ...page,
      totalItems: 2,
      totalPages: 1,
      hasNextPage: false,
      data: [
        row,
        {
          ...row,
          ticketId: 'sub-1',
          ticketNumber: '000200',
          cardNumber: 'SUB-001',
          vehicleNumber: 'A B C 1',
          isSubscriber: true,
          basePrice: 0,
          basePriceCalculated: true,
          basePaymentStatus: 'NoCharge',
          sanctionAmount: 0,
          paidSanctionAmount: 0,
        },
      ],
    });
    fixture.detectChanges();

    const buttons = fixture.nativeElement.querySelectorAll('tbody button');
    buttons[0].click();
    fixture.detectChanges();
    const detailsText = fixture.nativeElement.querySelector('app-active-ticket-details').textContent;
    expect(detailsText).toContain('00076541');
    expect(detailsText).not.toContain('0.00 ·');

    // Page change clears selected row details
    block.go(2);
    expect(block.selected).toBeNull();
    read().flush({ ...page, currentPage: 2, data: [] });
    // Empty page 2 falls back to page 1; subsequent error shows stale state
    read().flush(page);
    block.reload();
    read().flush(null, { status: 503, statusText: 'Unavailable' });
    expect(block.result()?.totalItems).toBe(26);
    expect(block.failed()).toBeTrue();
  });
});
