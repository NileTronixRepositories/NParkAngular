import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  Output,
  computed,
  inject,
  signal,
  HostListener,
  ElementRef,
} from '@angular/core';
import { NavigationEnd, Router, RouterModule } from '@angular/router';

import { Subscription } from 'rxjs';

import { LanguageService, AppLang } from '../../Services/i18n/language-service';
import { AuthService } from '../../Services/Auth/auth-service';
import { ToastServices } from '../../Services/Toster/toast-services';

@Component({
  selector: 'app-sidebar-component',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './sidebar-component.html',
  styleUrl: './sidebar-component.css',
})
export class SidebarComponent implements OnDestroy {
  @Input() collapsed = false;
  @Input() isMobile = false;
  @Input() mobileOpen = false;
  @Output() toggle = new EventEmitter<void>();
  @Output() closeMobile = new EventEmitter<void>();

  private router = inject(Router);
  public i18n = inject(LanguageService);
  private auth = inject(AuthService);
  private el = inject(ElementRef);
  private toast = inject(ToastServices);

  private dict: Record<AppLang, Record<string, string>> = {
    ar: {
      overview: 'نظرة عامة',
      vehiclesInside: 'المركبات بالداخل',
      parking: 'المواقف',
      gate: 'بوابات',
      entryGate: 'بوابة الدخول',
      exitGate: 'بوابة الخروج',
      visitor: 'الزائر',
      altaeriffa: 'التعريفة',
      subscription: 'الاشتراك',
      management: 'الإدارة',
      users: 'المستخدمون',
      configuration: 'الإعدادات',
      sanction: 'الغرامات',
      reports: 'التقارير',
      userRoleReports: 'تقرير المستخدمين',
      parkingGuidanceDiagram: 'مخطط توجيه المواقف',
      dashboard: 'لوحة التحكم',
      welcome: 'مرحبًا بعودتك',
      version: 'إصدار',
      toggleSubmenu: 'تبديل القائمة الفرعية',
      brand: 'إن بارك',
      langButton: 'English',
      logout: 'تسجيل الخروج',
      gateSelection: 'اختيار البوابة',
      workspaceSelection: 'اختر نوع العمل',
      membershipCollection: 'تحصيل اشتراكات المكتب',
      gateMembershipCollection: 'تحصيل اشتراكات البوابة',
      parkingSettlement: 'تسوية خزينة البوابة',
      supervisorReports: 'تقارير المشرف',
      financeReconciliation: 'المراجعة والمطابقة المالية',
      expandSidebar: 'توسيع القائمة',
      collapseSidebar: 'طي القائمة',
      closeMenu: 'إغلاق القائمة',
    },
    en: {
      overview: 'Overview',
      vehiclesInside: 'Vehicles Inside',
      parking: 'Parking',
      gate: 'Gate',
      entryGate: 'Entry Gate',
      exitGate: 'Exit Gate',
      visitor: 'Visitor',
      altaeriffa: 'Altaeriffa',
      subscription: 'Subscription',
      management: 'Management',
      users: 'Users',
      configuration: 'Configuration',
      sanction: 'Fines',
      reports: 'Reports',
      userRoleReports: 'User Reports',
      parkingGuidanceDiagram: 'Parking Guidance Diagram',
      dashboard: 'Dashboard',
      welcome: 'Welcome back',
      version: 'v',
      toggleSubmenu: 'Toggle submenu',
      brand: 'NPark',
      langButton: 'العربية',
      logout: 'Logout',
      gateSelection: 'Gate Selection',
      workspaceSelection: 'Select Workspace',
      membershipCollection: 'Office Membership Collection',
      gateMembershipCollection: 'Gate Membership Collection',
      parkingSettlement: 'Gate Cash Settlement',
      supervisorReports: 'Supervisor Reports',
      financeReconciliation: 'Financial Reconciliation',
      expandSidebar: 'Expand sidebar',
      collapseSidebar: 'Collapse sidebar',
      closeMenu: 'Close menu',
    },
  };

  t = (key: string) => this.i18n.translate(this.dict, key);
  dir = computed(() => this.i18n.dir());
  isRTL = computed(() => this.i18n.isRTL());

  gateOpen = false;
  private gateHoverTimer?: ReturnType<typeof setTimeout>;
  private sub?: Subscription;

  constructor() {
    this.sub = this.router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) this.gateOpen = false;
    });
  }

  // ===== Roles helpers =====
  get role(): string | null {
    return this.auth.role;
  }

  get canViewDashboard():boolean { return this.auth.canViewDashboard; }
  get canReadSettings():boolean {return this.isAdmin && this.auth.hasPermission('Read');}

  get isAdmin(): boolean {
    return this.role === 'Admin';
  }

  get isEntranceCashier(): boolean {
    return this.role === 'EntranceCashier';
  }

  get isExitCashier(): boolean {
    return this.role === 'ExitCashier';
  }

  get isSupervisor(): boolean {
    return this.role === 'Supervisor';
  }

  get canToggleDesktop(): boolean {
    return this.isAdmin || this.isSupervisor;
  }

  get canAccessMembershipSettlement(): boolean {
    return this.auth.canAccessMembershipSettlement;
  }

  get canAccessOfficeMembershipSettlement(): boolean {
    return this.auth.canAccessOfficeMembershipSettlement;
  }

  get canAccessGateMembershipSettlement(): boolean {
    return this.auth.canAccessGateMembershipSettlement;
  }

  get canAccessGateMonitoring(): boolean {
    return this.auth.canAccessGateMonitoring;
  }

  get canAccessParkingSettlement(): boolean {
    return this.auth.canAccessUnifiedGateSettlement;
  }

  get canAccessUnifiedGateSettlement(): boolean {
    return this.auth.canAccessUnifiedGateSettlement;
  }

  get canAccessMemberships(): boolean {
    return this.auth.canAccessMembershipManagement;
  }

  get canAccessSupervisorReports(): boolean {
    return this.auth.canAccessSupervisorReports;
  }

  get canAccessFinanceReconciliation(): boolean {
    return this.auth.canAccessFinanceReconciliation;
  }

  get hasGateScope(): boolean {
    return this.auth.hasGateScope();
  }

  get isRegistrationRoute(): boolean {
    return this.router.url.startsWith('/registration');
  }

  get showGateSessionActions(): boolean {
    return (
      !this.isAdmin &&
      (this.isEntryRoute ||
        this.isExitRoute ||
        (this.isEntranceCashier && this.isRegistrationRoute))
    );
  }

  toggleGate() {
    clearTimeout(this.gateHoverTimer);
    this.gateOpen = !this.gateOpen;
  }

  onGateMouseEnter(): void {
    if (!this.collapsed || this.isMobile) return;
    clearTimeout(this.gateHoverTimer);
    this.gateOpen = true;
  }

  onGateMouseLeave(): void {
    if (!this.collapsed || this.isMobile) return;
    clearTimeout(this.gateHoverTimer);
    this.gateHoverTimer = setTimeout(() => {
      this.gateOpen = false;
    }, 120);
  }

  onToggle() {
    this.toggle.emit();
  }

  switchLang(): void {
    this.i18n.toggle();
  }

  logout(): void {
    this.auth.logout().subscribe();
  }

  @HostListener('document:click', ['$event'])
  onClick(event: MouseEvent) {
    if (this.collapsed && this.gateOpen) {
      const clickedInside = this.el.nativeElement.contains(event.target);
      if (!clickedInside) {
        this.gateOpen = false;
      }
    }
  }

  // ====== Gate Navigation with Check ======
  get isEntryRoute(): boolean {
    return this.router.url.startsWith('/tickets/entry');
  }

  get isExitRoute(): boolean {
    return this.router.url.startsWith('/tickets/exit');
  }

  onEntryGateClick(): void {
    if (this.isSupervisor && !this.canAccessGateMonitoring) {
      this.toast.error(
        this.i18n.current === 'ar'
          ? 'ليس لديك صلاحية GetTickets لمتابعة بوابة الدخول.'
          : 'You do not have GetTickets permission to monitor entrance gates.',
      );
      this.gateOpen = false;
      return;
    }
    const gateData = this.auth.getGateData();
    if (!gateData || gateData.gateType !== 1) {
      this.toast.warn(
        this.i18n.current === 'ar'
          ? 'يرجى اختيار بوابة دخول أولاً'
          : 'Please select an entrance gate first',
      );
      this.router.navigate(['/gate-selection']);
      this.gateOpen = false;
      return;
    }
    this.router.navigate(['/tickets/entry']);
    this.gateOpen = false;
  }

  onRegistrationClick(): void {
    if (this.isAdmin) {
      this.router.navigate(['/registration']);
      return;
    }
    const gateData = this.auth.getGateData();
    if (!this.auth.hasGateScope() || !gateData || Number(gateData.gateType) !== 1) {
      this.toast.warn(
        this.i18n.current === 'ar'
          ? 'يرجى اختيار بوابة دخول نشطة قبل إدارة الاشتراكات'
          : 'Please select an active entrance gate before managing memberships',
      );
      this.router.navigate(['/gate-selection'], {
        queryParams: { returnUrl: '/registration' },
      });
      return;
    }
    this.router.navigate(['/registration']);
  }

  onExitGateClick(): void {
    if (this.isSupervisor && !this.canAccessGateMonitoring) {
      this.toast.error(
        this.i18n.current === 'ar'
          ? 'ليس لديك صلاحية GetTickets لمتابعة بوابة الخروج.'
          : 'You do not have GetTickets permission to monitor exit gates.',
      );
      this.gateOpen = false;
      return;
    }
    const gateData = this.auth.getGateData();
    if (!gateData || gateData.gateType !== 2) {
      this.toast.warn(
        this.i18n.current === 'ar'
          ? 'يرجى اختيار بوابة خروج أولاً'
          : 'Please select an exit gate first',
      );
      this.router.navigate(['/gate-selection']);
      this.gateOpen = false;
      return;
    }
    this.router.navigate(['/tickets/exit']);
    this.gateOpen = false;
  }

  ngOnDestroy(): void {
    clearTimeout(this.gateHoverTimer);
    this.sub?.unsubscribe();
  }
}
