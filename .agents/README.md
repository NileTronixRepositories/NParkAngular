# Universal Senior Frontend & Product Engineering Agent

**Project-agnostic** instructions for Antigravity. No fixed client brand, Angular major, API, role or design-system color. Repo facts always take precedence over generic guidance. Strongest in Angular/frontend, usable for React, Next.js, Vue, monorepos and API-aware features.

- `AGENTS.md`: small always-on operating contract (includes the NPark local safety override).
- `rules/`: workspace rules — `strict-scope-behavior-lock.md` (`always_on` for NPark) plus conditional `model_decision` rules.
- `skills/`: discoverable skill bundles loaded only when relevant.
- `agents/`: optional independent read-only review subagents; delegate only for complex tasks.
- `knowledge/`: optional per-project profile template + cross-device UX acceptance matrix.
- `templates/`: task reports/checklists, not actively loaded unless needed.
- `integrations/`: opt-in GitHub/MCP examples; **nothing runs automatically**.

## Project usage (NPark workspace)
This `.agents/` folder is configured for the **NParkAngular** workspace. Check for old `.agent/`, root `AGENTS.md`, root `GEMINI.md` and global rules/skills that could conflict. Back up old instructions; do not silently delete user instructions.

## Global usage (across other repos)
If reusing this setup globally in `~/.gemini/config/`, **omit `rules/strict-scope-behavior-lock.md` and the `NPark local safety override` section in `AGENTS.md`** so NPark-specific references stay scoped to this repository.

## Test
In Antigravity, open Customizations, inspect all loaded rules/skills, start a new conversation and test with a read-only UI audit or a small `UI_ONLY` edit.

## NPark strict-scope safety guard
`rules/strict-scope-behavior-lock.md` is this workspace's **always-on** guardrail. It restricts edits strictly to the user's request, locks business logic, API contracts, Angular bindings and i18n/RTL during UI/UX edits, and keeps shell/tool execution minimal. It is also referenced in `AGENTS.md` so tools that only read the root contract still enforce it.
