import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { TicketsServices } from './tickets-services';

describe('TicketsServices', () => {
  let service: TicketsServices;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(TicketsServices);
  });

  it('sends the selected scan once while preserving identical filenames and replay payload', () => {
    const scan = new File(['scan'], 'one.png');
    const other = new File(['earlier'], 'one.png');
    const snapshot = new File(['camera'], 'camera.jpg');
    const upload = new File(['upload'], 'upload.bmp');
    const http = TestBed.inject(HttpTestingController);
    for (let n = 0; n < 2; n++) {
      service.addTicketV2({ clientRequestId: 'key', scannerPhoto: scan, isSubscriber: false,
        scannedFile: snapshot, ticketsImages: [other, scan, other, snapshot, upload],
        pricingSchemaId: 'free', expectedBasePrice: 0,
      }).subscribe();
      const request = http.expectOne(r => r.url.endsWith('/AddTicketV2'));
      const data = request.request.body as FormData;
      expect(data.getAll('ScannerPhoto').length).toBe(1);
      expect(data.getAll('TicketsImages').map(f => (f as File).name)).toEqual(['camera.jpg', 'one.png', 'upload.bmp']);
      expect(data.get('ClientRequestId')).toBe('key');
      expect(data.get('ExpectedBasePrice')).toBe('0');
      request.flush({ entryRequestId: 'original', status: 'Pending', entryStatus: 'InProgress' });
    }
    http.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
