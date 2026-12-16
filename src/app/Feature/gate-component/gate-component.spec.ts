import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { GateComponent } from './gate-component';
import { LanguageService } from '../../Services/i18n/language-service';

describe('GateComponent', () => {
  const gates = [
    { gateId: 'a', gateName: 'A', gateType: 1 },
    { gateId: 'b', gateName: 'B', gateType: 2 },
  ];
  function setup(role = 'EntranceCashier') {
    sessionStorage.setItem('auth_user', JSON.stringify({ role }));
    sessionStorage.setItem('auth_token', 'login');
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.inject(LanguageService).set('en');
    const fixture = TestBed.createComponent(GateComponent);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((r) => r.url.endsWith('/Gate/GetAll')).flush(gates);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, http };
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  it('should create and filter entrance gates', () => {
    expect(setup().component.groups).toEqual([{ key: 'entry', gates: [gates[0]] }]);
  });

  it('filters exit gates and resets loading after a concurrent update and failed refresh', () => {
    const { component, http } = setup('ExitCashier');
    expect(component.groups[0].gates).toEqual([gates[1]]);
    component.selectGate(gates[1]);
    http
      .expectOne((r) => r.url.endsWith('/CheckGate'))
      .flush(
        { errors: [{ code: 'Gate.ConcurrencyConflict' }] },
        { status: 409, statusText: 'Conflict' },
      );
    http.expectOne((r) => r.url.endsWith('/Gate/GetAll')).error(new ProgressEvent('offline'));
    expect(component.loading).toBeFalse();
    expect(component.selectedGateId).toBe('');
  });

  for (const owner of [null, { displayName: '<b>Cashier A</b>' }]) {
    for (const time of [null, '2026-12-16T09:00:00Z']) {
      it(`renders independent Cairo occupancy fields owner=${!!owner} time=${!!time}`, () => {
        const { fixture, component, http } = setup();
        component.selectGate(gates[0]);
        component.selectGate(gates[0]);
        http
          .expectOne((r) => r.url.endsWith('/CheckGate'))
          .flush(
            {
              errors: [{ code: 'Gate.Occupied' }],
              gateNumber: 7,
              occupiedBy: owner,
              occupiedSinceUtc: time,
            },
            { status: 409, statusText: 'Conflict' },
          );
        fixture.detectChanges();
        const alert = fixture.nativeElement.querySelector('[role=alert]');
        expect(alert.textContent).toContain('Gate 7');
        expect(alert.textContent.includes('<b>Cashier A</b>')).toBe(!!owner);
        expect(alert.textContent.includes('11:00')).toBe(!!time);
        expect(alert.querySelector('b')).toBeNull();
        component.selectGate(gates[0]);
        expect(component.message).toBe('');
        http
          .expectOne((r) => r.url.endsWith('/CheckGate'))
          .flush(
            {
              errors: [{ code: 'Gate.RoleMismatch' }],
            },
            { status: 403, statusText: 'Forbidden' },
          );
        expect(component.message).toContain('role');
        expect(sessionStorage.getItem('auth_token')).toBe('login');
      });
    }
  }

  it('offers same-gate recovery and keeps assignments separate', () => {
    const { component, http } = setup();
    for (const code of ['Gate.UserAlreadyOccupiesAnotherGate', 'Gate.Assigned']) {
      component.selectGate(gates[0]);
      http
        .expectOne((r) => r.url.endsWith('/CheckGate'))
        .flush(
          {
            gateId: 'a',
            gateNumber: 3,
            errors: [{ code }],
          },
          { status: 409, statusText: 'Conflict' },
        );
      if (code === 'Gate.Assigned') expect(component.message).toContain('assigned');
      else {
        expect(component.message).toContain('3');
        expect(component.existingGate).toEqual(gates[0]);
      }
    }
  });
});
