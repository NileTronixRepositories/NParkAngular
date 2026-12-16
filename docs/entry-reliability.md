# Entry Page implementation and verification

16 December 2026 · Angular 20 · TypeScript 5.9 · `/tickets/entry`

All 12 tasks are implemented on the local branch `feature/entry-reliability`. The production build and 171 focused tests passed. The full suite still has 10 pre-existing failures. Live cashier, financial and physical equipment acceptance remains open. No frontend PR was published and no deployment was performed.

## Revisions for technical review

- Frontend base [9d2ba27](https://github.com/NileTronixRepositories/NParkAngular/commit/9d2ba27bc886ba46e18cb5f497a6180ad037cdfb) on main includes [80cdac5](https://github.com/NileTronixRepositories/NParkAngular/commit/80cdac502fd66dde96d845e749bd29b536fe34a3). Local implementation commit `614d55d0a628bf36dadd3faa28b2c6a193bfb6e7`. Review with `git diff 9d2ba27..614d55d`. No Exit component files changed.
- [Backend PR 14](https://github.com/LoaiSaberC4r/NPark/pull/14) merged into master at 16:01:09 UTC on 16 December. Approved head [424f5df695839f543f186014a315cc688d187d69](https://github.com/LoaiSaberC4r/NPark/commit/424f5df695839f543f186014a315cc688d187d69). GitHub reported master identical to merge [82182e28cc2d74dc75f81dfae701ea80bd0ac1ff](https://github.com/LoaiSaberC4r/NPark/commit/82182e28cc2d74dc75f81dfae701ea80bd0ac1ff) at verification. No later contract changes were present.
- Reviewed the merged [contract](https://github.com/LoaiSaberC4r/NPark/blob/82182e28cc2d74dc75f81dfae701ea80bd0ac1ff/docs/API_CONTRACT_CHANGES.md#entry-page-backend--entry-be-001-through-entry-be-006), [integration guide](https://github.com/LoaiSaberC4r/NPark/blob/82182e28cc2d74dc75f81dfae701ea80bd0ac1ff/docs/FRONTEND_INTEGRATION.md#entry-page-integration), [implementation report](https://github.com/LoaiSaberC4r/NPark/blob/82182e28cc2d74dc75f81dfae701ea80bd0ac1ff/docs/ENTRY_PAGE_IMPLEMENTATION.md) and [test report](https://github.com/LoaiSaberC4r/NPark/blob/82182e28cc2d74dc75f81dfae701ea80bd0ac1ff/docs/TEST_RESULTS.md#entry-page-backend-verification). The backend team reported 186 passing tests. That suite was not rerun here.

## Task status

| Task | State | Behavior and evidence |
|---|---|---|
| ENTRY-FE-001 | Implemented | Only selection lists gates. Entry loads the current gate’s connection details. Chrome counted a single list call across both pages. Gate tests cover role filtering and failed refresh. |
| ENTRY-FE-002 | Implemented | One selection path replaces the JWT and peripheral context. Auth tests exercise both storage modes, reselection, stale results, wrong identities, cross-tab changes and logout failures. |
| ENTRY-FE-003 | Implemented | Gate conflicts use ProblemDetails codes. Owner and shift start are optional interpolated text with Cairo time. Assignment, occupancy, same-user recovery and concurrency have separate actions. |
| ENTRY-FE-004 | Implemented | Camera, typing and blur can classify a plate. Visitor issuance requires an explicit action. Tests cover stale lookups, multiple clicks and automatic hardware events. |
| ENTRY-FE-005 | Implemented | The selected scanner file appears once in ScannerPhoto. Other files retain their order and identity even with the same name. Multipart and replay tests inspect the actual fields. |
| ENTRY-FE-006 | Implemented | Shared extension and MIME checks cover JPG/JPEG, PNG, WEBP, GIF, BMP and TIF/TIFF. A missing MIME is accepted for an allowed extension. Tests cover conflicts, mixed uploads and preview URL cleanup. |
| ENTRY-FE-007 | Implemented | The current station rejoins once per reconnect. Obsolete events are discarded. Hub tests cover concurrent joins, rejection and stop. A real SignalR reconnect was also exercised with a synthetic station. |
| ENTRY-FE-008 | Implemented | The original plate goes to membership lookup. Only the name, card, stored vehicle and end date are displayed. Classification follows isExist even with a null summary. Automatic subscriber submission is preserved. |
| ENTRY-FE-009 | Implemented | Entrance pricing separates plate checks from collection and free issuance. Tests verify the leaf price including zero, quote invalidation and Exit Pricing omissions. |
| ENTRY-FE-010 | Implemented | All five conflict codes have localized operator guidance. Tests reject duplicate and cross-type attempts, avoid undisclosed lookups and recover a disclosed paid request. |
| ENTRY-FE-011 | Implemented | The original UUID survives response loss. Recovery uses bounded GET retries and then authoritative polling. Tests cover transient and persistent 404, logout, payment retention, operation identity, ACK and print-only recovery. |
| ENTRY-FE-012 | Implemented | A read-only all-date balance shows gate and employee totals, eligible and review money, paginated details and attribution. Tests cover outages, forbidden access, invalid filters, concurrent changes, empty pages, isolated Supervisor authorization and refresh. |

## API integration

All paths below are relative to `/api`. The active JWT supplies the cashier identity and gate. Explicit temporary authorization applies only within the Supervisor workflow.

| Operation | Contract and use |
|---|---|
| Session | `POST /auth/login`, `GET /Gate/GetAll`, `POST /auth/CheckGate` with `{ gateId }`, `GET /Gate/{gateId}/connection-info`, `POST /auth/Logout` with `{}` and the captured JWT. |
| Classification and configuration | `GET /ParkingMemberships/IsMemberShip?VehicleNumber=…`, `GET /ParkingConfiguration/Operational`, `GET /PricingSchema/enter-price-schema-for-selection`. Lookups preserve the original plate. No additional card-summary call by plate. |
| Issuance | `POST /Ticket/AddTicketV2` with multipart ClientRequestId, IsSubscriber, vehicle or card, applicable PricingSchemaId and ExpectedBasePrice, ScannerPhoto and additional TicketsImages. Exit Pricing omits the tariff and expected amount. Changed quotes require a new operator decision. |
| Recovery | `GET /Ticket/EntryRequests/by-client-request/{clientRequestId}` before the server ID is known. Then `GET /Ticket/EntryRequests/{entryRequestId}`. Explicit allowed retries use `POST /Ticket/EntryRequests/{entryRequestId}/Attempts` with attemptRequestId. |
| Operations | `GET /Ticket/GetTicketForEntry` remains the daily ticket list. Search and authorized details use `GET /Ticket/search` and `GET /Ticket/GetDetails`. The existing scanner hub uses JoinStation and ScanFileReceived. The local print service, hardware entry and MQTT protocol are retained. |
| Cash | `GET /Finance/gate-outstanding-balance` with active gateId, pageNumber, pageSize 25 and optional employeeUserId. No date filter. The cashier requires GetTickets. |
| Supervisor | `POST /auth/SuperVisorLogin` yields temporary credentials. Finance V2 uses `GET /Finance/employees`, `GET /Finance/unsettled`, `POST /Finance/settlements/preview`, `POST /Finance/settlements` and `GET /Finance/settlements/by-request/{requestId}` for uncertain outcomes. |

### Session and recovery decisions

Gate selection checks the replacement JWT’s user and gate and the returned peripheral type. Concurrent selection is blocked. A session revision invalidates stale completions and reconciles other tabs. The old session’s requests, hub listeners, temporary Supervisor session, in-memory operations and QR cache are cleared on identity change. Logout removes both credential stores immediately, redirects to login and attempts release with the captured token. Transport failure or timeout warns the operator. A 204 for an obsolete token cannot establish that the gate was released. A pre-upgrade cashier may need to reselect the occupied gate before signing out.

Entry saves the client UUID before submission and blocks submission if storage fails. Same-tab session storage is keyed by gate and stable authenticated user ID. It keeps request, attempt and previous operation identifiers as needed. Print recovery keeps an entry reference and pending document state. No file content, credentials, quotes or customer details are required for recovery. These keys support refresh and same-user return in that tab. Browser storage is local to the origin and server authorization remains necessary. Closing the tab can lose the reference. Legacy username-only records containing personal data are cleared during credential replacement. Resolve any pre-upgrade pending work before rollout.

A lost first response triggers read-only recovery on refresh. A transient 404 or uncertain transport outcome permits three further reads after 0.5, 1 and 2 seconds. Persistent uncertainty keeps the original reference and blocks a new issuance. An explicit transport replay needs the same in-memory payload and UUID. A deliberate new attempt requires retryAllowed and a new attempt ID. A lost attempt response reuses that attempt ID. No recovery path calls Gate/open.

HTTP 202 and Acknowledged keep issuance pending. A 200 response still needs authoritative status and ticketIssued. Failed, TimedOut and Unknown stop operation polling. Command IDs stay decimal strings. Payment confirmation is displayed independently. A recovered issued ticket does not automatically print again. Print retry uses the existing ticket and failed documents.

### Cash and settlement

The server supplies all gate, employee and filtered totals across dates. The client never sums a page to derive the gate total. PendingEntry, Ticket and Archive share the stable sourceRecordId. Null employees stay unattributed and are visible under all cashiers. UTC times use Africa/Cairo and business dates stay as supplied. Cash rows have no print or settlement actions.

A gate-scoped Supervisor with CollectTickets previews selected source IDs and explicitly confirms using RequestId and ExpectedTotalAmount. The temporary JWT stays in memory and is discarded on close or logout. The balance refreshes from the server after confirmation. Other refresh triggers include initial load, payment, paid failure, issuance, ticket changes, reconnect and manual refresh. Overlapping triggers coalesce. An empty page after settlement returns to page one. HTTP 401 uses session recovery, 403 clears the balance and offers gate selection, 422 can reset the filter or page, and an outage shows unavailable. Only a successful response can show zero.

## Verification results

Node 24.12, npm 11.12.1, Jasmine/Karma and Chrome Headless 158 on Windows 10. The baseline ran before changing test expectations.

| Run | Executed | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| Full suite at 9d2ba27 | 241 | 229 | 12 | 0 |
| Final focused suite | 171 | 171 | 0 | 0 |
| Final full suite | 283 | 273 | 10 | 0 |

`npm ci` succeeded. npm reported 68 dependency vulnerabilities, including 1 low, 20 moderate, 41 high and 6 critical. No dependency upgrades were applied. `npm run build` succeeded and wrote `dist/NPark`. The final eight added specs changed tests only. All discovered frontend specs ran. The full command exited 1. No new failing case was observed.

```sh
npm ci
npm run build
npm test -- --watch=false --browsers=ChromeHeadless
npm test -- --watch=false --browsers=ChromeHeadless --include="src/app/Feature/Entry-Component/**/*.spec.ts" --include="src/app/Feature/gate-component/gate-component.spec.ts" --include="src/app/Services/Auth/auth-service.spec.ts" --include="src/app/Services/Gate/*.spec.ts" --include="src/app/Services/Tickets/*.spec.ts" --include="src/app/Services/Finance/*.spec.ts" --include="src/app/Feature/Finance/**/*.spec.ts" --include="src/app/Services/configuration/configurationervices.spec.ts" --include="src/app/Feature/exitgate-component/exit-financial-collection.spec.ts"
```

### Exact failure comparison

All failures were Angular NG0201 provider setup errors. The two repaired fixtures now use HTTP test providers. No test exclusions were added.

| Spec | Missing provider | Final status |
|---|---|---|
| GateComponent should create | HttpClient | Fixed, now also verifies entrance filtering |
| TicketsServices should be created | HttpClient | Fixed |
| App should create the app | HttpClient | Still fails |
| App should render title | HttpClient | Still fails |
| HeaderComponent should create | HttpClient | Still fails |
| LoginComponent should create | HttpClient | Still fails |
| SanctionComponent should create | HttpClient | Still fails |
| ShellComponent should create | HttpClient | Still fails |
| Users should create | HttpClient | Still fails |
| UsersServices should be created | HttpClient | Still fails |
| ExitGateDevicesBlockComponent should create | I18N_DICT | Still fails |
| ExitTicketsTableBlockComponent should create | I18N_DICT | Still fails |

### UI evidence and reproduction

[English desktop, 1440 × 1024](entry-reliability/np-en1440.png) · [Arabic tablet, 1024 × 900](entry-reliability/np-ar1024.png) · [Arabic mobile, 390 × 844](entry-reliability/np-ar390.png)

Chrome ran the production bundle with intercepted HTTP responses, synthetic identities, disabled live sockets and a simulated Exit Pricing gate. Each screenshot captures the full page. Document width matched viewport width at all three sizes. Wide transaction tables scroll within their containers.

1. Start at gate selection with an EntranceCashier fixture authorized for GetTickets and GenerateTicket. Select gate 7 and expand Cash details. Supply an archived payment of 3,000 EGP, an active payment of 1,800 EGP and an unattributed paid pending entry of 200 EGP requiring review. Verify 5,000 EGP outstanding, 4,800 eligible and 200 under review. Filter to the first cashier.
2. Collapse details, enter CAR123, return isExist false and wait for debounce. Only the selection page called Gate/GetAll. No issuance occurred. Clicking the explicit plate action rechecked the vehicle and sent one AddTicketV2.
3. Drop that POST response, reload and return an in-progress request for the saved client ID. All three runs made one by-client-request GET and stayed at one total issuance POST.
4. Sign out and navigate Back. Each run made one Logout request, stayed at login and had no active token in either storage or protected balance view.

### Acceptance coverage and unavailable cases

The table identifies the strongest evidence collected for each scenario. Browser checks used fixtures. Jasmine tests used controlled responses. The scanner transport check used the configured real hub with a synthetic station. No live cashier or Supervisor credentials, real cash, vehicle, scanner document, printer or physical gate were used. Full live site acceptance is outstanding for all 20 scenarios, including physical scan delivery for E2E-09.

| ID | Evidence obtained | Remaining live check |
|---|---|---|
| E2E-01 | Browser selection and JWT replacement tests | Actual issued JWT and gate ownership |
| E2E-02 | Gate conflict tests with optional metadata | Second cashier and real shift time |
| E2E-03 | Same-user conflict and recovery option tests | Database occupancy under competing sessions |
| E2E-04 | Browser logout and Back, success and offline tests | Actual release and stale-token behavior |
| E2E-05 | Browser typing and camera event tests | Physical LPR visitor |
| E2E-06 | Membership normalization, summary and automatic entry tests | Eligible subscriber and hardware |
| E2E-07 | Positive quote, changed quote and double-submit tests | Real collection and accounting |
| E2E-08 | Browser explicit action and multipart assertions | Exit Pricing gate completion |
| E2E-09 | SignalR client joined a random station, forced socket loss, reconnected and successfully invoked JoinStation again. Service tests cover rejoin and stale listeners. | Scan delivered once after hardware reconnect |
| E2E-10 | Scan, manual upload, multipart and replay tests | Actual scanner multipart delivery |
| E2E-11 | Five reason codes and cross-type rejection tests | Live conflict across gates with unchanged cash |
| E2E-12 | Browser dropped POST, reload and GET. Tests cover transient and persistent 404. | Actual delayed database commit |
| E2E-13 | Failed paid request and retry identity tests | Device failure and retained payment |
| E2E-14 | ACK, polling and print-once tests | Controller and database timing |
| E2E-15 | Browser and panel tests with previous business dates | Live multi-shift total and exclusions |
| E2E-16 | Archive fixture, ticket exit refresh and stable row identity | Real ticket transition to archive |
| E2E-17 | Temporary authorization and isolated HTTP tests | Real Supervisor sign-in during cashier shift |
| E2E-18 | Preview and confirmation API tests plus simulated balance refresh retaining other funds | Actual partial and full settlement with concurrent payments |
| E2E-19 | HTTP failure, forbidden state and invalid filter tests | Backend outage and expired or pre-upgrade grant |
| E2E-20 | Late selection, lookup, filter and recovery cancellation tests | Simultaneous live tabs and gate changes |

## Changed files and rationale

The implementation changes 51 files under `src/app`, adding 2,781 lines and removing 5,404. Run `git show --name-status 614d55d` for the exact path list. Component groups below include their changed templates, styles, logic and specs.

| Paths relative to src/app | Rationale |
|---|---|
| `Feature/gate-component`, `Feature/login-component`, `Feature/header-component`, `Feature/sidebar-component`, `Feature/supervisor-workspace-selection` | Route selection and sign-out through one session owner and expose localized conflicts. |
| `Services/Auth/auth-service.ts`, its spec, `gate-session-lifecycle.service.ts`, `interceptors/Auth/{token,error}.interceptor.ts` | Replace scoped credentials, invalidate requests and handle explicit logout independently of session expiry. |
| `Feature/Entry-Component/ticket-component.*`, `ticket-entry-reliability.spec.ts`, `ticket-issuance-print-ux.spec.ts`, `Services/Entry/entry-tour.service.ts` | Remove embedded gate selection and old collection UI. Coordinate lookup, quotes, recovery, payment and print state. Update the tour. |
| `Feature/Entry-Component/{gate-devices-block-component,issue-ticket-block-component,tickets-table-block-component}` | Simplify plate controls, attachments, subscriber feedback and the daily operational list. Remove obsolete styles and wrappers. |
| `Services/Gate/{scan-hub.service,vehicle-images,lpr-signalr.service,gate-operation-store.service}.ts`, `scan-hub.service.spec.ts`, `gate-operation-v2.spec.ts`, `Services/OverView/dashboard-hub.service.ts`, `Services/Print/ticket-print.service.ts` | Scope reconnects, station joins, operations, image validation and QR state to the active session. |
| `Domain/tickets/tickets.model.ts`, `Services/Tickets/{ticket-core.service,membership-card.service,tickets-services}.ts` and membership and tickets service specs | Model nullable summary and status data, deduplicate multipart images and support read-only recovery. |
| `Domain/finance/finance.models.ts`, `Services/Finance/{finance.service.ts,finance-v2-api.spec.ts}`, `Feature/Entry-Component/gate-balance`, `Shared/cairo-time.ts` | Type and verify the new endpoint and present authoritative EGP amounts, payment details and Cairo times. |
| `Feature/Finance/parking-settlement-panel`, `Feature/Finance/supervisor-finance-v2-modal` | Require Supervisor authorization at submission and tear down transient credentials and requests. |

The accompanying documentation commit adds this report and the three synthetic screenshots. Deployment requires separate approval.
