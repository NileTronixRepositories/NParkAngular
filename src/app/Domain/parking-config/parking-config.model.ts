export enum PriceType {
  Entry = 0,
  Exit = 1,
}

export type OperationalConfigStatus = 'Loading' | 'Ready' | 'Error';

export type OperationalConfigErrorKind =
  | 'Unauthorized'
  | 'Forbidden'
  | 'Unavailable'
  | 'GateMismatch'
  | 'InvalidPayload'
  | 'Network';

export interface OperationalPricingConfiguration {
  gateId: string;
  priceType: PriceType;
}

export function parseStrictOperationalPriceType(raw: unknown): PriceType | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw)) {
    return null;
  }
  if (raw === PriceType.Entry) return PriceType.Entry; // Explicit 0 check
  if (raw === PriceType.Exit) return PriceType.Exit; // Explicit 1 check
  return null;
}

export enum VehiclePassengerData {
  VehiclePlate = 0,
  ScannerId = 1,
  Both = 2,
}

export enum PrintType {
  QrCode = 0,
  RFID = 1,
  Both = 2,
}

export interface OnvifCameraSettingDto {
  urlRequest: string;
  userName: string;
  password: string;
}

export interface GateConfigDto {
  gateId: string | null;
  gateNumber: number;
  hasScanner: boolean | null;
  lprIp: string | null;
  pcIp: string | null;
  controlIp: string;
  isAssigned: boolean;
  assignedTo: string | null;
  hasQrPrinterName: boolean;
  qrPrinterName: string | null;
  hasReceiptPrinterName: boolean;
  receiptPrinterName: string | null;
  onvifCameraSetting: OnvifCameraSettingDto | null;
}

export interface ParkingConfigurationUpdateCommand {
  entryGatesCount: number;
  exitGatesCount: number;
  allowedParkingSlots: number | null;
  gracePeriodMinutes: number | null;
  priceType: PriceType;
  vehiclePassengerData: VehiclePassengerData;
  printType: PrintType;
  dateTimeFlag: boolean;
  ticketIdFlag: boolean;
  feesFlag: boolean;
  entryGates: GateConfigDto[];
  exitGates: GateConfigDto[];
}

export interface ParkingConfigurationView extends ParkingConfigurationUpdateCommand {
  pricingSchemaId?: string | null;
  pricingSchemaName?: string | null;
}

function gatesMatch(expected: GateConfigDto[], saved: GateConfigDto[]): boolean {
  if (expected.length !== saved.length) return false;

  return expected.every(({ gateId, onvifCameraSetting, ...fields }) => {
    // New gates receive their IDs on the server. Gate numbers are unique within each direction.
    const gate = saved.find((g) =>
      gateId ? g.gateId === gateId : g.gateNumber === fields.gateNumber,
    );
    if (!gate?.gateId) return false;

    const camera = gate.onvifCameraSetting;
    const sameCamera =
      onvifCameraSetting === null
        ? camera === null
        : camera?.urlRequest === onvifCameraSetting.urlRequest &&
          camera.userName === onvifCameraSetting.userName &&
          camera.password === onvifCameraSetting.password;

    return (
      sameCamera &&
      (Object.keys(fields) as (keyof typeof fields)[]).every((key) => fields[key] === gate[key])
    );
  });
}

export function configurationMatches(
  { entryGates, exitGates, ...settings }: ParkingConfigurationUpdateCommand,
  saved: ParkingConfigurationView,
): boolean {
  return (
    (Object.keys(settings) as (keyof typeof settings)[]).every(
      (key) => settings[key] === saved[key],
    ) &&
    gatesMatch(entryGates, saved.entryGates) &&
    gatesMatch(exitGates, saved.exitGates)
  );
}
