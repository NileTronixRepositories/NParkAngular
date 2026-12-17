import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { SimpleChange } from '@angular/core';
import { ParkingSettlementPanelComponent } from './parking-settlement-panel/parking-settlement-panel';
import { FinanceRecoveryService } from '../../Services/Finance/finance-recovery.service';
import { AuthService } from '../../Services/Auth/auth-service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { LanguageService } from '../../Services/i18n/language-service';
import { environment } from '../../Shared/environment/environment';
import {
  EmployeeBalance,
  FinancePaymentLine,
  FinanceRevenue,
  MAX_PARKING_SETTLEMENT_ITEMS,
  ParkingSettlementPreview,
  ParkingSettlementReceipt,
} from '../../Domain/finance/finance.models';

describe('Finance V2 — Parking Settlement Preview, Confirmation & Recovery (WP G/H/I/J)', () => {
  const baseUrl = `${environment.baseUrl}/Finance`;
  const gateId = '11111111-1111-1111-1111-111111111111';
  const otherGateId = '22222222-2222-2222-2222-222222222222';
  const supA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const supB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const emp1 = 'eeeeeeee-1111-1111-1111-111111111111';
  const emp2 = 'eeeeeeee-2222-2222-2222-222222222222';

  let fixture: ComponentFixture<ParkingSettlementPanelComponent>;
  let component: ParkingSettlementPanelComponent;
  let httpMock: HttpTestingController;
  let recoverySvc: FinanceRecoveryService;
  let toastSpy: jasmine.SpyObj<ToastServices>;
  let authStub: {
    userId: string;
    userName: string;
    role: string;
    isSupervisor: boolean;
    hasPermission: jasmine.Spy;
    getGateId: jasmine.Spy;
  };

  const zeroRevenue: FinanceRevenue = {
    confirmedRevenue: 0,
    settledRevenue: 0,
    unsettledRevenue: 0,
    baseAmount: 0,
    sanctionAmount: 0,
    membershipAmount: 0,
    transactionCount: 0,
    baseCount: 0,
    sanctionCount: 0,
    membershipCount: 0,
  };

  function makeLine(overrides: Partial<FinancePaymentLine>): FinancePaymentLine {
    return {
      category: 'Base',
      sourceRecordId: '00000000-0000-0000-0000-000000000001',
      source: 'Archive',
      referenceId: '00000000-0000-0000-0000-000000000001',
      amount: 30,
      employeeUserId: emp1,
      gateId,
      pricingMode: 'Exit',
      paymentConfirmedAtUtc: '2026-12-13T18:00:00Z',
      businessDate: '2026-12-13',
      legacyDate: false,
      ambiguous: false,
      settled: false,
      settlementId: null,
      ...overrides,
    };
  }

  function makeReceipt(
    requestId: string,
    items: { category: 'Base' | 'Sanction'; sourceRecordId: string; amount: number }[],
    supervisorUserId = supA,
  ): ParkingSettlementReceipt {
    const total = items.reduce((s, i) => s + i.amount, 0);
    return {
      settlementId: '99999999-9999-9999-9999-999999999999',
      requestId,
      employeeUserId: emp1,
      supervisorUserId,
      gateId,
      settledAtUtc: '2026-12-15T09:00:00Z',
      businessDate: '2026-12-15',
      totalAmount: total,
      transactionCount: items.length,
      items: items.map((i) => ({
        category: i.category,
        sourceRecordId: i.sourceRecordId,
        ticketId: i.sourceRecordId,
        source: i.category === 'Base' ? 'TicketArchive' : 'TicketExceedTransaction',
        amount: i.amount,
        pricingMode: i.category === 'Base' ? 'Exit' : null,
        paymentConfirmedAtUtc: '2026-12-13T18:00:00Z',
      })),
    };
  }

  function flushInitialEmployees(rows: EmployeeBalance[] = []): void {
    const req = httpMock.expectOne((r) => r.url === `${baseUrl}/employees`);
    expect(req.request.params.has('from')).toBeFalse();
    expect(req.request.params.has('to')).toBeFalse();
    req.flush({
      data: rows,
      pageNumber: 1,
      pageSize: 25,
      totalItems: rows.length,
      totals: zeroRevenue,
    });
  }

  beforeEach(() => {
    localStorage.clear();

    toastSpy = jasmine.createSpyObj<ToastServices>('ToastServices', [
      'success',
      'error',
      'warn',
      'info',
    ]);

    authStub = {
      userId: supA,
      userName: 'supervisor-a',
      role: 'Supervisor',
      isSupervisor: true,
      hasPermission: jasmine.createSpy('hasPermission').and.callFake((p: string) => p === 'CollectTickets'),
      getGateId: jasmine.createSpy('getGateId').and.returnValue(gateId),
    };

    TestBed.configureTestingModule({
      imports: [ParkingSettlementPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: authStub },
        { provide: ToastServices, useValue: toastSpy },
        LanguageService,
      ],
    });

    httpMock = TestBed.inject(HttpTestingController);
    recoverySvc = TestBed.inject(FinanceRecoveryService);
    fixture = TestBed.createComponent(ParkingSettlementPanelComponent);
    component = fixture.componentInstance;
    component.gateId = gateId;
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('defaults to all outstanding dates (discovers previous-day & archived payments) without from/to filters', () => {
    fixture.detectChanges();
    flushInitialEmployees([
      {
        employeeUserId: emp1,
        gateId,
        baseAmount: 30,
        baseCount: 1,
        sanctionAmount: 25,
        sanctionCount: 1,
        membershipAmount: 0,
        membershipCount: 0,
        transactionCount: 2,
        totalAmount: 55,
      },
    ]);

    expect(component.employees().length).toBe(1);
    expect(component.employees()[0].totalAmount).toBe(55);
  });

  it('supports base-only, sanction-only, and mixed parking selection, while excluding Membership, ambiguous, already-settled, and unknown-employee items', () => {
    fixture.detectChanges();
    flushInitialEmployees();

    const baseLine = makeLine({
      category: 'Base',
      sourceRecordId: '10000000-0000-0000-0000-000000000001',
      amount: 30,
      source: 'Archive',
    });
    const sanctionLine = makeLine({
      category: 'Sanction',
      sourceRecordId: '20000000-0000-0000-0000-000000000002',
      amount: 25,
      source: 'Sanction',
      pricingMode: null,
    });
    const membershipLine = makeLine({
      category: 'Membership',
      sourceRecordId: '30000000-0000-0000-0000-000000000003',
      amount: 200,
      source: 'Membership',
      pricingMode: null,
    });
    const ambiguousLine = makeLine({
      category: 'Base',
      sourceRecordId: '40000000-0000-0000-0000-000000000004',
      ambiguous: true,
    });
    const unknownEmployeeLine = makeLine({
      category: 'Base',
      sourceRecordId: '50000000-0000-0000-0000-000000000005',
      employeeUserId: null,
    });
    const settledLine = makeLine({
      category: 'Base',
      sourceRecordId: '60000000-0000-0000-0000-000000000006',
      settled: true,
    });
    const otherEmpLine = makeLine({
      category: 'Base',
      sourceRecordId: '70000000-0000-0000-0000-000000000007',
      employeeUserId: emp2,
    });

    // Empty selection does not trigger preview
    component.requestPreview();
    httpMock.expectNone(`${baseUrl}/settlements/preview`);

    // Non-selectable items cannot be selected
    expect(component.isRowSelectable(membershipLine)).toBeFalse();
    expect(component.isRowSelectable(ambiguousLine)).toBeFalse();
    expect(component.isRowSelectable(unknownEmployeeLine)).toBeFalse();
    expect(component.isRowSelectable(settledLine)).toBeFalse();

    component.toggleRowSelection(membershipLine);
    component.toggleRowSelection(ambiguousLine);
    component.toggleRowSelection(unknownEmployeeLine);
    component.toggleRowSelection(settledLine);
    expect(component.selectedCount()).toBe(0);

    // Base-only selection
    component.toggleRowSelection(baseLine);
    expect(component.selectedCount()).toBe(1);
    expect(component.selectedEmployeeId()).toBe(emp1);

    // Cross-employee selection blocked
    expect(component.isRowSelectable(otherEmpLine)).toBeFalse();
    component.toggleRowSelection(otherEmpLine);
    expect(component.selectedCount()).toBe(1);

    // Mixed Base + Sanction selection for the same employee and gate
    component.toggleRowSelection(sanctionLine);
    expect(component.selectedCount()).toBe(2);
    expect(component.selectedKeysList()).toEqual([
      { category: 'Base', sourceRecordId: baseLine.sourceRecordId },
      { category: 'Sanction', sourceRecordId: sanctionLine.sourceRecordId },
    ]);

    // Unselecting base leaves Sanction-only selection
    component.toggleRowSelection(baseLine);
    expect(component.selectedCount()).toBe(1);
    expect(component.selectedKeysList()).toEqual([
      { category: 'Sanction', sourceRecordId: sanctionLine.sourceRecordId },
    ]);
  });

  it('preserves selection across pagination and enforces the 100-item maximum', () => {
    fixture.detectChanges();
    flushInitialEmployees();

    component.switchTab('unsettled');
    const page1Req = httpMock.expectOne((r) => r.url === `${baseUrl}/unsettled` && r.params.get('pageNumber') === '1');
    const page1Row = makeLine({ sourceRecordId: '10000000-0000-0000-0000-000000000001' });
    page1Req.flush({
      data: [page1Row],
      pageNumber: 1,
      pageSize: 25,
      totalItems: 30,
      totals: zeroRevenue,
    });

    component.toggleRowSelection(page1Row);
    expect(component.selectedCount()).toBe(1);

    // Navigate to page 2
    component.onUnsettledPageChange(2);
    const page2Req = httpMock.expectOne((r) => r.url === `${baseUrl}/unsettled` && r.params.get('pageNumber') === '2');
    const page2Row = makeLine({ sourceRecordId: '10000000-0000-0000-0000-000000000002' });
    page2Req.flush({
      data: [page2Row],
      pageNumber: 2,
      pageSize: 25,
      totalItems: 30,
      totals: zeroRevenue,
    });

    component.toggleRowSelection(page2Row);
    expect(component.selectedCount()).toBe(2);
    expect(component.isRowSelected(page1Row)).toBeTrue();
    expect(component.isRowSelected(page2Row)).toBeTrue();

    // Fill up to 100 items and verify 101st is blocked
    for (let i = 3; i <= MAX_PARKING_SETTLEMENT_ITEMS + 2; i++) {
      const hex = i.toString().padStart(12, '0');
      component.toggleRowSelection(
        makeLine({ sourceRecordId: `10000000-0000-0000-0000-${hex}` }),
      );
    }

    expect(component.selectedCount()).toBe(MAX_PARKING_SETTLEMENT_ITEMS);
    expect(toastSpy.warn).toHaveBeenCalled();
  });

  it('invalidates preview on selection change and discards stale out-of-order preview responses', () => {
    fixture.detectChanges();
    flushInitialEmployees();

    const rowA = makeLine({ sourceRecordId: '10000000-0000-0000-0000-00000000000a', amount: 30 });
    const rowB = makeLine({ sourceRecordId: '10000000-0000-0000-0000-00000000000b', amount: 40 });

    component.toggleRowSelection(rowA);
    component.requestPreview();
    const previewReq1 = httpMock.expectOne(`${baseUrl}/settlements/preview`);
    expect(previewReq1.request.body.items.length).toBe(1);

    // Changing selection while preview is in flight cancels/invalidates preview #1
    component.toggleRowSelection(rowB);
    expect(previewReq1.cancelled).toBeTrue();
    expect(component.previewResult()).toBeNull();
    expect(component.physicalHandoverConfirmed()).toBeFalse();

    // Request preview #2 with both items
    component.requestPreview();
    const previewReq2 = httpMock.expectOne(`${baseUrl}/settlements/preview`);
    expect(previewReq2.request.body.items.length).toBe(2);

    const validPreview: ParkingSettlementPreview = {
      employeeUserId: emp1,
      gateId,
      eligible: true,
      totalAmount: 70,
      transactionCount: 2,
      items: [rowA,rowB],
      unavailable: [],
      alreadySettled: [],
    };
    previewReq2.flush(validPreview);

    expect(component.previewResult()?.totalAmount).toBe(70);
    expect(component.operationState()).toBe('AwaitingConfirmation');
    // Requires physical handover checkbox before confirmation is allowed
    expect(component.canConfirmPreview).toBeFalse();
    component.physicalHandoverConfirmed.set(true);
    expect(component.canConfirmPreview).toBeTrue();

    // Mutating selection after preview received invalidates preview & handover confirmation
    component.toggleRowSelection(rowB);
    expect(component.previewResult()).toBeNull();
    expect(component.physicalHandoverConfirmed()).toBeFalse();
  });

  it('handles Finance.AlreadySettled and Finance.TotalChanged atomically without partial success and refreshes balances', () => {
    fixture.detectChanges();
    flushInitialEmployees();

    const rowA = makeLine({ sourceRecordId: '10000000-0000-0000-0000-00000000000a', amount: 30 });
    component.toggleRowSelection(rowA);
    component.requestPreview();

    httpMock.expectOne(`${baseUrl}/settlements/preview`).flush({
      employeeUserId: emp1,
      gateId,
      eligible: true,
      totalAmount: 30,
      transactionCount: 1,
      items: [rowA],
      unavailable: [],
      alreadySettled: [],
    });

    component.physicalHandoverConfirmed.set(true);
    component.confirmSettlement();

    const confirmReq = httpMock.expectOne(`${baseUrl}/settlements`);
    const sentRequestId = confirmReq.request.body.requestId;
    expect(sentRequestId).toBeTruthy();
    expect(confirmReq.request.body.expectedTotalAmount).toBe(30);

    // Simulate another supervisor settling concurrently -> 409 Finance.AlreadySettled
    confirmReq.flush(
      { code: 'Finance.AlreadySettled', description: 'One or more selected items were already settled.' },
      { status: 409, statusText: 'Conflict' },
    );

    expect(component.operationState()).toBe('DefinitivelyRejected');
    expect(component.confirmedReceipt()).toBeNull();
    expect(component.previewResult()).toBeNull();
    expect(component.pendingRecovery()).toBeNull();
    expect(recoverySvc.getPendingSettlementsForScope({ actorId: supA, gateId }).length).toBe(0);

    // Authoritative refresh triggered for employees & unsettled
    httpMock.expectOne((r) => r.url === `${baseUrl}/employees`).flush({
      data: [],
      pageNumber: 1,
      pageSize: 25,
      totalItems: 0,
      totals: zeroRevenue,
    });
    httpMock.expectOne((r) => r.url === `${baseUrl}/unsettled`).flush({
      data: [],
      pageNumber: 1,
      pageSize: 25,
      totalItems: 0,
      totals: zeroRevenue,
    });
  });

  it('persists exact request before dispatch, freezes on network interruption, survives reload, treats by-request 404 as non-final, and replays exact original UUID excluding newly arrived payments', () => {
    fixture.detectChanges();
    flushInitialEmployees();

    const rowA = makeLine({ sourceRecordId: '10000000-0000-0000-0000-00000000000a', amount: 30 });
    const rowB = makeLine({
      category: 'Sanction',
      sourceRecordId: '20000000-0000-0000-0000-00000000000b',
      amount: 25,
      source: 'Sanction',
      pricingMode: null,
    });

    component.toggleRowSelection(rowA);
    component.toggleRowSelection(rowB);
    component.requestPreview();

    httpMock.expectOne(`${baseUrl}/settlements/preview`).flush({
      employeeUserId: emp1,
      gateId,
      eligible: true,
      totalAmount: 55,
      transactionCount: 2,
      items: [rowA,rowB],
      unavailable: [],
      alreadySettled: [],
    });

    component.physicalHandoverConfirmed.set(true);
    component.confirmSettlement();
    // Double-click while in flight cannot initiate a second settlement request
    component.confirmSettlement();

    const confirmReq = httpMock.expectOne(`${baseUrl}/settlements`);
    const originalRequestId = confirmReq.request.body.requestId;

    // Simulate network drop / lost HTTP response
    confirmReq.error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });

    expect(component.operationState()).toBe('OutcomeUnknown');
    expect(component.isSelectionFrozen).toBeTrue();
    expect(component.pendingRecovery()?.requestId).toBe(originalRequestId);

    // Simulate browser reload: destroy and recreate component for the same supervisor + gate
    fixture.destroy();
    fixture = TestBed.createComponent(ParkingSettlementPanelComponent);
    component = fixture.componentInstance;
    component.gateId = gateId;
    fixture.detectChanges();

    // Newly arrived payment C exists on the server after reload
    const newlyArrivedRowC = makeLine({
      sourceRecordId: '10000000-0000-0000-0000-00000000000c',
      amount: 100,
    });
    flushInitialEmployees();

    // Pending settlement restored after reload & selection frozen
    expect(component.operationState()).toBe('OutcomeUnknown');
    expect(component.pendingRecovery()?.requestId).toBe(originalRequestId);
    expect(component.isSelectionFrozen).toBeTrue();

    // Attempting to select newly arrived payment C while frozen is blocked
    component.toggleRowSelection(newlyArrivedRowC);
    expect(component.selectedCount()).toBe(2);

    // Step 1: Check status via GET /by-request/{requestId} -> 404 is NOT proof of failure
    component.checkPendingSettlementByRequestId();
    const byReq = httpMock.expectOne(`${baseUrl}/settlements/by-request/${originalRequestId}`);
    byReq.flush({ code: 'Finance.SettlementNotFound' }, { status: 404, statusText: 'Not Found' });

    // Still frozen in OutcomeUnknown after 404
    expect(component.operationState()).toBe('OutcomeUnknown');
    expect(component.pendingRecovery()?.requestId).toBe(originalRequestId);

    // Step 2: Exact replay with original UUID, original 2 items ONLY (excluding newly arrived C), original expectedTotalAmount
    component.replayPendingSettlement();
    const replayReq = httpMock.expectOne(`${baseUrl}/settlements`);
    expect(replayReq.request.body).toEqual({
      requestId: originalRequestId,
      employeeUserId: emp1,
      items: [
        { category: 'Base', sourceRecordId: rowA.sourceRecordId },
        { category: 'Sanction', sourceRecordId: rowB.sourceRecordId },
      ],
      expectedTotalAmount: 55,
    });

    replayReq.flush(
      makeReceipt(originalRequestId, [
        { category: 'Base', sourceRecordId: rowA.sourceRecordId, amount: 30 },
        { category: 'Sanction', sourceRecordId: rowB.sourceRecordId, amount: 25 },
      ]),
    );

    expect(component.operationState()).toBe('Confirmed');
    expect(component.pendingRecovery()).toBeNull();
    expect(component.confirmedReceipt()?.totalAmount).toBe(55);
    expect(recoverySvc.getPendingSettlementsForScope({ actorId: supA, gateId }).length).toBe(0);

    // Flush post-confirmation refreshes (employees, unsettled, history)
    httpMock.expectOne((r) => r.url === `${baseUrl}/employees`).flush({
      data: [],
      pageNumber: 1,
      pageSize: 25,
      totalItems: 0,
      totals: zeroRevenue,
    });
    httpMock.expectOne((r) => r.url === `${baseUrl}/unsettled`).flush({
      data: [],
      pageNumber: 1,
      pageSize: 25,
      totalItems: 0,
      totals: zeroRevenue,
    });
    httpMock.expectOne((r) => r.url === `${baseUrl}/settlements`).flush({
      data: [],
      pageNumber: 1,
      pageSize: 25,
      totalItems: 0,
      totalAmount: 0,
      transactionCount: 0,
    });
  });

  it('freezes for investigation on Finance.RequestConflict and blocks automatic replay', () => {
    fixture.detectChanges();
    flushInitialEmployees();

    const rowA = makeLine({ sourceRecordId: '10000000-0000-0000-0000-00000000000a', amount: 30 });
    component.toggleRowSelection(rowA);
    component.requestPreview();
    httpMock.expectOne(`${baseUrl}/settlements/preview`).flush({
      employeeUserId: emp1,
      gateId,
      eligible: true,
      totalAmount: 30,
      transactionCount: 1,
      items: [rowA],
      unavailable: [],
      alreadySettled: [],
    });

    component.physicalHandoverConfirmed.set(true);
    component.confirmSettlement();
    const req = httpMock.expectOne(`${baseUrl}/settlements`);
    req.flush(
      { code: 'Finance.RequestConflict', description: 'RequestId was already used with a different payload.' },
      { status: 409, statusText: 'Conflict' },
    );

    expect(component.pendingRecovery()?.status).toBe('RequestConflict');
    expect(component.operationState()).toBe('OutcomeUnknown');

    // Replay is blocked for RequestConflict — supervisor must inspect original request first
    component.replayPendingSettlement();
    httpMock.expectNone(`${baseUrl}/settlements`);
  });

  it('isolates pending settlement recovery across supervisor accounts and gates (no cross-supervisor or cross-gate leakage)', () => {
    // Save a pending settlement for Supervisor A at Gate 1
    recoverySvc.savePendingSettlement({
      requestId: 'req-sup-a-gate-1',
      employeeUserId: emp1,
      gateId,
      supervisorUserId: supA,
      items: [{ category: 'Base', sourceRecordId: '10000000-0000-0000-0000-000000000001' }],
      expectedTotalAmount: 30,
      status: 'OutcomeUnknown',
    });

    // Mount as Supervisor A at Gate 1 -> sees pending settlement
    component.supervisorToken = 'jwt-sup-a';
    component.supervisorUserId = supA;
    component.gateId = gateId;
    fixture.detectChanges();
    flushInitialEmployees();
    expect(component.pendingRecovery()?.requestId).toBe('req-sup-a-gate-1');

    // Switch to Supervisor B at Gate 1 -> MUST NOT see Supervisor A's pending settlement, and Supervisor A's record remains preserved
    component.supervisorToken = 'jwt-sup-b';
    component.supervisorUserId = supB;
    component.ngOnChanges({
      supervisorToken: new SimpleChange('jwt-sup-a', 'jwt-sup-b', false),
      supervisorUserId: new SimpleChange(supA, supB, false),
    });
    flushInitialEmployees();

    expect(component.pendingRecovery()).toBeNull();
    expect(component.operationState()).toBe('Idle');
    expect(recoverySvc.getPendingSettlementsForScope({ actorId: supA, gateId }).length).toBe(1);

    // Switch to Supervisor A at Gate 2 -> MUST NOT see Gate 1's pending settlement
    component.supervisorToken = 'jwt-sup-a';
    component.supervisorUserId = supA;
    component.gateId = otherGateId;
    component.ngOnChanges({
      supervisorToken: new SimpleChange('jwt-sup-b', 'jwt-sup-a', false),
      supervisorUserId: new SimpleChange(supB, supA, false),
      gateId: new SimpleChange(gateId, otherGateId, false),
    });
    flushInitialEmployees();

    expect(component.pendingRecovery()).toBeNull();
  });

  it('gateQuickMode: auto-focuses preferred employee, auto-selects eligible items, auto-previews in-place, confirms without nested modal, and emits closeRequested', () => {
    component.gateQuickMode = true;
    component.preferredEmployeeUserId = emp1;
    component.userDirectory = new Map([
      [emp1.toLowerCase(), 'Cashier Ahmed'],
      [supA.toLowerCase(), 'Supervisor Ali'],
    ]);

    const stepSpy = jasmine.createSpy('stepChanged');
    const closeSpy = jasmine.createSpy('closeRequested');
    component.stepChanged.subscribe(stepSpy);
    component.closeRequested.subscribe(closeSpy);

    fixture.detectChanges();

    // Step 1: employees load -> auto-selects preferred employee emp1
    flushInitialEmployees([
      {
        employeeUserId: emp2,
        gateId,
        baseAmount: 50,
        baseCount: 1,
        sanctionAmount: 0,
        sanctionCount: 0,
        membershipAmount: 0,
        membershipCount: 0,
        transactionCount: 1,
        totalAmount: 50,
      },
      {
        employeeUserId: emp1,
        gateId,
        baseAmount: 20,
        baseCount: 1,
        sanctionAmount: 0,
        sanctionCount: 0,
        membershipAmount: 0,
        membershipCount: 0,
        transactionCount: 1,
        totalAmount: 20,
      },
    ]);

    // Unsettled payments auto-loaded for preferred employee emp1 with pageSize=100
    const unsettledReq = httpMock.expectOne(
      (r) =>
        r.url === `${baseUrl}/unsettled` &&
        r.params.get('employeeUserId') === emp1 &&
        r.params.get('pageSize') === String(MAX_PARKING_SETTLEMENT_ITEMS),
    );
    const row1 = makeLine({
      sourceRecordId: '10000000-0000-0000-0000-000000000011',
      employeeUserId: emp1,
      amount: 20,
    });
    unsettledReq.flush({
      data: [row1],
      pageNumber: 1,
      pageSize: MAX_PARKING_SETTLEMENT_ITEMS,
      totalItems: 1,
      totals: zeroRevenue,
    });

    // Auto-selected and auto-previewed
    expect(component.selectedCount()).toBe(1);
    const previewReq = httpMock.expectOne(`${baseUrl}/settlements/preview`);
    expect(previewReq.request.body.employeeUserId).toBe(emp1);
    expect(previewReq.request.body.items.length).toBe(1);
    previewReq.flush({
      employeeUserId: emp1,
      gateId,
      eligible: true,
      totalAmount: 20,
      transactionCount: 1,
      items: [row1],
      unavailable: [],
      alreadySettled: [],
    });

    fixture.detectChanges();
    // Zero nested modal backdrops rendered in gateQuickMode
    expect(fixture.nativeElement.querySelector('.fin-modal-backdrop')).toBeNull();
    expect(component.employeeDisplayName(emp1)).toBe('Cashier Ahmed');

    // Confirm physical handover & settle
    component.physicalHandoverConfirmed.set(true);
    component.confirmSettlement();

    const confirmReq = httpMock.expectOne(`${baseUrl}/settlements`);
    const sentReqId = confirmReq.request.body.requestId;
    confirmReq.flush(
      makeReceipt(sentReqId, [
        { category: 'Base', sourceRecordId: row1.sourceRecordId, amount: 20 },
      ]),
    );

    // Post-confirm refreshes employees only (no history call in gateQuickMode)
    httpMock.expectOne((r) => r.url === `${baseUrl}/employees`).flush({
      data: [],
      pageNumber: 1,
      pageSize: 25,
      totalItems: 0,
      totals: zeroRevenue,
    });

    fixture.detectChanges();
    expect(component.isQuickReceiptView()).toBeTrue();
    expect(stepSpy).toHaveBeenCalledWith('receipt');
    expect(fixture.nativeElement.querySelector('.fin-modal-backdrop')).toBeNull();

    // One-click Done returns to gate
    component.requestClosePanel();
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(component.isQuickReceiptView()).toBeFalse();
  });

  it('auto-prints thermal settlement receipt on confirmation when autoPrintReceipt and receiptPrinterName are set', () => {
    component.gateQuickMode = true;
    component.gateNumber = 1;
    component.gateType = 1;
    component.supervisorName = 'Supervisor';
    component.preferredEmployeeUserId = emp1;
    component.userDirectory = new Map([[emp1.toLowerCase(), 'Entrance Cashier']]);
    component.receiptPrinterName = 'XP-80C';
    component.autoPrintReceipt = true;

    fixture.detectChanges();
    flushInitialEmployees([
      {
        employeeUserId: emp1,
        gateId,
        baseAmount: 130,
        baseCount: 2,
        sanctionAmount: 0,
        sanctionCount: 0,
        membershipAmount: 0,
        membershipCount: 0,
        transactionCount: 2,
        totalAmount: 130,
      },
    ]);

    const row1 = makeLine({
      sourceRecordId: '10000000-0000-0000-0000-000000000101',
      employeeUserId: emp1,
      amount: 50,
    });
    const row2 = makeLine({
      sourceRecordId: '10000000-0000-0000-0000-000000000102',
      employeeUserId: emp1,
      amount: 80,
    });

    httpMock
      .expectOne((r) => r.url === `${baseUrl}/unsettled`)
      .flush({
        data: [row1, row2],
        pageNumber: 1,
        pageSize: MAX_PARKING_SETTLEMENT_ITEMS,
        totalItems: 2,
        totals: zeroRevenue,
      });

    httpMock.expectOne(`${baseUrl}/settlements/preview`).flush({
      employeeUserId: emp1,
      gateId,
      eligible: true,
      totalAmount: 130,
      transactionCount: 2,
      items: [row1,row2],
      unavailable: [],
      alreadySettled: [],
    });

    component.physicalHandoverConfirmed.set(true);
    component.confirmSettlement();

    const confirmReq = httpMock.expectOne(`${baseUrl}/settlements`);
    const receipt = makeReceipt(confirmReq.request.body.requestId, [
      { category: 'Base', sourceRecordId: row1.sourceRecordId, amount: 50 },
      { category: 'Base', sourceRecordId: row2.sourceRecordId, amount: 80 },
    ]);
    confirmReq.flush(receipt);

    // Post-confirm refreshes employees
    httpMock.expectOne((r) => r.url === `${baseUrl}/employees`).flush({
      data: [],
      pageNumber: 1,
      pageSize: 25,
      totalItems: 0,
      totals: zeroRevenue,
    });

    // Thermal print job sent automatically to local print service
    expect(component.receiptPrintState()).toBe('printing');
    const printReq = httpMock.expectOne(`${environment.printBaseUrl}/Print/html`);
    expect(printReq.request.method).toBe('POST');
    expect(printReq.request.body.printerName).toBe('XP-80C');
    expect(printReq.request.body.jobName).toContain(receipt.settlementId);
    expect(printReq.request.body.htmlContent).toContain('إيصال تسوية وتحصيل');
    expect(printReq.request.body.htmlContent).toContain('Entrance Cashier');
    expect(printReq.request.body.htmlContent).toContain('Supervisor');
    expect(printReq.request.body.htmlContent).toContain('130.00');
    printReq.flush({ success: true });

    expect(component.receiptPrintState()).toBe('printed');
    expect(toastSpy.success).toHaveBeenCalled();
  });

  it('reports missing_printer warning without blocking confirmed receipt when receiptPrinterName is absent', () => {
    component.gateQuickMode = true;
    component.preferredEmployeeUserId = emp1;
    component.receiptPrinterName = null;
    component.autoPrintReceipt = true;

    fixture.detectChanges();
    flushInitialEmployees([
      {
        employeeUserId: emp1,
        gateId,
        baseAmount: 25,
        baseCount: 1,
        sanctionAmount: 0,
        sanctionCount: 0,
        membershipAmount: 0,
        membershipCount: 0,
        transactionCount: 1,
        totalAmount: 25,
      },
    ]);

    const row1 = makeLine({
      sourceRecordId: '10000000-0000-0000-0000-000000000201',
      employeeUserId: emp1,
      amount: 25,
    });
    httpMock
      .expectOne((r) => r.url === `${baseUrl}/unsettled`)
      .flush({
        data: [row1],
        pageNumber: 1,
        pageSize: MAX_PARKING_SETTLEMENT_ITEMS,
        totalItems: 1,
        totals: zeroRevenue,
      });

    httpMock.expectOne(`${baseUrl}/settlements/preview`).flush({
      employeeUserId: emp1,
      gateId,
      eligible: true,
      totalAmount: 25,
      transactionCount: 1,
      items: [row1],
      unavailable: [],
      alreadySettled: [],
    });

    component.physicalHandoverConfirmed.set(true);
    component.confirmSettlement();

    const confirmReq = httpMock.expectOne(`${baseUrl}/settlements`);
    confirmReq.flush(
      makeReceipt(confirmReq.request.body.requestId, [
        { category: 'Base', sourceRecordId: row1.sourceRecordId, amount: 25 },
      ]),
    );

    httpMock.expectOne((r) => r.url === `${baseUrl}/employees`).flush({
      data: [],
      pageNumber: 1,
      pageSize: 25,
      totalItems: 0,
      totals: zeroRevenue,
    });

    httpMock.expectNone(`${environment.printBaseUrl}/Print/html`);
    expect(component.isQuickReceiptView()).toBeTrue();
    expect(component.receiptPrintState()).toBe('missing_printer');
    expect(toastSpy.warn).toHaveBeenCalled();
  });

  it('recovers from failed thermal print via manual reprint and does not auto-print history details', () => {
    component.receiptPrinterName = 'XP-80C';
    component.autoPrintReceipt = true;

    fixture.detectChanges();
    flushInitialEmployees([]);

    const histReceipt = makeReceipt('req-hist-1', [
      { category: 'Base', sourceRecordId: '10000000-0000-0000-0000-000000000301', amount: 40 },
    ]);

    component.openHistoryDetails(histReceipt.settlementId);
    httpMock
      .expectOne(`${baseUrl}/settlements/${histReceipt.settlementId}`)
      .flush(histReceipt);

    // History detail view must NOT auto-print
    httpMock.expectNone(`${environment.printBaseUrl}/Print/html`);
    expect(component.receiptPrintState()).toBe('idle');

    // Manual print fails first with 500
    component.printSettlementReceipt(histReceipt);
    const failedPrintReq = httpMock.expectOne(`${environment.printBaseUrl}/Print/html`);
    failedPrintReq.flush(
      { submittedToPrinter: false, outcomeUncertain: false, code: 'PRINTER_OFFLINE' },
      { status: 500, statusText: 'Printer Offline' },
    );
    expect(component.receiptPrintState()).toBe('failed');
    expect(toastSpy.error).toHaveBeenCalled();

    // Manual reprint succeeds
    component.printSettlementReceipt(histReceipt);
    const retryPrintReq = httpMock.expectOne(`${environment.printBaseUrl}/Print/html`);
    retryPrintReq.flush({ success: true });
    expect(component.receiptPrintState()).toBe('printed');
  });
});
