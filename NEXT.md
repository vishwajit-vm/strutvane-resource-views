# NEXT.md: `feat/resource-views-0.1`

Branch progress for `@strutvane/resource-views` 0.1 (hub RFC-0037, draft hub#90, branch `rfc/resource-views`).

## Done
- Scaffold: synced library files copied verbatim from strutvane-tooling `origin/main` `canonical/` (**no `strutvane-resource-views` target in tooling `manifest.json` yet**; tooling not edited), package.json (`@strutvane/framework` peer `^0.5.0`, dev 0.5.8), lockfile, `minor` changeset for 0.1.0 (no `changeset version`, no `RELEASE_ENABLED`).
- Source: `defineBoard` / `defineCalendar`, boot checks against `Model.metadata()`, screen registrations (`resource-board` / `resource-calendar` v1), provider (invalid views switched off and reported), settings, installer + uninstaller, the framework-free `/client` reference behaviour (queries, positions, optimistic state, move bodies, outcomes, keyboard, calendar arithmetic), message catalog.
- Tests: unit (definitions, checks on the real framework metadata, settings, report, provider through a real Application, installer through the devkit), client (fast-check properties), type-level, and integration on SQLite + PGlite through the framework's real CRUD API (lanes, ranges, PATCH moves, tenancy, attack cases).
- Docs: README, CLAUDE.md. RFC amended (generators out of 0.1, allowSensitive for `*_at` columns, gap G8).

- Security review (security-reviewer agent, read-only): 0 critical, 0 high, 1 medium, 5 low, 5 info. Fixed, each with regression tests: CRLF-safe install/uninstall and no file deleted while still imported (installer tests), uninstall refuses to splice a developer's use of the provider, no duplicate import of an already bound name, lane labels that humanize into address-like text fall back to the value (property test), a warning for custom permissions, the derived default permission confirmed by `ResourceCatalogToken`, null-prototype records in client state, `plainText` for placeholder values and problem texts, the PGlite tenancy test now runs as a NOSUPERUSER NOBYPASSRLS role (RLS asserted on). The rest are documented in RFC-0037 §7 (renderer duties, readable-field 422s) and gap G9.

## Gate (agent-reported, 2026-12-28, after the security fixes at 052408f)
- `npm ci` then `npm run ci` 3x in a row, lane c: all three exit 0. Each run: 17 test files, 164 tests passed; coverage 99.15 statements / 95.79 branches / 100 functions / 99.63 lines (thresholds 90/90/85/90).

## Half-done
- PR held until RFC-0037 (hub#90) is accepted; GitHub CI on the PR.

## Next
- Coordinator re-runs the gate 3x; RFC-0037 accepted; then merge the PR (it stages nothing until `RELEASE_ENABLED` and the version PR).
- After 0.1: `@strutvane/ui` renderers for both screen types (RFC-0037 gap G4); add this repo to tooling `manifest.json`.

## Framework gaps (RFC-0037 §10)
G1 no ETag / bulk reorder (moves are last-write-wins, renumbering is several PATCHes); G2 no public metadata token; G3 no ui view-mode registry; G4 ui drops unknown screen types; G5 type members not localized per request; G6 no status colour tokens; G7 no OR filter in the list API; G8 the CRUD permission type comes from an internal inflector; G9 the manifest serves an add-on screen whose resource the actor may not list.

## How to verify
`npm ci && npm run ci` (no Docker needed).
