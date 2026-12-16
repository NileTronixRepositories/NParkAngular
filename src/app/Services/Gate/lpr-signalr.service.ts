import { Injectable } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import { Observable, Subject } from 'rxjs';
import { environment } from '../../Shared/environment/environment';
import {
  GateOperationStatus,
  normalizeGateOperationStatus,
} from '../../Domain/Gate/gate-operation.models';

export interface LprVehicleDetectedEvent {
  gateId: string;
  /** Formatted by the backend for display. May omit characters from the original capture. */
  vehicleNumber: string;
}

export interface MqttCaptureDetectedEvent {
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
export class LprSignalRService {
  private conn?: signalR.HubConnection;
  private startPromise?: Promise<void>;

  private readonly vehicleDetectedSubject = new Subject<LprVehicleDetectedEvent>();
  readonly vehicleDetected$: Observable<LprVehicleDetectedEvent> =
    this.vehicleDetectedSubject.asObservable();

  private readonly mqttCaptureDetectedSubject = new Subject<MqttCaptureDetectedEvent>();
  readonly mqttCaptureDetected$: Observable<MqttCaptureDetectedEvent> =
    this.mqttCaptureDetectedSubject.asObservable();

  async start(): Promise<void> {
    if (this.conn?.state === signalR.HubConnectionState.Connected) return;
    if (this.startPromise) return this.startPromise;

    this.conn = new signalR.HubConnectionBuilder()
      .withUrl(environment.lprHubUrl, {
        transport: signalR.HttpTransportType.WebSockets,
        withCredentials: false,
      })
      .withAutomaticReconnect()
      .build();

    const connection = this.conn;
    this.registerHandlers();

    this.startPromise = this.conn
      .start()
      .catch((err) => {
        console.error('LprSignalR: Connection failed', err);
        throw err;
      })
      .finally(() => {
        if (this.conn === connection) this.startPromise = undefined;
      });

    return this.startPromise;
  }

  async stop(): Promise<void> {
    if (!this.conn) return;

    const connection = this.conn;
    this.conn = undefined;
    this.startPromise = undefined;
    connection.off('lprVehicleDetected');
    connection.off('mqttCaptureDetected');
    await connection.stop();
  }

  private registerHandlers(): void {
    const connection = this.conn;
    if (!connection) return;

    connection.off('lprVehicleDetected');
    connection.on('lprVehicleDetected', (payload: LprVehicleDetectedEvent | any) => {
      if (connection !== this.conn) return;
      const event: LprVehicleDetectedEvent = {
        gateId: payload?.gateId ?? payload?.GateId ?? '',
        vehicleNumber: payload?.vehicleNumber ?? payload?.VehicleNumber ?? '',
      };

      if (!event.gateId || !event.vehicleNumber) return;
      this.vehicleDetectedSubject.next(event);
    });

    connection.off('mqttCaptureDetected');
    connection.on('mqttCaptureDetected', (payload: MqttCaptureDetectedEvent | any) => {
      if (connection !== this.conn) return;
      const rawStatus = payload?.operationStatus ?? payload?.OperationStatus;
      const event: MqttCaptureDetectedEvent = {
        deviceId: String(payload?.deviceId ?? payload?.DeviceId ?? '').trim(),
        captureId: this.toBoolean(payload?.captureId ?? payload?.CaptureId),
        operationId: payload?.operationId ?? payload?.OperationId ?? null,
        operationStatus: rawStatus != null ? normalizeGateOperationStatus(rawStatus) : null,
        ticketId: payload?.ticketId ?? payload?.TicketId ?? null,
        isValidForExit: this.toOptionalBoolean(
          payload?.isValidForExit ?? payload?.IsValidForExit,
        ),
        ticketExited: this.toOptionalBoolean(payload?.ticketExited ?? payload?.TicketExited),
        gateOpened: this.toOptionalBoolean(payload?.gateOpened ?? payload?.GateOpened),
        workflowSucceeded: this.toOptionalBoolean(
          payload?.workflowSucceeded ?? payload?.WorkflowSucceeded,
        ),
        openGateTopic: String(payload?.openGateTopic ?? payload?.OpenGateTopic ?? ''),
        openGatePayload: String(payload?.openGatePayload ?? payload?.OpenGatePayload ?? ''),
        errorCode: payload?.errorCode ?? payload?.ErrorCode ?? null,
        errorMessage: payload?.errorMessage ?? payload?.ErrorMessage ?? null,
      };

      if (!event.deviceId) return;
      if (!event.captureId && !event.operationId && !event.errorCode && !event.ticketExited) return;
      this.mqttCaptureDetectedSubject.next(event);
    });
  }

  private toBoolean(value: unknown): boolean {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value === 1;
    if (typeof value === 'string') return value.trim().toLowerCase() === 'true';
    return false;
  }

  private toOptionalBoolean(value: unknown): boolean | undefined {
    if (value === null || value === undefined) return undefined;
    return this.toBoolean(value);
  }
}
