import {
  Component,
  Inject,
  Input,
  Output,
  EventEmitter,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  HostListener,
} from '@angular/core';
import { GateDevicePeripheral } from '../../../Domain/Auth/auth.models';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipePipe } from '../../../Services/i18n/translate-pipe-pipe';
import { I18N_DICT, I18nDict } from '../../../Services/i18n/i18n.tokens';
import { LanguageService } from '../../../Services/i18n/language-service';
import { TicketsServices } from '../../../Services/Tickets/tickets-services';
import { ToastServices } from '../../../Services/Toster/toast-services';
import { TicketDto } from '../../../Domain/tickets/tickets.model';
import { Subject } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';

@Component({
  selector: 'app-exit-gate-devices-block-component',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipePipe],
  templateUrl: './exit-gate-devices-block-component.html',
  styleUrl: './exit-gate-devices-block-component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExitGateDevicesBlockComponent {
  @Input() gatePeripheral: GateDevicePeripheral | null = null;
  @Input() scannedFile: {
    name: string;
    url: string;
    safeUrl?: any;
    type: string;
    bytes: any;
  } | null = null;
  @Output() ticketSelected = new EventEmitter<TicketDto>();
  @Output() searchTicketNumber = new EventEmitter<string>();
  @Output() vehicleDetected = new EventEmitter<string>();
  @Output() scannedFileCleared = new EventEmitter<void>();
  @Input() cameraSnapshotLoading = false;
  @Input() cameraSnapshotDisabled = false;
  @Input() cameraSnapshotTitle = '';
  @Input() detectedVehicleNumber = '';
  @Output() cameraSnapshotClick = new EventEmitter<void>();

  // Manual plate capture
  manualPlate = '';
  manualPlateSubmitting = false;

  // Ticket number search
  ticketNumber = '';
  searchingTicket = false;
  searchResults: TicketDto[] = [];
  showResults = false;
  scannedPreviewOpen = false;

  private searchSubject = new Subject<string>();
  private readonly fallbackDict: Record<string, string> = {
    vehicle_images: 'Vehicle images',
    vehicle_images_attached: 'Vehicle images attached',
    scanner_ready: 'Front View Cam',
    take_snapshot: 'Take snapshot',
    plate: 'Plate',
  };

  constructor(
    public lang: LanguageService,
    @Inject(I18N_DICT) private readonly dict: I18nDict,
    private readonly ticketsSvc: TicketsServices,
    private readonly toast: ToastServices,
    private readonly cdr: ChangeDetectorRef,
  ) {
    // Debounce search like Quick Search
    this.searchSubject
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((query) => {
      this.performSearch(query);
    });
  }

  t(key: string): string {
    return this.lang.translate(this.dict, key, this.fallbackDict[key]);
  }

  get headerVehicleNumber(): string {
    return this.manualPlate?.trim() || this.detectedVehicleNumber?.trim() || '';
  }

  get attachedVehicleImages(): {
    name: string;
    url: string;
    safeUrl?: any;
    type: string;
    bytes: any;
  }[] {
    return this.scannedFile ? [this.scannedFile] : [];
  }

  get canSubmitManualPlate(): boolean {
    return !!this.manualPlate?.trim() && !this.manualPlateSubmitting;
  }

  get canSearchTicket(): boolean {
    return !!this.ticketNumber?.trim() && !this.searchingTicket;
  }

  onManualPlateChange(value: string): void {
    this.manualPlate = this.normalizePlate(value);
    this.cdr.markForCheck();
  }

  submitManualPlate(): void {
    const plate = this.normalizePlate(this.manualPlate);
    if (!plate || this.manualPlateSubmitting) return;

    this.manualPlateSubmitting = true;
    this.vehicleDetected.emit(plate);
    this.manualPlate = '';
    this.manualPlateSubmitting = false;
    this.cdr.markForCheck();
  }

  onManualPlateKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    event.stopPropagation();
    this.submitManualPlate();
  }

  onSearchInput(value: string): void {
    this.ticketNumber = value;
    this.searchSubject.next(value);
    this.showResults = !!value.trim();
    this.cdr.markForCheck();
  }

  searchTicketByNumber(): void {
    const number = this.ticketNumber?.trim();
    if (!number) return;

    this.searchSubject.next(number);
  }

  private performSearch(query: string): void {
    if (!query?.trim()) {
      this.searchResults = [];
      this.showResults = false;
      this.cdr.markForCheck();
      return;
    }

    this.searchingTicket = true;
    this.cdr.markForCheck();

    this.ticketsSvc.searchTickets(query).subscribe({
      next: (results) => {
        this.searchResults = results;
        this.showResults = results.length > 0;
        this.cdr.markForCheck();
      },
      error: (err) => {
        console.error('searchTickets error', err);
        this.toast.fromProblem(err);
        this.searchResults = [];
        this.showResults = false;
        this.cdr.markForCheck();
      },
      complete: () => {
        this.searchingTicket = false;
        this.cdr.markForCheck();
      },
    });
  }

  selectResult(ticket: TicketDto): void {
    const identifier = ticket.ticketNumber || String(ticket.id);
    this.ticketSelected.emit(ticket);
    this.searchTicketNumber.emit(identifier);
    this.ticketNumber = '';
    this.searchResults = [];
    this.showResults = false;
    this.cdr.markForCheck();
  }

  clearSearch(): void {
    this.ticketNumber = '';
    this.searchResults = [];
    this.showResults = false;
    this.cdr.markForCheck();
  }

  openScannedPreview(): void {
    if (!this.scannedFile?.type?.startsWith('image/')) return;
    this.scannedPreviewOpen = true;
    this.cdr.markForCheck();
  }

  closeScannedPreview(): void {
    this.scannedPreviewOpen = false;
    this.cdr.markForCheck();
  }

  isPreviewSelected(fileUrl: string): boolean {
    return this.scannedFile?.url === fileUrl;
  }

  selectScannedPreview(): void {
    this.openScannedPreview();
  }

  clearScannedFile(event?: Event): void {
    event?.stopPropagation();
    this.scannedFileCleared.emit();
  }

  onCameraSnapshotClick(): void {
    if (this.cameraSnapshotLoading || this.cameraSnapshotDisabled) return;
    this.cameraSnapshotClick.emit();
  }

  @HostListener('document:keydown', ['$event'])
  onDocumentKeydown(event: KeyboardEvent): void {
    if (!this.scannedPreviewOpen || event.key !== 'Escape') return;
    event.preventDefault();
    this.closeScannedPreview();
  }

  trackByTicketNumber(_index: number, item: TicketDto): string {
    return (item.ticketNumber ?? item.id ?? _index).toString();
  }

  private normalizePlate(value: string): string {
    const compact = String(value ?? '')
      .replace(/[\s\u00a0\u2000-\u200f\u2028-\u202f\u205f\u3000]+/g, '')
      .trim()
      .toUpperCase();

    const letters: string[] = [];
    const suffix: string[] = [];

    for (const char of Array.from(compact)) {
      if (this.isPlateLetter(char) && suffix.length === 0) {
        letters.push(char);
      } else {
        suffix.push(char);
      }
    }

    return [letters.join(' '), suffix.join('')].filter(Boolean).join(' ');
  }

  private isPlateLetter(char: string): boolean {
    return /^[A-Z\u0600-\u06FF]$/.test(char);
  }
}
