import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../Services/Auth/auth-service';
import { LanguageService } from '../../Services/i18n/language-service';

@Component({
  selector: 'app-header-component',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './header-component.html',
  styleUrl: './header-component.css',
})
export class HeaderComponent {
  @Input() showMenuToggle = false;
  @Input() menuOpen = false;
  @Output() toggleMenu = new EventEmitter<void>();

  public lang = inject(LanguageService);
  private readonly auth = inject(AuthService);

  get langLabel(): string {
    return this.lang.current === 'ar' ? 'AR' : 'EN';
  }

  get logoutLabel(): string {
    return this.lang.current === 'ar' ? 'تسجيل الخروج' : 'Logout';
  }

  get isSupervisor(): boolean {
    return this.auth.isSupervisor;
  }

  get supervisorName(): string {
    return this.auth.userName || (this.lang.isRTL() ? 'المشرف' : 'Supervisor');
  }

  get supervisorScopeLabel(): string {
    if (!this.auth.hasGateScope()) {
      return this.lang.isRTL() ? 'نطاق المكتب' : 'Office Scope';
    }
    const gateNum = this.auth.getGateData()?.gateNumber;
    const gateType = Number(this.auth.getGateData()?.gateType ?? 0);
    const typeLabel =
      gateType === 1
        ? this.lang.isRTL()
          ? 'دخول'
          : 'Entry'
        : gateType === 2
          ? this.lang.isRTL()
            ? 'خروج'
            : 'Exit'
          : '';
    if (gateNum != null) {
      return this.lang.isRTL()
        ? `بوابة ${gateNum}${typeLabel ? ' · ' + typeLabel : ''}`
        : `Gate #${gateNum}${typeLabel ? ' · ' + typeLabel : ''}`;
    }
    return this.lang.isRTL() ? 'نطاق البوابة' : 'Gate Scope';
  }

  get hasGateScope(): boolean {
    return this.auth.hasGateScope();
  }

  get homeRoute(): string {
    if (this.auth.role === 'Supervisor') {
      return '/supervisor/workspace-selection';
    }
    if (this.auth.role === 'EntranceCashier') {
      return '/tickets/entry';
    }
    if (this.auth.role === 'ExitCashier') {
      return '/tickets/exit';
    }
    return this.auth.adminHome;
  }

  onToggleMenu(): void {
    this.toggleMenu.emit();
  }

  switchLang(): void {
    this.lang.toggle();
  }

  logout(): void {
    this.auth.logout().subscribe();
  }
}
