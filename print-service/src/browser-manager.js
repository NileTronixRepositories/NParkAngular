const fs = require('fs');
const { execFile } = require('child_process');
const { performance } = require('perf_hooks');

// Minimal 1x1 PNG pixel so warm-up exercises image decode, Arabic RTL layout, fonts, and PDF generation
const WARMUP_PIXEL_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const WARMUP_HTML = `<!doctype html>
<html dir="rtl" lang="ar">
  <head>
    <meta charset="utf-8" />
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; font-family: Tahoma, Arial, sans-serif; }
      body { width: 80mm; padding: 2mm; background: #fff; color: #000; direction: rtl; }
      img { width: 10mm; height: 10mm; display: block; }
    </style>
  </head>
  <body>
    <div>تهيئة خدمة الطباعة NPark</div>
    <img src="${WARMUP_PIXEL_PNG}" alt="warmup" />
  </body>
</html>`;

function createPrintError(message, { code, phase, submittedToPrinter = false, outcomeUncertain = false, statusCode = 500, cause } = {}) {
  const err = new Error(message);
  err.code = code || 'PRINT_ERROR';
  err.phase = phase || 'unknown';
  err.submittedToPrinter = submittedToPrinter;
  err.outcomeUncertain = outcomeUncertain;
  err.statusCode = statusCode;
  if (cause) err.cause = cause;
  return err;
}

function withTimeout(promise, timeoutMs, errorFactory) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(typeof errorFactory === 'function' ? errorFactory() : errorFactory);
    }, timeoutMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function forceKillProcessTree(pid) {
  if (!pid) return Promise.resolve();
  return new Promise((resolve) => {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => resolve());
    } else {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already exited
      }
      resolve();
    }
  });
}

function createBrowserManager({ config, logger, puppeteer }) {
  let cachedExecutablePath = null;
  let browserInstance = null;
  let browserLaunchPromise = null;
  let ready = false;
  let closing = false;
  let browserInitCount = 0;
  let lastInitError = null;
  let lastWarmupMs = null;

  function findBrowserPath() {
    if (cachedExecutablePath && fs.existsSync(cachedExecutablePath)) {
      return cachedExecutablePath;
    }

    if (config.browserExecutablePath) {
      if (fs.existsSync(config.browserExecutablePath)) {
        cachedExecutablePath = config.browserExecutablePath;
        return cachedExecutablePath;
      }
      throw createPrintError(
        `Configured browser executable not found: ${config.browserExecutablePath}`,
        { code: 'BROWSER_NOT_FOUND', phase: 'browser', statusCode: 500 },
      );
    }

    for (const candidate of config.browserCandidatePaths) {
      if (fs.existsSync(candidate)) {
        cachedExecutablePath = candidate;
        return cachedExecutablePath;
      }
    }

    throw createPrintError(
      'Chrome or Edge not found on this system. Please install Chrome or Microsoft Edge.',
      { code: 'BROWSER_NOT_FOUND', phase: 'browser', statusCode: 500 },
    );
  }

  function isBrowserConnected(browser) {
    if (!browser) return false;
    if (typeof browser.isConnected === 'function') {
      return browser.isConnected();
    }
    return true;
  }

  async function warmUpBrowser(browser) {
    const start = performance.now();
    let page = null;
    try {
      page = await withTimeout(
        browser.newPage(),
        config.pageCreateTimeoutMs,
        () =>
          createPrintError(
            `Warm-up page creation timed out after ${config.pageCreateTimeoutMs}ms`,
            { code: 'WARMUP_PAGE_TIMEOUT', phase: 'browser', statusCode: 503 },
          ),
      );

      await page.setContent(WARMUP_HTML, {
        waitUntil: 'domcontentloaded',
        timeout: config.htmlLoadTimeoutMs,
      });

      await withTimeout(
        page.evaluate(async () => {
          if (document.fonts && document.fonts.ready) {
            await document.fonts.ready;
          }
          await Promise.all(
            Array.from(document.images).map(async (img) => {
              if (!img.complete) {
                await new Promise((resolve, reject) => {
                  img.addEventListener('load', resolve, { once: true });
                  img.addEventListener('error', () => reject(new Error('Warm-up image failed')), {
                    once: true,
                  });
                });
              }
              if (typeof img.decode === 'function') {
                await img.decode();
              }
            }),
          );
        }),
        config.resourceReadyTimeoutMs,
        () =>
          createPrintError(
            `Warm-up resource readiness timed out after ${config.resourceReadyTimeoutMs}ms`,
            { code: 'WARMUP_RESOURCE_TIMEOUT', phase: 'browser', statusCode: 503 },
          ),
      );

      // Generate PDF in memory only (no path, no disk artifact, never sent to a printer)
      await withTimeout(
        page.pdf({
          width: '80mm',
          height: '30mm',
          printBackground: true,
          margin: { top: '0px', right: '0px', bottom: '0px', left: '0px' },
        }),
        config.pdfGenerateTimeoutMs,
        () =>
          createPrintError(
            `Warm-up PDF pipeline timed out after ${config.pdfGenerateTimeoutMs}ms`,
            { code: 'WARMUP_PDF_TIMEOUT', phase: 'browser', statusCode: 503 },
          ),
      );

      lastWarmupMs = Math.round(performance.now() - start);
      return lastWarmupMs;
    } finally {
      if (page) {
        try {
          if (typeof page.isClosed !== 'function' || !page.isClosed()) {
            await page.close();
          }
        } catch {
          // Ignore close failure on dead page
        }
      }
    }
  }

  async function launchAndPrepareBrowser({ runWarmup = true, reason = 'startup' } = {}) {
    if (closing) {
      throw createPrintError('Print service is shutting down', {
        code: 'SERVICE_SHUTTING_DOWN',
        phase: 'shutdown',
        statusCode: 503,
      });
    }

    const executablePath = findBrowserPath();
    const launchStart = performance.now();
    logger.writeLog(`[Browser] Initializing persistent browser (${reason}): ${executablePath}`);

    let launched = null;
    try {
      launched = await withTimeout(
        puppeteer.launch({
          headless: 'new',
          executablePath,
          args: config.browserArgs,
        }),
        config.browserInitTimeoutMs,
        () =>
          createPrintError(
            `Browser launch timed out after ${config.browserInitTimeoutMs}ms`,
            { code: 'BROWSER_INIT_TIMEOUT', phase: 'browser', statusCode: 504 },
          ),
      );

      const childProc = typeof launched.process === 'function' ? launched.process() : null;
      const pid = childProc ? childProc.pid : null;

      if (typeof launched.on === 'function') {
        launched.on('disconnected', () => {
          if (browserInstance === launched) {
            browserInstance = null;
            ready = false;
            if (!closing) {
              logger.writeError(
                `[Browser] Persistent browser disconnected unexpectedly (pid: ${pid ?? 'unknown'}). Will recover on next request.`,
              );
            }
          }
        });
      }

      if (runWarmup) {
        await warmUpBrowser(launched);
      }

      if (!isBrowserConnected(launched)) {
        throw createPrintError('Browser disconnected during initialization', {
          code: 'BROWSER_DISCONNECTED',
          phase: 'browser',
          statusCode: 503,
        });
      }

      if (closing) {
        await safeCloseBrowserInstance(launched);
        throw createPrintError('Print service is shutting down', {
          code: 'SERVICE_SHUTTING_DOWN',
          phase: 'shutdown',
          statusCode: 503,
        });
      }

      browserInstance = launched;
      browserInitCount += 1;
      ready = true;
      lastInitError = null;

      const totalInitMs = Math.round(performance.now() - launchStart);
      logger.writeLog(
        `[Browser] Persistent browser ready (pid: ${pid ?? 'unknown'}, initCount: ${browserInitCount}, initMs: ${totalInitMs}, warmupMs: ${lastWarmupMs ?? 0})`,
      );
      return browserInstance;
    } catch (err) {
      lastInitError = err?.message || String(err);
      ready = false;
      if (launched) {
        await safeCloseBrowserInstance(launched);
      }
      logger.writeError(`[Browser] Initialization failed (${reason}): ${lastInitError}`);
      throw err;
    }
  }

  async function safeCloseBrowserInstance(browser) {
    if (!browser) return;
    const childProc = typeof browser.process === 'function' ? browser.process() : null;
    const pid = childProc ? childProc.pid : null;
    try {
      await withTimeout(
        browser.close(),
        3000,
        () => new Error('Browser close timed out'),
      );
    } catch {
      // Fall through to force kill if needed
    }
    if (pid) {
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = true;
      } catch {
        alive = false;
      }
      if (alive) {
        await forceKillProcessTree(pid);
      }
    }
  }

  function ensureBrowserLaunch({ runWarmup = true, reason = 'recovery' } = {}) {
    if (!browserLaunchPromise) {
      browserLaunchPromise = launchAndPrepareBrowser({ runWarmup, reason }).finally(() => {
        browserLaunchPromise = null;
      });
    }
    return browserLaunchPromise;
  }

  async function initializeAndWarmUp() {
    if (isBrowserConnected(browserInstance) && ready) {
      return browserInstance;
    }
    return ensureBrowserLaunch({ runWarmup: true, reason: 'startup' });
  }

  async function getBrowser() {
    const start = performance.now();
    if (closing) {
      throw createPrintError('Print service is shutting down', {
        code: 'SERVICE_SHUTTING_DOWN',
        phase: 'shutdown',
        statusCode: 503,
      });
    }

    if (isBrowserConnected(browserInstance) && ready) {
      return {
        browser: browserInstance,
        reused: true,
        acquireMs: performance.now() - start,
      };
    }

    const reason = browserInitCount === 0 ? 'initial-request' : 'recovery';
    const browser = await ensureBrowserLaunch({
      runWarmup: browserInitCount === 0,
      reason,
    });

    return {
      browser,
      reused: false,
      acquireMs: performance.now() - start,
    };
  }

  function invalidateBrowser(failedBrowser) {
    if (!failedBrowser || browserInstance === failedBrowser) {
      const stale = browserInstance;
      browserInstance = null;
      ready = false;
      if (stale && isBrowserConnected(stale)) {
        safeCloseBrowserInstance(stale).catch(() => {});
      }
    }
  }

  async function close() {
    closing = true;
    ready = false;

    if (browserLaunchPromise) {
      try {
        await browserLaunchPromise;
      } catch {
        // Ignore launch error during shutdown
      }
    }

    const current = browserInstance;
    browserInstance = null;
    if (current) {
      logger.writeLog('[Browser] Closing persistent browser...');
      await safeCloseBrowserInstance(current);
      logger.writeLog('[Browser] Persistent browser closed.');
    }
  }

  function getStatus() {
    const connected = isBrowserConnected(browserInstance);
    const childProc =
      browserInstance && typeof browserInstance.process === 'function'
        ? browserInstance.process()
        : null;
    return {
      ready: Boolean(ready && connected && !closing),
      connected,
      initializing: Boolean(browserLaunchPromise),
      closing,
      executablePath: cachedExecutablePath,
      browserPid: childProc ? childProc.pid : null,
      browserInitCount,
      lastWarmupMs,
      lastInitError,
    };
  }

  return {
    findBrowserPath,
    initializeAndWarmUp,
    getBrowser,
    invalidateBrowser,
    close,
    getStatus,
    isBrowserConnected,
  };
}

module.exports = {
  createBrowserManager,
  createPrintError,
  withTimeout,
  WARMUP_HTML,
};
