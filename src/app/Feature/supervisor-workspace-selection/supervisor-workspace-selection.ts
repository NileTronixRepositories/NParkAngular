import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../Services/Auth/auth-service';
import { LanguageService } from '../../Services/i18n/language-service';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { ToastServices } from '../../Services/Toster/toast-services';

@Component({
  selector: 'app-supervisor-workspace-selection',
  standalone: true,
  imports: [CommonModule, TranslatePipePipe],
  templateUrl: './supervisor-workspace-selection.html',
  styleUrl: './supervisor-workspace-selection.css',
  providers: [
    {
      provide: I18N_DICT,
      useValue: <I18nDict>{
        ar: {
          pageTitle: 'اختر نوع العمل',
          pageSubtitle: 'اختر مساحة العمل المناسبة لمهامك الحالية كمشرف',
          supervisorLabel: 'المشرف',
          permissionsLabel: 'الصلاحيات المتاحة',
          permGetTickets: 'متابعة التذاكر والبوابات',
          permCollectTickets: 'تحصيل العهد والتسويات',
          permSettleMemberships: 'تسوية إيرادات الاشتراكات',
          noPermissionsAssigned: 'لا توجد صلاحيات مفعّلة لهذا الحساب',
          logoutBtn: 'تسجيل الخروج',
          sessionGateless: 'جلسة مكتب (بدون بوابة)',
          sessionGateScoped: 'جلسة مرتبطة ببوابة',
          gateOpsTitle: 'إدارة وتسوية خزينة البوابة',
          gateOpsDesc: 'إدارة عمليات البوابات وتسوية كامل خزينة البوابة (التذاكر والغرامات والاشتراكات) في عملية واحدة.',
          gateOpsCta: 'متابعة إلى اختيار البوابة',
          gateOpsNote: 'يتطلب اختيار بوابة وتفعيل جلسة البوابة',
          gateOpsNoPermMsg:
            'لا يمتلك حسابك صلاحيات عمليات البوابات (GetTickets أو CollectTickets + SettleMemberships).',
          membershipColTitle: 'تحصيل اشتراكات المكتب',
          membershipColDesc: 'مراجعة وتحصيل دفعات اشتراكات المكتب المستلمة خارج البوابات في جلسة مكتب مستقلة.',
          membershipColCta: 'فتح تحصيل اشتراكات المكتب',
          gateMembershipColCta: 'فتح التسوية الموحدة للبوابة الحالية',
          membershipColNote: 'لا يتطلب اختيار بوابة — يستخدم جلسة المكتب الحالية',
          membershipGateNote: 'مدفوعات البوابة تُسوّى ضمن التسوية الموحدة — لتحصيل اشتراكات المكتب أعد تسجيل الدخول',
          noPermissionBadge: 'صلاحية غير متوفرة',
          noPermissionMsg:
            'لا يمتلك حسابك صلاحية (SettleMemberships) لتحصيل إيرادات الاشتراكات. إذا تم منحك الصلاحية مؤخراً، يرجى تسجيل الخروج وإعادة تسجيل الدخول.',
          reauthBannerTitle: 'يلزم إعادة تسجيل الدخول للعمل في تحصيل الاشتراكات',
          reauthBannerMsg:
            'أنت تستخدم حالياً جلسة مرتبطة ببوابة. للوصول إلى تحصيل إيرادات الاشتراكات بالمكتب، يرجى تسجيل الخروج وإعادة تسجيل الدخول للحصول على جلسة مكتب صالحة بدون بوابة.',
          reauthBtn: 'تسجيل الخروج وإعادة تسجيل الدخول',
          reauthenticating: 'جارٍ تسجيل الخروج...',
        },
        en: {
          pageTitle: 'Select Workspace',
          pageSubtitle: 'Choose the operational workspace for your current Supervisor session',
          supervisorLabel: 'Supervisor',
          permissionsLabel: 'Available Permissions',
          permGetTickets: 'Gate & Tickets Monitoring',
          permCollectTickets: 'Cash Collection & Settlements',
          permSettleMemberships: 'Membership Revenue Settlement',
          noPermissionsAssigned: 'No permissions assigned to this account',
          logoutBtn: 'Sign Out',
          sessionGateless: 'Office Session (No Gate)',
          sessionGateScoped: 'Gate-Scoped Session',
          gateOpsTitle: 'Gate Operations & Unified Settlement',
          gateOpsDesc: 'Manage gate operations and settle the entire gate cash drawer (tickets, sanctions, and memberships) in one handover.',
          gateOpsCta: 'Continue to Gate Selection',
          gateOpsNote: 'Proceeds to gate selection and gate-scoped authorization',
          gateOpsNoPermMsg:
            'Your account does not have gate operation permissions (GetTickets or CollectTickets + SettleMemberships).',
          membershipColTitle: 'Office Membership Collection',
          membershipColDesc:
            'Review and settle office membership payments received outside gate drawers using a gateless office session.',
          membershipColCta: 'Open Office Membership Collection',
          gateMembershipColCta: 'Open Current Gate Unified Settlement',
          membershipColNote: 'No gate selection required — uses your gateless office session',
          membershipGateNote: 'Gate payments are settled in unified gate settlement — sign in without a gate for office collection',
          noPermissionBadge: 'Access Unavailable',
          noPermissionMsg:
            'Your account does not have the SettleMemberships permission required for membership collection. If your permissions were recently updated, please sign out and sign in again.',
          reauthBannerTitle: 'Re-authentication Required for Office Collection',
          reauthBannerMsg:
            'Your current session is scoped to a parking gate. To enter office membership collection, please sign out and sign in again to obtain a valid gateless session.',
          reauthBtn: 'Sign Out & Re-authenticate',
          reauthenticating: 'Signing out...',
        },
      },
    },
  ],
})
export class SupervisorWorkspaceSelectionComponent {
  public readonly lang = inject(LanguageService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastServices);

  reauthLoading = signal(false);

  dir = computed(() => this.lang.dir());
  isRTL = computed(() => this.lang.isRTL());

  get supervisorName(): string {
    return this.auth.userName || (this.lang.isRTL() ? 'المشرف' : 'Supervisor');
  }

  get hasSettlePermission(): boolean {
    return this.auth.isSupervisor && this.auth.hasPermission('SettleMemberships');
  }

  get hasGetTicketsPermission(): boolean {
    return this.auth.isSupervisor && this.auth.hasPermission('GetTickets');
  }

  get hasCollectTicketsPermission(): boolean {
    return this.auth.isSupervisor && this.auth.hasPermission('CollectTickets');
  }

  get canEnterGateOperations(): boolean {
    return (
      this.hasGetTicketsPermission ||
      (this.hasCollectTicketsPermission && this.hasSettlePermission) ||
      this.hasCollectTicketsPermission
    );
  }

  get availablePermissionKeys(): string[] {
    const keys: string[] = [];
    if (this.hasGetTicketsPermission) keys.push('permGetTickets');
    if (this.hasCollectTicketsPermission) keys.push('permCollectTickets');
    if (this.hasSettlePermission) keys.push('permSettleMemberships');
    return keys;
  }

  get activeGateNumber(): number | null {
    return this.auth.getGateData()?.gateNumber ?? null;
  }

  get hasGateScope(): boolean {
    return this.auth.hasGateScope();
  }

  get showReauthNotice(): boolean {
    return (
      this.hasGateScope || this.route.snapshot.queryParamMap.get('reauthRequired') === 'true'
    );
  }

  get canEnterMembershipCollection(): boolean {
    return this.hasSettlePermission && !this.hasGateScope;
  }

  get canEnterUnifiedGateSettlement(): boolean {
    return this.auth.canAccessUnifiedGateSettlement;
  }

  get canEnterGateMembershipCollection(): boolean {
    return this.canEnterUnifiedGateSettlement;
  }

  selectGateOperations(): void {
    if (!this.canEnterGateOperations) {
      this.toast.error(
        this.lang.isRTL()
          ? 'ليس لديك صلاحيات كافية لدخول عمليات البوابات.'
          : 'You do not have sufficient permissions for gate operations.',
      );
      return;
    }
    this.router.navigate(['/gate-selection']);
  }

  selectGateMembershipCollection(): void {
    if (!this.canEnterUnifiedGateSettlement) return;
    this.router.navigate(['/finance/settlement']);
  }

  selectMembershipCollection(): void {
    if (!this.hasSettlePermission) {
      this.toast.error(
        this.lang.isRTL()
          ? 'ليس لديك صلاحية SettleMemberships للوصول إلى تحصيل الاشتراكات.'
          : 'You do not have the SettleMemberships permission to access membership collection.',
      );
      return;
    }

    if (this.hasGateScope) {
      this.toast.warn(
        this.lang.isRTL()
          ? 'يرجى تسجيل الخروج وإعادة تسجيل الدخول للحصول على جلسة مكتب بدون بوابة.'
          : 'Please sign out and sign in again to obtain a gateless office session.',
      );
      return;
    }

    this.router.navigate(['/supervisor/membership-collection']);
  }

  reauthenticateForOffice(): void {
    if (this.reauthLoading()) return;
    this.reauthLoading.set(true);
    this.auth.logout().subscribe();
  }
}
