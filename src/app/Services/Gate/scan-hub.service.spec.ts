import { HubConnectionState } from '@microsoft/signalr';
import { environment } from '../../Shared/environment/environment';
import { ScanFileMessage, ScanHubService } from './scan-hub.service';
import { supportsVehicleImage } from './vehicle-images';

describe('ScanHubService direct scanner integration', () => {
  function connection(state: HubConnectionState = HubConnectionState.Connected) {
    return {
      state,
      start: jasmine.createSpy('start').and.resolveTo(),
      stop: jasmine.createSpy('stop').and.resolveTo(),
      on: jasmine.createSpy('on'),
      off: jasmine.createSpy('off'),
      onreconnecting: jasmine.createSpy('onreconnecting'),
      onreconnected: jasmine.createSpy('onreconnected'),
      onclose: jasmine.createSpy('onclose'),
      invoke: jasmine.createSpy('invoke').and.resolveTo(),
    };
  }

  function validMessage(overrides: Partial<ScanFileMessage> = {}): ScanFileMessage {
    return {
      stationId: 'KIOSK-01',
      fileName: 'scan.jpg',
      contentType: 'image/jpeg',
      bytes: 'AQID',
      scannedAtUtc: '2026-12-22T10:00:00Z',
      ...overrides,
    };
  }

  it('shares concurrent starts without invoking JoinStation and accepts any valid StationId (SC-01..SC-06)', async () => {
    const service = new ScanHubService();
    const hub = connection();
    spyOn<any>(service, 'buildConnection').and.returnValue(hub);
    const received: ScanFileMessage[] = [];
    service.scan$.subscribe((msg) => received.push(msg));

    await Promise.all([service.start(), service.start(), service.joinStation('gate-1')]);

    expect(hub.start).toHaveBeenCalledTimes(1);
    expect(hub.on).toHaveBeenCalledTimes(1);
    expect(hub.invoke).not.toHaveBeenCalled();

    const deliver = hub.on.calls.first().args[1] as (msg: unknown) => void;
    const cases: ScanFileMessage[] = [
      validMessage({ stationId: 'gate-1', fileName: 'match.jpg' }),
      validMessage({ stationId: 'gate-2', fileName: 'differ.jpg' }),
      validMessage({ stationId: 'KIOSK-01', fileName: 'kiosk.png', contentType: 'image/png' }),
      validMessage({ stationId: '', fileName: 'empty-station.jpg' }),
      { fileName: 'missing-station.png', contentType: 'image/png', bytes: [1, 2, 3] },
      validMessage({ stationId: null, fileName: 'null-station.jpg', bytes: new ArrayBuffer(4) }),
    ];
    for (const msg of cases) deliver(msg);

    expect(received.length).toBe(cases.length);
    expect(received.map((m) => m.fileName)).toEqual(cases.map((m) => m.fileName));
    expect(hub.invoke).not.toHaveBeenCalled();
  });

  it('rejects null or structurally malformed ScanFileReceived payloads', async () => {
    const service = new ScanHubService();
    const hub = connection();
    spyOn<any>(service, 'buildConnection').and.returnValue(hub);
    const received = jasmine.createSpy('received');
    service.scan$.subscribe(received);

    await service.start();
    const deliver = hub.on.calls.first().args[1] as (msg: unknown) => void;

    deliver(null);
    deliver(undefined);
    deliver('invalid');
    deliver({ fileName: '', contentType: 'image/jpeg', bytes: 'AQID' });
    deliver({ fileName: '   ', contentType: 'image/jpeg', bytes: 'AQID' });
    deliver({ fileName: 'empty-b64.jpg', contentType: 'image/jpeg', bytes: '   ' });
    deliver({ fileName: 'empty-arr.jpg', contentType: 'image/jpeg', bytes: [] });
    deliver({ fileName: 'empty-buf.jpg', contentType: 'image/jpeg', bytes: new ArrayBuffer(0) });
    deliver({ fileName: 'missing-bytes.jpg', contentType: 'image/jpeg' });
    deliver({ fileName: 'bad-mime.jpg', contentType: 123, bytes: 'AQID' });

    expect(received).not.toHaveBeenCalled();
  });

  it('restores image reception after automatic reconnect without re-registering handlers or calling JoinStation (SC-11)', async () => {
    const service = new ScanHubService();
    const hub = connection();
    spyOn<any>(service, 'buildConnection').and.returnValue(hub);
    const received: ScanFileMessage[] = [];
    service.scan$.subscribe((msg) => received.push(msg));

    await service.start();
    const deliver = hub.on.calls.first().args[1] as (msg: unknown) => void;
    const onReconnecting = hub.onreconnecting.calls.first().args[0] as () => void;
    const onReconnected = hub.onreconnected.calls.first().args[0] as () => void;

    hub.state = HubConnectionState.Reconnecting;
    onReconnecting();
    hub.state = HubConnectionState.Connected;
    onReconnected();

    deliver(validMessage({ fileName: 'after-reconnect.jpg', stationId: 'KIOSK-02' }));

    expect(hub.invoke).not.toHaveBeenCalled();
    expect(hub.on).toHaveBeenCalledTimes(1);
    expect(received.length).toBe(1);
    expect(received[0].fileName).toBe('after-reconnect.jpg');
  });

  it('ignores events from obsolete or stopped connections and cleans up handlers on stop/close (SC-13, SC-17)', async () => {
    const service = new ScanHubService();
    const first = connection();
    const second = connection();
    spyOn<any>(service, 'buildConnection').and.returnValues(first, second);
    const received: ScanFileMessage[] = [];
    service.scan$.subscribe((msg) => received.push(msg));

    await service.start();
    const deliverFirst = first.on.calls.first().args[1] as (msg: unknown) => void;

    await service.stop();
    expect(first.off).toHaveBeenCalledWith('ScanFileReceived');
    expect(first.stop).toHaveBeenCalledTimes(1);

    deliverFirst(validMessage({ fileName: 'obsolete-after-stop.jpg' }));
    expect(received.length).toBe(0);

    await service.start();
    const deliverSecond = second.on.calls.first().args[1] as (msg: unknown) => void;
    deliverFirst(validMessage({ fileName: 'obsolete-after-restart.jpg' }));
    deliverSecond(validMessage({ fileName: 'active.jpg' }));

    expect(received.length).toBe(1);
    expect(received[0].fileName).toBe('active.jpg');

    const onClose = second.onclose.calls.first().args[0] as () => void;
    second.state = HubConnectionState.Disconnected;
    onClose();
    deliverSecond(validMessage({ fileName: 'after-close.jpg' }));
    expect(received.length).toBe(1);
  });

  it('stops a superseded connection if stop() is called while start() is still pending', async () => {
    const service = new ScanHubService();
    let resolveStart!: () => void;
    const hub = connection();
    hub.start.and.returnValue(new Promise<void>((resolve) => (resolveStart = resolve)));
    spyOn<any>(service, 'buildConnection').and.returnValue(hub);

    const pending = service.start();
    await service.stop();
    resolveStart();
    await pending;

    expect(hub.off).toHaveBeenCalledWith('ScanFileReceived');
    expect(hub.stop.calls.count()).toBeGreaterThanOrEqual(1);
  });

  it('clears failed start state so a subsequent start() can connect cleanly', async () => {
    const service = new ScanHubService();
    const first = connection();
    const second = connection();
    first.start.and.rejectWith(new Error('offline'));
    spyOn<any>(service, 'buildConnection').and.returnValues(first, second);

    await expectAsync(service.start()).toBeRejectedWithError('offline');
    await service.start();

    expect(first.off).toHaveBeenCalledWith('ScanFileReceived');
    expect(second.start).toHaveBeenCalledTimes(1);
  });

  it('builds the SignalR connection using runtime environment.scanHubUrl', () => {
    const service = new ScanHubService();
    const previousUrl = environment.scanHubUrl;
    try {
      environment.scanHubUrl = 'http://localhost:8003/hubs/scan';
      const built = (service as any).buildConnection();
      expect(built.baseUrl).toBe('http://localhost:8003/hubs/scan');
    } finally {
      environment.scanHubUrl = previousUrl;
    }
  });

  it('accepts only supported extensions and compatible or absent MIME', () => {
    for (const ext of ['JPG', 'jpeg', 'png', 'WebP', 'GIF', 'BMP', 'tif', 'TIFF']) {
      expect(supportsVehicleImage('image.' + ext, '')).toBeTrue();
    }
    for (const ext of ['pdf', 'docx', 'xlsx', 'txt', 'svg', 'heic']) {
      expect(supportsVehicleImage('image.' + ext, 'image/jpeg')).toBeFalse();
    }
    expect(supportsVehicleImage('image.PNG', 'image/jpeg')).toBeFalse();
    expect(supportsVehicleImage('image.tif', 'image/tiff')).toBeTrue();
  });
});
