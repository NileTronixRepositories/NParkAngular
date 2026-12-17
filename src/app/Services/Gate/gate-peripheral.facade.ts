import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { GateDevicePeripheral } from '../../Domain/Auth/auth.models';
import { GateConnectionInfo, GateServices } from './gate-services';

export interface GatePrinterOptions {
  printQrEnabled: boolean;
  printReceiptEnabled: boolean;
}

export interface ExitOperationalConfiguration extends GateConnectionInfo {
  gateType: 2;
  lprAutomationMode: 'Backend' | 'Frontend';
  enableExitGateMqtt: boolean;
}

export function isExitConfiguration(info: GateConnectionInfo, gateId: string): info is ExitOperationalConfiguration {
  return info?.gateId?.toLowerCase() === gateId.toLowerCase() && info.gateType === 2 &&
    typeof info.enableExitGateMqtt === 'boolean' &&
    (info.lprAutomationMode === 'Frontend' ||
      (info.lprAutomationMode === 'Backend' && info.enableExitGateMqtt));
}

@Injectable({
  providedIn: 'root',
})
export class GatePeripheralFacade {
  private readonly gateSvc = inject(GateServices);

  getConnectionInfo(gateId: string | number): Observable<GateConnectionInfo> {
    return this.gateSvc.getGateConnectionInfo(gateId);
  }

  mergeConnectionInfo(
    current: GateDevicePeripheral | null,
    info: GateConnectionInfo,
  ): GateDevicePeripheral | null {
    if (!current) return null;

    return {
      ...current,
      pcIp: info.pcIp ?? current.pcIp,
      lprIp: info.lprIp ?? current.lprIp,
      hasScanner: info.hasScanner ?? current.hasScanner ?? null,
      hasPc: !!info.pcIp || current.hasPc,
      hasLpr: !!info.lprIp || current.hasLpr,
    };
  }

  printerOptions(info: GateConnectionInfo | null): GatePrinterOptions {
    return {
      printQrEnabled: !!info?.hasQrPrinterName,
      printReceiptEnabled: !!info?.hasReceiptPrinterName,
    };
  }

  cameraUrl(info: GateConnectionInfo | null): string | null {
    const url = info?.onvifCameraSetting?.url?.trim();
    return url || null;
  }

  controlId(info: GateConnectionInfo | null): string | null {
    const raw = info?.controlIp?.trim();
    if (!raw || !/^[1-9]\d{0,4}$/.test(raw)) return null;
    const numeric = Number(raw);
    return Number.isInteger(numeric) && numeric >= 1 && numeric <= 65535 ? raw : null;
  }

  hasControlConnection(info: GateConnectionInfo | null): boolean {
    return !!this.controlId(info);
  }
}
