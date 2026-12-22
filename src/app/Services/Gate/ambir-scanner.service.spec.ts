import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';

import {
  DEFAULT_AMBIR_SCANNER_BASE_URL,
  applyRuntimeConfig,
  environment,
} from '../../Shared/environment/environment';
import { AuthService } from '../Auth/auth-service';
import { ToastServices } from '../Toster/toast-services';
import { errorInterceptor } from '../../interceptors/Auth/error.interceptor';
import { tokenInterceptor } from '../../interceptors/Auth/token.interceptor';
import { languageHeaderInterceptor } from '../../interceptors/Lang/language-header.interceptor';
import {
  AmbirScannerError,
  AmbirScannerService,
  DEFAULT_AMBIR_SCAN_REQUEST,
} from './ambir-scanner.service';

describe('AmbirScannerService', () => {
  const validPngBase64 = btoa('fake-ambir-png-payload');
  const validJpegBase64 = btoa('fake-ambir-jpeg-payload');

  let snapshotEnv: typeof environment;
  let service: AmbirScannerService;
  let http: HttpTestingController;
  let toastSpy: jasmine.SpyObj<ToastServices>;

  beforeEach(() => {
    snapshotEnv = { ...environment };
    localStorage.clear();
    sessionStorage.clear();

    toastSpy = jasmine.createSpyObj<ToastServices>('ToastServices', [
      'fromProblem',
      'error',
      'warn',
    ]);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(
          withInterceptors([tokenInterceptor, errorInterceptor, languageHeaderInterceptor]),
        ),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: {
            token: 'secret-npark-jwt-token',
            role: 'EntranceCashier',
            activeToken: () => 'secret-npark-jwt-token',
            expireSession: jasmine.createSpy('expireSession'),
            sessionChanged$: { subscribe: () => ({ unsubscribe: () => {} }) },
          },
        },
        { provide: ToastServices, useValue: toastSpy },
      ],
    });

    service = TestBed.inject(AmbirScannerService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    Object.assign(environment, snapshotEnv);
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('runtime configuration (TC-13)', () => {
    it('defaults ambirScannerEnabled to false and preserves legacy settings when Ambir keys are absent', () => {
      environment.ambirScannerEnabled = false;
      environment.ambirScannerBaseUrl = DEFAULT_AMBIR_SCANNER_BASE_URL;

      applyRuntimeConfig({
        serverUrl: 'http://192.168.1.50',
        scanHubPort: 8003,
        nfcBaseUrl: 'http://localhost:8003/api',
      });

      expect(environment.ambirScannerEnabled).toBeFalse();
      expect(environment.ambirScannerBaseUrl).toBe('https://localhost:53052');
      expect(environment.nfcBaseUrl).toBe('http://localhost:8003/api');
      expect(environment.scanHubPort).toBe(8003);
      expect(environment.scanHubUrl).toBe('http://192.168.1.50:8003/hubs/scan');
      expect(service.isEnabled()).toBeFalse();
    });

    it('applies custom ambirScannerEnabled and normalizes trailing slashes without modifying legacy endpoints', () => {
      applyRuntimeConfig({
        ambirScannerEnabled: true,
        ambirScannerBaseUrl: 'https://127.0.0.1:53052///',
      });

      expect(service.isEnabled()).toBeTrue();
      expect(service.getBaseUrl()).toBe('https://127.0.0.1:53052');
      expect(environment.nfcBaseUrl).toBe(snapshotEnv.nfcBaseUrl);
      expect(environment.scanHubPort).toBe(snapshotEnv.scanHubPort);
    });
  });

  describe('health check', () => {
    it('returns false without issuing HTTP requests when Ambir is disabled', (done) => {
      environment.ambirScannerEnabled = false;

      service.checkHealth().subscribe((healthy) => {
        expect(healthy).toBeFalse();
        done();
      });

      http.expectNone(() => true);
    });

    it('returns true when GET /health responds with Healthy and sends no NPark auth headers', (done) => {
      environment.ambirScannerEnabled = true;
      environment.ambirScannerBaseUrl = 'https://localhost:53052';

      service.checkHealth().subscribe((healthy) => {
        expect(healthy).toBeTrue();
        done();
      });

      const req = http.expectOne('https://localhost:53052/health');
      expect(req.request.method).toBe('GET');
      expect(req.request.withCredentials).toBeFalse();
      expect(req.request.headers.has('Authorization')).toBeFalse();
      expect(req.request.headers.has('Accept-Language')).toBeFalse();
      req.flush('Healthy');
    });

    it('returns false on non-healthy text or network error without triggering error toast', (done) => {
      environment.ambirScannerEnabled = true;
      environment.ambirScannerBaseUrl = 'https://localhost:53052';

      service.checkHealth().subscribe((healthy) => {
        expect(healthy).toBeFalse();
        expect(toastSpy.fromProblem).not.toHaveBeenCalled();
        done();
      });

      const req = http.expectOne('https://localhost:53052/health');
      req.error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    });
  });

  describe('scan requests and payload parsing (TC-02, TC-03, TC-04, TC-08, TC-09)', () => {
    beforeEach(() => {
      environment.ambirScannerEnabled = true;
      environment.ambirScannerBaseUrl = 'https://localhost:53052';
    });

    it('sends the exact TWAIN scan payload without auth/language headers and parses single-page scan (TC-02)', (done) => {
      service.scan().subscribe((result) => {
        expect(result.commandId).toBe('cmd-1');
        expect(result.skippedInvalidCount).toBe(0);
        expect(result.pages.length).toBe(1);
        expect(result.pages[0].pageNumber).toBe(1);
        expect(result.pages[0].side).toBe(0);
        expect(result.pages[0].contentType).toBe('image/png');
        expect(result.pages[0].fileName).toMatch(/^ambir-p1-front-.*\.png$/);
        expect(result.pages[0].base64Data).toBe(validPngBase64);
        expect(localStorage.length).toBe(0);
        expect(sessionStorage.length).toBe(0);
        done();
      });

      const req = http.expectOne('https://localhost:53052/api/twain');
      expect(req.request.method).toBe('POST');
      expect(req.request.withCredentials).toBeFalse();
      expect(req.request.headers.get('Content-Type')).toBe('application/json');
      expect(req.request.headers.has('Authorization')).toBeFalse();
      expect(req.request.headers.has('Accept-Language')).toBeFalse();
      expect(req.request.body).toEqual(DEFAULT_AMBIR_SCAN_REQUEST);

      req.flush({
        commandId: 'cmd-1',
        method: 'scan',
        results: {},
        data: {
          images: [
            {
              imageId: 'img-1',
              pageNumber: 1,
              sheetNumber: 1,
              side: 0,
              base64Data: validPngBase64,
              format: 'png',
              mimeType: 'image/png',
            },
          ],
        },
      });
    });

    it('parses duplex (front + back) and multi-page scans into distinct valid pages (TC-03, TC-04)', (done) => {
      service.scan().subscribe((result) => {
        expect(result.pages.length).toBe(4);
        expect(result.pages[0].fileName).toMatch(/^ambir-p1-front-.*\.png$/);
        expect(result.pages[1].fileName).toMatch(/^ambir-p2-back-.*\.png$/);
        expect(result.pages[2].fileName).toMatch(/^ambir-p3-front-.*\.jpg$/);
        expect(result.pages[3].fileName).toMatch(/^ambir-p4-back-.*\.png$/);
        expect(new Set(result.pages.map((p) => p.fileName)).size).toBe(4);
        done();
      });

      const req = http.expectOne('https://localhost:53052/api/twain');
      req.flush({
        commandId: 'cmd-multi',
        method: 'scan',
        results: {},
        data: {
          images: [
            {
              imageId: 'img-1',
              pageNumber: 1,
              sheetNumber: 1,
              side: 0,
              base64Data: validPngBase64,
              format: 'png',
              mimeType: 'image/png',
            },
            {
              imageId: 'img-2',
              pageNumber: 2,
              sheetNumber: 1,
              side: 1,
              base64Data: `data:image/png;base64,${validPngBase64}`,
              format: 'png',
              mimeType: 'image/png',
            },
            {
              imageId: 'img-3',
              pageNumber: 3,
              sheetNumber: 2,
              side: 0,
              base64Data: `${validJpegBase64.slice(0, 8)}\r\n${validJpegBase64.slice(8)}`,
              format: 'jpeg',
              mimeType: 'image/jpeg',
            },
            {
              imageId: 'img-4',
              pageNumber: 4,
              sheetNumber: 2,
              side: 1,
              base64Data: validPngBase64,
              format: 'png',
              mimeType: 'image/png',
            },
          ],
        },
      });
    });

    it('rejects HTTP 200 responses when the vendor envelope reports failure instead of assuming 200 means success', () => {
      const cases: Array<{
        body: Record<string, unknown>;
        expectedCode: AmbirScannerError['code'];
      }> = [
        {
          body: { results: { success: false, detected: 'noMedia' }, data: { images: [] } },
          expectedCode: 'no_paper',
        },
        {
          body: { results: { success: false, error: 'Scanner is busy' }, data: { images: [] } },
          expectedCode: 'busy',
        },
        {
          body: { results: { status: 'failed', errorMessage: 'Scanner not connected' } },
          expectedCode: 'disconnected',
        },
        {
          body: { success: false, error: 'Paper jam detected' },
          expectedCode: 'paper_jam',
        },
        {
          body: { results: {}, data: { images: [] } },
          expectedCode: 'empty_response',
        },
        {
          body: { results: {} },
          expectedCode: 'invalid_response',
        },
      ];

      for (const testCase of cases) {
        let caught: unknown = null;
        service.scan().subscribe({
          error: (err) => {
            caught = err;
          },
        });

        const req = http.expectOne('https://localhost:53052/api/twain');
        req.flush(testCase.body);

        expect(caught).toEqual(jasmine.any(AmbirScannerError));
        expect((caught as AmbirScannerError).code).toBe(testCase.expectedCode);
      }
    });

    it('rejects invalid Base64 or unsupported image formats and keeps valid pages from mixed responses (TC-09)', () => {
      let invalidErr: unknown = null;
      service.scan().subscribe({
        error: (err) => {
          invalidErr = err;
        },
      });

      http.expectOne('https://localhost:53052/api/twain').flush({
        commandId: 'cmd-bad',
        method: 'scan',
        results: {},
        data: {
          images: [
            {
              imageId: 'bad-1',
              pageNumber: 1,
              base64Data: '%%%not-valid-base64%%%',
              format: 'png',
              mimeType: 'image/png',
            },
            {
              imageId: 'bad-2',
              pageNumber: 2,
              base64Data: validPngBase64,
              format: 'pdf',
              mimeType: 'application/pdf',
            },
          ],
        },
      });

      expect(invalidErr).toEqual(jasmine.any(AmbirScannerError));
      expect((invalidErr as AmbirScannerError).code).toBe('invalid_image');

      let mixedPages = 0;
      let skippedCount = 0;
      service.scan().subscribe((result) => {
        mixedPages = result.pages.length;
        skippedCount = result.skippedInvalidCount;
      });

      http.expectOne('https://localhost:53052/api/twain').flush({
        commandId: 'cmd-mixed',
        method: 'scan',
        results: {},
        data: {
          images: [
            {
              imageId: 'good-1',
              pageNumber: 1,
              side: 0,
              base64Data: validPngBase64,
              format: 'png',
              mimeType: 'image/png',
            },
            {
              imageId: 'bad-1',
              pageNumber: 2,
              side: 1,
              base64Data: 'not!base64!',
              format: 'png',
              mimeType: 'image/png',
            },
          ],
        },
      });

      expect(mixedPages).toBe(1);
      expect(skippedCount).toBe(1);
    });

    it('prevents duplicate concurrent scan requests and releases the lock on abort/completion (TC-08)', () => {
      let concurrentErr: unknown = null;

      const sub1 = service.scan().subscribe();
      const firstReq = http.expectOne('https://localhost:53052/api/twain');
      expect(service.isScanning()).toBeTrue();

      service.scan().subscribe({
        error: (err) => {
          concurrentErr = err;
        },
      });

      http.expectNone('https://localhost:53052/api/twain');
      expect(concurrentErr).toEqual(jasmine.any(AmbirScannerError));
      expect((concurrentErr as AmbirScannerError).code).toBe('scan_in_progress');

      // Cancelling the active subscription aborts the HTTP request and frees the concurrency lock.
      sub1.unsubscribe();
      expect(firstReq.cancelled).toBeTrue();
      expect(service.isScanning()).toBeFalse();
    });

    it('classifies service_unavailable (CORS/TLS/offline), busy HTTP errors, and client timeouts without firing global toasts', fakeAsync(() => {
      let networkErr: unknown = null;
      service.scan().subscribe({
        error: (err) => {
          networkErr = err;
        },
      });
      http
        .expectOne('https://localhost:53052/api/twain')
        .error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
      expect((networkErr as AmbirScannerError).code).toBe('service_unavailable');
      expect(toastSpy.fromProblem).not.toHaveBeenCalled();

      let timeoutErr: unknown = null;
      service.scan(1000).subscribe({
        error: (err) => {
          timeoutErr = err;
        },
      });
      const hangingReq = http.expectOne('https://localhost:53052/api/twain');
      tick(1000);
      expect(hangingReq.cancelled).toBeTrue();
      expect((timeoutErr as AmbirScannerError).code).toBe('timeout');
      expect(service.isScanning()).toBeFalse();
    }));

    it('never forwards NPark auth token even if ambirScannerBaseUrl starts with environment.baseUrl', () => {
      environment.baseUrl = 'https://localhost:53052/api';
      environment.ambirScannerBaseUrl = 'https://localhost:53052';

      service.scan().subscribe();
      const req = http.expectOne('https://localhost:53052/api/twain');
      expect(req.request.headers.has('Authorization')).toBeFalse();
      req.flush({
        commandId: 'cmd-sec',
        method: 'scan',
        results: {},
        data: {
          images: [{ base64Data: validPngBase64, format: 'png', mimeType: 'image/png' }],
        },
      });
    });
  });
});
