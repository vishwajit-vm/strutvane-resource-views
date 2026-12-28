# CLAUDE.md: Strutvane resource views (`@strutvane/resource-views`)

Project memory for Claude Code in this repository. Keep it short, accurate and current.

## Ecosystem memory (shared by every Strutvane repo)

@.claude/ECOSYSTEM.md

## What this repo is

Kanban boards and calendars over any model (checklist item 38, phase 6). An **add-on**: depends only on `@strutvane/framework` (peer `>=0.6.0 <0.7.0` per RFC-0037; dev pinned to the published 0.5.8 until 0.6 is on npm) through its public subpaths, never on another add-on. Design: hub RFC-0037 (accepted, decision #164, `docs/rfcs/0037-resource-views.md`).

It serves **no endpoint**. The provider checks each view against `Model.metadata()` at boot and registers one RFC-0016 screen per usable view (`resource-board` / `resource-calendar`, typeVersion 1). Every read and move goes through the resource's own CRUD API. `/client` is the framework-free reference behaviour for renderers (`@strutvane/ui` must add the renderers: RFC-0037 gap G4).

## Status

- 0.1 in development on `feat/resource-views-0.1` (version `0.0.0` + a minor changeset → `0.1.0`). Not on npm. See `NEXT.md` and `RELEASE-READINESS.md`.
- Not yet a target in strutvane-tooling's `manifest.json`: the synced files were copied verbatim from tooling `origin/main` (library profile).

## Code map

| Path | What |
|---|---|
| `src/define.ts` | `defineBoard` / `defineCalendar`: shape checks (throw where defined), frozen views with `file:line` |
| `src/model.ts` | Model guard, `metadataOf`, the CRUD permission type (`siteVisit`) |
| `src/check.ts` | Boot checks against the model metadata → screen members |
| `src/settings.ts` | `config/resource-views.ts` (key `resourceViews`), strict |
| `src/screens.ts` | Screen registrations for the framework's `ScreenRegistryToken` |
| `src/report.ts` | Switched-off view report (framework logger only; no console) |
| `src/model-catalog.ts` | Seam to framework 0.6's `ModelCatalogToken` (read by name; becomes a plain import once 0.6 is published) |
| `src/visibility.ts` | Each screen's `visible` check: the resource's own policy `viewAny` |
| `src/errors.ts` | Coded errors, registered through the error registry |
| `src/provider.ts` | `createResourceViewsProvider`, `ResourceViewsToken`, `usableViews` |
| `src/installer.ts`, `src/install/patch.ts` | `node strut install:resource-views` and uninstall |
| `src/client/*` | Queries, positions, optimistic state, move bodies, keyboard, calendar arithmetic |
| `src/shared/*` | Screen member types and the message catalog (browser-safe) |
| `vectors/client.json` | JSON test vectors for renderers, generated and checked by `test/client/vectors.test.ts` |

## Gotchas

- `*_at`, `*_by`, `is_*`, `owner_id`, `user_id` are privilege-like to the framework: fillable through the API only with `allowSensitive` too. A calendar on `starts_at` without it is read-only (`movable: false`).
- The permission type is derived from `label.singular` (the framework's inflector is internal); a parity test compares it with `ResourceCatalogToken`.
- The framework validates unknown screen types as plain JSON: labels must be inert (no `word:` / `//` start, no control characters). `define.ts` and `check.ts` refuse such text first, so a view never stops the boot.
- The list API has no OR filter: a calendar with a nullable end needs two queries (overlap, and no-end), merged by id.
- No ETag / bulk reorder in the CRUD API: a crowded lane is renumbered with several PATCHes (≤ 20). On the first failure no more are sent, no compensating writes are made; the renderer rolls back locally and reloads the lane.
- Tests that need framework 0.6's model catalog mock `@strutvane/framework` with `test/support/framework-06.ts` (remove once 0.6 is the dev dependency).

## Commands

- `npm run ci`: Biome → tsc → Vitest with coverage (90/90/85/90) → tsdown. No Docker.

## Boundaries (non-negotiable)

- Connections used: container tokens (`ScreenRegistryToken`, `ModelCatalogToken`, `ResourceCatalogToken`, `LoggerToken`, `ErrorRegistryToken`, `PermissionProviderToken` (presence only); its own `ResourceViewsToken`), the `errors.register` seam (error registry), HTTP + manifest (the framework serves the screens), the installer.
- Never import another add-on, never copy framework code: missing seams are RFC-0037 §10 gaps.
