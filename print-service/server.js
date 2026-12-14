const express = require('express');
const cors = require('cors');
const puppeteer = require('puppeteer-core');
const ptp = require('pdf-to-printer');
const bodyParser = require('body-parser');

const { createConfig } = require('./src/config');
const { createLogger } = require('./src/logger');
const { createBrowserManager } = require('./src/browser-manager');
const { createPrintQueue } = require('./src/print-queue');
const { createPrintEngine } = require('./src/print-engine');

function errorToPayload(error) {
  return {
    success: false,
    error: error?.message || String(error),
    code: error?.code || 'PRINT_ERROR',
    jobId: error?.jobId || null,
    phase: error?.phase || 'unknown',
    submittedToPrinter: Boolean(error?.submittedToPrinter),
    outcomeUncertain: Boolean(error?.outcomeUncertain),
  };
}

function createPrintService(options = {}) {
  const config = createConfig(options.config || options);
  const logger = options.logger || createLogger({
    logPath: config.logPath,
    silentConsole: config.silentConsole,
  });
  const puppeteerLib = options.puppeteer || puppeteer;
  const printerAdapter = options.printerAdapter || ptp;

  const browserManager = createBrowserManager({
    config,
    logger,
    puppeteer: puppeteerLib,
  });

  const printQueue = createPrintQueue({
    maxConcurrentJobs: config.maxConcurrentJobs,
    maxQueueSize: config.maxQueueSize,
    maxQueuePerPrinter: config.maxQueuePerPrinter,
    queueWaitTimeoutMs: config.queueWaitTimeoutMs,
    logger,
  });

  const printEngine = createPrintEngine({
    config,
    logger,
    browserManager,
    printQueue,
    printerAdapter,
  });

  const app = express();
  const startedAt = Date.now();
  let httpServer = null;
  let shuttingDown = false;
  let shutdownPromise = null;
  let warmupPromise = null;

  app.use(cors());
  app.use(bodyParser.json({ limit: '10mb' }));

  app.get('/api/Health', (req, res) => {
    const status = browserManager.getStatus();
    if (shuttingDown) {
      return res.status(503).send('SHUTTING_DOWN');
    }
    if (!status.ready) {
      return res.status(503).send(status.initializing ? 'INITIALIZING' : 'NOT_READY');
    }
    return res.status(200).send('OK');
  });

  app.get('/api/Health/details', (req, res) => {
    const browserStatus = browserManager.getStatus();
    const queueStats = printQueue.getStats();
    const isReady = Boolean(browserStatus.ready && !shuttingDown);
    const state = shuttingDown
      ? 'shutting_down'
      : isReady
        ? 'ready'
        : browserStatus.initializing
          ? 'initializing'
          : 'degraded';

    res.status(isReady ? 200 : 503).json({
      status: state,
      ready: isReady,
      uptimeMs: Date.now() - startedAt,
      browser: browserStatus,
      queue: queueStats,
      activePages: printEngine.getActivePages(),
    });
  });

  app.post('/api/Print/html', async (req, res) => {
    if (shuttingDown) {
      return res.status(503).json({
        success: false,
        error: 'Print service is shutting down',
        code: 'SERVICE_SHUTTING_DOWN',
        phase: 'shutdown',
        submittedToPrinter: false,
        outcomeUncertain: false,
      });
    }

    const { printerName, htmlContent, jobName } = req.body || {};

    if (
      typeof htmlContent !== 'string' ||
      typeof printerName !== 'string' ||
      !htmlContent.trim() ||
      !printerName.trim()
    ) {
      return res.status(400).send('Missing htmlContent or printerName');
    }

    try {
      await printEngine.executePrintJob({
        printerName,
        htmlContent,
        jobName,
      });

      return res.status(200).json({ success: true });
    } catch (error) {
      const statusCode =
        Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 600
          ? error.statusCode
          : 500;
      return res.status(statusCode).json(errorToPayload(error));
    }
  });

  // Handle invalid JSON / payload too large cleanly
  app.use((err, req, res, next) => {
    if (!err) return next();
    const statusCode = err.status || err.statusCode || 400;
    logger.writeError(`[HttpError] ${statusCode}: ${err.message || String(err)}`);
    return res.status(statusCode).json({
      success: false,
      error: err.message || 'Invalid request payload',
      code: err.type || 'BAD_REQUEST',
      phase: 'validation',
      submittedToPrinter: false,
      outcomeUncertain: false,
    });
  });

  async function start({ waitForWarmup = false } = {}) {
    await printEngine.sweepStaleTempFiles();

    await new Promise((resolve, reject) => {
      httpServer = app.listen(config.port, () => resolve());
      httpServer.on('error', reject);
    });

    const address = httpServer.address();
    const boundPort = typeof address === 'object' && address ? address.port : config.port;

    logger.writeLog(`[Service] HTTP server listening on port ${boundPort}. Initializing browser...`);

    // Pre-warm printer list cache in parallel with Chromium warm-up (non-blocking if unsupported)
    const printerWarmup = printEngine.warmUpPrinterCache().catch(() => null);

    warmupPromise = Promise.all([
      browserManager.initializeAndWarmUp(),
      printerWarmup,
    ])
      .then(() => {
        if (!config.silentConsole) {
          console.log(`=========================================`);
          console.log(`  NPark Local Print Service Ready        `);
          console.log(`  URL: http://localhost:${boundPort}     `);
          console.log(`  Target Port for Angular: 9100          `);
          console.log(`  Browser: Persistent & Warmed Up        `);
          console.log(`=========================================`);
        }
        return true;
      })
      .catch((err) => {
        logger.writeError(
          `[Service] Startup browser warm-up failed (service remains degraded until recovery): ${err?.message || err}`,
        );
        if (waitForWarmup) {
          throw err;
        }
        return false;
      });

    if (waitForWarmup) {
      await warmupPromise;
    }

    return {
      port: boundPort,
      warmupPromise,
    };
  }

  async function shutdown(signal = 'SHUTDOWN') {
    if (shutdownPromise) return shutdownPromise;

    shuttingDown = true;
    shutdownPromise = (async () => {
      logger.writeLog(`[Service] Graceful shutdown initiated (${signal})...`);

      // 1. Stop accepting new HTTP connections immediately, without blocking queue drain
      let serverClosePromise = Promise.resolve();
      if (httpServer) {
        serverClosePromise = new Promise((resolve) => {
          httpServer.close(() => resolve());
        });
        if (typeof httpServer.closeIdleConnections === 'function') {
          httpServer.closeIdleConnections();
        }
      }

      // 2. Reject queued jobs immediately and wait up to shutdownTimeoutMs for active jobs
      const drainSummary = await printQueue.drain(config.shutdownTimeoutMs);
      logger.writeLog(
        `[Service] Queue drained: ${JSON.stringify(drainSummary)}`,
      );

      // 3. Finish closing HTTP server (close lingering keep-alive sockets after brief grace)
      if (httpServer) {
        if (typeof httpServer.closeIdleConnections === 'function') {
          httpServer.closeIdleConnections();
        }
        let closeTimer = null;
        await Promise.race([
          serverClosePromise,
          new Promise((resolve) => {
            closeTimer = setTimeout(() => {
              if (typeof httpServer.closeAllConnections === 'function') {
                httpServer.closeAllConnections();
              }
              resolve();
            }, 1000);
            if (typeof closeTimer.unref === 'function') closeTimer.unref();
          }),
        ]);
        if (closeTimer) clearTimeout(closeTimer);
      }

      // 4. Wait briefly for any deferred temp PDF cleanups
      await printEngine.waitForDeferredCleanups(2000);

      // 5. Close persistent browser and prevent orphaned Chromium processes
      await browserManager.close();

      // 6. Flush log writes
      logger.writeLog('[Service] Graceful shutdown complete.');
      await logger.flush();

      return drainSummary;
    })();

    return shutdownPromise;
  }

  return {
    app,
    config,
    logger,
    browserManager,
    printQueue,
    printEngine,
    start,
    shutdown,
    getServer: () => httpServer,
    getWarmupPromise: () => warmupPromise,
  };
}

if (require.main === module) {
  const service = createPrintService();

  let exiting = false;
  async function handleExitSignal(signal) {
    if (exiting) return;
    exiting = true;
    try {
      await service.shutdown(signal);
      process.exit(0);
    } catch (err) {
      console.error('[Service] Error during shutdown:', err);
      process.exit(1);
    }
  }

  process.on('SIGINT', () => handleExitSignal('SIGINT'));
  process.on('SIGTERM', () => handleExitSignal('SIGTERM'));
  process.on('SIGBREAK', () => handleExitSignal('SIGBREAK'));

  service.start({ waitForWarmup: false }).catch((err) => {
    console.error('[Service] Failed to start print service:', err);
    process.exit(1);
  });
}

module.exports = {
  createPrintService,
  errorToPayload,
};
