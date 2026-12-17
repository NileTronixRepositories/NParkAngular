import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { environment } from '../../Shared/environment/environment';
import {
  GateOperationResponse,
  GateOperationStatus,
} from '../../Domain/Gate/gate-operation.models';
import { LprAutomationMode } from './gate-services';
import { SessionHub } from './session-hub';

export interface LprVehicleDetectedEvent {
  gateId: string;
  vehicleNumber: string;
}

export interface LprCaptureEvent extends LprVehicleDetectedEvent {
  captureId: string;
  vehicleNumberKey: string;
  automationMode: LprAutomationMode;
  disposition:
    | 'BackendAccepted'
    | 'FrontendAccepted'
    | 'OperationReused'
    | 'NotEligible'
    | 'Rejected'
    | 'DuplicateSuppressed';
  duplicateOf?: string | null;
  ticketId?: string | null;
  reasonCode?: string | null;
  operation?: GateOperationResponse | null;
}

export interface MqttCaptureDetectedEvent {
  gateId?: string;
  controllerIdFromPacket?: number | null;
  deviceId: string;
  captureId: boolean;

  operationId?: string | null;
  operationStatus?: GateOperationStatus | null;

  ticketId?: string | null;

  isValidForExit?: boolean;
  ticketExited?: boolean;
  gateOpened?: boolean;
  workflowSucceeded?: boolean;

  openGateTopic?: string;
  openGatePayload?: string;

  errorCode?: string | null;
  errorMessage?: string | null;
}

@Injectable({ providedIn: 'root' })
export class LprSignalRService extends SessionHub {
  protected get url() {
    return environment.lprHubUrl;
  }
  private readonly detected = new Subject<LprCaptureEvent>();
  private readonly processed = new Subject<LprCaptureEvent>();
  private readonly mqtt = new Subject<MqttCaptureDetectedEvent>();
  readonly vehicleDetected$ = this.detected.asObservable();
  readonly exitProcessed$ = this.processed.asObservable();
  readonly mqttCaptureDetected$ = this.mqtt.asObservable();

  protected register(on: (name: string, listener: (data: any) => void) => void): void {
    on('lprVehicleDetected', (event) => {
      if (event?.gateId && event.vehicleNumber) this.detected.next(event);
    });
    on('lprExitProcessed', (event) => {
      if (event?.gateId) this.processed.next(event);
    });
    on('mqttCaptureDetected', (event) => {
      if (event?.deviceId) this.mqtt.next(event);
    });
  }
}
