import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, throwError, timeout } from 'rxjs';
import { environment } from '../../Shared/environment/environment';

export interface LocalPrintJobRequest {
  printerName: string;
  htmlContent: string;
  jobName: string;
}

export type PrintJobOutcome = 'succeeded' | 'failed' | 'unknown';

export interface PrintFailureClassification {
  outcome: 'failed' | 'unknown';
  code: string | null;
  phase: string | null;
  submittedToPrinter: boolean | null;
  outcomeUncertain: boolean;
}

/**
 * Bounded client-side HTTP timeout for local print requests so an unresponsive
 * local print service cannot indefinitely lock the cashier UI.
 */
export const LOCAL_PRINT_HTTP_TIMEOUT_MS = 25_000;

/**
 * Classifies a print HTTP/transport error into a definitive failure vs uncertain outcome.
 *
 * Uses structured error metadata from the local print service when available
 * (`submittedToPrinter`, `outcomeUncertain`, `code`, `phase`). When metadata is absent
 * (e.g., network drop, client timeout, legacy service, or ambiguous gateway error),
 * classifies transport/timeout errors conservatively as `'unknown'` so callers never
 * auto-resend an uncertain print job.
 */
export function classifyPrintError(error: unknown): PrintFailureClassification {
  const err = error as Record<string, any> | null | undefined;
  const status = typeof err?.['status'] === 'number' ? err['status'] : null;
  const rawBody = err?.['error'];
  const body =
    rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, any>) : null;

  const code =
    typeof body?.['code'] === 'string'
      ? body['code']
      : typeof err?.['code'] === 'string'
        ? err['code']
        : null;
  const phase = typeof body?.['phase'] === 'string' ? body['phase'] : null;
  const submittedToPrinter =
    typeof body?.['submittedToPrinter'] === 'boolean' ? body['submittedToPrinter'] : null;
  const bodyUncertain =
    typeof body?.['outcomeUncertain'] === 'boolean' ? body['outcomeUncertain'] : null;

  // 1. Authoritative server-reported pre-submission rejection -> definitive failure
  if (submittedToPrinter === false && bodyUncertain !== true) {
    return {
      outcome: 'failed',
      code,
      phase,
      submittedToPrinter: false,
      outcomeUncertain: false,
    };
  }

  // 2. Authoritative server-reported uncertain outcome -> unknown
  if (bodyUncertain === true || code === 'PRINTER_SUBMIT_TIMEOUT') {
    return {
      outcome: 'unknown',
      code,
      phase,
      submittedToPrinter: submittedToPrinter ?? true,
      outcomeUncertain: true,
    };
  }

  // 3. Client-side timeout or network / lost response -> conservative unknown
  if (
    err?.['name'] === 'TimeoutError' ||
    status === 0 ||
    status === 502 ||
    status === 504
  ) {
    return {
      outcome: 'unknown',
      code: code ?? (err?.['name'] === 'TimeoutError' ? 'CLIENT_PRINT_TIMEOUT' : 'PRINT_TRANSPORT_ERROR'),
      phase: phase ?? 'transport',
      submittedToPrinter,
      outcomeUncertain: true,
    };
  }

  // 4. Explicit HTTP 4xx validation/resource rejection -> definitive failure
  if (status !== null && status >= 400 && status < 500) {
    return {
      outcome: 'failed',
      code,
      phase: phase ?? 'validation',
      submittedToPrinter: false,
      outcomeUncertain: false,
    };
  }

  // 5. HTTP 503 without server `submittedToPrinter: false` -> conservative unknown
  if (status === 503) {
    return {
      outcome: 'unknown',
      code: code ?? 'SERVICE_UNAVAILABLE',
      phase: phase ?? 'transport',
      submittedToPrinter,
      outcomeUncertain: true,
    };
  }

  // 6. Explicit server 500 or explicit non-transport error without uncertainty marker -> definitive failure
  return {
    outcome: 'failed',
    code,
    phase,
    submittedToPrinter,
    outcomeUncertain: false,
  };
}

@Injectable({
  providedIn: 'root',
})
export class LocalPrintService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.printBaseUrl;

  printHtml(job: LocalPrintJobRequest): Observable<boolean> {
    return this.http.post<any>(`${this.baseUrl}/Print/html`, job).pipe(
      timeout(LOCAL_PRINT_HTTP_TIMEOUT_MS),
      map((res) => res?.success !== false),
      catchError((err) => {
        console.error('[LocalPrintService] printHtml failed', err);
        return throwError(() => err);
      }),
    );
  }
}
