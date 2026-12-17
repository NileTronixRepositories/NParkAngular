---
trigger: always_on
description: "NPark strict task scope, UI-only behavior lock, API/business-logic/i18n preservation, and minimal command execution."
---

# NPark — Strict Scope & Behavior Preservation (MANDATORY)

> Highest-priority project guardrail for this workspace, subject to explicit user instructions and essential safety constraints. More specific than generic engineering, UX, refactor and verification guidance. Never treat a UI/UX request as authorization to alter behavior.

## 1. Exact-request-only execution
- Classify every request before editing as `READ_ONLY`, `UI_ONLY`, `LOGIC_CHANGE`, `API_INTEGRATION`, or `EXPLICIT_REFACTOR`. Default ambiguous visual/layout requests to `UI_ONLY`.
- Build a minimal internal allowlist: target screen/component, requested outcome, and minimum necessary files. Everything else is out of scope.
- Make the smallest surgical diff. No opportunistic fixes, unrelated cleanup, auto-formatting, migrations, renaming, file moves, architecture changes, or extra features.
- Out-of-scope bugs, warnings, performance or security issues: report separately, **do not fix** unless authorized. Explain any genuine blocking dependency and get approval before expanding scope.
- Never silently modify already-dirty files outside the requested area. Preserve existing user edits; never run destructive git resets/checkouts/cleans.

## 2. UI/UX-only means behavior-locked
For `UI_ONLY` requests, preserve all existing runtime behavior and contracts unless the user **explicitly** authorizes a specific interaction change. Update CSS/SCSS, templates and presentational markup only as needed while keeping semantics, bindings and localization intact.

**Protected by default (do not modify directly or indirectly):**
- Business rules, prices, fees, calculations, statuses, workflow transitions, eligibility/validation rules and role-specific logic.
- API methods, endpoint URLs/routes, HTTP verbs, request params/bodies/headers, response mappings, DTOs/interfaces and error handling.
- Services, stores, signals/observables, caching, subscriptions, guards, interceptors, auth/session, role/permission checks and tenant scoping.
- Action handlers, event payloads, form control names/values/validators, submit sequence, loading/error states and route parameters.
- Localization & directionality: i18n translation keys, `translate` pipe/service calls, locale JSON keys (`ar`/`en`) and RTL/LTR layout behavior.
- Backend files, database schemas, environment/config files, package manifests, lockfiles, deployment and CI settings.

### Angular-specific binding & template guard
- Preserve `(click)`, `(change)`, `(submit)`, `[(ngModel)]`, `[formGroup]`, `formControlName`, `routerLink`, directives (`*ngIf`, `*ngFor`, `@if`, `@for`), `async` bindings, `translate` pipes, disabled/required conditions and `track` expressions unless an explicitly requested behavior change requires it.
- When reorganizing DOM for layout, preserve bindings, `aria-*`/labels, input `name`/`type`, component `@Input`/`@Output` (or signal inputs/outputs), RTL logical properties (`margin-inline`, `padding-inline`, `text-align: start/end`) and event propagation. If an interaction cannot be preserved, **stop that edit and report the conflict**.
- Never replace real API data with mock/hardcoded values, replace i18n keys with hardcoded strings, remove service calls, or alter fallbacks to "simplify" a component.

## 3. API/backend as read-only reference
- Backend reference: `https://github.com/LoaiSaberC4r/NPark`
- Frontend reference: `https://github.com/NileTronixRepositories/NParkAngular`
- Treat local workspace code as the primary source of truth. Consult remote repos only as targeted read-only references when needed and accessible; if a remote repo is private or unreachable, do not stall—note it clearly and rely on verified local code.
- A UI redesign never authorizes modifying backend code or API contracts. If frontend and backend appear to differ, document the discrepancy without auto-reconciling it.
- For explicitly authorized API/logic changes, define the exact contract/logic diff first and keep unrelated code untouched.

## 4. Command & tool budget — minimal by default
- Prefer reading already-known files, narrow path searches and targeted diff inspection. Do not scan the entire repository without a demonstrated need.
- Zero commands for read-only/explanation tasks unless needed to verify requested evidence. No commands out of curiosity.
- No automatic `npm install`, `npm update`, `ng update`, `npx` downloads, full test suite, full production build, `ng serve`, browser startup, screenshot batch, E2E suite, formatter or lint-all for simple CSS/copy edits.
- **Angular template & verification rule:**
  - Pure CSS/SCSS or copy tweaks: diff review is usually sufficient; no build required.
  - Non-trivial Angular HTML template restructuring (control flow, bindings, forms): a single minimal compile/typecheck check is permitted if needed to catch AOT template/binding errors.
  - Run one smallest relevant check first; run another only if it covers an uncovered material risk or the first fails. Never repeat identical checks without code changes.
- Never start long-running servers/watchers, Docker, databases, migrations, CI workflows or external service calls unless indispensable and authorized. Use installed tools/dependencies only.
- **Safety exception:** minimal commands never justify skipping checks needed to catch material regressions from an explicitly authorized logic, security or API change. Explain the need before running heavier commands.

## 5. Scope gate before and after editing
**Before:** establish internally `Requested change / Allowed paths / Protected behavior / Minimal verification`. If a protected change becomes necessary, pause and ask for approval.

**After:** inspect the actual diff. Every changed file and line must map to the requested outcome; revert **only the agent's own unrelated edits** while preserving preexisting user work. Confirm binding/handler/API/route/auth/i18n/state invariants from targeted review, and never claim full regression testing when only diff review was performed.

**Short completion report:**
- `Changed:` exact outcome and modified files.
- `Preserved:` business logic, API wiring, auth, i18n/RTL, state and routes **as verified by diff review** (not a blanket guarantee).
- `Verification:` exact commands/checks actually run (or `Not run — not needed for this limited change`).
- `Out of scope:` issues noticed but intentionally left untouched.

## 6. Stop conditions
Stop and request explicit scope expansion (without editing protected code) if the requested visual change cannot preserve existing bindings, behavior, i18n/RTL, API integration or security; if critical contract evidence is missing; or if a required operation has destructive/production impact.
