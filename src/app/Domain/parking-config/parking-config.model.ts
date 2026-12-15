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
  hasScanner?: boolean | null;
  gateNumber: number;
  lprIp?: string | null;
  pcIp?: string | null;
  controlIp: string;
  gateId: string | null;
  isAssigned?: boolean;
  assignedTo?: string | null;
  hasQrPrinterName: boolean;
  qrPrinterName?: string | null;
  hasReceiptPrinterName: boolean;
  receiptPrinterName?: string | null;
  onvifCameraSetting?: OnvifCameraSettingDto | null;
}


export interface TicketCardDto {
  startDate: string;
  ticketIdPrefix: string;
}

export interface ParkingConfigurationUpdateCommand {
  entryGatesCount: number;
  exitGatesCount: number;
  allowedParkingSlots: number | null;

  priceType: PriceType;
  gracePeriodMinutes: number | null;

  vehiclePassengerData: VehiclePassengerData;
  printType: PrintType;

  dateTimeFlag: boolean;
  ticketIdFlag: boolean;
  feesFlag: boolean;

  entryGates: GateConfigDto[];

  exitGates: GateConfigDto[];
}

export interface ParkingConfigurationView {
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

  /** @deprecated Ignored by frontend operational configuration. */
  pricingSchemaId?: string | null;
  /** @deprecated Ignored by frontend operational configuration. */
  pricingSchemaName?: string | null;

  ticketCard?: TicketCardDto;

  entryGates: GateConfigDto[];
  exitGates: GateConfigDto[];
}
