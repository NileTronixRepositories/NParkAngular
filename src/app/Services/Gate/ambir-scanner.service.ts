import { HttpBackend, HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, defer, finalize, map, of, throwError, timeout } from 'rxjs';

import { DEFAULT_AMBIR_SCANNER_BASE_URL, environment } from '../../Shared/environment/environment';
import { supportsVehicleImage } from './vehicle-images';

export interface AmbirScanParams {
  autoCrop: boolean;
  autoDeskew: boolean;
  autoRotate: boolean;
  barcodeFilterLevel: string;
  barcodeReadingEnabled: boolean;
  colorMode: string;
  duplexMode: string;
  ocrEnabled: boolean;
  outputFormat: string;
  pageSize: string;
  requestTimeoutSeconds: number;
  resolution: number;
}

export interface AmbirScanRequest {
  kind: 'twainlocalscanner';
  method: 'scan';
  params: AmbirScanParams;
}

export interface AmbirApiImage {
  imageId?: string | null;
  pageNumber?: number | null;
  sheetNumber?: number | null;
  side?: number | null;
  base64Data?: string | null;
  format?: string | null;
  mimeType?: string | null;
}

export interface AmbirApiResults {
  success?: boolean;
  status?: string | null;
  code?: string | number | null;
  errorCode?: string | number | null;
  error?: string | { code?: string | number; message?: string } | null;
  errorMessage?: string | null;
  message?: string | null;
  detected?: string | null;
  description?: string | null;
  [key: string]: unknown;
}

export interface AmbirScanApiResponse {
  commandId?: string | null;
  method?: string | null;
  success?: boolean;
  status?: string | null;
  error?: string | { code?: string | number; message?: string } | null;
  errors?: unknown;
  errorCode?: string | number | null;
  errorMessage?: string | null;
  message?: string | null;
  results?: AmbirApiResults | null;
  data?: {
    images?: AmbirApiImage[] | null;
    [key: string]: unknown;
  } | null;
}

export interface AmbirScannedPage {
  imageId: string | null;
  pageNumber: number;
  sheetNumber: number | null;
  side: number | null;
  fileName: string;
  contentType: string;
  base64Data: string;
}

export interface AmbirScanResult {
  commandId: string | null;
  pages: AmbirScannedPage[];
  skippedInvalidCount: number;
}

export type AmbirScannerErrorCode =
  | 'disabled'
  | 'invalid_config'
  | 'scan_in_progress'
  | 'service_unavailable'
  | 'busy'
  | 'disconnected'
  | 'no_paper'
  | 'paper_jam'
  | 'cancelled'
  | 'timeout'
  | 'empty_response'
  | 'invalid_response'
  | 'invalid_image'
  | 'scanner_error';

export class AmbirScannerError extends Error {
  constructor(
    readonly code: AmbirScannerErrorCode,
    message: string,
    readonly detail?: string | null,
  ) {
    super(message);
    this.name = 'AmbirScannerError';
  }
}

export const AMBIR_HEALTH_TIMEOUT_MS = 5_000;
export const AMBIR_SCAN_TIMEOUT_MS = 90_000;

export const DEFAULT_AMBIR_SCAN_REQUEST: AmbirScanRequest = Object.freeze({
  kind: 'twainlocalscanner',
  method: 'scan',
  params: Object.freeze({
    autoCrop: true,
    autoDeskew: true,
    autoRotate: false,
    barcodeFilterLevel: 'Normal',
    barcodeReadingEnabled: false,
    colorMode: 'Color',
    duplexMode: 'DuplexLongEdge',
    ocrEnabled: false,
    outputFormat: 'png',
    pageSize: 'Auto',
    requestTimeoutSeconds: 0,
    resolution: 300,
  }),
});

const STRICT_BASE64_REGEX =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{4})$/;

const DATA_URI_BASE64_REGEX = /^data:([^;,\s]+);base64,(.+)$/i;

const OK_STATUS_VALUES = new Set(['ok', 'success', 'succeeded', 'completed', 'done', 'healthy']);
const OK_DETECTED_VALUES = new Set(['ok', 'success', 'none']);

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/x-png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/pjpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/x-ms-bmp': 'bmp',
  'image/tiff': 'tif',
  'image/tif': 'tif',
};

@Injectable({
  providedIn: 'root',
})
export class AmbirScannerService {
  // Use HttpBackend directly so NPark auth/language/error interceptors never run against local Ambir.
  private readonly http = new HttpClient(inject(HttpBackend));
  private scanInFlight = false;
  private batchSequence = 0;

  isEnabled(): boolean {
    return environment.ambirScannerEnabled === true;
  }

  isScanning(): boolean {
    return this.scanInFlight;
  }

  getBaseUrl(): string {
    const raw =
      typeof environment.ambirScannerBaseUrl === 'string' && environment.ambirScannerBaseUrl.trim()
        ? environment.ambirScannerBaseUrl
        : DEFAULT_AMBIR_SCANNER_BASE_URL;

    const trimmed = raw.trim().replace(/\/+$/, '');
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return '';
      }
      return `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
    } catch {
      return '';
    }
  }

  checkHealth(timeoutMs = AMBIR_HEALTH_TIMEOUT_MS): Observable<boolean> {
    if (!this.isEnabled()) {
      return of(false);
    }

    const baseUrl = this.getBaseUrl();
    if (!baseUrl) {
      return of(false);
    }

    return this.http
      .get(`${baseUrl}/health`, {
        responseType: 'text',
        withCredentials: false,
      })
      .pipe(
        timeout(timeoutMs),
        map((body) => this.isHealthyResponse(body)),
        catchError(() => of(false)),
      );
  }

  scan(timeoutMs = AMBIR_SCAN_TIMEOUT_MS): Observable<AmbirScanResult> {
    return defer(() => {
      if (!this.isEnabled()) {
        return throwError(
          () => new AmbirScannerError('disabled', 'Ambir scanner integration is disabled.'),
        );
      }

      const baseUrl = this.getBaseUrl();
      if (!baseUrl) {
        return throwError(
          () =>
            new AmbirScannerError(
              'invalid_config',
              'Ambir scanner base URL is missing or invalid.',
            ),
        );
      }

      if (this.scanInFlight) {
        return throwError(
          () => new AmbirScannerError('scan_in_progress', 'A scan request is already in progress.'),
        );
      }

      this.scanInFlight = true;
      const payload: AmbirScanRequest = {
        kind: DEFAULT_AMBIR_SCAN_REQUEST.kind,
        method: DEFAULT_AMBIR_SCAN_REQUEST.method,
        params: { ...DEFAULT_AMBIR_SCAN_REQUEST.params },
      };

      return this.http
        .post<unknown>(`${baseUrl}/api/twain`, payload, {
          headers: new HttpHeaders({ 'Content-Type': 'application/json' }),
          withCredentials: false,
        })
        .pipe(
          timeout(timeoutMs),
          map((response) => this.parseScanResponse(response)),
          catchError((error) => throwError(() => this.classifyError(error))),
          finalize(() => {
            this.scanInFlight = false;
          }),
        );
    });
  }

  private isHealthyResponse(body: unknown): boolean {
    if (typeof body !== 'string') return false;
    const trimmed = body.trim();
    if (!trimmed) return false;
    if (/^healthy$/i.test(trimmed)) return true;

    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown> | null;
      if (!parsed || typeof parsed !== 'object') return false;
      if (parsed['healthy'] === true) return true;
      return typeof parsed['status'] === 'string' && /^healthy$/i.test(parsed['status'].trim());
    } catch {
      return false;
    }
  }

  private parseScanResponse(raw: unknown): AmbirScanResult {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new AmbirScannerError(
        'invalid_response',
        'Ambir scanner returned an invalid response payload.',
      );
    }

    const response = raw as AmbirScanApiResponse;
    this.assertVendorSuccess(response);

    const data = response.data;
    if (!data || typeof data !== 'object' || !Array.isArray(data.images)) {
      throw new AmbirScannerError(
        'invalid_response',
        'Ambir scanner response did not contain a valid images list.',
      );
    }

    if (data.images.length === 0) {
      throw new AmbirScannerError('empty_response', 'Ambir scanner returned no images.');
    }

    this.batchSequence += 1;
    const batchTag = `${Date.now().toString(36)}-${this.batchSequence}`;
    const usedNames = new Set<string>();
    const pages: AmbirScannedPage[] = [];
    let skippedInvalidCount = 0;

    data.images.forEach((item, index) => {
      const parsed = this.parseImageItem(item, index, batchTag, usedNames);
      if (parsed) {
        pages.push(parsed);
      } else {
        skippedInvalidCount += 1;
      }
    });

    if (pages.length === 0) {
      throw new AmbirScannerError(
        'invalid_image',
        'Ambir scanner returned no valid scanned images.',
      );
    }

    return {
      commandId: typeof response.commandId === 'string' ? response.commandId.trim() || null : null,
      pages,
      skippedInvalidCount,
    };
  }

  private assertVendorSuccess(response: AmbirScanApiResponse): void {
    const results =
      response.results && typeof response.results === 'object' && !Array.isArray(response.results)
        ? response.results
        : null;

    const hasExplicitFailureFlag = response.success === false || results?.success === false;
    const errorSignals = [
      this.extractErrorValue(results?.error),
      this.extractText(results?.errorMessage),
      this.extractNonOkCode(results?.errorCode),
      this.extractNonOkCode(results?.code),
      this.extractDetectedFailure(results?.detected),
      this.extractNonOkStatus(results?.status),
      this.extractErrorValue(response.error),
      this.extractErrorsArray(response.errors),
      this.extractText(response.errorMessage),
      this.extractNonOkCode(response.errorCode),
      this.extractNonOkStatus(response.status),
    ].filter((value): value is string => !!value);

    if (!hasExplicitFailureFlag && errorSignals.length === 0) {
      return;
    }

    const detail =
      [
        ...errorSignals,
        this.extractText(results?.description),
        this.extractText(results?.message),
        this.extractText(response.message),
      ]
        .filter((value): value is string => !!value)
        .join(' | ')
        .slice(0, 200) || null;

    const code = this.classifyVendorFailure(detail);
    throw new AmbirScannerError(code, detail || 'Ambir scanner reported a scan failure.', detail);
  }

  private parseImageItem(
    raw: unknown,
    index: number,
    batchTag: string,
    usedNames: Set<string>,
  ): AmbirScannedPage | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return null;
    }

    const item = raw as AmbirApiImage;
    if (typeof item.base64Data !== 'string') {
      return null;
    }

    const normalizedBase64 = this.normalizeBase64(item.base64Data);
    if (!normalizedBase64) {
      return null;
    }

    const resolvedFormat = this.resolveExtensionAndMime(
      item.format,
      item.mimeType ?? normalizedBase64.embeddedMimeType,
    );
    if (!resolvedFormat) {
      return null;
    }

    const pageNumber =
      typeof item.pageNumber === 'number' &&
      Number.isInteger(item.pageNumber) &&
      item.pageNumber > 0
        ? item.pageNumber
        : index + 1;
    const sheetNumber =
      typeof item.sheetNumber === 'number' &&
      Number.isInteger(item.sheetNumber) &&
      item.sheetNumber > 0
        ? item.sheetNumber
        : null;
    const side =
      typeof item.side === 'number' && Number.isInteger(item.side) && item.side >= 0
        ? item.side
        : null;

    const sideLabel = side === 0 ? '-front' : side === 1 ? '-back' : '';
    let fileName = `ambir-p${pageNumber}${sideLabel}-${batchTag}.${resolvedFormat.extension}`;
    if (usedNames.has(fileName)) {
      fileName = `ambir-p${pageNumber}${sideLabel}-${index + 1}-${batchTag}.${resolvedFormat.extension}`;
    }

    if (!supportsVehicleImage(fileName, resolvedFormat.mimeType)) {
      return null;
    }

    usedNames.add(fileName);

    return {
      imageId: typeof item.imageId === 'string' ? item.imageId.trim() || null : null,
      pageNumber,
      sheetNumber,
      side,
      fileName,
      contentType: resolvedFormat.mimeType,
      base64Data: normalizedBase64.data,
    };
  }

  private normalizeBase64(raw: string): { data: string; embeddedMimeType: string | null } | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    let embeddedMimeType: string | null = null;
    let payload = trimmed;

    const dataUriMatch = DATA_URI_BASE64_REGEX.exec(trimmed);
    if (dataUriMatch) {
      embeddedMimeType = dataUriMatch[1].trim().toLowerCase();
      payload = dataUriMatch[2];
    }

    const cleaned = payload.replace(/\s+/g, '');
    if (!cleaned || cleaned.length % 4 !== 0 || !STRICT_BASE64_REGEX.test(cleaned)) {
      return null;
    }

    return { data: cleaned, embeddedMimeType };
  }

  private resolveExtensionAndMime(
    rawFormat: unknown,
    rawMime: unknown,
  ): { extension: string; mimeType: string } | null {
    const normalizedFormat =
      typeof rawFormat === 'string' ? rawFormat.trim().toLowerCase().replace(/^\.+/, '') : '';
    const normalizedMime =
      typeof rawMime === 'string' ? rawMime.trim().toLowerCase().split(';', 1)[0].trim() : '';

    const extFromFormat =
      normalizedFormat === 'jpeg' ? 'jpg' : normalizedFormat === 'tiff' ? 'tif' : normalizedFormat;

    const extension = extFromFormat || MIME_TO_EXT[normalizedMime] || '';
    if (!extension || !Object.hasOwn(EXT_TO_MIME, extension)) {
      return null;
    }

    const mimeType = normalizedMime || EXT_TO_MIME[extension];
    return { extension, mimeType };
  }

  private classifyError(error: unknown): AmbirScannerError {
    if (error instanceof AmbirScannerError) {
      return error;
    }

    if (
      error &&
      typeof error === 'object' &&
      (error as { name?: string }).name === 'TimeoutError'
    ) {
      return new AmbirScannerError('timeout', 'Ambir scanner request timed out.');
    }

    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) {
        return new AmbirScannerError(
          'service_unavailable',
          'Unable to reach local Ambir scanner service.',
        );
      }

      if (error.status === 408 || error.status === 504) {
        return new AmbirScannerError('timeout', 'Ambir scanner request timed out.');
      }

      const bodyDetail = this.extractHttpErrorDetail(error.error);
      const classifiedFromBody = bodyDetail ? this.classifyVendorFailure(bodyDetail) : null;
      if (classifiedFromBody && classifiedFromBody !== 'scanner_error') {
        return new AmbirScannerError(classifiedFromBody, bodyDetail!, bodyDetail);
      }

      if (error.status === 409 || error.status === 423 || error.status === 429) {
        return new AmbirScannerError(
          'busy',
          bodyDetail || 'Ambir scanner is currently busy.',
          bodyDetail,
        );
      }

      if (error.status === 502 || error.status === 503) {
        return new AmbirScannerError(
          'service_unavailable',
          bodyDetail || 'Ambir scanner service is temporarily unavailable.',
          bodyDetail,
        );
      }

      return new AmbirScannerError(
        'scanner_error',
        bodyDetail || `Ambir scanner request failed (HTTP ${error.status}).`,
        bodyDetail,
      );
    }

    return new AmbirScannerError('scanner_error', 'Unexpected Ambir scanner error.');
  }

  private classifyVendorFailure(detail: string | null): AmbirScannerErrorCode {
    if (!detail) return 'scanner_error';
    const text = detail.toLowerCase();

    if (/timeout|timed[\s_-]*out|time[\s_-]*out/.test(text)) {
      return 'timeout';
    }
    if (/busy|in[\s_-]*use|already[\s_-]*scan|locked|session[\s_-]*in[\s_-]*use/.test(text)) {
      return 'busy';
    }
    if (
      /disconnect|not[\s_-]*found|no[\s_-]*scanner|offline|not[\s_-]*connected|no[\s_-]*device|scanner[\s_-]*unavailable|not[\s_-]*ready/.test(
        text,
      )
    ) {
      return 'disconnected';
    }
    if (
      /no[\s_-]*media|no[\s_-]*paper|empty[\s_-]*feeder|feeder[\s_-]*empty|paper[\s_-]*empty/.test(
        text,
      )
    ) {
      return 'no_paper';
    }
    if (/jam|misfeed|double[\s_-]*feed/.test(text)) {
      return 'paper_jam';
    }
    if (/cancel|abort/.test(text)) {
      return 'cancelled';
    }

    return 'scanner_error';
  }

  private extractHttpErrorDetail(body: unknown): string | null {
    if (!body) return null;
    if (typeof body === 'string') {
      const trimmed = body.trim();
      if (!trimmed) return null;
      try {
        return this.extractHttpErrorDetail(JSON.parse(trimmed));
      } catch {
        return this.sanitizeDetail(trimmed);
      }
    }

    if (typeof body === 'object' && !Array.isArray(body)) {
      const record = body as Record<string, unknown>;
      const results =
        record['results'] &&
        typeof record['results'] === 'object' &&
        !Array.isArray(record['results'])
          ? (record['results'] as Record<string, unknown>)
          : null;

      const parts = [
        this.extractErrorValue(results?.['error']),
        this.extractText(results?.['errorMessage']),
        this.extractText(results?.['detected']),
        this.extractText(results?.['message']),
        this.extractErrorValue(record['error']),
        this.extractErrorsArray(record['errors']),
        this.extractText(record['errorMessage']),
        this.extractText(record['message']),
        this.extractText(record['title']),
        this.extractText(record['detail']),
      ].filter((value): value is string => !!value);

      return parts.length ? parts.join(' | ').slice(0, 200) : null;
    }

    return null;
  }

  private extractErrorValue(value: unknown): string | null {
    if (!value) return null;
    if (typeof value === 'string') return this.sanitizeDetail(value);
    if (typeof value === 'object' && !Array.isArray(value)) {
      const rec = value as Record<string, unknown>;
      const parts = [
        this.extractNonOkCode(rec['code']),
        this.extractText(rec['message']),
        this.extractText(rec['detail']),
      ].filter((item): item is string => !!item);
      return parts.length ? parts.join(': ') : 'error';
    }
    return null;
  }

  private extractErrorsArray(value: unknown): string | null {
    if (!Array.isArray(value) || value.length === 0) return null;
    const parts = value
      .map((entry) => this.extractErrorValue(entry))
      .filter((entry): entry is string => !!entry);
    return parts.length ? parts.join(' | ') : 'error';
  }

  private extractNonOkCode(value: unknown): string | null {
    if (typeof value === 'number') {
      return value === 0 || value === 200 ? null : String(value);
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return null;
      const lower = trimmed.toLowerCase();
      if (lower === '0' || lower === '200' || OK_STATUS_VALUES.has(lower)) return null;
      return this.sanitizeDetail(trimmed);
    }
    return null;
  }

  private extractNonOkStatus(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed || OK_STATUS_VALUES.has(trimmed.toLowerCase())) return null;
    return this.sanitizeDetail(trimmed);
  }

  private extractDetectedFailure(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed || OK_DETECTED_VALUES.has(trimmed.toLowerCase())) return null;
    return this.sanitizeDetail(trimmed);
  }

  private extractText(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    return this.sanitizeDetail(value);
  }

  private sanitizeDetail(raw: string): string | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    // Never propagate raw Base64 blobs into error details.
    if (trimmed.length > 256 && STRICT_BASE64_REGEX.test(trimmed.replace(/\s+/g, ''))) {
      return null;
    }
    return trimmed.slice(0, 200);
  }
}
