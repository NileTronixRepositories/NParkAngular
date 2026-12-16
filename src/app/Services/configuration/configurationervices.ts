import { Injectable } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../Shared/environment/environment';
import { SKIP_ERROR_TOAST } from '../../interceptors/Auth/error.interceptor';
import {
  GateConfigDto,
  OperationalPricingConfiguration,
  PrintType,
  VehiclePassengerData,
  ParkingConfigurationUpdateCommand,
  ParkingConfigurationView,
  parseStrictOperationalPriceType,
} from '../../Domain/parking-config/parking-config.model';

export class InvalidOperationalConfigurationError extends Error {
  readonly code = 'Configuration.InvalidOperationalPayload';
  constructor(message = 'Operational parking configuration response is invalid.') {
    super(message);
    this.name = 'InvalidOperationalConfigurationError';
  }
}

function validGate(gate: GateConfigDto): boolean {
  if (!gate?.gateId || !Number.isInteger(gate.gateNumber)) return false;
  const camera = gate.onvifCameraSetting;
  return (
    (camera === null ||
      (typeof camera?.urlRequest === 'string' &&
        typeof camera.userName === 'string' &&
        typeof camera.password === 'string')) &&
    [gate.isAssigned, gate.hasQrPrinterName, gate.hasReceiptPrinterName].every(
      (value) => typeof value === 'boolean',
    ) &&
    (gate.hasScanner === null || typeof gate.hasScanner === 'boolean')
  );
}

@Injectable({ providedIn: 'root' })
export class Configurationervices {
  private base = `${environment.baseUrl}/ParkingConfiguration`;

  constructor(private http: HttpClient) {}

  /**
   * Operational pricing mode for EntranceCashier, ExitCashier, or gate-scoped Supervisor.
   * Calls GET /api/ParkingConfiguration/Operational (never requires administrative Read).
   * Strictly validates gateId and numeric priceType (0 = Entry, 1 = Exit).
   */
  getOperationalConfiguration(silent = true): Observable<OperationalPricingConfiguration> {
    const options = silent ? { context: new HttpContext().set(SKIP_ERROR_TOAST, true) } : {};
    return this.http
      .get<unknown>(`${this.base}/Operational`, options)
      .pipe(map((res) => this.normalizeOperationalConfiguration(res)));
  }

  getConfiguration(): Observable<ParkingConfigurationView> {
    return this.http
      .get<ParkingConfigurationView>(`${this.base}/Get`, {
        headers: { 'Cache-Control': 'no-cache, no-store' },
      })
      .pipe(
        map((config) => {
          if (
            !config ||
            !Array.isArray(config.entryGates) ||
            !Array.isArray(config.exitGates) ||
            !config.entryGates.every(validGate) ||
            !config.exitGates.every(validGate) ||
            parseStrictOperationalPriceType(config.priceType) === null ||
            ![PrintType.QrCode, PrintType.RFID, PrintType.Both].includes(config.printType) ||
            ![
              VehiclePassengerData.VehiclePlate,
              VehiclePassengerData.ScannerId,
              VehiclePassengerData.Both,
            ].includes(config.vehiclePassengerData) ||
            [config.dateTimeFlag, config.ticketIdFlag, config.feesFlag].some(
              (flag) => typeof flag !== 'boolean',
            )
          ) {
            throw new Error('Invalid parking configuration response.');
          }
          return config;
        }),
      );
  }

  updateConfig(dto: ParkingConfigurationUpdateCommand): Observable<void> {
    return this.http.post<void>(`${this.base}/Update`, dto);
  }

  private normalizeOperationalConfiguration(res: unknown): OperationalPricingConfiguration {
    if (!res || typeof res !== 'object') {
      throw new InvalidOperationalConfigurationError();
    }

    const rawGateId = 'gateId' in res ? res.gateId : 'GateId' in res ? res.GateId : null;
    const gateId = typeof rawGateId === 'string' ? rawGateId.trim() : '';
    const rawPriceType =
      'priceType' in res ? res.priceType : 'PriceType' in res ? res.PriceType : null;
    const priceType = parseStrictOperationalPriceType(rawPriceType);

    if (!gateId || priceType === null) {
      throw new InvalidOperationalConfigurationError();
    }

    return { gateId, priceType };
  }
}
