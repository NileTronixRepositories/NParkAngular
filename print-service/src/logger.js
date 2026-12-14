const fs = require('fs');
const path = require('path');

function sanitizeLabel(value, maxLen = 120) {
  if (value === null || value === undefined) return 'unnamed';
  return String(value)
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, maxLen) || 'unnamed';
}

function createLogger({ logPath, silentConsole = false } = {}) {
  let writeChain = Promise.resolve();

  function enqueueFileWrite(line) {
    if (!logPath) return;
    writeChain = writeChain
      .then(async () => {
        await fs.promises.mkdir(path.dirname(logPath), { recursive: true });
        await fs.promises.appendFile(logPath, line, 'utf8');
      })
      .catch(() => {
        // Never crash print pipeline on log I/O failure
      });
  }

  function writeLog(...parts) {
    const message = parts.join(' ');
    const line = `[${new Date().toISOString()}] ${message}\n`;
    enqueueFileWrite(line);
    if (!silentConsole) {
      console.log(message);
    }
  }

  function writeError(...parts) {
    const message = parts.join(' ');
    const line = `[${new Date().toISOString()}] ${message}\n`;
    enqueueFileWrite(line);
    if (!silentConsole) {
      console.error(message);
    }
  }

  function logPerformance(metrics) {
    const lines = [
      '[PrintPerformance]',
      `JobId: ${sanitizeLabel(metrics.jobId, 64)}`,
      `JobName: ${sanitizeLabel(metrics.jobName, 120)}`,
      `Printer: ${sanitizeLabel(metrics.printerName, 120)}`,
      `Status: ${metrics.status || 'success'}`,
      `BrowserReused: ${Boolean(metrics.browserReused)}`,
      `QueueWaitMs: ${Math.round(metrics.queueWaitMs ?? 0)}`,
      `BrowserAcquireMs: ${Math.round(metrics.browserAcquireMs ?? 0)}`,
      `PageCreateMs: ${Math.round(metrics.pageCreateMs ?? 0)}`,
      `HtmlLoadMs: ${Math.round(metrics.htmlLoadMs ?? 0)}`,
      `ResourceReadyMs: ${Math.round(metrics.resourceReadyMs ?? 0)}`,
      `PdfGenerateMs: ${Math.round(metrics.pdfGenerateMs ?? 0)}`,
      `PrinterSubmitMs: ${Math.round(metrics.printerSubmitMs ?? 0)}`,
      `CleanupMs: ${Math.round(metrics.cleanupMs ?? 0)}`,
      `TotalDurationMs: ${Math.round(metrics.totalDurationMs ?? 0)}`,
    ];

    if (metrics.errorCode) {
      lines.push(`ErrorCode: ${sanitizeLabel(metrics.errorCode, 64)}`);
    }
    if (metrics.phase) {
      lines.push(`Phase: ${sanitizeLabel(metrics.phase, 32)}`);
    }
    if (metrics.retries > 0) {
      lines.push(`PreSubmitRetries: ${metrics.retries}`);
    }

    const block = lines.join('\n');
    const fileEntry = `[${new Date().toISOString()}]\n${block}\n`;
    enqueueFileWrite(fileEntry);
    if (!silentConsole) {
      console.log(block);
    }
  }

  async function flush() {
    await writeChain;
  }

  return {
    writeLog,
    writeError,
    logPerformance,
    sanitizeLabel,
    flush,
  };
}

module.exports = {
  createLogger,
  sanitizeLabel,
};
