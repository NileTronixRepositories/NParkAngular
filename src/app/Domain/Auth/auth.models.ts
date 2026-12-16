export enum GateType {
  Entrance = 1,
  Exit = 2,
}

export interface LoginRequest {
  userName: string;
  password: string;
}

export interface LoginFirstTimeCommand extends LoginRequest {
  newPassword: string;
  confirmedPassword: string;
}

export interface GateDevicePeripheral {
  pcIp: string;
  lprIp: string;
  hasScanner?: boolean | null;
  hasPc: boolean;
  hasLpr: boolean;
  gateNumber: number;
  gateType: GateType;
}

export interface GateDto {
  gateId: string; // Guid as string
  gateName: string;
  gateType: GateType;
}
export interface AuthResponse {
  token: string;
  roleName: string;
  permissions: string[];
  gateDevicePeripheral?: GateDevicePeripheral | null;
  gateId?: string | number | null;
}
