# NPark Local Print Service

Local Node.js service (`http://localhost:9100`) that renders NPark thermal ticket/receipt HTML to 80mm PDF using a persistent headless Chromium instance (`puppeteer-core`) and submits jobs to configured Windows printers (`pdf-to-printer`).

## Architecture Highlights

- **Persistent Browser Instance**: Launches Chrome or Microsoft Edge once at startup, caches the executable path, and reuses the browser across print jobs.
- **Startup Warm-up**: Warms up Chromium HTML/RTL/font/image/PDF rendering in memory on startup without creating temp files or submitting any physical print job. `/api/Health` returns `503` until warm-up succeeds, then `200 OK`.
- **Optimized Resource Readiness**: Uses `waitUntil: 'domcontentloaded'` followed by bounded `document.fonts.ready` + `img.decode()` checks (verifying `naturalWidth > 0`) to avoid `networkidle0` stalls while preventing blank or broken QR tickets from ever being printed.
- **Controlled Per-Printer FIFO Queue**:
  - Jobs targeting the **same printer** run in strict FIFO order (one active job per printer).
  - Jobs targeting **different printers** (e.g., QR printer + Receipt printer) execute concurrently up to `PRINT_MAX_CONCURRENCY` (default `4`).
  - Bounded queue capacity (`PRINT_MAX_QUEUE_SIZE`, `PRINT_MAX_QUEUE_PER_PRINTER`) rejects overload explicitly with HTTP `503`.
- **Automatic Crash Recovery**: Detects unexpected Chromium disconnects, invalidates the dead instance, coalesces concurrent recovery into a single browser launch, and allows at most 1 pre-submission render retry. **Never** automatically retries once printer submission has started.
- **Collision-Free Temp Files & Safe Cleanup**: Uses `print_<uuid>.pdf` filenames, deletes files in `finally`, defers deletion if a printer submission times out while `SumatraPDF.exe` is still reading the PDF, and sweeps stale `print_*.pdf` files older than 1 hour on startup.
- **Structured Performance Logging**: Writes `[PrintPerformance]` stage timings (`QueueWaitMs`, `BrowserAcquireMs`, `PageCreateMs`, `HtmlLoadMs`, `ResourceReadyMs`, `PdfGenerateMs`, `PrinterSubmitMs`, `CleanupMs`, `TotalDurationMs`) to `print-service.log` without logging raw ticket HTML, QR payloads, or customer PII.
- **Graceful Shutdown**: On `SIGINT`, `SIGTERM`, or `SIGBREAK`, stops accepting new requests, rejects queued (unstarted) jobs with `503`, waits up to `PRINT_SHUTDOWN_TIMEOUT_MS` for active jobs to finish, closes Chromium (force-killing orphaned child processes if needed), and exits cleanly.

## API Contract

- `POST /api/Print/html`
  - Request body: `{ "printerName": "...", "htmlContent": "...", "jobName": "..." }`
  - Success (`200`): `{ "success": true }` (returned only after printer submission completes; never on enqueue).
  - Errors:
    - `400`: Missing required fields or unknown printer (`INVALID_PRINTER`, `submittedToPrinter: false`).
    - `422`: Ticket image/QR failed to load or decode (`IMAGE_LOAD_FAILED`, `submittedToPrinter: false`).
    - `503`: Queue full (`QUEUE_FULL` / `PRINTER_QUEUE_FULL`) or service shutting down (`SERVICE_SHUTTING_DOWN`).
    - `504`: Bounded timeout (`QUEUE_TIMEOUT`, `HTML_LOAD_TIMEOUT`, `RESOURCE_READY_TIMEOUT`, `PDF_GENERATE_TIMEOUT`, or `PRINTER_SUBMIT_TIMEOUT` with `submittedToPrinter: true, outcomeUncertain: true`).
    - `500`: Render or printer submission error.
- `GET /api/Health`
  - Returns `200 OK` when the persistent browser is initialized and ready, or `503` (`INITIALIZING`, `NOT_READY`, `SHUTTING_DOWN`) otherwise.
- `GET /api/Health/details`
  - Returns JSON diagnostics including browser status, PID, init count, active pages, and queue metrics.

## Configuration (Environment Variables)

All settings are optional; defaults preserve existing port `9100` and Windows Chrome/Edge discovery.

| Variable | Default | Description |
|---|---|---|
| `PORT` | `9100` | HTTP listen port |
| `BROWSER_EXECUTABLE_PATH` | Auto-detected | Optional explicit Chrome/Edge executable path |
| `PRINT_MAX_CONCURRENCY` | `4` | Max concurrent print jobs across independent printers |
| `PRINT_MAX_CONCURRENT_PAGES` | `4` | Max concurrent Chromium pages |
| `PRINT_MAX_QUEUE_SIZE` | `50` | Max queued jobs across all printers |
| `PRINT_MAX_QUEUE_PER_PRINTER` | `20` | Max queued jobs per printer |
| `PRINT_BROWSER_INIT_TIMEOUT_MS` | `20000` | Browser launch timeout |
| `PRINT_PAGE_CREATE_TIMEOUT_MS` | `5000` | Page creation timeout |
| `PRINT_HTML_LOAD_TIMEOUT_MS` | `8000` | `page.setContent` timeout |
| `PRINT_RESOURCE_READY_TIMEOUT_MS` | `5000` | Font and image decode readiness timeout |
| `PRINT_PDF_GENERATE_TIMEOUT_MS` | `10000` | `page.pdf` generation timeout |
| `PRINT_QUEUE_WAIT_TIMEOUT_MS` | `15000` | Max time a job may wait in queue before starting |
| `PRINT_PRINTER_SUBMIT_TIMEOUT_MS` | `15000` | Printer submission timeout (never auto-retries on timeout) |
| `PRINT_SHUTDOWN_TIMEOUT_MS` | `10000` | Grace window for in-flight jobs during shutdown |
| `PRINT_MAX_PRE_SUBMIT_RETRIES` | `1` | Pre-submission browser-crash render retry cap |
| `PRINT_VALIDATE_PRINTER` | `true` | Validate printer name against cached Windows printers |
| `PRINT_PRINTER_CACHE_TTL_MS` | `60000` | Printer name cache TTL (refreshes automatically on cache miss) |
| `PRINT_STALE_TEMP_MAX_AGE_MS` | `3600000` | Age threshold for startup cleanup of orphaned `print_*.pdf` files |

## Running & Testing

```powershell
cd print-service
npm start      # Starts service on port 9100 (or double-click start-print-service.bat)
npm test       # Runs automated regression suite (mocked printer, real Chromium)
```

## Workstation Upgrade & Deployment Procedure

> Do not deploy to production cashier workstations without explicit approval and physical test-printer sign-off.

1. **Pre-check**: Confirm Windows printer names (`Get-Printer`) and verify Chrome or Microsoft Edge is installed.
2. **Stop the running service gracefully**:
   - If running in a console window (`start-print-service.bat`), focus the window and press `Ctrl+C` once so graceful shutdown drains active jobs and closes Chromium.
   - If managed by a Windows service / NSSM / Task Scheduler, stop that service/task.
   - Verify port `9100` is released:
     ```powershell
     Get-NetTCPConnection -LocalPort 9100 -ErrorAction SilentlyContinue
     ```
3. **Backup the current installation** (for instant rollback):
   ```powershell
   Copy-Item -Recurse -Force C:\path\to\print-service C:\path\to\print-service.backup
   ```
4. **Deploy updated files** (no Angular redeployment or `npm install` upgrade is required if `node_modules` already matches `package.json`):
   - Replace `server.js`, `package.json`, and copy the new `src/` directory (`src/config.js`, `src/logger.js`, `src/browser-manager.js`, `src/print-queue.js`, `src/print-engine.js`).
   - Existing `start-print-service.bat`, Windows printer names, and port `9100` remain unchanged.
   - If workstations are provisioned from `print-service.rar`, rebuild `print-service.rar` from the updated `print-service/` folder before distribution.
5. **Start and verify readiness**:
   - Run `start-print-service.bat` (or `npm start`).
   - Confirm `/api/Health` returns `200 OK`:
     ```powershell
     Invoke-RestMethod http://localhost:9100/api/Health
     Invoke-RestMethod http://localhost:9100/api/Health/details | ConvertTo-Json -Depth 4
     ```
   - Issue one authorized test QR ticket and one test receipt on the physical thermal printers and verify QR scan readability, Arabic RTL layout, and 80mm paper dimensions.

## Rollback Procedure

1. Stop the updated print service (`Ctrl+C` or stop the service wrapper) and verify port `9100` is closed.
2. Restore the previous backup folder:
   ```powershell
   Remove-Item -Recurse -Force C:\path\to\print-service
   Rename-Item C:\path\to\print-service.backup C:\path\to\print-service
   ```
   (Or in a git checkout, revert `print-service/` to commit `a473162d0f4c6d25e74e69e86ed84e6ba5af47cd`.)
3. Restart `start-print-service.bat` and verify `http://localhost:9100/api/Health` returns `OK`.

## Known Limitations

- **Printer Spooler Feedback**: `POST /api/Print/html` returning `{ "success": true }` confirms that `pdf-to-printer` (`SumatraPDF.exe`) exited cleanly after handing the PDF to the Windows Print Spooler. It does not guarantee physical paper output (e.g., out-of-paper, jammed cutter, or powered-off USB printer queued by Windows Spooler).
- **Printer Timeout Uncertainty**: If `PRINT_PRINTER_SUBMIT_TIMEOUT_MS` expires, the service returns `504 PRINTER_SUBMIT_TIMEOUT` (`submittedToPrinter: true, outcomeUncertain: true`) and intentionally does **not** auto-resend. Cashiers can use the existing Angular print-only retry action after checking the physical printer.
- **Printer Name Discovery on Windows 11 24H2+**: `pdf-to-printer@1.7.0` uses `wmic` inside `getPrinters()`. If `wmic` is unavailable on a machine, printer-name pre-validation fails open with a warning log and delegates directly to `ptp.print()`.
