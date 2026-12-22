import { ComponentFixture, TestBed } from '@angular/core/testing';

import { GateDevicesBlockComponent } from './gate-devices-block-component';

describe('GateDevicesBlockComponent', () => {
  let component: GateDevicesBlockComponent;
  let fixture: ComponentFixture<GateDevicesBlockComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GateDevicesBlockComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(GateDevicesBlockComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('t', (key: string) => key);
    fixture.componentRef.setInput('gatePeripheral', { pcIp: '', lprIp: '', hasLpr: true });
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('shows the plate as an editable value in the LPR field', async () => {
    fixture.componentRef.setInput('manualLprPlate', 'S U B 101');
    fixture.detectChanges();
    await fixture.whenStable();

    const field = component.manualLprPlateArea!.nativeElement;
    const submit: HTMLButtonElement = field.parentElement!.querySelector('button')!;
    expect(field.placeholder).toBe('plate');
    expect(field.value).toBe('S U B 101');
    expect(submit.disabled).toBeFalse();

    fixture.componentRef.setInput('manualLprPlate', 'S-UB101');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(field.value).toBe('S-U B 101');
    expect(submit.disabled).toBeFalse();
  });

  it('formats manual typing without changing the emitted plate or jumping the caret', () => {
    const field = component.manualLprPlateArea!.nativeElement;
    const manualPlate = jasmine.createSpy('manual plate');
    component.manualLprPlateChange.subscribe(manualPlate);
    const plate = '\u0633\u064A\u0628123';
    field.value = plate;
    field.setSelectionRange(2, 2);
    field.dispatchEvent(new Event('input'));

    expect(field.value).toBe('\u0633 \u064A \u0628 123');
    expect(field.selectionStart).toBe(3);
    expect(manualPlate).toHaveBeenCalledOnceWith(plate);
  });

  it('keeps significant characters and groups digits in the display', async () => {
    fixture.componentRef.setInput('manualLprPlate', 'S-UB\u200C1 2\u0663');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.manualLprPlateArea!.nativeElement.value).toBe('S-U B\u200C12\u0663');
  });

  it('hides the Start Scan button by default while preserving Take Snapshot', () => {
    const snapshotBtn: HTMLButtonElement | null =
      fixture.nativeElement.querySelector('.camera-snapshot-btn');
    const scanBtn: HTMLButtonElement | null =
      fixture.nativeElement.querySelector('.ambir-scan-btn');

    expect(snapshotBtn).not.toBeNull();
    expect(scanBtn).toBeNull();
  });

  it('shows Start Scan directly beside Take Snapshot when enabled and guards repeated clicks while scanning', () => {
    const scanSpy = jasmine.createSpy('ambirScanClick');
    const snapshotSpy = jasmine.createSpy('cameraSnapshotClick');
    component.ambirScanClick.subscribe(scanSpy);
    component.cameraSnapshotClick.subscribe(snapshotSpy);

    fixture.componentRef.setInput('showAmbirScan', true);
    fixture.detectChanges();

    const actions = fixture.nativeElement.querySelector('.device-section-actions') as HTMLElement;
    const buttons = Array.from(actions.querySelectorAll('button')) as HTMLButtonElement[];
    expect(buttons.length).toBe(2);
    expect(buttons[0].classList.contains('camera-snapshot-btn')).toBeTrue();
    expect(buttons[1].classList.contains('ambir-scan-btn')).toBeTrue();
    expect(buttons[1].textContent?.trim()).toBe('start_scan');

    buttons[0].click();
    buttons[1].click();
    expect(snapshotSpy).toHaveBeenCalledTimes(1);
    expect(scanSpy).toHaveBeenCalledTimes(1);

    fixture.componentRef.setInput('ambirScanLoading', true);
    fixture.detectChanges();
    expect(buttons[1].disabled).toBeTrue();
    expect(buttons[1].textContent?.trim()).toBe('scanning_document');
    buttons[1].click();
    component.onAmbirScanClick();
    expect(scanSpy).toHaveBeenCalledTimes(1);
  });
});
