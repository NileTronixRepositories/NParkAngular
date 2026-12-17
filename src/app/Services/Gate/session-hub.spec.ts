import { TestBed } from '@angular/core/testing';
import { HubConnectionBuilder, IHttpConnectionOptions } from '@microsoft/signalr';
import { DashboardHubService } from '../OverView/dashboard-hub.service';
import { LprSignalRService } from './lpr-signalr.service';
import { AuthService } from '../Auth/auth-service';

describe('Session scoped SignalR', () => {
  let token: string | null;
  const connection = () => ({
    start: jasmine.createSpy('start').and.resolveTo(),
    stop: jasmine.createSpy('stop').and.resolveTo(),
    on: jasmine.createSpy('on'),
    onclose: jasmine.createSpy('onclose'),
    onreconnecting: jasmine.createSpy('onreconnecting'),
    onreconnected: jasmine.createSpy('onreconnected'),
  });
  beforeEach(() => {
    token = 'grant-a';
    TestBed.configureTestingModule({
      providers: [{ provide: AuthService, useValue: { activeToken: () => token } }],
    });
  });

  for (const name of ['lpr', 'notifications']) {
    it(
      name + ' binds JWT, suppresses stale events, reconnects read-only and stops on disposal',
      async () => {
        const first = connection(),
          next = connection();
        const url = spyOn(HubConnectionBuilder.prototype, 'withUrl').and.callThrough();
        const build = spyOn(HubConnectionBuilder.prototype, 'build').and.returnValues(
          first as any,
          next as any,
        );
        const hub =
          name === 'lpr' ? TestBed.inject(LprSignalRService) : TestBed.inject(DashboardHubService);
        const receive = jasmine.createSpy('received');
        const reconnect = jasmine.createSpy('reconnected');
        hub.reconnected$.subscribe(reconnect);
        if (hub instanceof LprSignalRService) hub.exitProcessed$.subscribe(receive);
        else hub.activeTicketsChanged$.subscribe(receive);
        const event = name === 'lpr' ? 'lprExitProcessed' : 'ActiveTicketsChanged';
        const deliver = (conn: ReturnType<typeof connection>) =>
          conn.on.calls
            .allArgs()
            .find((args) => args[0] === event)![1]({ gateId: 'gate' });
        await Promise.all([hub.start(), hub.start()]);
        expect(build).toHaveBeenCalledTimes(1);
        expect(first.start).toHaveBeenCalledTimes(1);
        const options = url.calls.first().args[1] as IHttpConnectionOptions;
        expect(options.accessTokenFactory!()).toBe('grant-a');
        expect(options.withCredentials).toBeFalse();
        deliver(first);
        first.onreconnecting.calls.first().args[0]();
        expect(hub.state()).toBe('Reconnecting');
        first.onreconnected.calls.first().args[0]();
        expect(reconnect).toHaveBeenCalledTimes(1);
        token = 'grant-b';
        expect(options.accessTokenFactory!()).toBe('');
        await hub.start();
        expect(first.stop).toHaveBeenCalledTimes(1);
        deliver(first);
        deliver(next);
        token = null;
        deliver(next);
        await expectAsync(hub.start()).toBeRejected();
        expect(hub.state()).toBe('Unauthorized');
        expect(receive).toHaveBeenCalledTimes(2);
        await hub.stop();
      },
    );
  }

  it('transitions to Unauthorized on 401/403 without infinite reconnect and stops mid-handshake connections on session change', async () => {
    const authFailConn = connection();
    authFailConn.start.and.rejectWith(new Error('HTTP 401 Unauthorized'));
    let resolvePendingStart!: () => void;
    const pendingConn = connection();
    pendingConn.start.and.returnValue(
      new Promise<void>((resolve) => {
        resolvePendingStart = resolve;
      }),
    );

    const retrySpy = spyOn(HubConnectionBuilder.prototype, 'withAutomaticReconnect').and.callThrough();
    spyOn(HubConnectionBuilder.prototype, 'build').and.returnValues(
      authFailConn as any,
      pendingConn as any,
    );

    const hub = TestBed.inject(LprSignalRService);
    await expectAsync(hub.start()).toBeRejected();
    expect(hub.state()).toBe('Unauthorized');

    const retryPolicy = retrySpy.calls.first().args[0] as {
      nextRetryDelayInMilliseconds: (ctx: any) => number | null;
    };
    expect(
      retryPolicy.nextRetryDelayInMilliseconds({
        retryReason: new Error('403 Forbidden'),
        previousRetryCount: 0,
      }),
    ).toBeNull();

    const startPromise = hub.start();
    token = 'grant-replaced';
    await hub.stop();
    resolvePendingStart();
    await startPromise;
    expect(pendingConn.stop).toHaveBeenCalled();
    expect(hub.state()).toBe('Disconnected');
  });
});
