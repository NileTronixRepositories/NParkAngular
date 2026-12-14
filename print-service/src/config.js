const path = require('path');

function envInt(name, fallback, min = 0) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return parsed;
}

function envBool(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const normalized = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function createConfig(overrides = {}) {
  const rootDir = overrides.rootDir || path.resolve(__dirname, '..');

  return {
    port: overrides.port ?? envInt('PORT', 9100, 0),
    tempDir: overrides.tempDir || process.env.PRINT_TEMP_DIR || path.join(rootDir, 'temp_prints'),
    logPath: overrides.logPath || process.env.PRINT_LOG_PATH || path.join(rootDir, 'print-service.log'),
    browserExecutablePath:
      overrides.browserExecutablePath || process.env.BROWSER_EXECUTABLE_PATH || null,
    browserCandidatePaths: overrides.browserCandidatePaths || [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ],
    browserArgs: overrides.browserArgs || [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-default-apps',
      '--disable-sync',
      '--no-first-run',
      '--mute-audio',
    ],

    // Concurrency & queue limits
    maxConcurrentJobs: overrides.maxConcurrentJobs ?? envInt('PRINT_MAX_CONCURRENCY', 4, 1),
    maxConcurrentPages: overrides.maxConcurrentPages ?? envInt('PRINT_MAX_CONCURRENT_PAGES', 4, 1),
    maxQueueSize: overrides.maxQueueSize ?? envInt('PRINT_MAX_QUEUE_SIZE', 50, 1),
    maxQueuePerPrinter: overrides.maxQueuePerPrinter ?? envInt('PRINT_MAX_QUEUE_PER_PRINTER', 20, 1),

    // Bounded timeouts (ms)
    browserInitTimeoutMs: overrides.browserInitTimeoutMs ?? envInt('PRINT_BROWSER_INIT_TIMEOUT_MS', 20000, 500),
    pageCreateTimeoutMs: overrides.pageCreateTimeoutMs ?? envInt('PRINT_PAGE_CREATE_TIMEOUT_MS', 5000, 200),
    htmlLoadTimeoutMs: overrides.htmlLoadTimeoutMs ?? envInt('PRINT_HTML_LOAD_TIMEOUT_MS', 8000, 200),
    resourceReadyTimeoutMs: overrides.resourceReadyTimeoutMs ?? envInt('PRINT_RESOURCE_READY_TIMEOUT_MS', 5000, 200),
    pdfGenerateTimeoutMs: overrides.pdfGenerateTimeoutMs ?? envInt('PRINT_PDF_GENERATE_TIMEOUT_MS', 10000, 200),
    queueWaitTimeoutMs: overrides.queueWaitTimeoutMs ?? envInt('PRINT_QUEUE_WAIT_TIMEOUT_MS', 15000, 100),
    printerSubmitTimeoutMs: overrides.printerSubmitTimeoutMs ?? envInt('PRINT_PRINTER_SUBMIT_TIMEOUT_MS', 15000, 200),
    shutdownTimeoutMs: overrides.shutdownTimeoutMs ?? envInt('PRINT_SHUTDOWN_TIMEOUT_MS', 10000, 200),

    // Pre-submission recovery retry policy (never applied once printer submission starts)
    maxPreSubmitRetries: overrides.maxPreSubmitRetries ?? envInt('PRINT_MAX_PRE_SUBMIT_RETRIES', 1, 0),

    // Printer validation cache
    validatePrinterExists:
      overrides.validatePrinterExists ?? envBool('PRINT_VALIDATE_PRINTER', true),
    printerCacheTtlMs: overrides.printerCacheTtlMs ?? envInt('PRINT_PRINTER_CACHE_TTL_MS', 60000, 1000),

    // Orphaned temporary file cleanup threshold on startup
    staleTempFileMaxAgeMs:
      overrides.staleTempFileMaxAgeMs ?? envInt('PRINT_STALE_TEMP_MAX_AGE_MS', 60 * 60 * 1000, 1000),

    // Logging behavior
    silentConsole: overrides.silentConsole ?? envBool('PRINT_SILENT_CONSOLE', false),
  };
}

module.exports = {
  createConfig,
};
