import { Component, inject, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { ErrorExtractorService } from '../../Services/Shared/error-extractor.service';
import { cairoTime } from '../../Shared/cairo-time';
import { GateServices } from '../../Services/Gate/gate-services';
import { AuthService } from '../../Services/Auth/auth-service';
import { GateType, GateDto } from '../../Domain/Auth/auth.models';

import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ToastServices } from '../../Services/Toster/toast-services';

import { LanguageService } from '../../Services/i18n/language-service';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';

@Component({
  selector: 'app-gate-component',
  standalone: true,
  imports: [CommonModule, TranslatePipePipe],
  templateUrl: './gate-component.html',
  styleUrls: ['./gate-component.css'],
  providers: [
    {
      provide: I18N_DICT,
      useValue: <I18nDict>{
        ar: {
          gateSelection: 'اختيار البوابة',
          selectGate: 'اختر البوابة التي تريد العمل عليها',
          entryGates: 'بوابات الدخول',
          exitGates: 'بوابات الخروج',
          entry: 'دخول',
          exit: 'خروج',
          noGates: 'لا توجد بوابات متاحة حالياً',
          gateSelected: 'تم اختيار البوابة بنجاح',
        },
        en: {
          gateSelection: 'Gate Selection',
          selectGate: 'Select the gate you want to work on',
          entryGates: 'Entry Gates',
          exitGates: 'Exit Gates',
          entry: 'Entry',
          exit: 'Exit',
          noGates: 'No gates available',
          gateSelected: 'Gate selected successfully',
        },
      },
    },
  ],
})
export class GateComponent {
  private readonly gates = inject(GateServices);
  private readonly auth = inject(AuthService);
  private readonly errors = inject(ErrorExtractorService);
  private readonly destroy = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastServices);
  readonly lang = inject(LanguageService);
  groups: { key: 'entry' | 'exit'; gates: GateDto[] }[] = [];
  selectedGateId = '';
  loading = false;
  message = '';
  existingGate?: GateDto;

  ngOnInit(): void {
    this.getGates();
  }

  getGates(): void {
    if (this.loading) return;
    this.loading = true;
    this.groups = [];
    this.gates
      .getAll()
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => (this.loading = false)),
      )
      .subscribe({
        next: (gates) => {
          if (this.auth.role !== 'ExitCashier') {
            this.groups.push({
              key: 'entry',
              gates: gates.filter((g) => g.gateType === GateType.Entrance),
            });
          }
          if (this.auth.role !== 'EntranceCashier') {
            this.groups.push({
              key: 'exit',
              gates: gates.filter((g) => g.gateType === GateType.Exit),
            });
          }
          this.groups = this.groups.filter((g) => g.gates.length);
        },
        error: () =>
          (this.message = this.lang.isRTL() ? 'تعذر تحميل البوابات' : 'Could not load gates.'),
      });
  }

  selectGate(gate: GateDto): void {
    if (this.selectedGateId || this.loading) return;
    this.message = '';
    this.existingGate = undefined;
    this.selectedGateId = gate.gateId;
    this.auth
      .selectGate(gate.gateId, gate.gateType)
      .pipe(
        takeUntilDestroyed(this.destroy),
        finalize(() => (this.selectedGateId = '')),
      )
      .subscribe({
        next: () => {
          this.toast.success(
            this.lang.isRTL() ? 'تم اختيار البوابة بنجاح' : 'Gate selected successfully',
          );
          void this.router.navigate([
            gate.gateType === GateType.Entrance ? '/tickets/entry' : '/tickets/exit',
          ]);
        },
        error: (err) => {
          const ar = this.lang.isRTL();
          const code = this.errors.extractPrimaryErrorCode(err);
          const data = err.status === 409 ? err.error : null;
          const number = data?.gateNumber ?? gate.gateName;
          if (code === 'Gate.Occupied' && data) {
            const since = cairoTime(data.occupiedSinceUtc, ar);
            this.message = [
              ar ? `البوابة ${number} مشغولة` : `Gate ${number} is occupied`,
              data.occupiedBy?.displayName,
              since && (ar ? 'منذ ' : 'Since ') + since,
            ]
              .filter(Boolean)
              .join(' · ');
          } else if (code === 'Gate.UserAlreadyOccupiesAnotherGate' && data) {
            this.existingGate = this.groups
              .flatMap((g) => g.gates)
              .find((g) => g.gateId === data.gateId);
            this.message = ar
              ? `اختر بوابتك الحالية ${number} ثم سجل الخروج قبل تبديل البوابة.`
              : `Reselect your current gate ${number}, then sign out before switching gates.`;
          } else if (code === 'Gate.ConcurrencyConflict') {
            this.message = ar
              ? 'تغيرت حالة البوابة. اختر مجدداً.'
              : 'Gate status changed. Select again.';
            this.getGates();
          } else if (code === 'Gate.Assigned') {
            this.message = ar ? 'البوابة مخصصة لمستخدم آخر' : 'Gate assigned to another user.';
          } else if (code === 'Gate.RoleMismatch') {
            this.message = ar
              ? 'نوع البوابة لا يناسب صلاحياتك'
              : 'Your role cannot use this gate type.';
          } else {
            this.message = ar ? 'تعذر اختيار البوابة' : 'Could not select gate.';
          }
        },
      });
  }
}
