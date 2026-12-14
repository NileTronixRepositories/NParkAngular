const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const { createPrintService } = require('../server');

function makeQrPngDataUrl(size = 100) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crcBuf]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc(size * (size + 1));
  const cell = Math.floor(size / 21);
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      const dark = (cx * 5 + cy * 11) % 3 === 0 || (cx < 7 && cy < 7);
      raw[rowStart + 1 + x] = dark ? 0 : 255;
    }
  }
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

const SAMPLE_QR_DATA_URL = makeQrPngDataUrl(100);

function buildQrHtml(ticketId = 'T-1001', imgSrc = SAMPLE_QR_DATA_URL) {
  return `
  <html dir="rtl" lang="ar">
    <head>
      <meta charset="utf-8" />
      <title>NPark QR Ticket</title>
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; color: #000 !important; font-family: Tahoma, Arial, sans-serif !important; font-weight: 900 !important; line-height: 1.25; }
        @page { margin: 0; size: 80mm auto; }
        body { margin: 0; padding: 0; direction: rtl; width: 80mm; height: 94mm; background: #fff; overflow: hidden; }
        .rotation-wrapper { width: 92mm; height: 78mm; padding: 1.5mm; transform: rotate(90deg); transform-origin: top left; position: absolute; top: 1mm; left: 79mm; display: flex; align-items: center; justify-content: center; }
        .ticket-wrapper { width: 89mm; border: 0.8mm solid #000; padding: 2.5mm 3mm; display: flex; flex-direction: column; gap: 2mm; }
        .qr-side { width: 26mm; height: 26mm; }
        .qr-side img { width: 100%; height: 100%; display: block; }
      </style>
    </head>
    <body>
      <div class="rotation-wrapper">
        <div class="ticket-wrapper">
          <div><span>رقم التذكرة:</span> <span>${ticketId}</span></div>
          <div><span>رقم المركبة:</span> <span>أ ب ج 1234</span></div>
          <div class="qr-side"><img src="${imgSrc}" alt="QR" /></div>
          <div>www.niletronix.com</div>
        </div>
      </div>
    </body>
  </html>`;
}

function buildReceiptHtml(ticketId = 'T-1001') {
  return `
  <html dir="rtl" lang="ar">
    <head>
      <meta charset="utf-8" />
      <title>NPark Payment Receipt</title>
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; color: #000 !important; font-family: Tahoma, Arial, sans-serif !important; font-weight: 900 !important; }
        @page { margin: 0; size: 80mm auto; }
        body { width: 80mm; padding: 1mm; direction: rtl; background: #fff; }
        .receipt-wrap { border: 0.8mm solid #000; padding: 2mm; }
      </style>
    </head>
    <body>
      <div class="receipt-wrap">
        <div>إيصال دفع</div>
        <div>رقم التذكرة: ${ticketId}</div>
        <div>الإجمالي: 25 ج.م</div>
        <div>شكراً لزيارتكم - www.niletronix.com</div>
      </div>
    </body>
  </html>`;
}

function buildSupervisorCollectHtml() {
  return `
  <html dir="rtl" lang="ar">
    <head>
      <meta charset="utf-8" />
      <title>NPark Receipt</title>
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; color: #000 !important; font-family: Tahoma, Arial, sans-serif !important; font-weight: 900 !important; }
        @page { margin: 0; size: 80mm auto; }
        body { width: 80mm; padding: 1.5mm; direction: rtl; background: #fff; }
        .receipt { border: 0.6mm solid #000; padding: 1.5mm; }
      </style>
    </head>
    <body>
      <div class="receipt">
        <div>&#1573;&#1610;&#1589;&#1575;&#1604; &#1578;&#1581;&#1589;&#1610;&#1604;</div>
        <div>&#1585;&#1602;&#1605; &#1575;&#1604;&#1576;&#1608;&#1575;&#1576;&#1577;: <strong>1</strong></div>
        <div>&#1593;&#1583;&#1583; &#1575;&#1604;&#1578;&#1584;&#1575;&#1603;&#1585;: <strong>2</strong></div>
        <div>&#1575;&#1604;&#1573;&#1580;&#1605;&#1575;&#1604;&#1610;: <strong>50.00 &#1580;.&#1605;</strong></div>
        <div>www.niletronix.com</div>
      </div>
    </body>
  </html>`;
}

function extractMediaBox(pdfBuffer) {
  const text = pdfBuffer.toString('latin1');
  const match = text.match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/);
  if (!match) return null;
  return {
    x0: Number(match[1]),
    y0: Number(match[2]),
    widthPt: Number(match[3]),
    heightPt: Number(match[4]),
    widthMm: Number(((Number(match[3]) * 25.4) / 72).toFixed(2)),
    heightMm: Number(((Number(match[4]) * 25.4) / 72).toFixed(2)),
  };
}

function isPidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function createMockPrinterAdapter(customHandler = null) {
  const calls = [];
  const installedPrinters = ['Virtual-QR-Printer', 'Virtual-Receipt-Printer', 'Printer-C'];

  return {
    calls,
    installedPrinters,
    async getPrinters() {
      return [...installedPrinters];
    },
    async print(pdfPath, options = {}) {
      assert.ok(fs.existsSync(pdfPath), `PDF must exist during printer submission: ${pdfPath}`);
      const buffer = await fs.readFile(pdfPath);
      assert.equal(buffer.subarray(0, 5).toString('ascii'), '%PDF-', 'Output must be a valid PDF');
      const record = {
        pdfPath,
        pdfName: path.basename(pdfPath),
        printer: options.printer,
        size: buffer.length,
        mediaBox: extractMediaBox(buffer),
        hasImageXObject: buffer.toString('latin1').includes('/Subtype /Image'),
        startedAt: Date.now(),
      };
      calls.push(record);
      if (customHandler) {
        return await customHandler(record, pdfPath, options);
      }
      record.endedAt = Date.now();
      return { ok: true };
    },
  };
}

async function createIsolatedService(overrides = {}) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'npark-print-test-'));
  const tempDir = path.join(workDir, 'temp_prints');
  const logPath = path.join(workDir, 'print-service.log');
  const printerAdapter = overrides.printerAdapter || createMockPrinterAdapter();

  const service = createPrintService({
    printerAdapter,
    config: {
      port: 0,
      tempDir,
      logPath,
      silentConsole: true,
      ...overrides.config,
    },
  });

  const started = await service.start({ waitForWarmup: overrides.waitForWarmup ?? true });
  const baseUrl = `http://127.0.0.1:${started.port}`;

  async function postPrint(payload) {
    const res = await fetch(`${baseUrl}/api/Print/html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // plain text response
    }
    return { status: res.status, ok: res.ok, text, json };
  }

  async function cleanup() {
    await service.shutdown('TEST_TEARDOWN');
    await fs.remove(workDir);
  }

  return { service, baseUrl, tempDir, logPath, printerAdapter, postPrint, cleanup };
}

describe('NPark Local Print Service — Automated Verification Suite', () => {
  it('PRINT-001, 002, 003, 004, 005, 009, 022, 024 & Performance Logging: startup warm-up, browser reuse, QR/Receipt/Arabic/Supervisor PDF geometry & safe logs', async () => {
    const ctx = await createIsolatedService({ waitForWarmup: false });
    try {
      // PRINT-001: Wait for warmup to complete and verify zero printer calls during warmup
      await ctx.service.getWarmupPromise();
      assert.equal(ctx.printerAdapter.calls.length, 0, 'Warm-up must never send anything to a printer');

      const healthRes = await fetch(`${ctx.baseUrl}/api/Health`);
      assert.equal(healthRes.status, 200);
      assert.equal(await healthRes.text(), 'OK');

      const detailsBefore = await (await fetch(`${ctx.baseUrl}/api/Health/details`)).json();
      assert.equal(detailsBefore.ready, true);
      assert.equal(detailsBefore.browser.browserInitCount, 1);
      const initialPid = detailsBefore.browser.browserPid;
      assert.ok(initialPid, 'Persistent browser PID must exist');

      // PRINT-002 & PRINT-004 & PRINT-009: First ticket (Arabic RTL + QR image)
      const qrRes = await ctx.postPrint({
        printerName: 'Virtual-QR-Printer',
        htmlContent: buildQrHtml('TICKET-001'),
        jobName: 'QR-Ticket-001',
      });
      assert.equal(qrRes.status, 200);
      assert.deepEqual(qrRes.json, { success: true });
      assert.equal(ctx.printerAdapter.calls.length, 1);
      assert.equal(ctx.printerAdapter.calls[0].hasImageXObject, true, 'QR PDF must contain embedded image');

      // PRINT-024: Verify 80mm thermal paper width preserved
      const qrBox = ctx.printerAdapter.calls[0].mediaBox;
      assert.ok(qrBox, 'PDF MediaBox must be readable');
      assert.ok(Math.abs(qrBox.widthMm - 80) < 0.5, `Expected 80mm width, got ${qrBox.widthMm}mm`);
      assert.ok(qrBox.heightMm >= 95, `Expected QR height >= 95mm (94mm + 10mm margin), got ${qrBox.heightMm}mm`);

      // PRINT-003 & PRINT-005: Subsequent ticket (Payment receipt) reuses exact same browser
      const recRes = await ctx.postPrint({
        printerName: 'Virtual-Receipt-Printer',
        htmlContent: buildReceiptHtml('TICKET-001'),
        jobName: 'Receipt-Ticket-001',
      });
      assert.equal(recRes.status, 200);
      assert.deepEqual(recRes.json, { success: true });

      // PRINT-022: Supervisor daily collection summary receipt
      const supRes = await ctx.postPrint({
        printerName: 'Virtual-Receipt-Printer',
        htmlContent: buildSupervisorCollectHtml(),
        jobName: 'Daily-Collect-gate-1',
      });
      assert.equal(supRes.status, 200);
      assert.deepEqual(supRes.json, { success: true });

      const detailsAfter = await (await fetch(`${ctx.baseUrl}/api/Health/details`)).json();
      assert.equal(detailsAfter.browser.browserInitCount, 1, 'Browser must not relaunch between jobs');
      assert.equal(detailsAfter.browser.browserPid, initialPid, 'Same browser PID must be reused');
      assert.equal(detailsAfter.activePages, 0, 'All pages must be closed after jobs');

      // Zero leaked temp files
      const remainingTemp = await fs.readdir(ctx.tempDir);
      assert.equal(remainingTemp.length, 0, 'Temporary PDF files must be deleted after completion');

      // Verify structured performance logging and no HTML/QR leakage
      await ctx.service.logger.flush();
      const logContent = await fs.readFile(ctx.logPath, 'utf8');
      for (const metricKey of [
        '[PrintPerformance]',
        'JobId:',
        'JobName: QR-Ticket-001',
        'Printer: Virtual-QR-Printer',
        'BrowserReused: true',
        'QueueWaitMs:',
        'BrowserAcquireMs:',
        'PageCreateMs:',
        'HtmlLoadMs:',
        'ResourceReadyMs:',
        'PdfGenerateMs:',
        'PrinterSubmitMs:',
        'CleanupMs:',
        'TotalDurationMs:',
      ]) {
        assert.ok(logContent.includes(metricKey), `Log must include ${metricKey}`);
      }
      assert.ok(!logContent.includes(SAMPLE_QR_DATA_URL), 'Log must never contain raw QR payload');
      assert.ok(!logContent.includes('<html'), 'Log must never contain raw HTML content');
    } finally {
      await ctx.cleanup();
    }
  });

  it('PRINT-006, 007, 008, 019: Dual QR+Receipt concurrent execution, strict same-printer FIFO order, independent printers, and unique temp filenames', async () => {
    const events = [];
    let activeOnQr = 0;
    let maxConcurrentAcrossPrinters = 0;
    let totalActive = 0;

    const printerAdapter = createMockPrinterAdapter(async (record) => {
      totalActive += 1;
      maxConcurrentAcrossPrinters = Math.max(maxConcurrentAcrossPrinters, totalActive);

      if (record.printer === 'Virtual-QR-Printer') {
        activeOnQr += 1;
        assert.equal(activeOnQr, 1, 'Same printer must never process two jobs simultaneously');
      }

      const delay = record.printer === 'Virtual-QR-Printer' ? 250 : 200;
      events.push({ phase: 'start', printer: record.printer, pdfName: record.pdfName });
      await new Promise((r) => setTimeout(r, delay));
      events.push({ phase: 'end', printer: record.printer, pdfName: record.pdfName });

      if (record.printer === 'Virtual-QR-Printer') {
        activeOnQr -= 1;
      }
      totalActive -= 1;
    });

    const ctx = await createIsolatedService({ printerAdapter });
    try {
      // PRINT-006 & PRINT-008: QR + Receipt concurrently target two independent printers
      const [qr, rec] = await Promise.all([
        ctx.postPrint({
          printerName: 'Virtual-QR-Printer',
          htmlContent: buildQrHtml('DUAL-1'),
          jobName: 'QR-DUAL-1',
        }),
        ctx.postPrint({
          printerName: 'Virtual-Receipt-Printer',
          htmlContent: buildReceiptHtml('DUAL-1'),
          jobName: 'REC-DUAL-1',
        }),
      ]);
      assert.equal(qr.status, 200);
      assert.equal(rec.status, 200);
      assert.ok(
        maxConcurrentAcrossPrinters >= 2,
        `Independent printers should process concurrently (observed max=${maxConcurrentAcrossPrinters})`,
      );

      // PRINT-007: Multiple sequential-arrival jobs targeting same printer preserve FIFO order
      const qrOrderObserved = [];
      const origPrint = ctx.printerAdapter.print;
      ctx.printerAdapter.print = async (pdfPath, opts) => {
        if (opts.printer === 'Virtual-QR-Printer') {
          const buf = await fs.readFile(pdfPath);
          qrOrderObserved.push(buf.length);
        }
        return origPrint.call(ctx.printerAdapter, pdfPath, opts);
      };

      // Queue 5 jobs targeting Virtual-QR-Printer in known order by sending with slight stagger so HTTP body parsing order is deterministic
      const orderSubmitted = [];
      const orderExecuted = [];
      ctx.printerAdapter.calls.length = 0;

      // Use job-level hook via unique printQueue order test directly + HTTP concurrent test
      const samePrinterPromises = [];
      for (let i = 1; i <= 5; i++) {
        orderSubmitted.push(i);
        // Use distinct jobName; check log order for FIFO verification
        samePrinterPromises.push(
          ctx.postPrint({
            printerName: 'Virtual-QR-Printer',
            htmlContent: buildQrHtml(`FIFO-${i}`),
            jobName: `FIFO-JOB-${i}`,
          }),
        );
        await new Promise((r) => setTimeout(r, 15));
      }
      const sameResults = await Promise.all(samePrinterPromises);
      assert.ok(sameResults.every((r) => r.status === 200));

      // Verify FIFO order from print-service log `[Print] JobId: ..., Sending to printer`
      await ctx.service.logger.flush();
      const logLines = (await fs.readFile(ctx.logPath, 'utf8')).split(/\r?\n/);
      const reqOrder = [];
      const perfOrder = [];
      for (const line of logLines) {
        const reqMatch = line.match(/Job: (FIFO-JOB-\d+)/);
        if (reqMatch && line.includes('[PrintRequest]')) reqOrder.push(reqMatch[1]);
        const perfMatch = line.match(/JobName: (FIFO-JOB-\d+)/);
        if (perfMatch) perfOrder.push(perfMatch[1]);
      }
      assert.deepEqual(perfOrder, reqOrder, 'Same-printer jobs must complete in strict FIFO order');

      // PRINT-019: 12 concurrent requests have 12 unique PDF filenames and zero collisions/leaks
      const beforeCount = ctx.printerAdapter.calls.length;
      const burst = await Promise.all(
        Array.from({ length: 12 }, (_, idx) =>
          ctx.postPrint({
            printerName: idx % 2 === 0 ? 'Virtual-QR-Printer' : 'Virtual-Receipt-Printer',
            htmlContent: idx % 2 === 0 ? buildQrHtml(`CONC-${idx}`) : buildReceiptHtml(`CONC-${idx}`),
            jobName: `CONC-${idx}`,
          }),
        ),
      );
      assert.ok(burst.every((r) => r.status === 200));
      const burstNames = ctx.printerAdapter.calls.slice(beforeCount).map((c) => c.pdfName);
      assert.equal(new Set(burstNames).size, 12, 'Every concurrent job must get a unique temp PDF path');
      assert.equal((await fs.readdir(ctx.tempDir)).length, 0, 'Zero temp files leaked after concurrent burst');
    } finally {
      await ctx.cleanup();
    }
  });

  it('PRINT-010, 012, 013, 014: Invalid printer, render failure, broken image rejection, and printer failure do not block queue', async () => {
    let failNextPrinterCall = false;
    const printerAdapter = createMockPrinterAdapter(async (record) => {
      if (failNextPrinterCall) {
        failNextPrinterCall = false;
        const err = new Error('Printer offline or disconnected');
        err.code = 'PRINTER_OFFLINE';
        throw err;
      }
      return { ok: true, printer: record.printer };
    });

    const ctx = await createIsolatedService({
      printerAdapter,
      config: { htmlLoadTimeoutMs: 1500, resourceReadyTimeoutMs: 1500 },
    });

    try {
      // Missing fields -> backward-compatible 400
      const missingRes = await ctx.postPrint({ printerName: 'Virtual-QR-Printer' });
      assert.equal(missingRes.status, 400);
      assert.equal(missingRes.text, 'Missing htmlContent or printerName');

      // PRINT-010: Invalid printer name -> 400 without touching printer or blocking queue
      const invalidRes = await ctx.postPrint({
        printerName: 'NON_EXISTENT_PRINTER_999',
        htmlContent: buildReceiptHtml('INV-1'),
        jobName: 'Invalid-Printer-Job',
      });
      assert.equal(invalidRes.status, 400);
      assert.equal(invalidRes.json.code, 'INVALID_PRINTER');
      assert.equal(invalidRes.json.submittedToPrinter, false);
      assert.equal(ctx.printerAdapter.calls.length, 0);

      // PRINT-013: Broken QR image -> 422 IMAGE_LOAD_FAILED, NEVER submitted to printer
      const brokenImgRes = await ctx.postPrint({
        printerName: 'Virtual-QR-Printer',
        htmlContent: buildQrHtml('BAD-QR', 'data:image/png;base64,NOT_VALID_BASE64!!!'),
        jobName: 'Broken-QR-Job',
      });
      assert.equal(brokenImgRes.status, 422);
      assert.equal(brokenImgRes.json.code, 'IMAGE_LOAD_FAILED');
      assert.equal(brokenImgRes.json.submittedToPrinter, false);
      assert.equal(ctx.printerAdapter.calls.length, 0, 'Broken QR must never be sent to printer');

      // PRINT-012: Empty image src also rejected cleanly and resources cleaned up
      const emptyImgRes = await ctx.postPrint({
        printerName: 'Virtual-QR-Printer',
        htmlContent: buildQrHtml('EMPTY-QR', ''),
        jobName: 'Empty-QR-Job',
      });
      assert.equal(emptyImgRes.status, 422);
      assert.equal(emptyImgRes.json.code, 'IMAGE_LOAD_FAILED');
      assert.equal(ctx.printerAdapter.calls.length, 0);

      // PRINT-014: Printer disconnected / spooler failure -> 500, NO automatic duplicate retry
      failNextPrinterCall = true;
      const offlineRes = await ctx.postPrint({
        printerName: 'Virtual-Receipt-Printer',
        htmlContent: buildReceiptHtml('OFFLINE-1'),
        jobName: 'Offline-Printer-Job',
      });
      assert.equal(offlineRes.status, 500);
      assert.equal(offlineRes.json.submittedToPrinter, true);
      assert.equal(ctx.printerAdapter.calls.length, 1, 'Failed printer submission must NOT auto-retry');

      // Queue must remain completely healthy for subsequent valid requests
      const okRes = await ctx.postPrint({
        printerName: 'Virtual-Receipt-Printer',
        htmlContent: buildReceiptHtml('AFTER-ERRORS-1'),
        jobName: 'Healthy-After-Errors',
      });
      assert.equal(okRes.status, 200);
      assert.deepEqual(okRes.json, { success: true });
      assert.equal(ctx.service.printEngine.getActivePages(), 0);
      assert.equal((await fs.readdir(ctx.tempDir)).length, 0);
    } finally {
      await ctx.cleanup();
    }
  });

  it('PRINT-015: Printer submission timeout returns uncertain outcome, never auto-resends, and preserves PDF until printer settles', async () => {
    let releaseSlowPrinter = null;
    let pdfExistedWhenPrinterFinished = false;
    let capturedPdfPath = null;

    const printerAdapter = createMockPrinterAdapter(async (record, pdfPath) => {
      capturedPdfPath = pdfPath;
      await new Promise((resolve) => {
        releaseSlowPrinter = resolve;
      });
      pdfExistedWhenPrinterFinished = fs.existsSync(pdfPath);
    });

    const ctx = await createIsolatedService({
      printerAdapter,
      config: { printerSubmitTimeoutMs: 250 },
    });

    try {
      const res = await ctx.postPrint({
        printerName: 'Virtual-Receipt-Printer',
        htmlContent: buildReceiptHtml('TIMEOUT-1'),
        jobName: 'Timeout-Printer-Job',
      });

      assert.equal(res.status, 504);
      assert.equal(res.json.code, 'PRINTER_SUBMIT_TIMEOUT');
      assert.equal(res.json.submittedToPrinter, true);
      assert.equal(res.json.outcomeUncertain, true);
      assert.equal(ctx.printerAdapter.calls.length, 1, 'Timed-out print must NOT be resent automatically');

      // File must still exist while active printer process has not yet settled
      assert.equal(fs.existsSync(capturedPdfPath), true, 'Temp PDF must not be deleted while printer process is still active');

      // Release slow printer and verify deferred cleanup removes the temp file cleanly
      releaseSlowPrinter();
      await ctx.service.printEngine.waitForDeferredCleanups(2000);
      assert.equal(pdfExistedWhenPrinterFinished, true, 'Printer process must still see intact PDF until exit');
      assert.equal(fs.existsSync(capturedPdfPath), false, 'Temp PDF must be cleaned up after slow printer settles');
    } finally {
      await ctx.cleanup();
    }
  });

  it('PRINT-011: Chromium crash triggers automatic single browser recovery without duplicate printing', async () => {
    const ctx = await createIsolatedService();
    try {
      const before = ctx.service.browserManager.getStatus();
      assert.equal(before.browserInitCount, 1);
      const oldPid = before.browserPid;
      assert.ok(oldPid);

      // Force-kill Chromium to simulate unexpected crash
      process.kill(oldPid, 'SIGKILL');

      // Wait briefly for disconnect event to fire
      const waitStart = Date.now();
      while (ctx.service.browserManager.getStatus().connected && Date.now() - waitStart < 3000) {
        await new Promise((r) => setTimeout(r, 30));
      }
      assert.equal(ctx.service.browserManager.getStatus().connected, false);

      // Fire 2 concurrent requests right after crash -> only ONE recovery browser launch should happen!
      const [r1, r2] = await Promise.all([
        ctx.postPrint({
          printerName: 'Virtual-QR-Printer',
          htmlContent: buildQrHtml('RECOVER-1'),
          jobName: 'Recover-QR-1',
        }),
        ctx.postPrint({
          printerName: 'Virtual-Receipt-Printer',
          htmlContent: buildReceiptHtml('RECOVER-2'),
          jobName: 'Recover-REC-2',
        }),
      ]);

      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(ctx.printerAdapter.calls.length, 2, 'Each job must be sent to printer exactly once');

      const after = ctx.service.browserManager.getStatus();
      assert.equal(after.ready, true);
      assert.equal(after.browserInitCount, 2, 'Concurrent recovery must launch exactly ONE new browser');
      assert.notEqual(after.browserPid, oldPid);
      assert.equal((await fs.readdir(ctx.tempDir)).length, 0);
    } finally {
      await ctx.cleanup();
    }
  });

  it('PRINT-023: Queue capacity exceeded returns explicit 503 rejection without losing accepted jobs', async () => {
    const blockers = [];
    const printerAdapter = createMockPrinterAdapter(async () => {
      await new Promise((resolve) => blockers.push(resolve));
    });

    const ctx = await createIsolatedService({
      printerAdapter,
      config: {
        maxConcurrentJobs: 1,
        maxQueueSize: 2,
        maxQueuePerPrinter: 2,
        queueWaitTimeoutMs: 5000,
      },
    });

    try {
      // 1 active + 2 queued = 3 accepted; 4th must be rejected immediately with 503
      const p1 = ctx.postPrint({
        printerName: 'Virtual-QR-Printer',
        htmlContent: buildQrHtml('Q-1'),
        jobName: 'Q-1',
      });
      // Give p1 a moment to enter active execution
      await new Promise((r) => setTimeout(r, 150));

      const p2 = ctx.postPrint({
        printerName: 'Virtual-QR-Printer',
        htmlContent: buildQrHtml('Q-2'),
        jobName: 'Q-2',
      });
      const p3 = ctx.postPrint({
        printerName: 'Virtual-QR-Printer',
        htmlContent: buildQrHtml('Q-3'),
        jobName: 'Q-3',
      });
      await new Promise((r) => setTimeout(r, 80));

      const p4 = await ctx.postPrint({
        printerName: 'Virtual-QR-Printer',
        htmlContent: buildQrHtml('Q-4'),
        jobName: 'Q-4',
      });

      assert.equal(p4.status, 503);
      assert.ok(['QUEUE_FULL', 'PRINTER_QUEUE_FULL'].includes(p4.json.code));
      assert.equal(p4.json.submittedToPrinter, false);

      // Unblock accepted jobs one by one
      const unblocker = setInterval(() => {
        while (blockers.length > 0) {
          blockers.shift()();
        }
      }, 30);

      try {
        const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
        assert.equal(r1.status, 200);
        assert.equal(r2.status, 200);
        assert.equal(r3.status, 200);
      } finally {
        clearInterval(unblocker);
      }
    } finally {
      await ctx.cleanup();
    }
  });

  it('PRINT-020 & PRINT-021: Graceful shutdown drains active job, rejects queued job, leaves zero orphaned browser processes, and restarts cleanly', async () => {
    let activeJobStarted = null;
    const activeJobStartedPromise = new Promise((r) => (activeJobStarted = r));
    let releaseActiveJob = null;

    const printerAdapter = createMockPrinterAdapter(async () => {
      if (activeJobStarted) {
        activeJobStarted();
        activeJobStarted = null;
      }
      await new Promise((resolve) => {
        releaseActiveJob = resolve;
      });
    });

    const ctx = await createIsolatedService({
      printerAdapter,
      config: { shutdownTimeoutMs: 5000 },
    });

    const browserPid = ctx.service.browserManager.getStatus().browserPid;
    assert.ok(browserPid);

    try {
      const activeReq = ctx.postPrint({
        printerName: 'Virtual-QR-Printer',
        htmlContent: buildQrHtml('SHUT-1'),
        jobName: 'Active-Before-Shutdown',
      });
      await activeJobStartedPromise;

      const queuedReq = ctx.postPrint({
        printerName: 'Virtual-QR-Printer',
        htmlContent: buildQrHtml('SHUT-2'),
        jobName: 'Queued-Before-Shutdown',
      });
      await new Promise((r) => setTimeout(r, 80));

      // Initiate graceful shutdown while 1 job is active and 1 is queued
      const shutdownPromise = ctx.service.shutdown('SIGTERM');

      // Queued job must be rejected explicitly
      const queuedRes = await queuedReq;
      assert.equal(queuedRes.status, 503);
      assert.equal(queuedRes.json.code, 'SERVICE_SHUTTING_DOWN');
      assert.equal(queuedRes.json.submittedToPrinter, false);

      // Allow active job to finish cleanly during grace window
      releaseActiveJob();
      const activeRes = await activeReq;
      assert.equal(activeRes.status, 200);

      await shutdownPromise;

      // Verify zero orphaned Chromium process
      await new Promise((r) => setTimeout(r, 200));
      assert.equal(isPidAlive(browserPid), false, 'Chromium browser process must be terminated on shutdown');
      assert.equal((await fs.readdir(ctx.tempDir)).length, 0);
    } finally {
      await ctx.service.shutdown('TEST_CLEANUP');
      await fs.remove(path.dirname(ctx.tempDir));
    }

    // PRINT-020: Clean restart initializes fresh browser and prints cleanly
    const ctx2 = await createIsolatedService();
    try {
      const ok = await ctx2.postPrint({
        printerName: 'Virtual-QR-Printer',
        htmlContent: buildQrHtml('RESTART-1'),
        jobName: 'After-Restart',
      });
      assert.equal(ok.status, 200);
      assert.equal(ctx2.service.browserManager.getStatus().browserInitCount, 1);
    } finally {
      await ctx2.cleanup();
    }
  });

  it('PRINT-018: 100 consecutive print jobs complete with single browser, zero leaks, and stable memory', async () => {
    const ctx = await createIsolatedService();
    try {
      const initialPid = ctx.service.browserManager.getStatus().browserPid;
      const rssBeforeMB = process.memoryUsage().rss / (1024 * 1024);

      for (let i = 1; i <= 100; i++) {
        const isQr = i % 2 === 1;
        const res = await ctx.postPrint({
          printerName: isQr ? 'Virtual-QR-Printer' : 'Virtual-Receipt-Printer',
          htmlContent: isQr ? buildQrHtml(`LOAD-${i}`) : buildReceiptHtml(`LOAD-${i}`),
          jobName: isQr ? `QR-LOAD-${i}` : `REC-LOAD-${i}`,
        });
        assert.equal(res.status, 200, `Job #${i} failed: ${res.text}`);
      }

      const status = ctx.service.browserManager.getStatus();
      assert.equal(status.browserInitCount, 1, '100 jobs must reuse 1 browser');
      assert.equal(status.browserPid, initialPid, 'Browser PID must remain unchanged across 100 jobs');
      assert.equal(ctx.service.printEngine.getActivePages(), 0);
      assert.equal(ctx.printerAdapter.calls.length, 100);
      assert.equal((await fs.readdir(ctx.tempDir)).length, 0, 'Zero temporary files leaked after 100 jobs');

      const rssAfterMB = process.memoryUsage().rss / (1024 * 1024);
      // Generous stability bound on Node RSS growth (< 150MB delta over 100 jobs)
      assert.ok(
        rssAfterMB - rssBeforeMB < 150,
        `Node RSS grew unexpectedly: before=${rssBeforeMB.toFixed(1)}MB, after=${rssAfterMB.toFixed(1)}MB`,
      );
    } finally {
      await ctx.cleanup();
    }
  });

  it('PRINT-011b & Stale Cleanup: Pre-submission browser crash retries render once without duplicate printing; stale temp sweep preserves unrelated files', async () => {
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'npark-print-stale-'));
    const tempDir = path.join(workDir, 'temp_prints');
    const logPath = path.join(workDir, 'print-service.log');
    await fs.ensureDir(tempDir);

    const stalePdf = path.join(tempDir, 'print_stale_old.pdf');
    const unrelatedFile = path.join(tempDir, 'keep_me.txt');
    await fs.writeFile(stalePdf, '%PDF-1.4 stale');
    await fs.writeFile(unrelatedFile, 'preserve');
    const oldTime = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await fs.utimes(stalePdf, oldTime, oldTime);

    const printerAdapter = createMockPrinterAdapter();
    const service = createPrintService({
      printerAdapter,
      config: {
        port: 0,
        tempDir,
        logPath,
        silentConsole: true,
        staleTempFileMaxAgeMs: 60 * 1000,
      },
    });

    try {
      const started = await service.start({ waitForWarmup: true });
      const baseUrl = `http://127.0.0.1:${started.port}`;

      // Stale print_*.pdf must be swept; unrelated file must remain untouched
      assert.equal(await fs.pathExists(stalePdf), false, 'Stale print_*.pdf must be removed on startup');
      assert.equal(await fs.pathExists(unrelatedFile), true, 'Unrelated files must be preserved');

      // Force a mid-render crash on the first newPage() call by killing Chromium right as newPage runs
      const { browser } = await service.browserManager.getBrowser();
      const origNewPage = browser.newPage.bind(browser);
      let tripped = false;
      browser.newPage = async () => {
        if (!tripped) {
          tripped = true;
          const proc = browser.process();
          if (proc) proc.kill('SIGKILL');
          throw new Error('Protocol error: Target closed');
        }
        return origNewPage();
      };

      const res = await fetch(`${baseUrl}/api/Print/html`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          printerName: 'Virtual-QR-Printer',
          htmlContent: buildQrHtml('MID-CRASH-1'),
          jobName: 'Mid-Render-Crash-Recovery',
        }),
      });
      const json = await res.json();
      assert.equal(res.status, 200);
      assert.deepEqual(json, { success: true });
      assert.equal(printerAdapter.calls.length, 1, 'Recovered render must submit to printer exactly once');
      assert.equal(service.browserManager.getStatus().browserInitCount, 2);
    } finally {
      await service.shutdown('TEST_TEARDOWN');
      await fs.remove(workDir);
    }
  });
});
