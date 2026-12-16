import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import {
  configurationMatches,
  PriceType,
  PrintType,
  VehiclePassengerData,
} from '../../Domain/parking-config/parking-config.model';
import { ConfigurationComponent } from './configuration-component';
import { toGateDto } from './gate-form';

describe('Parking configuration editor', () => {
  let fixture: ComponentFixture<ConfigurationComponent>;
  let editor: ConfigurationComponent;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ConfigurationComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations()],
    });
    fixture = TestBed.createComponent(ConfigurationComponent);
    editor = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
  });

  function enterGateDetails() {
    editor.state = 'ready';
    editor.step1Form.patchValue({ entryGatesCount: 1, exitGatesCount: 1 });
    editor.step2Form.patchValue({
      priceType: PriceType.Entry,
      vehiclePassengerData: VehiclePassengerData.Both,
      printType: PrintType.RFID,
    });
    editor.goNext();
    const entry = editor.settings.entryGates.at(0);
    const exit = editor.settings.exitGates.at(0);
    entry.patchValue({ gateId: crypto.randomUUID(), controlIp: '54319' });
    exit.patchValue({ gateId: crypto.randomUUID(), controlIp: '::1' });
    return { entry, exit };
  }

  it('prevents saving before settings have loaded', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    editor.goNext();
    editor.save();
    http.expectNone((req) => req.method === 'POST');
  });

  it('removes the password input and never restores the previous password on re-enable', async () => {
    fixture.detectChanges();
    const { entry } = enterGateDetails();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const toggle = root.querySelector<HTMLButtonElement>('.gate-subpanel-title button')!;
    toggle.click();
    fixture.detectChanges();
    const password = root.querySelector<HTMLInputElement>('input[formControlName="password"]')!;
    expect(password.autocomplete).toBe('new-password');
    password.value = crypto.randomUUID();
    password.dispatchEvent(new Event('input'));
    expect(entry.controls.onvifCameraSetting.invalid).toBeTrue();
    toggle.click();
    fixture.detectChanges();
    expect(root.querySelector('input[formControlName="password"]')).toBeNull();
    expect(toGateDto(entry).onvifCameraSetting).toBeNull();
    toggle.click();
    fixture.detectChanges();
    expect(entry.controls.onvifCameraSetting.controls.password.value).toBe('');
  });

  it('keeps other gates, nullable values and the selected print type intact when clearing manually', () => {
    const { entry, exit } = enterGateDetails();
    const credentials = {
      urlRequest: location.origin,
      userName: location.hostname,
      password: ' ' + crypto.randomUUID() + ' ',
    };
    for (const gate of [entry, exit]) {
      editor.toggleCamera(gate);
      gate.controls.onvifCameraSetting.setValue(credentials);
    }
    const before = editor.buildDto();
    entry.controls.onvifCameraSetting.setValue({ urlRequest: '', userName: ' ', password: '' });
    const after = editor.buildDto();
    expect(after.entryGates[0].onvifCameraSetting).toBeNull();
    expect(after.exitGates[0].onvifCameraSetting).toEqual(credentials);
    expect(after.printType).toBe(PrintType.RFID);
    expect(after.allowedParkingSlots).toBeNull();
    expect(after.gracePeriodMinutes).toBeNull();
    expect(configurationMatches(after, before)).toBeFalse();
    expect(configurationMatches(after, after)).toBeTrue();
    editor.toggleCamera(exit);
    expect(editor.buildDto().exitGates[0].onvifCameraSetting).toBeNull();
  });

  it('verifies the readback before showing success and never patches stale credentials', () => {
    const { entry } = enterGateDetails();
    editor.toggleCamera(entry);
    entry.controls.onvifCameraSetting.setValue({
      urlRequest: location.origin,
      userName: location.hostname,
      password: crypto.randomUUID(),
    });
    const beforeRemoval = editor.buildDto();
    editor.toggleCamera(entry);
    editor.save();
    http
      .expectOne((req) => req.method === 'POST')
      .flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne((req) => req.method === 'GET').flush(beforeRemoval);
    expect(editor.state).toBe('unconfirmed');
    expect(editor.buildDto().entryGates[0].onvifCameraSetting).toBeNull();
  });

  it('reloads a confirmed removal and keeps it cleared after reopening the form', () => {
    const { exit } = enterGateDetails();
    editor.toggleCamera(exit);
    editor.toggleCamera(exit);
    editor.save();
    const update = http.expectOne((req) => req.method === 'POST');
    update.flush(null, { status: 204, statusText: 'No Content' });
    const readback = http.expectOne((req) => req.method === 'GET');
    expect(readback.request.headers.get('Cache-Control')).toContain('no-cache');
    readback.flush(update.request.body);
    expect(editor.state).toBe('ready');
    editor.load();
    http.expectOne((req) => req.method === 'GET').flush(update.request.body);
    editor.goNext();
    expect(editor.settings.exitGates.at(0).controls.onvifCameraSetting.disabled).toBeTrue();
    expect(editor.buildDto()).toEqual(update.request.body);
  });

  it('blocks incomplete credentials and sends an explicit null only once after clearing', () => {
    const { exit } = enterGateDetails();
    editor.toggleCamera(exit);
    const camera = exit.controls.onvifCameraSetting;
    camera.controls.urlRequest.setValue(location.origin);
    editor.save();
    http.expectNone((req) => req.method === 'POST');
    camera.controls.urlRequest.setValue('');
    editor.save();
    editor.save();
    const update = http.expectOne(
      (req) => req.method === 'POST' && req.url.endsWith('/ParkingConfiguration/Update'),
    );
    expect(update.request.body.exitGates[0].onvifCameraSetting).toBeNull();
    update.flush(null, { status: 204, statusText: 'No Content' });
    expect(editor.state).toBe('checking');
    http
      .expectOne((req) => req.method === 'GET' && req.url.endsWith('/ParkingConfiguration/Get'))
      .error(new ProgressEvent('error'));
    expect(editor.state).toBe('unconfirmed');
    expect(editor.buildDto().exitGates[0].onvifCameraSetting).toBeNull();
  });
});
