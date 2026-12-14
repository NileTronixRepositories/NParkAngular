const { performance } = require('perf_hooks');
const { createPrintError } = require('./browser-manager');

function normalizePrinterKey(printerName) {
  return String(printerName || '').trim().toLowerCase();
}

function createPrintQueue({
  maxConcurrentJobs = 4,
  maxQueueSize = 50,
  maxQueuePerPrinter = 20,
  queueWaitTimeoutMs = 15000,
  logger,
} = {}) {
  // Per-printer FIFO queues: Map<printerKey, Array<QueueEntry>>
  const printerQueues = new Map();
  // Printers currently executing a job (1 active job per printer preserves strict FIFO order per printer)
  const busyPrinters = new Set();
  // Round-robin fairness list of printerKeys that have queued items waiting for a global concurrency slot
  const readyPrinterOrder = [];
  const inFlightPromises = new Set();

  let activeJobsCount = 0;
  let totalQueuedCount = 0;
  let accepting = true;
  let peakActiveJobs = 0;
  let peakQueuedJobs = 0;

  function removeEntryFromPrinterQueue(entry) {
    const list = printerQueues.get(entry.printerKey);
    if (!list) return false;
    const idx = list.indexOf(entry);
    if (idx === -1) return false;
    list.splice(idx, 1);
    totalQueuedCount -= 1;
    if (list.length === 0) {
      printerQueues.delete(entry.printerKey);
      const rrIdx = readyPrinterOrder.indexOf(entry.printerKey);
      if (rrIdx !== -1) readyPrinterOrder.splice(rrIdx, 1);
    }
    return true;
  }

  function clearWaitTimer(entry) {
    if (entry.waitTimer) {
      clearTimeout(entry.waitTimer);
      entry.waitTimer = null;
    }
  }

  function scheduleNext() {
    while (activeJobsCount < maxConcurrentJobs && readyPrinterOrder.length > 0) {
      // Find the next printer in round-robin order that is not busy and has pending items
      let selectedKey = null;
      let checked = 0;
      while (checked < readyPrinterOrder.length) {
        const key = readyPrinterOrder.shift();
        const queue = printerQueues.get(key);
        if (!queue || queue.length === 0) {
          printerQueues.delete(key);
          continue;
        }
        if (busyPrinters.has(key)) {
          readyPrinterOrder.push(key);
          checked += 1;
          continue;
        }
        selectedKey = key;
        break;
      }

      if (!selectedKey) break;

      const queue = printerQueues.get(selectedKey);
      const entry = queue.shift();
      totalQueuedCount -= 1;
      clearWaitTimer(entry);

      if (queue.length > 0) {
        // Put printer at the back of round-robin list once its active job finishes
        readyPrinterOrder.push(selectedKey);
      } else {
        printerQueues.delete(selectedKey);
      }

      startEntry(entry);
    }
  }

  function startEntry(entry) {
    entry.started = true;
    busyPrinters.add(entry.printerKey);
    activeJobsCount += 1;
    if (activeJobsCount > peakActiveJobs) peakActiveJobs = activeJobsCount;

    const queueWaitMs = performance.now() - entry.enqueuedAt;

    const runPromise = Promise.resolve()
      .then(() => entry.task({ queueWaitMs }))
      .then(
        (result) => {
          entry.resolve(result);
        },
        (err) => {
          entry.reject(err);
        },
      )
      .finally(() => {
        busyPrinters.delete(entry.printerKey);
        activeJobsCount -= 1;
        inFlightPromises.delete(runPromise);
        scheduleNext();
      });

    inFlightPromises.add(runPromise);
  }

  function enqueue(printerName, task) {
    if (!accepting) {
      return Promise.reject(
        createPrintError('Print service is shutting down and not accepting new jobs', {
          code: 'SERVICE_SHUTTING_DOWN',
          phase: 'shutdown',
          submittedToPrinter: false,
          outcomeUncertain: false,
          statusCode: 503,
        }),
      );
    }

    const printerKey = normalizePrinterKey(printerName);
    const printerQueue = printerQueues.get(printerKey) || [];

    if (totalQueuedCount >= maxQueueSize) {
      return Promise.reject(
        createPrintError(
          `Print queue capacity exceeded (max global queue size: ${maxQueueSize})`,
          {
            code: 'QUEUE_FULL',
            phase: 'queue',
            submittedToPrinter: false,
            outcomeUncertain: false,
            statusCode: 503,
          },
        ),
      );
    }

    if (printerQueue.length >= maxQueuePerPrinter) {
      return Promise.reject(
        createPrintError(
          `Printer queue capacity exceeded for "${printerName}" (max per printer: ${maxQueuePerPrinter})`,
          {
            code: 'PRINTER_QUEUE_FULL',
            phase: 'queue',
            submittedToPrinter: false,
            outcomeUncertain: false,
            statusCode: 503,
          },
        ),
      );
    }

    return new Promise((resolve, reject) => {
      const entry = {
        printerName,
        printerKey,
        task,
        resolve,
        reject,
        enqueuedAt: performance.now(),
        started: false,
        waitTimer: null,
      };

      // Fast-path: printer is idle and global concurrency has capacity
      if (!busyPrinters.has(printerKey) && activeJobsCount < maxConcurrentJobs && printerQueue.length === 0) {
        startEntry(entry);
        return;
      }

      if (!printerQueues.has(printerKey)) {
        printerQueues.set(printerKey, printerQueue);
      }
      printerQueue.push(entry);
      totalQueuedCount += 1;
      if (totalQueuedCount > peakQueuedJobs) peakQueuedJobs = totalQueuedCount;

      if (!readyPrinterOrder.includes(printerKey)) {
        readyPrinterOrder.push(printerKey);
      }

      entry.waitTimer = setTimeout(() => {
        if (entry.started) return;
        const removed = removeEntryFromPrinterQueue(entry);
        if (removed) {
          reject(
            createPrintError(
              `Print job timed out waiting in queue after ${queueWaitTimeoutMs}ms`,
              {
                code: 'QUEUE_TIMEOUT',
                phase: 'queue',
                submittedToPrinter: false,
                outcomeUncertain: false,
                statusCode: 504,
              },
            ),
          );
        }
      }, queueWaitTimeoutMs);

      if (typeof entry.waitTimer.unref === 'function') {
        entry.waitTimer.unref();
      }
    });
  }

  async function drain(timeoutMs = 10000) {
    accepting = false;

    // Explicitly reject all queued (not-yet-started) jobs so callers get deterministic feedback
    let rejectedQueued = 0;
    for (const [, list] of printerQueues.entries()) {
      for (const entry of list) {
        clearWaitTimer(entry);
        rejectedQueued += 1;
        entry.reject(
          createPrintError('Print job cancelled because the print service is shutting down', {
            code: 'SERVICE_SHUTTING_DOWN',
            phase: 'shutdown',
            submittedToPrinter: false,
            outcomeUncertain: false,
            statusCode: 503,
          }),
        );
      }
    }
    printerQueues.clear();
    readyPrinterOrder.length = 0;
    totalQueuedCount = 0;

    if (rejectedQueued > 0 && logger) {
      logger.writeLog(`[Queue] Rejected ${rejectedQueued} queued job(s) during shutdown.`);
    }

    if (inFlightPromises.size === 0) {
      return { completedInFlight: 0, timedOut: false, rejectedQueued };
    }

    if (logger) {
      logger.writeLog(
        `[Queue] Waiting up to ${timeoutMs}ms for ${inFlightPromises.size} active print job(s) to finish...`,
      );
    }

    const activeCount = inFlightPromises.size;
    let timedOut = false;
    let timer = null;

    await Promise.race([
      Promise.allSettled(Array.from(inFlightPromises)),
      new Promise((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve();
        }, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);

    if (timer) clearTimeout(timer);

    return {
      completedInFlight: timedOut ? activeCount - inFlightPromises.size : activeCount,
      remainingInFlight: inFlightPromises.size,
      timedOut,
      rejectedQueued,
    };
  }

  function getStats() {
    const perPrinter = {};
    for (const [key, list] of printerQueues.entries()) {
      perPrinter[key] = list.length;
    }
    return {
      accepting,
      activeJobs: activeJobsCount,
      queuedJobs: totalQueuedCount,
      busyPrinters: Array.from(busyPrinters),
      queuedPerPrinter: perPrinter,
      maxConcurrentJobs,
      maxQueueSize,
      maxQueuePerPrinter,
      peakActiveJobs,
      peakQueuedJobs,
    };
  }

  return {
    enqueue,
    drain,
    getStats,
  };
}

module.exports = {
  createPrintQueue,
  normalizePrinterKey,
};
