import { AbstractControl, FormControl, FormGroup } from '@angular/forms';
import {
  GateConfigDto,
  OnvifCameraSettingDto,
} from '../../Domain/parking-config/parking-config.model';

export const printerNameLimit = 250;

const IPV4_REGEX = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const IPV6_REGEX =
  /^(?:(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,7}:|:(?::[0-9A-Fa-f]{1,4}){1,7}|(?:[0-9A-Fa-f]{1,4}:){1,6}:[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,5}(?::[0-9A-Fa-f]{1,4}){1,2}|(?:[0-9A-Fa-f]{1,4}:){1,4}(?::[0-9A-Fa-f]{1,4}){1,3}|(?:[0-9A-Fa-f]{1,4}:){1,3}(?::[0-9A-Fa-f]{1,4}){1,4}|(?:[0-9A-Fa-f]{1,4}:){1,2}(?::[0-9A-Fa-f]{1,4}){1,5}|[0-9A-Fa-f]{1,4}:(?:(?::[0-9A-Fa-f]{1,4}){1,6})|::)$/;

function ipAddress(control: AbstractControl) {
  const value = control.value?.trim();
  return !value || IPV4_REGEX.test(value) || IPV6_REGEX.test(value) ? null : { ipAddress: true };
}

// GateOperationService parses controller IDs as unsigned 16-bit integers.
// The configuration endpoint also accepts IP addresses.
function controllerAddress(control: AbstractControl) {
  const value = control.value?.trim();
  if (!value) return { required: true };
  if (/^[1-9]\d*$/.test(value) && Number(value) <= 65535) return null;
  return ipAddress(control);
}

function cameraSettings(camera: OnvifCameraSettingDto): OnvifCameraSettingDto | null {
  const urlRequest = camera.urlRequest.trim();
  const userName = camera.userName.trim();
  // Spaces can be part of a password. Only treat all-whitespace input as empty.
  const password = camera.password.trim() ? camera.password : '';
  return urlRequest || userName || password ? { urlRequest, userName, password } : null;
}

function cameraForm(camera?: OnvifCameraSettingDto | null) {
  const group = new FormGroup(
    {
      urlRequest: new FormControl('', { nonNullable: true }),
      userName: new FormControl('', { nonNullable: true }),
      password: new FormControl('', { nonNullable: true }),
    },
    (control) => {
      const value = cameraSettings(control.value);
      return value && !(value.urlRequest && value.userName && value.password)
        ? { incompleteOnvif: true }
        : null;
    },
  );
  if (camera) group.patchValue(camera);
  else group.disable();
  return group;
}

export function gateForm(gateNumber: number, gate?: GateConfigDto) {
  const group = new FormGroup({
    gateId: new FormControl(gate?.gateId ?? null),
    gateNumber: new FormControl(gateNumber, { nonNullable: true }),
    pcIp: new FormControl(gate?.pcIp ?? null, ipAddress),
    lprIp: new FormControl(gate?.lprIp ?? null, ipAddress),
    controlIp: new FormControl(gate?.controlIp ?? '', {
      nonNullable: true,
      validators: controllerAddress,
    }),
    hasScanner: new FormControl(gate?.hasScanner ?? false, { nonNullable: true }),
    isAssigned: new FormControl(gate?.isAssigned ?? false, { nonNullable: true }),
    assignedTo: new FormControl(gate?.assignedTo ?? null),
    hasQrPrinterName: new FormControl(gate?.hasQrPrinterName ?? false, { nonNullable: true }),
    qrPrinterName: new FormControl(gate?.qrPrinterName ?? null),
    hasReceiptPrinterName: new FormControl(gate?.hasReceiptPrinterName ?? false, {
      nonNullable: true,
    }),
    receiptPrinterName: new FormControl(gate?.receiptPrinterName ?? null),
    onvifCameraSetting: cameraForm(gate?.onvifCameraSetting),
  });

  group.addValidators(() => {
    const {
      isAssigned,
      assignedTo,
      hasQrPrinterName,
      qrPrinterName,
      hasReceiptPrinterName,
      receiptPrinterName,
    } = group.controls;
    const invalidName = (name: string | null) => !name?.trim() || name.length > printerNameLimit;
    const errors: Record<string, boolean> = {};
    if (isAssigned.value && !assignedTo.value) errors['assignedTo'] = true;
    if (hasQrPrinterName.value && invalidName(qrPrinterName.value)) errors['qrPrinterName'] = true;
    if (hasReceiptPrinterName.value && invalidName(receiptPrinterName.value))
      errors['receiptPrinterName'] = true;
    return Object.keys(errors).length ? errors : null;
  });
  group.updateValueAndValidity();
  return group;
}

export type GateForm = ReturnType<typeof gateForm>;

export function toGateDto(group: GateForm): GateConfigDto {
  const gate = group.getRawValue();
  return {
    ...gate,
    pcIp: gate.pcIp?.trim() || null,
    lprIp: gate.lprIp?.trim() || null,
    controlIp: gate.controlIp.trim(),
    assignedTo: gate.isAssigned ? gate.assignedTo : null,
    qrPrinterName: gate.hasQrPrinterName ? gate.qrPrinterName?.trim() || null : null,
    receiptPrinterName: gate.hasReceiptPrinterName ? gate.receiptPrinterName?.trim() || null : null,
    onvifCameraSetting: group.controls.onvifCameraSetting.enabled
      ? cameraSettings(gate.onvifCameraSetting)
      : null,
  };
}
