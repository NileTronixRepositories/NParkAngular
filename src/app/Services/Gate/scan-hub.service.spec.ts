import { HubConnectionState } from '@microsoft/signalr';
import { ScanHubService } from './scan-hub.service';
import { supportsVehicleImage } from './vehicle-images';

describe('Scanner station', () => {
  function connection() {
    return {
      state: HubConnectionState.Connected,
      start: jasmine.createSpy().and.resolveTo(),
      stop: jasmine.createSpy().and.resolveTo(),
      on: jasmine.createSpy(),
      off: jasmine.createSpy(),
      onreconnecting: jasmine.createSpy(),
      onreconnected: jasmine.createSpy(),
      onclose: jasmine.createSpy(),
      invoke: jasmine.createSpy().and.resolveTo(),
    };
  }

  it('shares concurrent starts and joins, rejoins once and ignores obsolete events', async () => {
    const service = new ScanHubService();
    const first = connection();
    const second = connection();
    spyOn<any>(service, 'buildConnection').and.returnValues(first, second);
    const received = jasmine.createSpy();
    service.scan$.subscribe(received);
    await Promise.all([service.start(), service.joinStation('a'), service.joinStation('a')]);
    expect(first.start).toHaveBeenCalledTimes(1);
    expect(first.on).toHaveBeenCalledTimes(1);
    expect(first.invoke).toHaveBeenCalledOnceWith('JoinStation', 'a');
    const rejoin = first.onreconnected.calls.first().args[0];
    await rejoin();
    expect(first.invoke).toHaveBeenCalledTimes(2);
    const deliver = first.on.calls.first().args[1];
    deliver({ stationId: 'a' });
    deliver({ stationId: 'b' });
    await service.joinStation('b');
    await rejoin();
    deliver({ stationId: 'a' });
    expect(received).toHaveBeenCalledTimes(1);
    expect(first.invoke).toHaveBeenCalledTimes(2);
    await service.stop();
    await second.onreconnected.calls.first().args[0]();
    expect(second.invoke).toHaveBeenCalledOnceWith('JoinStation', 'b');
  });

  it('reports a rejected rejoin and permits the next reconnect', async () => {
    const service = new ScanHubService();
    const hub = connection();
    spyOn<any>(service, 'buildConnection').and.returnValue(hub);
    const failed = jasmine.createSpy();
    service.joinFailed$.subscribe(failed);
    await service.joinStation('a');
    hub.invoke.and.rejectWith(new Error('unavailable'));
    await hub.onreconnected.calls.first().args[0]();
    expect(failed).toHaveBeenCalledTimes(1);
    hub.invoke.and.resolveTo();
    await hub.onreconnected.calls.first().args[0]();
    expect(hub.invoke).toHaveBeenCalledTimes(3);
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
