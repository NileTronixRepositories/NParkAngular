import { inject, signal } from '@angular/core';
import { HubConnection, HubConnectionBuilder, LogLevel } from '@microsoft/signalr';
import { Subject } from 'rxjs';
import { AuthService } from '../Auth/auth-service';

export type HubStatus =
  'Connected' | 'Connecting' | 'Reconnecting' | 'Disconnected' | 'Unauthorized';

function denied(error: unknown): boolean {
  return /\b(401|403|unauthorized|forbidden)\b/i.test(String(error));
}

/** A connection belongs to exactly one active JWT. Session lifecycle owns disposal. */
export abstract class SessionHub {
  private readonly auth = inject(AuthService);
  private readonly status = signal<HubStatus>('Disconnected');
  readonly state = this.status.asReadonly();
  private readonly reconnected = new Subject<void>();
  readonly reconnected$ = this.reconnected.asObservable();
  private hub?: HubConnection;
  private token?: string;
  private starting?: Promise<void>;
  private stopping = Promise.resolve();

  protected abstract get url(): string;
  protected abstract register(on: (name: string, listener: (data: any) => void) => void): void;

  start(): Promise<void> {
    const token = this.auth.activeToken();
    if (!token) {
      void this.stop();
      this.status.set('Unauthorized');
      return Promise.reject(new Error('Unauthorized'));
    }
    if (this.token === token && this.hub) return this.starting ?? Promise.resolve();
    if (this.hub) void this.stop();
    this.token = token;
    this.status.set('Connecting');
    const current = () => this.hub === hub && this.auth.activeToken() === token;
    const hub: HubConnection = new HubConnectionBuilder()
      .withUrl(this.url, {
        accessTokenFactory: (): string => (current() ? token : ''),
        withCredentials: false,
      })
      .configureLogging(LogLevel.None)
      .withAutomaticReconnect({
        nextRetryDelayInMilliseconds: ({ retryReason, previousRetryCount }) => {
          if (!current() || denied(retryReason)) {
            if (current()) this.status.set('Unauthorized');
            return null;
          }
          return [0, 2000, 10000, 30000][previousRetryCount] ?? null;
        },
      })
      .build();
    this.hub = hub;
    this.register((name, listener) =>
      hub.on(name, (data) => {
        if (current()) listener(data);
      }),
    );
    hub.onreconnecting(() => {
      if (current()) this.status.set('Reconnecting');
    });
    hub.onreconnected(() => {
      if (!current()) return;
      this.status.set('Connected');
      this.reconnected.next();
    });
    hub.onclose((error) => {
      if (this.hub !== hub) return;
      this.hub = undefined;
      this.token = undefined;
      this.status.set(
        denied(error) || this.state() === 'Unauthorized' ? 'Unauthorized' : 'Disconnected',
      );
    });
    this.starting = this.stopping.then(async () => {
      if (!current()) return;
      try {
        await hub.start();
        if (current()) this.status.set('Connected');
        else void hub.stop().catch(() => undefined);
      } catch (error) {
        if (this.hub !== hub) return;
        this.hub = undefined;
        this.token = undefined;
        this.status.set(denied(error) ? 'Unauthorized' : 'Disconnected');
        throw new Error('Realtime connection unavailable');
      }
    });
    return this.starting;
  }

  async reconnect(): Promise<void> {
    const token = this.auth.activeToken();
    await this.stop();
    if (!token || this.auth.activeToken() !== token) return;
    await this.start();
    if (this.token === token && this.state() === 'Connected') this.reconnected.next();
  }

  stop(): Promise<void> {
    const hub = this.hub;
    this.hub = undefined;
    this.token = undefined;
    this.starting = undefined;
    this.status.set('Disconnected');
    if (hub) this.stopping = this.stopping.then(() => hub.stop()).catch(() => undefined);
    return this.stopping;
  }
}
