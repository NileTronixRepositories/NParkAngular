# NPark Dashboard V2 cutover

20 December 2026 · NPARK-BE-DASHBOARD-04 · [backend PR 19](https://github.com/NileTronixRepositories/NPark/pull/19) at 6ede308. Frontend working tree on feature/exit-page-v2, based on 8ab866c. The tree matched origin/main at c8c8104 before edits. Target main through review. No deployment or Jira transition.

## API migration

The authenticated Angular shell loads on demand. DashboardService supplies the path and parameter allowlists. Each visible panel has its own cancelable read and metadata. All dashboard paths below are GET under /api/Dashboard/v2. The browser received 200 for every route below on seeded databases, including the six detail reads.

| Screen | API paths | Screenshots |
|---|---|---|
| Overview | overview, alerts | [Live](screens/overview.png) · [Arabic phone](screens/mobile.png) |
| Traffic | traffic/summary, traffic/trends, traffic/heatmap, occupancy/history | [Summary](screens/traffic.png) · [Series](screens/traffic-chart-0.png) · [Heatmap](screens/traffic-chart-1.png) · [Occupancy](screens/traffic-chart-2.png) |
| Finance | finance/summary, finance/trends | [Summary](screens/finance.png) · [Trends](screens/finance-chart-0.png) |
| Membership | memberships/summary, memberships/analytics | [Summary](screens/members.png) · [Trends](screens/members-chart-0.png) |
| Hardware | gates/summary, gates/{id} | [Gates](screens/gates.png) · [Gate](screens/gate.png) |
| Tickets | tickets, tickets/{ticketId}, tickets/{ticketId}/timeline | [Inside](screens/inside.png) · [Ticket](screens/ticket.png) · [Timeline](screens/timeline.png) |
| Admission | entry-requests, entry-requests/{id} | [Requests](screens/requests.png) · [Request](screens/request.png) |
| Operations | gate-operations, gate-operations/{id} | [Operations](screens/operations.png) · [Operation](screens/operation.png) |
| Members | memberships, memberships/{id} | [List](screens/memberships.png) · [Member](screens/membership.png) |
| Monitoring | alerts, activity | [Alerts](screens/alerts.png) · [Activity](screens/activity.png) |

| Retired consumer or additional read | Replacement and evidence |
|---|---|
| Single dashboard GET | Section reads above. Reconciliation now opens the shared payment explorer. |
| Finance payments and unsettled GETs | [/api/Finance/payments/explorer](screens/payments.png). Unsettled reads pass settlementStatus=Unsettled. SanctionTickets selects grouped tickets. |
| Finance employee GET | [/api/Finance/balances](screens/balances.png). Current omits dates. Period selects a dated confirmation cohort. Parking collection restricts both reads to parkingOnly and applies Unsettled to dated balances. |
| Settlement evidence | /api/Finance/settlements/explorer supports [Receipts](screens/receipts.png) and [lines](screens/settlements.png). |
| Employee | [/api/User/{id}/financial-profile](screens/employee.png) with additional Read permission. |
| Configuration and pricing | /api/ParkingConfiguration/Get and /api/PricingSchema/GetAll via existing Read-protected pages. Plan lookup searches by name where available and marks the matching ID. |
| Membership evidence | [Ledger](screens/ledger.png) loads /api/ParkingMemberships/{id}/History or /api/ParkingMemberships/transactions on demand. Supervisor-only receipt access remains in membership collection. |
| Operational contracts | Retained gate-outstanding-balance, POST settlements/preview and settlements, GET settlements, settlements/{id}, settlements/by-request/{requestId} under /api/Finance. Preview, confirmation, recovery, printing and membership settlement use existing contracts. |

## KPI destinations

The API supplies navigation keys and inline descriptors. Only supported filters are forwarded. An entity row with a documented ID but no inline descriptor uses the corresponding detail route. Browser history stores the parent address. New drill-downs omit parent pagination. Count and amount comparisons use the destination's server totals when available.

| KPI or evidence | Resource and population |
|---|---|
| Total capacity and configuration status | ParkingConfiguration |
| Physical spaces, occupancy percentage, vehicles inside, visitor and subscriber split | Tickets Inside with supplied customer filter |
| Reserved slots, occupied and reserved | GateOperations ReservedEntries and separate Inside link |
| Admission slots, full and excess | Overview components, with admission controlled by the server |
| Active, overnight, expired, long stay, unconfirmed | Tickets with matching view |
| Issuance, confirmed movement, opening population, missing evidence and durations | Tickets with returned event view, exact time bounds and duration filters |
| Pending entry, hardware wait, ACK awaiting issuance, paid unissued, failed attempts | EntryRequests with the supplied view. PendingEntryRequest sessions follow EntryRequest |
| Pending exit, archive wait, persistence and hardware outcomes | GateOperations or corresponding Tickets, then operation details |
| Confirmed revenue, base, sanction and membership revenue, payment cohort, office and missing evidence | Payments by confirmation, category and attribution. Settlement state describes current status |
| Distinct sanctioned tickets | Payments with SanctionTickets, then matching transactions |
| Settlement count, amount and lines | Settlements Receipts or individual lines by settlement date, then included payments |
| Outstanding, cashier balances and dated cashier cohorts | All-date unsettled Payments or EmployeeBalances Current or Period. Cashier and gate groups use their supplied payment filters |
| Cashier and supervisor identity | Employee financial profile and authorized payments and supervised receipts |
| Membership windows, plan and lifecycle | Memberships view or dated events, then Membership, history, tickets and money evidence. Free renewals stay lifecycle events |
| Gate, ACK, reservations and outcomes | Gate or filtered GateOperations and movements. Controller evidence never authorizes commands |
| Trend, heatmap and previous period | Supplied entry, exit, category, settlement and lifecycle intervals. Occupancy opening, closing and peak use AsOf. Averages without a descriptor remain informational |
| Alerts, activity and timeline | Returned entity, evidence or authorized configuration destination. Archived tickets retain the original ID |

## Removal inventory

Removed Domain/OverView/overview.model.ts, Services/OverView/overview-services.ts and its spec, overview-tour.service.ts, and the entire Feature/overview-component implementation, template, stylesheet, spec, translations and nested KPI card. Removed Feature/Finance/financial-overview-reconciliation TS, HTML and CSS, the retired mocks and irrelevant translations. Removed DashboardDto, DashboardApiResponse, OverviewServices.getDashboard, normalizeDashboard, the old page and revenue normalizers, page subtotals and legacy chart mappings. Existing notifications remain in DashboardHubService. No package changes.

## Verification and scope

| Check | Result |
|---|---|
| npm ci | PASS, 642 packages installed. Lockfile unchanged |
| npm run build | PASS, production Angular build |
| npm run test -- --watch=false | PASS, 347 tests in Chrome 158 on Windows |
| dotnet test NPark.Tests | PASS, 17 selected DashboardV2, DashboardAdmission and DashboardParity tests plus DashboardFinanceRevocationAndDirectIdentifierIsolation. The full backend suite was outside this run |
| Browser and API checks | PASS, all 22 dashboard paths plus finance, profile, configuration, pricing and membership ledger reads on test fixtures |
| Source checks | PASS, git diff --check and retired API reference scan |

Tests used the PR's real ASP.NET controllers, EF migrations, SQL Express disposable databases, test-issued JWTs, and a loopback HTTP and WebSocket proxy to the production Angular build. The fixture used .NET major runtime roll-forward. Chrome captures use 1440 × 990 and 390 × 844. Some chart captures show a scrolled interval. Screen data comes from test fixtures. No production data or login secrets are required in this report.

| Cases | Evidence | Result |
|---|---|---|
| FE-01–03, FE-05–07 | Angular tests exercised 17 inside, pending issuance, 97 inside plus 3 reserved, missing capacity, live filter isolation and fractional UTC bounds. Browser navigated 6 inside → ticket → timeline → Back twice and compared chart href and HTTP bucket parameters | PASS |
| FE-04 | English and Arabic code tests, all three 409 codes without automatic replays, paid request recovery and explicit retry preserving ID and amount, backend concurrency tests | PASS on fixtures. Physical hardware testing outstanding |
| FE-08–14 | Group variants, balance scope, original ticket ID and paginated timeline. Backend parity, lifecycle and settlement tests | PASS on fixtures |
| FE-15–18 | Independent panel subscriptions, switchMap cancellation, conflict without replay, filtered and coalesced hints, hidden tab, resume and reconnect tests. Backend invalidation after commit tested separately | PARTIAL. No forced connection outage through the browser |
| FE-19–23 | [Supervisor](screens/supervisor.png) and [preview](screens/preview.png). Gate token received 403 on dashboard. Gate balances and unsettled payments both returned EGP 65, matching gate metadata. Preview returned 200. Angular tests covered temporary token isolation, cross-page selection, unsafe and undated payments, receipt recovery and failed printing | PASS on fixtures through preview. Physical handover and printer testing outstanding |
| FE-24–25 | Browser Back restored view=Inside and expected=6. Source scan excluded retired read calls, legacy service and flat DTO. The scan included unit tests and application sources | PASS |
| FE-26–28 | Arabic phone capture, Cairo winter and daylight saving tests, changed-count test. Minute ticks and resume resample the business date | PARTIAL. No overnight browser soak or exhaustive Arabic review |

Admins need ViewMembershipFinance for payment and balance explorers. Dashboard, settlements and details also require GetTickets and ReadMembershipHistory. Employee profiles additionally require Read. Gate supervisors use CollectTickets and their token gate. Office collection retains its gateless SettleMemberships guard. Dashboard invalidations only trigger GETs. Inactive panels are destroyed and fetched on demand.

## Release checklist

1. Resolve backend reconciliation and concurrency findings, approve the unavailable-capacity policy, assess dependencies and sign off production readiness. npm ci reported 68 advisories including seven critical. No automatic dependency upgrades were applied.
2. Stage both revisions together. Verify real role grants, office and gate separation, server totals for a closed business day and previous-day balances, DST boundaries, admission conflicts, reconnects, a controlled supervisor handover, recovery and a physical receipt.
3. Schedule cutover, protect outstanding settlement request IDs and back up the database. Deploy the compatible backend and Angular assets together. Invalidate stale clients and check that no calls reach retired paths.
4. Monitor 401, 403, 409, freshness, balancing and admission exceptions. On a release regression stop new operations, reconcile uncertain commands by request ID and restore the compatible application pair using the approved database rollback procedure.
