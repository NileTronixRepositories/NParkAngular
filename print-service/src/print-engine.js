const path = require('path');
const fs = require('fs-extra');
const { randomUUID } = require('crypto');
const { performance } = require('perf_hooks');
const { createPrintError, withTimeout } = require('./browser-manager');

function isRecoverableBrowserError(error, browser, browserManager) {
  if (!error) return false;
  // Never treat content/validation/image errors as browser crashes
  if (
    error.code === 'IMAGE_LOAD_FAILED' ||
    error.code === 'RESOURCE_READY_TIMEOUT' ||
    error.code === 'INVALID_PRINTER' ||
    error.code === 'HTML_LOAD_TIMEOUT'
  ) {
    return false;
  }

  if (browser && !browserManager.isBrowserConnected(browser)) {
    return true;
  }

  const msg = String(error.message || '').toLowerCase();
  return (
    msg.includes('target closed') ||
    msg.includes('session closed') ||
    msg.includes('protocol error') ||
    msg.includes('connection closed') ||
    msg.includes('browser has disconnected') ||
    msg.includes('browser disconnected') ||
    msg.includes('execution context was destroyed') ||
    msg.includes('websocket is not open')
  );
}

function createSemaphore(limit) {
  let active = 0;
  const waiters = [];

  async function acquire() {
    if (active < limit) {
      active += 1;
      return;
    }
    await new Promise((resolve) => waiters.push(resolve));
    active += 1;
  }

  function release() {
    active -= 1;
    if (waiters.length > 0) {
      const next = waiters.shift();
      next();
    }
  }

  return {
    acquire,
    release,
    getActive: () => active,
  };
}

function createPrinterValidator({ printerAdapter, config, logger }) {
  let cachedPrinters = null; // Set<string> (lowercased)
  let cachedAt = 0;
  let refreshPromise = null;
  let enumerationUnsupported = false;

  async function refreshPrinters() {
    if (!config.validatePrinterExists || enumerationUnsupported) return null;
    if (!printerAdapter || typeof printerAdapter.getPrinters !== 'function') {
      enumerationUnsupported = true;
      return null;
    }

    if (!refreshPromise) {
      refreshPromise = Promise.resolve()
        .then(() => printerAdapter.getPrinters())
        .then((printers) => {
          if (!Array.isArray(printers)) return null;
          cachedPrinters = new Set(
            printers.map((p) => String(p || '').trim().toLowerCase()).filter(Boolean),
          );
          cachedAt = Date.now();
          return cachedPrinters;
        })
        .catch((err) => {
          // If printer enumeration fails (e.g., wmic removed on some Windows builds), fail open with warning
          logger.writeError(
            `[Printers] Failed to enumerate system printers (pre-validation skipped): ${err?.message || err}`,
          );
          if (err && (err.code === 'ENOENT' || String(err.message || '').includes('ENOENT'))) {
            enumerationUnsupported = true;
          }
          return null;
        })
        .finally(() => {
          refreshPromise = null;
        });
    }

    return refreshPromise;
  }

  async function assertPrinterExists(printerName) {
    if (!config.validatePrinterExists || enumerationUnsupported) return;

    const normalized = String(printerName || '').trim().toLowerCase();
    const isFresh = cachedPrinters && Date.now() - cachedAt < config.printerCacheTtlMs;

    if (isFresh && cachedPrinters.has(normalized)) {
      return;
    }

    const updated = await refreshPrinters();
    if (!updated) {
      // Enumeration unavailable; let printerAdapter.print handle it
      return;
    }

    if (!updated.has(normalized)) {
      throw createPrintError(`Printer "${printerName}" was not found on this system`, {
        code: 'INVALID_PRINTER',
        phase: 'validation',
        submittedToPrinter: false,
        outcomeUncertain: false,
        statusCode: 400,
      });
    }
  }

  function invalidateCache() {
    cachedPrinters = null;
    cachedAt = 0;
  }

  return {
    refreshPrinters,
    assertPrinterExists,
    invalidateCache,
  };
}

function createPrintEngine({ config, logger, browserManager, printQueue, printerAdapter }) {
  fs.ensureDirSync(config.tempDir);

  const pageSemaphore = createSemaphore(config.maxConcurrentPages);
  const printerValidator = createPrinterValidator({ printerAdapter, config, logger });
  const deferredCleanups = new Set();

  async function safeRemoveFile(filePath) {
    if (!filePath) return;
    try {
      await fs.remove(filePath);
    } catch {
      // Best-effort second attempt after short yield (handles brief Windows file handle release)
      await new Promise((r) => setTimeout(r, 50));
      try {
        await fs.remove(filePath);
      } catch (err) {
        logger.writeError(
          `[Cleanup] Failed to remove temporary file ${path.basename(filePath)}: ${err?.message || err}`,
        );
      }
    }
  }

  async function sweepStaleTempFiles() {
    try {
      const entries = await fs.readdir(config.tempDir);
      const now = Date.now();
      let removedCount = 0;
      for (const name of entries) {
        if (!/^print_.*\.pdf$/i.test(name)) continue;
        const fullPath = path.join(config.tempDir, name);
        try {
          const stat = await fs.stat(fullPath);
          if (now - stat.mtimeMs >= config.staleTempFileMaxAgeMs) {
            await fs.remove(fullPath);
            removedCount += 1;
          }
        } catch {
          // Ignore races with active jobs
        }
      }
      if (removedCount > 0) {
        logger.writeLog(`[Cleanup] Removed ${removedCount} stale temporary PDF file(s) on startup.`);
      }
    } catch {
      // Ignore if directory not readable
    }
  }

  async function waitForResourcesReady(page) {
    const start = performance.now();

    const readinessResult = await withTimeout(
      page.evaluate(async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }

        const images = Array.from(document.images);
        const failures = [];

        await Promise.all(
          images.map(async (img, index) => {
            const rawSrc = img.getAttribute('src');
            if (!rawSrc || !rawSrc.trim()) {
              failures.push(`Image #${index + 1} has empty src`);
              return;
            }

            if (!img.complete) {
              await new Promise((resolve) => {
                const onDone = () => resolve();
                img.addEventListener('load', onDone, { once: true });
                img.addEventListener('error', onDone, { once: true });
              });
            }

            if (!img.complete || img.naturalWidth === 0 || img.naturalHeight === 0) {
              failures.push(`Image #${index + 1} failed to load (naturalWidth=${img.naturalWidth})`);
              return;
            }

            if (typeof img.decode === 'function') {
              try {
                await img.decode();
              } catch (decodeErr) {
                failures.push(
                  `Image #${index + 1} decode failed: ${decodeErr && decodeErr.message ? decodeErr.message : 'decode error'}`,
                );
              }
            }
          }),
        );

        return {
          imageCount: images.length,
          failures,
        };
      }),
      config.resourceReadyTimeoutMs,
      () =>
        createPrintError(
          `Resource readiness check timed out after ${config.resourceReadyTimeoutMs}ms`,
          {
            code: 'RESOURCE_READY_TIMEOUT',
            phase: 'resources',
            submittedToPrinter: false,
            outcomeUncertain: false,
            statusCode: 504,
          },
        ),
    );

    if (readinessResult.failures && readinessResult.failures.length > 0) {
      throw createPrintError(
        `Ticket image/resource failed to load before printing: ${readinessResult.failures.join('; ')}`,
        {
          code: 'IMAGE_LOAD_FAILED',
          phase: 'resources',
          submittedToPrinter: false,
          outcomeUncertain: false,
          statusCode: 422,
        },
      );
    }

    return performance.now() - start;
  }

  async function renderHtmlToPdf({ htmlContent, pdfPath, metrics }) {
    let attempt = 0;
    const maxAttempts = 1 + config.maxPreSubmitRetries;

    while (attempt < maxAttempts) {
      attempt += 1;
      let browser = null;
      let page = null;
      let pageSlotAcquired = false;

      try {
        const acquired = await browserManager.getBrowser();
        browser = acquired.browser;
        metrics.browserReused = acquired.reused;
        metrics.browserAcquireMs += acquired.acquireMs;

        await pageSemaphore.acquire();
        pageSlotAcquired = true;

        // 1. Create isolated page
        const pageCreateStart = performance.now();
        page = await withTimeout(
          browser.newPage(),
          config.pageCreateTimeoutMs,
          () =>
            createPrintError(
              `Browser page creation timed out after ${config.pageCreateTimeoutMs}ms`,
              {
                code: 'PAGE_CREATE_TIMEOUT',
                phase: 'render',
                submittedToPrinter: false,
                outcomeUncertain: false,
                statusCode: 504,
              },
            ),
        );
        metrics.pageCreateMs += performance.now() - pageCreateStart;

        // 2. Load HTML without unnecessary networkidle0 waiting
        const htmlLoadStart = performance.now();
        try {
          await page.setContent(htmlContent, {
            waitUntil: 'domcontentloaded',
            timeout: config.htmlLoadTimeoutMs,
          });
        } catch (err) {
          if (err && err.name === 'TimeoutError') {
            throw createPrintError(
              `HTML loading timed out after ${config.htmlLoadTimeoutMs}ms`,
              {
                code: 'HTML_LOAD_TIMEOUT',
                phase: 'render',
                submittedToPrinter: false,
                outcomeUncertain: false,
                statusCode: 504,
                cause: err,
              },
            );
          }
          throw err;
        }
        metrics.htmlLoadMs += performance.now() - htmlLoadStart;

        // 3. Explicit font & image decode readiness check
        const resourceReadyMs = await waitForResourcesReady(page);
        metrics.resourceReadyMs += resourceReadyMs;

        // 4. Preserve exact 80mm thermal paper dimensions and dynamic height calculation
        const pdfStart = performance.now();
        const bodyHeight = await page.evaluate(() => document.documentElement.offsetHeight);
        const heightInMm = Math.ceil(bodyHeight * 0.264583);

        await withTimeout(
          page.pdf({
            path: pdfPath,
            width: '80mm',
            height: `${heightInMm + 10}mm`,
            printBackground: true,
            margin: { top: '0px', right: '0px', bottom: '0px', left: '0px' },
          }),
          config.pdfGenerateTimeoutMs,
          () =>
            createPrintError(
              `PDF generation timed out after ${config.pdfGenerateTimeoutMs}ms`,
              {
                code: 'PDF_GENERATE_TIMEOUT',
                phase: 'pdf',
                submittedToPrinter: false,
                outcomeUncertain: false,
                statusCode: 504,
              },
            ),
        );
        metrics.pdfGenerateMs += performance.now() - pdfStart;

        // Verify generated PDF is non-empty before submitting to printer
        const stat = await fs.stat(pdfPath);
        if (!stat || stat.size === 0) {
          throw createPrintError('Generated PDF file is empty', {
            code: 'EMPTY_PDF_GENERATED',
            phase: 'pdf',
            submittedToPrinter: false,
            outcomeUncertain: false,
            statusCode: 500,
          });
        }

        return;
      } catch (err) {
        // Clean up partial PDF before any retry or exit
        await safeRemoveFile(pdfPath);

        const recoverable = isRecoverableBrowserError(err, browser, browserManager);
        if (recoverable) {
          browserManager.invalidateBrowser(browser);
        }

        if (recoverable && attempt < maxAttempts) {
          metrics.retries += 1;
          logger.writeError(
            `[RenderRecovery] Job ${metrics.jobId} hit browser disconnect before printer submission (attempt ${attempt}/${maxAttempts}). Recovering browser and retrying render once.`,
          );
          continue;
        }

        if (err && err.code && err.phase) {
          throw err;
        }

        throw createPrintError(err?.message || 'HTML rendering failed', {
          code: recoverable ? 'BROWSER_CRASHED' : 'HTML_RENDER_ERROR',
          phase: recoverable ? 'browser' : 'render',
          submittedToPrinter: false,
          outcomeUncertain: false,
          statusCode: 500,
          cause: err,
        });
      } finally {
        if (page) {
          try {
            if (typeof page.isClosed !== 'function' || !page.isClosed()) {
              await page.close();
            }
          } catch {
            // Page or browser already closed
          }
        }
        if (pageSlotAcquired) {
          pageSemaphore.release();
        }
      }
    }
  }

  async function executePrintJob({ printerName, htmlContent, jobName }) {
    const jobId = randomUUID();
    const totalStart = performance.now();
    const cleanPrinterName = String(printerName).trim();
    const cleanJobName = logger.sanitizeLabel(jobName || 'unnamed');

    const metrics = {
      jobId,
      jobName: cleanJobName,
      printerName: cleanPrinterName,
      status: 'success',
      browserReused: false,
      queueWaitMs: 0,
      browserAcquireMs: 0,
      pageCreateMs: 0,
      htmlLoadMs: 0,
      resourceReadyMs: 0,
      pdfGenerateMs: 0,
      printerSubmitMs: 0,
      cleanupMs: 0,
      totalDurationMs: 0,
      retries: 0,
      errorCode: null,
      phase: null,
    };

    logger.writeLog(
      `[PrintRequest] JobId: ${jobId}, Job: ${cleanJobName}, Printer: ${cleanPrinterName}`,
    );

    try {
      // Pre-validate printer name before entering the queue or rendering
      await printerValidator.assertPrinterExists(cleanPrinterName);

      await printQueue.enqueue(cleanPrinterName, async ({ queueWaitMs }) => {
        metrics.queueWaitMs = queueWaitMs;

        const pdfPath = path.join(config.tempDir, `print_${jobId}.pdf`);
        let pdfReady = false;
        let printerPromise = null;
        let printerSettled = false;

        try {
          // Stage 1-4: Render HTML -> PDF (isolated page closed inside renderHtmlToPdf finally)
          await renderHtmlToPdf({ htmlContent, pdfPath, metrics });
          pdfReady = true;

          // Stage 5: Submit PDF to printer (NO automatic retry once started!)
          const submitStart = performance.now();
          logger.writeLog(
            `[Print] JobId: ${jobId}, Sending to printer: ${cleanPrinterName}`,
          );

          printerPromise = Promise.resolve().then(() =>
            printerAdapter.print(pdfPath, { printer: cleanPrinterName }),
          );
          printerPromise.then(
            () => {
              printerSettled = true;
            },
            () => {
              printerSettled = true;
            },
          );

          try {
            await withTimeout(
              printerPromise,
              config.printerSubmitTimeoutMs,
              () =>
                createPrintError(
                  `Printer submission timed out after ${config.printerSubmitTimeoutMs}ms. Outcome is uncertain; job was NOT automatically resent to avoid duplicate printing.`,
                  {
                    code: 'PRINTER_SUBMIT_TIMEOUT',
                    phase: 'printer',
                    submittedToPrinter: true,
                    outcomeUncertain: true,
                    statusCode: 504,
                  },
                ),
            );
          } catch (submitErr) {
            metrics.printerSubmitMs = performance.now() - submitStart;
            if (submitErr && submitErr.code === 'PRINTER_SUBMIT_TIMEOUT') {
              throw submitErr;
            }
            throw createPrintError(
              submitErr?.message || `Failed to submit print job to printer "${cleanPrinterName}"`,
              {
                code: submitErr?.code || 'PRINTER_SUBMIT_FAILED',
                phase: 'printer',
                submittedToPrinter: true,
                outcomeUncertain: true,
                statusCode: 500,
                cause: submitErr,
              },
            );
          }

          metrics.printerSubmitMs = performance.now() - submitStart;
        } finally {
          const cleanupStart = performance.now();
          if (pdfReady) {
            if (!printerPromise || printerSettled) {
              await safeRemoveFile(pdfPath);
            } else {
              // Printer process is still active after timeout: defer deletion until it finishes
              // so we never delete a PDF still being read by SumatraPDF / Windows Spooler.
              logger.writeLog(
                `[Cleanup] JobId: ${jobId}, Deferring temp PDF cleanup until active printer submission settles.`,
              );
              const deferred = printerPromise
                .catch(() => {})
                .finally(() => safeRemoveFile(pdfPath))
                .finally(() => deferredCleanups.delete(deferred));
              deferredCleanups.add(deferred);
            }
          } else {
            await safeRemoveFile(pdfPath);
          }
          metrics.cleanupMs = performance.now() - cleanupStart;
        }
      });

      metrics.totalDurationMs = performance.now() - totalStart;
      logger.logPerformance(metrics);
      logger.writeLog(`[PrintSuccess] JobId: ${jobId}, Job: ${cleanJobName}`);

      return {
        success: true,
        jobId,
        metrics,
      };
    } catch (error) {
      metrics.status = 'failed';
      metrics.errorCode = error?.code || 'PRINT_ERROR';
      metrics.phase = error?.phase || 'unknown';
      metrics.totalDurationMs = performance.now() - totalStart;

      logger.logPerformance(metrics);
      logger.writeError(
        `[PrintError] JobId: ${jobId}, Code: ${metrics.errorCode}, Phase: ${metrics.phase}, SubmittedToPrinter: ${Boolean(error?.submittedToPrinter)}, Message: ${error?.message || String(error)}`,
      );

      error.jobId = jobId;
      throw error;
    }
  }

  async function waitForDeferredCleanups(timeoutMs = 2000) {
    if (deferredCleanups.size === 0) return;
    let timer = null;
    await Promise.race([
      Promise.allSettled(Array.from(deferredCleanups)),
      new Promise((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
    if (timer) clearTimeout(timer);
  }

  return {
    executePrintJob,
    sweepStaleTempFiles,
    warmUpPrinterCache: () => printerValidator.refreshPrinters(),
    invalidatePrinterCache: () => printerValidator.invalidateCache(),
    waitForDeferredCleanups,
    getActivePages: () => pageSemaphore.getActive(),
  };
}

module.exports = {
  createPrintEngine,
  isRecoverableBrowserError,
};
