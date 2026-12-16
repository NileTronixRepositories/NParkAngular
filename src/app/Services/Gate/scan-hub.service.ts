import { Injectable } from '@angular/core';
import * as signalR from '@microsoft/signalr';
import { Subject, Observable } from 'rxjs';
import { environment } from '../../Shared/environment/environment';

export type ScanFileMessage = {
  stationId: string;
  fileName: string;
  contentType: string;
  bytes: ArrayBuffer | number[];
  scannedAtUtc: string;
};

@Injectable({ providedIn: 'root' })
export class ScanHubService {
  private conn?: signalR.HubConnection;
  private starting?: Promise<void>;
  private joining?: Promise<void>;
  private desired = '';
  private joined = '';
  readonly joinFailed$ = new Subject<void>();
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
    const conn = (this.conn = this.buildConnection());
    conn.on('ScanFileReceived', (message: ScanFileMessage) => {
      if (
        conn === this.conn &&
        this.desired &&
        this.desired === this.joined &&
        message?.stationId?.trim().toLowerCase() === this.joined.toLowerCase()
      ) {
        this.scanSubject.next(message);
      }
    });
    conn.onreconnecting(() => {
      if (this.conn === conn) this.resetJoin();
    });
    conn.onreconnected(() => {
      if (this.conn !== conn) return;
      this.resetJoin();
      return this.joinCurrent(conn);
    });
    conn.onclose(() => {
      if (this.conn === conn && this.desired) {
        this.resetJoin();
        this.joinFailed$.next();
      }
    });
    this.starting = conn.start().finally(() => {
      if (conn === this.conn) this.starting = undefined;
    });
    return this.starting;
  }

  async joinStation(stationId: string): Promise<void> {
    const station = stationId.trim();
    if (!station) return this.stop();
    if (this.desired && this.desired !== station) void this.stop().catch(() => undefined);
    this.desired = station;
    const ready = this.start();
    const conn = this.conn;
    try {
      await ready;
      if (conn && conn === this.conn) await this.joinCurrent(conn);
    } catch {
      if (conn === this.conn) this.joinFailed$.next();
    }
  }

  private async joinCurrent(conn: signalR.HubConnection): Promise<void> {
    const station = this.desired;
    if (!station || this.joined === station || conn.state !== signalR.HubConnectionState.Connected)
      return;
    if (this.joining) return this.joining;
    const join = conn.invoke<void>('JoinStation', station);
    this.joining = join.catch(() => undefined);
    const pending = this.joining;
    try {
      await join;
      if (this.joining === pending) this.joined = station;
    } catch {
      if (this.joining === pending) this.joinFailed$.next();
    } finally {
      if (this.joining === pending) this.joining = undefined;
    }
  }

  private resetJoin(): void {
    this.joined = '';
    this.joining = undefined;
  }

  async stop(): Promise<void> {
    const conn = this.conn;
    this.conn = undefined;
    this.starting = undefined;
    this.desired = '';
    this.resetJoin();
    conn?.off('ScanFileReceived');
    await conn?.stop();
  }
}
