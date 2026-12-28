# NEXT.md: `feat/resource-views-0.1`

Branch progress for `@strutvane/resource-views` 0.1 (hub RFC-0037, draft hub#90, branch `rfc/resource-views`).

## Done
- Scaffold: synced library files copied verbatim from strutvane-tooling `origin/main` `canonical/` (**no `strutvane-resource-views` target in tooling `manifest.json` yet**; tooling not edited), package.json (`@strutvane/framework` peer `^0.5.0`, dev 0.5.8), lockfile, `minor` changeset for 0.1.0 (no `changeset version`, no `RELEASE_ENABLED`).
- Source: `defineBoard` / `defineCalendar`, boot checks against `Model.metadata()`, screen registrations (`resource-board` / `resource-calendar` v1), provider (invalid views switched off and reported), settings, installer + uninstaller, the framework-free `/client` reference behaviour (queries, positions, optimistic state, move bodies, outcomes, keyboard, calendar arithmetic), message catalog.
- Tests: unit (definitions, checks on the real framework metadata, settings, report, provider through a real Application, installer through the devkit), client (fast-check properties), type-level, and integration on SQLite + PGlite through the framework's real CRUD API (lanes, ranges, PATCH moves, tenancy, attack cases).
- Docs: README, CLAUDE.md. RFC amended (generators out of 0.1, allowSensitive for `*_at` columns, gap G8).

## Half-done
- Gate 3x under lane c, security review, PR.

## Next
- `npm ci` then `npm run ci` 3x (lane c lock), security-reviewer on the diff, fix findings with regression tests, gate 3x again, PR held until RFC-0037 is accepted.
- After 0.1: `@strutvane/ui` renderers for both screen types (RFC-0037 gap G4); add this repo to tooling `manifest.json`.

## Framework gaps (RFC-0037 §10)
G1 no ETag / bulk reorder (moves are last-write-wins, renumbering is several PATCHes); G2 no public metadata token; G3 no ui view-mode registry; G4 ui drops unknown screen types; G5 type members not localized per request; G6 no status colour tokens; G7 no OR filter in the list API; G8 the CRUD permission type comes from an internal inflector.

## How to verify
`npm ci && npm run ci` (no Docker needed).
