import { Injectable } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import { Subject, Observable } from 'rxjs';
import { environment } from '../../Shared/environment/environment';

export type ScanFileMessage = {
  stationId?: string | null;
  fileName: string;
  contentType: string;
  bytes: ArrayBuffer | number[] | string;
  scannedAtUtc?: string | null;
};

@Injectable({ providedIn: 'root' })
export class ScanHubService {
  private conn?: signalR.HubConnection;
  private starting?: Promise<void>;
  private readonly scanSubject = new Subject<ScanFileMessage>();
  readonly scan$: Observable<ScanFileMessage> = this.scanSubject.asObservable();

  private buildConnection(): signalR.HubConnection {
    return new signalR.HubConnectionBuilder()
      .withUrl(environment.scanHubUrl, {
        transport: signalR.HttpTransportType.WebSockets,
        withCredentials: false,
      })
      .withAutomaticReconnect()
      .build();
  }

  async start(): Promise<void> {
    if (this.starting) return this.starting;
    if (this.conn && this.conn.state !== signalR.HubConnectionState.Disconnected) return;

    this.conn?.off('ScanFileReceived');
    const conn = (this.conn = this.buildConnection());

    conn.on('ScanFileReceived', (message: ScanFileMessage) => {
      if (
        conn !== this.conn ||
        conn.state === signalR.HubConnectionState.Disconnected ||
        !this.isValidScanMessage(message)
      ) {
        return;
      }
      this.scanSubject.next(message);
    });

    conn.onreconnecting(() => {
      // Automatic reconnect preserves the active connection and registered ScanFileReceived handler.
    });

    conn.onreconnected(() => {
      // No station re-registration or duplicate handler attachment required after reconnect.
    });

    conn.onclose(() => {
      if (this.conn === conn) {
        this.conn = undefined;
        this.starting = undefined;
        conn.off('ScanFileReceived');
      }
    });

    const pending = conn
      .start()
      .then(() => {
        if (conn !== this.conn) {
          conn.off('ScanFileReceived');
          void conn.stop().catch(() => undefined);
        }
      })
      .catch((error) => {
        if (conn === this.conn) {
          this.conn = undefined;
          conn.off('ScanFileReceived');
        }
        throw error;
      })
      .finally(() => {
        if (this.starting === pending) {
          this.starting = undefined;
        }
      });

    this.starting = pending;
    return pending;
  }

  /** @deprecated Station registration is no longer required; delegates directly to start(). */
  async joinStation(_stationId?: string): Promise<void> {
    return this.start();
  }

  async stop(): Promise<void> {
    const conn = this.conn;
    this.conn = undefined;
    this.starting = undefined;
    conn?.off('ScanFileReceived');
    await conn?.stop();
  }

  private isValidScanMessage(message: unknown): message is ScanFileMessage {
    if (!message || typeof message !== 'object') return false;
    const candidate = message as Partial<ScanFileMessage>;
    if (typeof candidate.fileName !== 'string' || !candidate.fileName.trim()) return false;
    if (
      candidate.contentType !== undefined &&
      candidate.contentType !== null &&
      typeof candidate.contentType !== 'string'
    ) {
      return false;
    }
    return this.hasPayloadBytes(candidate.bytes);
  }

  private hasPayloadBytes(bytes: unknown): boolean {
    if (typeof bytes === 'string') return bytes.trim().length > 0;
    if (bytes instanceof ArrayBuffer) return bytes.byteLength > 0;
    if (ArrayBuffer.isView(bytes)) return bytes.byteLength > 0;
    if (Array.isArray(bytes)) return bytes.length > 0;
    return false;
  }
}
