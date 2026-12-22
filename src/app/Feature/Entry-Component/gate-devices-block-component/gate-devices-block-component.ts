import { vehicleImageAccept } from '../../../Services/Gate/vehicle-images';
import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { SafePipe } from '../../../Pipes/safe.pipe';
import { formatPlateForDisplay } from '../plate-display';

import { GateDevicePeripheral } from '../../../Domain/Auth/auth.models';

type EntryPreviewFile = {
  name: string;
  url: string;
  safeUrl?: any;
  type: string;
  file: File;
  source?: 'scanner' | 'snapshot' | 'upload';
};

@Component({
  selector: 'app-gate-devices-block-component',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule],
  templateUrl: './gate-devices-block-component.html',
  styleUrls: ['./gate-devices-block-component.css'],
})
export class GateDevicesBlockComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input({ required: true }) t!: (key: string) => string;
  @Input() gatePeripheral: GateDevicePeripheral | null = null;
  @Input() scannedFile: EntryPreviewFile | null = null;
  @Input() uploadedVehicleImages: EntryPreviewFile[] = [];
  readonly vehicleImageAccept = vehicleImageAccept;
  @Input() issueOnPlateAction = false;

  @Input() manualLprPlate: string = '';

  @Input() adding = false;
  @Input() cameraSnapshotLoading = false;
  @Input() cameraSnapshotDisabled = false;
  @Input() cameraSnapshotTitle = '';
  @Input() showAmbirScan = false;
  @Input() ambirScanLoading = false;
  @Input() ambirScanDisabled = false;
  @Input() ambirScanTitle = '';
  @Input() focusRequest = 0;

  @Output() manualLprPlateChange = new EventEmitter<string>();
  @Output() manualLprPlateBlur = new EventEmitter<void>();

  @Output() plateAction = new EventEmitter<void>();
  @Output() vehicleImagesSelected = new EventEmitter<FileList | null>();
  @Output() cameraSnapshotClick = new EventEmitter<void>();
  @Output() ambirScanClick = new EventEmitter<void>();
  @Output() removeVehicleImage = new EventEmitter<number>();

  @ViewChild('manualLprPlateArea') manualLprPlateArea?: ElementRef<HTMLTextAreaElement>;

  scannedPreviewOpen = false;
  previewFile: EntryPreviewFile | null = null;

  private lastPlateKeyAt = 0;
  private scannerBurstBase = '';
  private scannerBurstChars = '';
  private scannerBurstStartedAt = 0;
  private scannerMode = false;
  private focusTimer?: ReturnType<typeof setTimeout>;
  private selectTimer?: ReturnType<typeof setTimeout>;
  private scannerBurstResetTimer?: ReturnType<typeof setTimeout>;
  private readonly scannerBurstIdleMs = 120;
  private readonly scannerDetectionChars = 5;
  private readonly scannerDetectionWindowMs = 220;

  get displayPlate(): string {
    return formatPlateForDisplay(this.manualLprPlate);
  }

  onPlateChange(value: string, field: HTMLTextAreaElement): void {
    const formatted = formatPlateForDisplay(value);
    if (formatted !== value) {
      const caret = formatPlateForDisplay(value.slice(0, field.selectionStart)).length;
      field.value = formatted;
      field.setSelectionRange(caret, caret);
    }

    this.manualLprPlateChange.emit(value);
  }

  onPlateKeydown(event: KeyboardEvent): void {
    if (this.adding) return;

    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      this.onPlateAction();
      return;
    }

    if (event.key.length !== 1 || event.ctrlKey || event.altKey || event.metaKey) return;

    if (this.consumeScannerKey(event)) {
      return;
    }

    this.lastPlateKeyAt = Date.now();
  }

  onPlateFocus(event: FocusEvent): void {
    this.selectTextControl(event.target);
  }

  onPlatePaste(event: ClipboardEvent): void {
    const text = event.clipboardData?.getData('text') ?? '';
    if (!text.trim()) return;

    event.preventDefault();
    event.stopPropagation();
    this.resetScannerBurst();
    this.setPlateValue(text);
  }

  onPlateAction(): void {
    if (!this.adding) this.plateAction.emit();
  }

  onPlateBlur(event: FocusEvent): void {
    if (this.isInteractiveElement(event.relatedTarget)) {
      return;
    }

    this.manualLprPlateBlur.emit();
    this.focusPlateArea(true);
  }

  onVehicleImagesChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.vehicleImagesSelected.emit(input.files);
    input.value = '';
  }

  onCameraSnapshotClick(): void {
    if (this.cameraSnapshotLoading || this.cameraSnapshotDisabled) return;
    this.cameraSnapshotClick.emit();
  }

  onAmbirScanClick(): void {
    if (!this.showAmbirScan || this.ambirScanLoading || this.ambirScanDisabled) return;
    this.ambirScanClick.emit();
  }

  openScannedPreview(file = this.scannedFile): void {
    if (!file) return;
    this.previewFile = file;
    this.scannedPreviewOpen = true;
  }

  closeScannedPreview(): void {
    this.scannedPreviewOpen = false;
    this.previewFile = null;
  }

  ngAfterViewInit(): void {
    this.focusPlateArea(true);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['focusRequest'] && !changes['focusRequest'].firstChange) {
      this.focusPlateArea(true, true);
      return;
    }

    if (changes['manualLprPlate'] || changes['adding']) {
      this.focusPlateArea(!this.manualLprPlate?.trim());
    }
  }

  ngOnDestroy(): void {
    clearTimeout(this.focusTimer);
    clearTimeout(this.selectTimer);
    this.resetScannerBurst();
  }

  @HostListener('document:keydown', ['$event'])
  onDocumentKeydown(event: KeyboardEvent): void {
    if (this.scannedPreviewOpen) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.closeScannedPreview();
      }
      return;
    }

    if (this.adding || event.ctrlKey || event.altKey || event.metaKey) return;
    if (this.isInteractiveElement(event.target)) return;

    const textArea = this.manualLprPlateArea?.nativeElement;
    if (!textArea || document.activeElement === textArea) return;

    if (event.key === 'Enter') {
      event.preventDefault();
      this.focusPlateArea(true);
      this.onPlateAction();
      return;
    }

    if (event.key.length !== 1) return;

    event.preventDefault();
    this.manualLprPlate = event.key;
    this.resetScannerBurst();
    this.lastPlateKeyAt = Date.now();
    this.manualLprPlateChange.emit(this.manualLprPlate);
    this.focusPlateArea();
  }

  private consumeScannerKey(event: KeyboardEvent): boolean {
    const textArea = this.manualLprPlateArea?.nativeElement;
    if (!textArea) return false;

    const now = Date.now();
    const currentValue = textArea.value || this.manualLprPlate || '';
    const gap = this.lastPlateKeyAt ? now - this.lastPlateKeyAt : Number.MAX_SAFE_INTEGER;

    if (!this.lastPlateKeyAt || gap > this.scannerBurstIdleMs) {
      this.scannerBurstBase = currentValue;
      this.scannerBurstChars = '';
      this.scannerBurstStartedAt = now;
      this.scannerMode = false;
    }

    this.scannerBurstChars += event.key;

    const elapsed = now - this.scannerBurstStartedAt;
    const hasExistingBase = !!this.scannerBurstBase.trim();
    const scannerDetected =
      hasExistingBase &&
      (this.scannerMode ||
        (this.scannerBurstChars.length >= this.scannerDetectionChars &&
          elapsed <= this.scannerDetectionWindowMs));

    if (!scannerDetected) {
      this.scheduleScannerBurstReset();
      return false;
    }

    this.scannerMode = true;
    event.preventDefault();
    event.stopPropagation();
    this.setPlateValue(this.scannerBurstChars);
    this.lastPlateKeyAt = now;
    this.scheduleScannerBurstReset();
    return true;
  }

  private setPlateValue(value: string): void {
    this.manualLprPlate = value;
    this.manualLprPlateChange.emit(value);
  }

  private scheduleScannerBurstReset(): void {
    if (this.scannerBurstResetTimer) {
      clearTimeout(this.scannerBurstResetTimer);
    }

    this.scannerBurstResetTimer = setTimeout(() => {
      this.resetScannerBurst();
    }, this.scannerBurstIdleMs);
  }

  private resetScannerBurst(): void {
    if (this.scannerBurstResetTimer) {
      clearTimeout(this.scannerBurstResetTimer);
      this.scannerBurstResetTimer = undefined;
    }
    this.scannerBurstBase = '';
    this.scannerBurstChars = '';
    this.scannerBurstStartedAt = 0;
    this.scannerMode = false;
  }

  private focusPlateArea(selectAll = false, force = false): void {
    clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => {
      const el = this.manualLprPlateArea?.nativeElement;
      if (!el) return;
      if (!force && document.activeElement && this.isInteractiveElement(document.activeElement)) {
        return;
      }
      el.focus();
      if (selectAll) {
        el.select();
      }
    }, 0);
  }

  private selectTextControl(target: EventTarget | null): void {
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    clearTimeout(this.selectTimer);
    this.selectTimer = setTimeout(() => target.select(), 0);
  }

  private isInteractiveElement(target: EventTarget | Element | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    if (target === this.manualLprPlateArea?.nativeElement) return false;

    return !!target.closest('input, textarea, select, button, a, [contenteditable="true"]');
  }
}
