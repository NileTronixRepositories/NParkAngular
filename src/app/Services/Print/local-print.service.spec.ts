import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';

import {
  LOCAL_PRINT_HTTP_TIMEOUT_MS,
  LocalPrintJobRequest,
  LocalPrintService,
  classifyPrintError,
} from './local-print.service';
import { TicketPrintService } from './ticket-print.service';
import { environment } from '../../Shared/environment/environment';

describe('LocalPrintService & TicketPrintService outcome classification', () => {
  let localPrint: LocalPrintService;
  let ticketPrint: TicketPrintService;
  let httpMock: HttpTestingController;

  const sampleJob: LocalPrintJobRequest = {
    printerName: 'QR-Printer',
    htmlContent: '<html><body>QR</body></html>',
    jobName: 'QR-Ticket-1',
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), LocalPrintService, TicketPrintService],
    });
    localPrint = TestBed.inject(LocalPrintService);
    ticketPrint = TestBed.inject(TicketPrintService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('classifies server pre-submission failures definitively as failed', () => {
    const res = classifyPrintError({
      status: 422,
      error: {
        success: false,
        code: 'IMAGE_LOAD_FAILED',
        phase: 'resources',
        submittedToPrinter: false,
        outcomeUncertain: false,
      },
    });
    expect(res.outcome).toBe('failed');
    expect(res.code).toBe('IMAGE_LOAD_FAILED');
    expect(res.submittedToPrinter).toBeFalse();
    expect(res.outcomeUncertain).toBeFalse();

    const queueFull = classifyPrintError({
      status: 503,
      error: {
        success: false,
        code: 'QUEUE_FULL',
        phase: 'queue',
        submittedToPrinter: false,
        outcomeUncertain: false,
      },
    });
    expect(queueFull.outcome).toBe('failed');
  });

  it('classifies timeouts, network drops (status 0), and server uncertain responses conservatively as unknown', () => {
    expect(classifyPrintError({ status: 0 }).outcome).toBe('unknown');
    expect(classifyPrintError({ name: 'TimeoutError' }).outcome).toBe('unknown');
    expect(
      classifyPrintError({
        status: 504,
        error: {
          code: 'PRINTER_SUBMIT_TIMEOUT',
          phase: 'printer',
          submittedToPrinter: true,
          outcomeUncertain: true,
        },
      }).outcome,
    ).toBe('unknown');
  });

  it('enforces a bounded client-side timeout when local print service never responds (UX-PRINT-023)', fakeAsync(() => {
    let settledOutcome: string | undefined;
    ticketPrint.printHtmlJobsDetailed([sampleJob]).subscribe((results) => {
      settledOutcome = results[0]?.outcome;
    });

    const req = httpMock.expectOne(`${environment.printBaseUrl}/Print/html`);
    expect(req.request.method).toBe('POST');

    // Still pending before timeout
    tick(LOCAL_PRINT_HTTP_TIMEOUT_MS - 100);
    expect(settledOutcome).toBeUndefined();

    // Times out cleanly at bounded duration with conservative 'unknown' outcome
    tick(200);
    expect(settledOutcome).toBe('unknown');
  }));

  it('tracks concurrent QR and Receipt outcomes independently in printHtmlJobsDetailed', () => {
    const qrJob: LocalPrintJobRequest = {
      printerName: 'QR-P',
      htmlContent: '<p>qr</p>',
      jobName: 'QR-Ticket-77',
    };
    const recJob: LocalPrintJobRequest = {
      printerName: 'REC-P',
      htmlContent: '<p>rec</p>',
      jobName: 'Receipt-Ticket-77',
    };

    let received: any[] | undefined;
    ticketPrint.printHtmlJobsDetailed([qrJob, recJob]).subscribe((res) => (received = res));

    const reqs = httpMock.match(`${environment.printBaseUrl}/Print/html`);
    expect(reqs.length).toBe(2);

    reqs[0].flush({ success: true });
    expect(received).toBeUndefined(); // waits for both

    reqs[1].flush(
      { code: 'INVALID_PRINTER', submittedToPrinter: false, outcomeUncertain: false },
      { status: 400, statusText: 'Bad Request' },
    );

    expect(received?.length).toBe(2);
    expect(received?.[0].success).toBeTrue();
    expect(received?.[0].outcome).toBe('succeeded');
    expect(received?.[1].success).toBeFalse();
    expect(received?.[1].outcome).toBe('failed');
  });
});
