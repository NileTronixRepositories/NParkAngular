import { Component, DestroyRef, OnInit, OnDestroy, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import {
  FormArray,
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatRadioModule } from '@angular/material/radio';
import { MatTabsModule } from '@angular/material/tabs';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  configurationMatches,
  ParkingConfigurationUpdateCommand,
  PriceType,
  PrintType,
  VehiclePassengerData,
  ParkingConfigurationView,
} from '../../Domain/parking-config/parking-config.model';
import { UserDto } from '../../Domain/Users/user.model';
import { UsersServices } from '../../Services/Users/users-services';
import { Configurationervices } from '../../Services/configuration/configurationervices';

import { GateType } from '../../Domain/Auth/auth.models';
import { GateForm, gateForm, printerNameLimit, toGateDto } from './gate-form';
import { switchMap } from 'rxjs';
import { TranslatePipePipe } from '../../Services/i18n/translate-pipe-pipe';
import { LanguageService } from '../../Services/i18n/language-service';
import { I18nDict, I18N_DICT } from '../../Services/i18n/i18n.tokens';
import { ToastServices } from '../../Services/Toster/toast-services';
import { ConfigurationTourService } from '../../Services/configuration/configuration-tour.service';

function integer(control: AbstractControl) {
  return control.value == null || Number.isInteger(control.value) ? null : { integer: true };
}

@Component({
  selector: 'app-configuration-component',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatRadioModule,
    MatTabsModule,
    MatExpansionModule,
    MatCheckboxModule,
    TranslatePipePipe,
  ],
  templateUrl: './configuration-component.html',
  styleUrls: ['./configuration-component.css'],
  providers: [
    {
      provide: I18N_DICT,
      useValue: <I18nDict>{
        ar: {
          configuration: 'إعدادات الموقف',
          configurationSubtitle: 'اضبط البوابات، الكاميرات، الطابعات وطريقة إصدار التذاكر',
          basics: 'البيانات الأساسية',
          entryGatesCount: 'بوابات الدخول',
          exitGatesCount: 'بوابات الخروج',
          allowedParkingSlots: 'السعة المتاحة',
          gracePeriodMinutes: 'فترة السماح بالدقائق',
          next: 'متابعة',
          modeAndSettings: 'تشغيل البوابات',
          entry: 'تحصيل عند الدخول',
          exit: 'تحصيل عند الخروج',
          captureMode: 'مصدر قراءة المركبة',
          vehiclePlate: 'قراءة اللوحة',
          scanner: 'قارئ الكاميرا',
          both: 'الاثنان معًا',
          ticketOptions: 'محتوى التذكرة',
          ticketDateTime: 'التاريخ والوقت',
          ticketNumberOnTicket: 'رقم التذكرة',
          ticketFees: 'قيمة الرسوم',
          entryGates: 'بوابات الدخول',
          exitGates: 'بوابات الخروج',
          gate: 'بوابة',
          ipPlaceholder: 'مثال: 192.168.1.100',
          pcIpLabel: 'عنوان جهاز التشغيل',
          deviceIpLabel: 'عنوان كاميرا قراءة اللوحات',
          controlIpLabel: 'معرّف وحدة التحكم',
          hasQrPrinterName: 'طباعة QR مفعلة',
          qrPrinterName: 'طابعة QR',
          hasReceiptPrinterName: 'طباعة الإيصال مفعلة',
          receiptPrinterName: 'طابعة الإيصال',
          hasScanner: 'يوجد Scanner',
          onvifCameraSettings: 'بيانات كاميرا المراقبة (ONVIF)',
          onvifUrlRequest: 'رابط الكاميرا',
          onvifUsername: 'اسم المستخدم',
          onvifPassword: 'كلمة المرور',
          addCamera: 'إضافة كاميرا',
          removeCamera: 'إزالة الكاميرا',
          incompleteCamera: 'أدخل الرابط واسم المستخدم وكلمة المرور أو اترك الحقول الثلاثة فارغة.',
          showPassword: 'إظهار كلمة المرور',
          hidePassword: 'إخفاء كلمة المرور',
          invalidIp: 'عنوان IP غير صالح',
          invalidGateIp: 'أدخل عنوان IP صالحًا وغير مكرر',
          invalidController: 'أدخل معرّفًا صالحًا وغير مكرر لوحدة التحكم',
          invalidPrinter: 'أدخل اسم الطابعة',
          loading: 'جارٍ تحميل الإعدادات…',
          loadError: 'تعذر تحميل إعدادات الموقف.',
          reload: 'تحميل إعدادات السيرفر',
          saving: 'جارٍ الحفظ…',
          checking: 'جارٍ التحقق من الحفظ…',
          unconfirmed:
            'تعذّر تأكيد حفظ كل التعديلات. المعروض هو ما أدخلته. تحميل إعدادات السيرفر سيستبدل هذه القيم.',
          minutes: 'دقيقة',
          back: 'رجوع',
          save: 'حفظ الإعدادات',
          summary: 'ملخص الإعدادات',
          notSet: 'لم يحدد',
          helpTour: 'شرح سريع',
          assignTo: 'ربط بمحصل',
          cashier: 'المحصل',
          selectCashier: 'اختر المحصل',
          invalidCashier: 'اختر المحصل المرتبط بالبوابة',
          gateNetworkSection: 'الشبكة ووحدة التحكم',
          gatePeripheralsSection: 'الطابعات والملحقات وربط المحصل',
          printerNamePlaceholder: 'مثال: XP-80C',
          printerDisabledHint: 'فعّل الخيار لإدخال اسم الطابعة',
          assignCashierHint: 'فعّل الخيار لربط هذه البوابة بمحصل',
          hasScannerHint: 'تفعيل قارئ الباركود أو البطاقات على هذه البوابة',
          onvifUrlPlaceholder: 'http://192.168.1.10/onvif/device_service',
          onvifCameraHint: 'أضف بيانات كاميرا المراقبة لعرض البث المباشر على البوابة',
          cameraConfigured: 'كاميرا ONVIF',
          gateNeedsAttention: 'راجع الحقول',
          Due_collection: 'مكان التحصيل',
          Image_Capture_Mode: 'طريقة قراءة المركبة',
          FeesType: 'نقطة التحصيل',
        },
        en: {
          configuration: 'Parking Setup',
          configurationSubtitle: 'Configure gates, cameras, printers, and ticket output',
          basics: 'Core Details',
          Due_collection: 'Collection Point',
          entryGatesCount: 'Entry gates',
          exitGatesCount: 'Exit gates',
          allowedParkingSlots: 'Parking capacity',
          gracePeriodMinutes: 'Grace period in minutes',
          next: 'Continue',
          modeAndSettings: 'Gate Operation',
          entry: 'Collect on entry',
          exit: 'Collect on exit',
          captureMode: 'Vehicle source',
          vehiclePlate: 'Plate reader',
          scanner: 'Scanner camera',
          both: 'Both sources',
          ticketOptions: 'Ticket content',
          ticketDateTime: 'Date and time',
          ticketNumberOnTicket: 'Ticket number',
          ticketFees: 'Fees',
          entryGates: 'Entry Gates',
          exitGates: 'Exit Gates',
          gate: 'Gate',
          ipPlaceholder: 'Example: 192.168.1.100',
          pcIpLabel: 'Workstation address',
          deviceIpLabel: 'Plate-reader camera address',
          controlIpLabel: 'Controller ID',
          hasQrPrinterName: 'QR printing enabled',
          qrPrinterName: 'QR printer',
          hasReceiptPrinterName: 'Receipt printing enabled',
          receiptPrinterName: 'Receipt printer',
          hasScanner: 'Scanner enabled',
          onvifCameraSettings: 'Surveillance camera details (ONVIF)',
          onvifUrlRequest: 'Camera URL',
          onvifUsername: 'Username',
          onvifPassword: 'Password',
          addCamera: 'Add camera',
          removeCamera: 'Remove camera',
          incompleteCamera: 'Enter the URL, username and password or leave all three fields empty.',
          showPassword: 'Show password',
          hidePassword: 'Hide password',
          invalidIp: 'Invalid IP address',
          invalidGateIp: 'Enter a valid, unique IP address',
          invalidController: 'Enter a valid, unique controller ID',
          invalidPrinter: 'Enter a printer name',
          loading: 'Loading settings…',
          loadError: 'Could not load parking settings.',
          reload: 'Load server settings',
          saving: 'Saving…',
          checking: 'Verifying settings…',
          unconfirmed:
            'Could not confirm all changes. Your edits are still shown. Loading server settings will replace them.',
          minutes: 'min',
          back: 'Back',
          save: 'Save settings',
          summary: 'Setup Summary',
          notSet: 'Not set',
          helpTour: 'Quick guide',
          assignTo: 'Assign cashier',
          cashier: 'Cashier',
          selectCashier: 'Select cashier',
          invalidCashier: 'Select a cashier for this gate',
          gateNetworkSection: 'Network & Controller',
          gatePeripheralsSection: 'Printers, Peripherals & Cashier',
          printerNamePlaceholder: 'Example: XP-80C',
          printerDisabledHint: 'Enable to enter the printer name',
          assignCashierHint: 'Enable to assign a cashier to this gate',
          hasScannerHint: 'Enable barcode or card scanner on this gate',
          onvifUrlPlaceholder: 'http://192.168.1.10/onvif/device_service',
          onvifCameraHint: 'Add surveillance camera credentials for live gate monitoring',
          cameraConfigured: 'ONVIF camera',
          gateNeedsAttention: 'Needs review',
          Image_Capture_Mode: 'Vehicle detection',
          FeesType: 'Collection point',
        },
      },
    },
  ],
})
export class ConfigurationComponent implements OnInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly svc = inject(Configurationervices);
  private readonly users = inject(UsersServices);
  private readonly toast = inject(ToastServices);
  private readonly configTour = inject(ConfigurationTourService);
  readonly lang = inject(LanguageService);
  readonly price = PriceType;
  readonly capture = VehiclePassengerData;
  readonly printerLimit = printerNameLimit;
  readonly addresses = [
    { key: 'pcIp', label: 'pcIpLabel', error: 'invalidIp', icon: 'fa-desktop' },
    { key: 'lprIp', label: 'deviceIpLabel', error: 'invalidGateIp', icon: 'fa-camera' },
    { key: 'controlIp', label: 'controlIpLabel', error: 'invalidController', icon: 'fa-microchip' },
  ] as const;
  readonly printers = [
    { flag: 'hasQrPrinterName', name: 'qrPrinterName', icon: 'fa-qrcode' },
    { flag: 'hasReceiptPrinterName', name: 'receiptPrinterName', icon: 'fa-receipt' },
  ] as const;
  readonly tabs = [
    { key: 'entryGates', type: GateType.Entrance, icon: 'fa-door-open', color: 'indigo' },
    { key: 'exitGates', type: GateType.Exit, icon: 'fa-door-closed', color: 'sky' },
  ] as const;
  readonly cashiers: Partial<Record<GateType, UserDto[]>> = {};

  stepIndex = 0;
  state: 'loading' | 'loadError' | 'ready' | 'saving' | 'checking' | 'unconfirmed' = 'loading';
  readonly visiblePasswords = new Set<GateForm>();
  readonly step1Form = new FormGroup({
    entryGatesCount: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), integer],
    }),
    exitGatesCount: new FormControl(0, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), integer],
    }),
    allowedParkingSlots: new FormControl<number | null>(null, [Validators.min(1), integer]),
    gracePeriodMinutes: new FormControl<number | null>(null, [Validators.min(0), integer]),
  });
  readonly step2Form = new FormGroup({
    priceType: new FormControl<PriceType | null>(null, Validators.required),
    vehiclePassengerData: new FormControl<VehiclePassengerData | null>(null, Validators.required),
    printType: new FormControl<PrintType | null>(null, Validators.required),
    dateTimeFlag: new FormControl(false, { nonNullable: true }),
    ticketIdFlag: new FormControl(false, { nonNullable: true }),
    feesFlag: new FormControl(false, { nonNullable: true }),
    entryGates: new FormArray<GateForm>([]),
    exitGates: new FormArray<GateForm>([]),
  });
  readonly settings = this.step2Form.controls;

  ngOnInit() {
    for (const { type } of this.tabs) {
      this.users
        .getCashiers(type)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((list) => (this.cashiers[type] = list));
    }
    this.load();
  }

  ngOnDestroy() {
    this.configTour.cancelTour();
  }

  load() {
    this.state = 'loading';
    this.svc
      .getConfiguration()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (config) => {
          this.applyConfiguration(config);
          this.stepIndex = 0;
        },
        error: () => (this.state = 'loadError'),
      });
  }

  private applyConfiguration(config: ParkingConfigurationView) {
    // Update replaces the whole gate list. Never resize an incomplete server response.
    if (
      config.entryGates.length !== config.entryGatesCount ||
      config.exitGates.length !== config.exitGatesCount
    ) {
      this.state = 'loadError';
      return;
    }
    const {
      entryGatesCount,
      exitGatesCount,
      allowedParkingSlots,
      gracePeriodMinutes,
      priceType,
      vehiclePassengerData,
      printType,
      dateTimeFlag,
      ticketIdFlag,
      feesFlag,
    } = config;

    this.step1Form.reset({
      entryGatesCount,
      exitGatesCount,
      allowedParkingSlots,
      gracePeriodMinutes,
    });
    this.step2Form.patchValue({
      priceType,
      vehiclePassengerData,
      printType,
      dateTimeFlag,
      ticketIdFlag,
      feesFlag,
    });
    this.visiblePasswords.clear();
    for (const { key } of this.tabs) {
      this.step2Form.setControl(
        key,
        new FormArray(config[key].map((gate) => gateForm(gate.gateNumber, gate))),
      );
    }
    this.step2Form.markAsPristine();
    this.step2Form.markAsUntouched();
    this.state = 'ready';
  }

  goNext() {
    if (this.state !== 'ready' || this.step1Form.invalid) {
      this.step1Form.markAllAsTouched();
      return;
    }
    const { entryGatesCount, exitGatesCount } = this.step1Form.getRawValue();
    this.resize(this.settings.entryGates, entryGatesCount);
    this.resize(this.settings.exitGates, exitGatesCount);
    this.stepIndex = 1;
  }

  private resize(gates: FormArray<GateForm>, count: number) {
    while (gates.length > count) {
      this.visiblePasswords.delete(gates.at(-1));
      gates.removeAt(-1);
    }
    let next = gates.controls.reduce(
      (max, gate) => Math.max(max, gate.controls.gateNumber.value),
      0,
    );
    while (gates.length < count) gates.push(gateForm(++next));
  }

  toggleCamera(gate: GateForm) {
    const camera = gate.controls.onvifCameraSetting;
    if (camera.enabled) {
      this.visiblePasswords.delete(gate);
      camera.reset();
      camera.disable();
    } else {
      camera.enable();
    }
    gate.markAsDirty();
  }

  togglePassword(gate: GateForm) {
    if (!this.visiblePasswords.delete(gate)) this.visiblePasswords.add(gate);
  }

  assignedCashierName(type: GateType, cashierId: string | null): string | null {
    if (!cashierId) return null;
    return this.cashiers[type]?.find((c) => c.id === cashierId)?.name ?? null;
  }

  buildDto(): ParkingConfigurationUpdateCommand {
    const {
      priceType,
      printType,
      vehiclePassengerData,
      dateTimeFlag,
      ticketIdFlag,
      feesFlag,
      entryGates,
      exitGates,
    } = this.settings;
    return {
      ...this.step1Form.getRawValue(),
      priceType: priceType.value!,
      printType: printType.value!,
      vehiclePassengerData: vehiclePassengerData.value!,
      dateTimeFlag: dateTimeFlag.value,
      ticketIdFlag: ticketIdFlag.value,
      feesFlag: feesFlag.value,
      entryGates: entryGates.controls.map(toGateDto),
      exitGates: exitGates.controls.map(toGateDto),
    };
  }

  save() {
    if (this.stepIndex !== 1 || this.state !== 'ready' || this.step1Form.invalid) return;
    this.validateUniqueIps();
    if (this.step2Form.invalid) {
      this.step2Form.markAllAsTouched();
      this.toast.warn(
        this.lang.isRTL()
          ? 'راجع الحقول المحددة في بوابات الدخول والخروج'
          : 'Check the highlighted entry and exit gate fields.',
      );
      return;
    }
    const dto = this.buildDto();
    this.state = 'saving';
    this.visiblePasswords.clear();
    this.svc
      .updateConfig(dto)
      .pipe(
        switchMap(() => {
          this.state = 'checking';
          return this.svc.getConfiguration();
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (saved) => {
          if (!configurationMatches(dto, saved)) {
            this.state = 'unconfirmed';
            return;
          }
          this.applyConfiguration(saved);
          this.toast.success(
            this.lang.isRTL() ? 'تم حفظ الإعدادات بنجاح' : 'Settings saved successfully',
          );
        },
        error: (err) => {
          if (this.state === 'checking') {
            this.state = 'unconfirmed';
          } else {
            this.state = 'ready';
            this.toast.fromProblem(err);
          }
        },
      });
  }

  private validateUniqueIps() {
    const gates = [...this.settings.entryGates.controls, ...this.settings.exitGates.controls];
    for (const key of ['controlIp', 'lprIp'] as const) {
      const seen = new Set<string>();
      for (const gate of gates) {
        const control = gate.controls[key];
        control.updateValueAndValidity({ emitEvent: false });
        const ip = control.value?.trim().toLowerCase();
        if (!ip) continue;
        if (seen.has(ip)) control.setErrors({ ...control.errors, duplicateIp: true });
        seen.add(ip);
      }
    }
  }

  startConfigTour() {
    this.configTour.startTour({
      ensureStep1: () => (this.stepIndex = 0),
      ensureStep2: () => this.goNext(),
    });
  }
}
