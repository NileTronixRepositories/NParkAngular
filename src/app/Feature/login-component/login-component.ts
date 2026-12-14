import { Component, Inject, inject } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';

import { AuthService } from '../../Services/Auth/auth-service';
import { ToastServices } from '../../Services/Toster/toast-services';
import { LanguageService } from '../../Services/i18n/language-service';
import { I18N_DICT, I18nDict } from '../../Services/i18n/i18n.tokens';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { GateType, LoginFirstTimeCommand } from '../../Domain/Auth/auth.models';
import { GateComponent } from '../gate-component/gate-component';
import { FooterComponent } from '../footer-component/footer-component';

@Component({
  selector: 'app-login-component',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslatePipePipe, GateComponent, FooterComponent],
  templateUrl: './login-component.html',
  styleUrls: ['./login-component.css'],
  providers: [
    {
      provide: I18N_DICT,
      useValue: <I18nDict>{
        ar: {
          brandSuffix: 'Park',
          platformSubtitle: 'منصة إدارة المواقف',
          welcomeBack: 'مرحبًا بعودتك',
          enterCredentials: 'أدخل بيانات حسابك للمتابعة',
          heroHeadline: 'إدارة مواقف السيارات بكل سهولة',
          heroDescription: 'نظام متكامل لإدارة الدخول والخروج، ومتابعة المواقف والتقارير لحظيًا.',
          featureEntryExit: 'دخول وخروج',
          featureParkingMgmt: 'إدارة المواقف',
          featureLiveReports: 'تقارير لحظية',
          signInToContinue: 'سجّل الدخول للمتابعة',
          username: 'اسم المستخدم',
          password: 'كلمة المرور',
          usernamePh: 'أدخل اسم المستخدم',
          passwordPh: '••••••••',
          usernameRequired: 'اسم المستخدم مطلوب.',
          passwordRequired: 'كلمة المرور مطلوبة.',
          rememberMe: 'تذكرني',
          forgotPassword: 'نسيت كلمة المرور؟',
          signIn: 'تسجيل الدخول',
          signingIn: 'جارٍ تسجيل الدخول...',
          showPassword: 'إظهار كلمة المرور',
          hidePassword: 'إخفاء كلمة المرور',
          switchLang: 'English',
          changeAdminCreds: 'تغيير بيانات المشرف',
          tempPasswordNotice:
            'أنت تستخدم كلمة مرور مؤقتة. من فضلك أدخل كلمة مرور جديدة ثم قم بالتسجيل.',
          newPassword: 'كلمة المرور الجديدة',
          confirmPassword: 'تأكيد كلمة المرور',
          pwdMin: 'كلمة المرور مطلوبة (6 أحرف على الأقل).',
          pwdMismatch: 'كلمتا المرور غير متطابقتين.',
          cancel: 'إلغاء',
          save: 'حفظ',
          adminFirstTimeMissing:
            'لا توجد بيانات أول مرة. أعد محاولة تسجيل الدخول بـ Admin / Admin123',
          successLogin: 'تم تسجيل الدخول بنجاح',
          successPwdUpdated: 'تم تحديث كلمة المرور وتسجيل الدخول بنجاح',
          gateType: 'نوع البوابة',
          entryGate: 'دخول',
          exitGate: 'خروج',
          gateNumber: 'رقم البوابة',
          gateTypeRequired: 'نوع البوابة مطلوب.',
          gateNumberRequired: 'رقم البوابة مطلوب.',
          sessionExpired: 'انتهت الجلسة، يرجى تسجيل الدخول مرة أخرى.',
        },
        en: {
          brandSuffix: 'Park',
          platformSubtitle: 'Parking Management Platform',
          welcomeBack: 'Welcome Back',
          enterCredentials: 'Enter your account credentials to continue',
          heroHeadline: 'Effortless Parking Management',
          heroDescription:
            'An integrated platform for entry & exit operations, parking oversight, and real-time reporting.',
          featureEntryExit: 'Entry & Exit',
          featureParkingMgmt: 'Parking Control',
          featureLiveReports: 'Live Reports',
          signInToContinue: 'Sign in to continue',
          username: 'Username',
          password: 'Password',
          usernamePh: 'Enter your username',
          passwordPh: '••••••••',
          usernameRequired: 'Username is required.',
          passwordRequired: 'Password is required.',
          rememberMe: 'Remember me',
          forgotPassword: 'Forgot password?',
          signIn: 'Sign In',
          signingIn: 'Signing in...',
          showPassword: 'Show password',
          hidePassword: 'Hide password',
          switchLang: 'العربية',
          changeAdminCreds: 'Change admin credentials',
          tempPasswordNotice:
            'You are using a temporary password. Please enter a new password to continue.',
          newPassword: 'New password',
          confirmPassword: 'Confirm password',
          pwdMin: 'Password required (min 6).',
          pwdMismatch: 'Passwords do not match.',
          cancel: 'Cancel',
          save: 'Save',
          adminFirstTimeMissing: 'No first-time data. Please login again with Admin / Admin123',
          successLogin: 'Logged in successfully',
          successPwdUpdated: 'Password updated and logged in successfully',
          gateType: 'Gate Type',
          entryGate: 'Entry',
          exitGate: 'Exit',
          gateNumber: 'Gate Number',
          gateTypeRequired: 'Gate type is required.',
          gateNumberRequired: 'Gate number is required.',
          sessionExpired: 'Your session has expired. Please sign in again.',
        },
      },
    },
  ],
})
export class LoginComponent {
  // ====== DI ======
  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastServices);
  public lang = inject(LanguageService);

  // ====== UI State ======
  loading = false;
  showPassword = false;
  errorToast: string | null = null;
  GateType = GateType;

  showGatePopup = false;
  showChangeModal = false;
  changeLoading = false;
  changeError: string | null = null;

  showOldPwd = false;
  showNewPwd = false;
  showConfirmPwd = false;

  // ====== Validators ======
  readonly passwordsMatchValidator: ValidatorFn = (
    group: AbstractControl,
  ): ValidationErrors | null => {
    const newPwd = group.get('newPassword')?.value;
    const confirmPwd = group.get('confirmPassword')?.value;
    return newPwd === confirmPwd ? null : { mismatch: true };
  };

  // ====== Forms ======
  form = this.fb.group({
    username: ['', [Validators.required]],
    password: ['', [Validators.required]],
    remember: [true],
    gateType: [GateType.Entrance, [Validators.required]],
    gateNumber: [1, [Validators.required, Validators.min(1)]],
  });

  changeForm = this.fb.group(
    {
      userName: ['', [Validators.required]],
      password: ['', [Validators.required]],
      newPassword: ['', [Validators.required, Validators.minLength(6)]],
      confirmPassword: ['', [Validators.required]],
    },
    { validators: this.passwordsMatchValidator },
  );

  constructor(@Inject(I18N_DICT) private dict: I18nDict) {}

  ngOnInit(): void {
    // التحقق من انتهاء الجلسة
    const sessionExpired = this.route.snapshot.queryParamMap.get('sessionExpired');
    if (sessionExpired === 'true') {
      // عرض رسالة تحذيرية للمستخدم
      setTimeout(() => {
        this.toast?.warn?.(this.t('sessionExpired'));
      }, 100);
    }
  }

  // ترجمة بسيطة من الـ dict المحلي
  private t(key: string): string {
    return this.lang.translate(this.dict, key);
  }

  // ====== Helpers ======
  toggleLanguage(): void {
    this.lang.toggle();
  }

  roleIsGateCashier(): boolean {
    const role = this.auth.role;
    return role === 'EntranceCashier' || role === 'ExitCashier' || role === 'Supervisor';
  }

  // ====== SUBMIT LOGIN ======
  submit(): void {
    if (this.loading) {
      return;
    }

    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.errorToast = null;

    const username = (this.form.value.username ?? '').trim();
    const password = this.form.value.password ?? '';

    // Admin / Admin123 → First-time modal فقط
    if (username === 'Admin' && password === 'Admin123') {
      this.openFirstTimeModal(username, password);
      return;
    }

    this.loading = true;

    const dto = {
      userName: username,
      password: password,
      gateType: this.form.value.gateType!,
      gateNumber: Number(this.form.value.gateNumber) || 1,
      remember: !!this.form.value.remember,
    };

    this.auth.login(dto).subscribe({
      next: (res) => {
        this.loading = false;
        this.toast.fromSuccess(res);
        this.navigateAfterLogin();
      },
      error: (err: unknown) => {
        this.loading = false;
        this.toast?.fromProblem?.(err);
      },
    });
  }

  private openFirstTimeModal(username: string, password: string): void {
    this.showChangeModal = true;
    this.changeError = null;
    this.changeLoading = false;

    this.changeForm.reset({
      userName: username,
      password: password,
      newPassword: '',
      confirmPassword: '',
    });

    // رسالة إرشادية بسيطة
    this.toast?.success?.(this.t('tempPasswordNotice'));
  }

  navigateAfterLogin(): void {
    const role = this.auth.role;

    if (role === 'EntranceCashier' || role === 'ExitCashier') {
      // Clear any existing gate data to force gate selection
      this.auth.clearGateData();
      this.router.navigate(['/gate-selection']);
      return;
    }

    if (role === 'Supervisor') {
      this.router.navigate(['/supervisor/workspace-selection']);
      return;
    }

    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    if (this.isSafeReturnUrl(returnUrl, role)) {
      this.router.navigateByUrl(returnUrl!);
      return;
    }

    this.router.navigate(['/overview']);
  }

  private isSafeReturnUrl(url: string | null, role: string | null): boolean {
    if (!url) return false;
    const trimmed = url.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return false;
    if (trimmed.startsWith('/login')) return false;
    if (role === 'Admin' && trimmed.startsWith('/supervisor/')) return false;
    return true;
  }

  // ====== SUBMIT FIRST-TIME CREDENTIALS ======
  saveNewCredentials(): void {
    if (this.changeForm.invalid) {
      this.changeForm.markAllAsTouched();
      return;
    }

    const userName = (this.changeForm.value.userName ?? '').trim();
    const password = this.changeForm.value.password ?? '';
    const newPassword = this.changeForm.value.newPassword ?? '';
    const confirmPassword = this.changeForm.value.confirmPassword ?? '';

    if (!userName || !password || !newPassword || !confirmPassword) {
      this.changeError = this.t('pwdMin');
      return;
    }

    if (newPassword !== confirmPassword) {
      this.changeError = this.t('pwdMismatch');
      return;
    }

    this.changeError = null;
    this.changeLoading = true;

    const body: LoginFirstTimeCommand = {
      userName,
      password,
      newPassword,
      confirmedPassword: confirmPassword,
    };

    this.auth.loginFirstTime(body).subscribe({
      next: (res) => {
        this.changeLoading = false;

        this.toast.fromSuccess(res);

        this.showChangeModal = false;

        this.form.reset({
          username: '',
          password: '',
          remember: true,
          gateType: this.GateType.Entrance,
          gateNumber: 1,
        });
      },
      error: (err: any) => {
        this.changeLoading = false;
        this.toast.fromProblem(err);

        this.showChangeModal = false;

        this.form.reset({
          username: userName,
          password: '',
          remember: true,
          gateType: this.GateType.Entrance,
          gateNumber: 1,
        });
      },
    });
  }
}
