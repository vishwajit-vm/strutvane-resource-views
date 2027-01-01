# NEXT.md: `feat/resource-views-0.1`

Branch progress for `@strutvane/resource-views` 0.1 (hub RFC-0037, **accepted** 2026-12-28 with amendments, decision #164, hub#90 merged). PR: strutvane-resource-views#1. Framework 0.6 is on npm (`latest` 0.6.2), and the package builds and tests against it. **Held, not merged:** the first release needs the lead's npm trusted publisher and `RELEASE_ENABLED=true` first.

## Done
- 0.1 as first built: definitions, boot checks, screens, provider, installer + uninstaller, `/client` reference behaviour, catalog, tests (unit, properties, type-level, integration on SQLite + PGlite through the real CRUD API), first security review with every medium/low fixed (052408f).
- **RFC-0037 §13 amendments** (f25283b and the review fixes after it):
  1. each screen's `visible` check runs the resource's own policy `viewAny` from the model catalog, ANDed with the permission; a custom permission only narrows; an unknown table hides the screen and is reported once (`src/visibility.ts`);
  2. peer `>=0.6.0 <0.7.0`; package-scoped registry (already); no `DatabaseManagerToken` (never used); no `ResourceCatalogToken` → derived-permission views off;
  3. lane labels are `ScreenText`-shaped `{ key, fallback }`, key `resource-views.view.<name>.lane.<value>` (a value that can't be a key segment uses `-<16 hex of SHA-256>`, so the key always follows the value);
  4. one source of views: `views` binds `ResourceViewsToken`; both → `resource_views_duplicate_source`;
  5. coded errors (`resource_views_invalid_definition`, `_invalid_config`, `_duplicate_source`) registered through the error registry with catalog titles; logging only through the framework logger (`report.ts` no longer prints; `allowConsole` removed);
  6. nullable `end` must be filterable with `null` (was already checked);
  7. `/client`: at most 20 updates per move plan, no compensating writes (documented), `throttled` outcome for 429 with `retryAfterSeconds` (floor 1 s, cap 3600 s), `effectivePageSize` clamps to the server maximum and refuses malformed sizes, JSON test vectors in `vectors/client.json` (exported as `@strutvane/resource-views/vectors/client.json`, checked by `test/client/vectors.test.ts`);
  9. README + installer: framework 0.6, the ui release that draws the types (hub#102, unreleased), recommended indexes, NULL-group rows not shown.
- Second security review on the delta (security-reviewer agent): 0 critical, 0 high. Fixed with tests: lane keys no longer depend on position, a missing catalog with views to serve now logs at warn, malformed page sizes refused, `Retry-After` floor of 1 s, the vectors test refuses `UPDATE_VECTORS` in CI. Documented: admin-only (route-gated) tables hide the view from everyone; a slow policy can't be aborted.

## 2027-01-01: first-release pass
- Merged `main` (author credit #3, CI sync #2); LICENSE, TRADEMARKS.md and the README Author section are main's. CI files re-synced from tooling main 0e504c0 (one required check, `ci passed`).
- Framework 0.6.2: peer `^0.6.0`, dev 0.6.2, lockfile regenerated (npm 11.19). `ModelCatalogToken` is a plain import; the by-name seam, `test/support/framework-06.ts` and `test/model-catalog.test.ts` are gone. Every test runs on the real model catalog.
- **Real-catalog integration (was the release blocker) done** in `test/provider.test.ts`: `can:` gate, `role` gate, generated admin-only resource (`resourceController(Note)`), two classes for one table, an unregistered second class, an app policy refusing someone the PermissionProvider allows.
- `@strutvane/ui` 0.6.0 draws both screen types (ui#24). Its screen parser is stricter than the framework, so `check.ts` now matches it: lane keys are lowercase segments (an uppercase value gets the digest key), and an enum value ui would have to clean (format characters, NBSP, leading/trailing/repeated spaces) switches the board off at boot instead of ui dropping it. `test/check.test.ts` restates ui's rules and checks them with a property test.
- Third security review (whole package, pre-release): 0 critical, 0 high, 0 medium. Fixed with regression tests: a view must be declared on the class the catalog serves the table with (else hidden, reported once); move builders refuse `movable: false` views; `__proto__`/`constructor`/`prototype` refused as column names; the uninstaller no longer splices a developer's `key: resourceViews` entry. The other lows/infos: private findings file only.
- Local: `npx vitest run` 19 files, 195 tests passed (agent-reported). CI on PR #1 is the evidence (decision #175).

## Not done
- **§13 item 8:** the range and move integration suites on server PostgreSQL and MySQL (Docker; name and remove our containers only).
- Before the first release (the lead): npm trusted publisher for `@strutvane/resource-views` and repo variable `RELEASE_ENABLED=true`; then merge PR #1 and the version PR.

## Gate
Decision #175: GitHub CI on PR #1 is the merge evidence (no local 3x gate). Earlier local gate (agent-reported, 2026-12-29, at 4f69930): 188 tests 3x, coverage 99.2 / 95.94 / 100 / 99.65.

## Framework gaps (RFC-0037 §10)
G1 no ETag / bulk reorder; G2 metadata per model class (policy now from `ModelCatalogToken`); G3 no ui view-mode registry; G4 ui drops unknown screen types (closed by ui 0.6.0, ui#24); G5 type members (lane labels) not resolved per request until the framework knows the two types; G6 no status colour tokens; G7 no OR filter; G8 the CRUD permission type comes from an internal inflector; G9 the framework doesn't know which resource a screen depends on (the add-on closes it with `visible`).

## How to verify
`npm ci && npm run ci` (no Docker). Vectors: `UPDATE_VECTORS=1 npx vitest run test/client/vectors.test.ts` then `npx biome check --write vectors` after an intended behaviour change.
