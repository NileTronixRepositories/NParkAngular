import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { EMPTY, Subject } from 'rxjs';

import { AuthService } from '../../Services/Auth/auth-service';
import { ShellComponent } from './shell-component';

describe('ShellComponent', () => {
  let component: ShellComponent;
  let fixture: ComponentFixture<ShellComponent>;
  let currentRole: string | null = 'Supervisor';
  let sessionChanged$: Subject<void>;

  const createAuthMock = () => ({
    get role(): string | null {
      return currentRole;
    },
    get canAccessMembershipSettlement(): boolean {
      return currentRole === 'Supervisor';
    },
    get canAccessParkingSettlement(): boolean {
      return currentRole === 'Supervisor';
    },
    get canAccessFinanceReconciliation(): boolean {
      return currentRole === 'Admin';
    },
    hasGateScope: () => false,
    getGateData: () => null,
    logout: () => EMPTY,
    sessionChanged$: sessionChanged$.asObservable(),
  });

  beforeEach(async () => {
    currentRole = 'Supervisor';
    sessionChanged$ = new Subject<void>();

    await TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: createAuthMock() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ShellComponent);
    component = fixture.componentInstance;
    // Force desktop width so sidebar starts expanded for roles that can toggle
    (component as unknown as { viewportWidth: { set: (v: number) => void } }).viewportWidth.set(
      1440,
    );
    component.sidebarCollapsed.set(false);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('allows Supervisor to open and close the desktop sidebar via the toggle button', () => {
    const toggleBtn = fixture.nativeElement.querySelector(
      '.sidebar-toggle',
    ) as HTMLButtonElement | null;
    const aside = fixture.nativeElement.querySelector('.app-sidebar') as HTMLElement | null;

    expect(toggleBtn).withContext('Supervisor should see sidebar toggle button').not.toBeNull();
    expect(component.effectiveSidebarCollapsed()).toBeFalse();
    expect(aside?.classList.contains('collapsed')).toBeFalse();

    toggleBtn!.click();
    fixture.detectChanges();

    expect(component.effectiveSidebarCollapsed()).toBeTrue();
    expect(aside?.classList.contains('collapsed')).toBeTrue();

    toggleBtn!.click();
    fixture.detectChanges();

    expect(component.effectiveSidebarCollapsed()).toBeFalse();
    expect(aside?.classList.contains('collapsed')).toBeFalse();
  });

  it('keeps EntranceCashier sidebar collapsed without a desktop toggle button', () => {
    currentRole = 'EntranceCashier';
    sessionChanged$.next();
    fixture.detectChanges();

    const toggleBtn = fixture.nativeElement.querySelector(
      '.sidebar-toggle',
    ) as HTMLButtonElement | null;
    expect(toggleBtn).toBeNull();
    expect(component.effectiveSidebarCollapsed()).toBeTrue();

    component.toggleSidebar();
    fixture.detectChanges();

    expect(component.effectiveSidebarCollapsed()).toBeTrue();
  });
});
