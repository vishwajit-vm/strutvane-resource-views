# NEXT.md: `feat/resource-views-0.1`

Branch progress for `@strutvane/resource-views` 0.1 (hub RFC-0037, **accepted** 2026-12-28 with amendments, decision #164, hub#90 merged). PR: strutvane-resource-views#1, **held until `@strutvane/framework` 0.6.0 is on npm** (the RFC's peer floor: `ModelCatalogToken` ships in 0.6, framework#76).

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

## Seam until framework 0.6 is published
- `src/model-catalog.ts` reads `ModelCatalogToken` from the framework root **by name** (fails closed to "no screens" on 0.5.x). Tests that need it mock `@strutvane/framework` with `test/support/framework-06.ts`, and the test app binds a catalog that answers with the policies its CRUD API serves.
- When 0.6.0 is on npm: dev dependency → 0.6.0 (lockfile), replace the seam with `import { ModelCatalogToken } from '@strutvane/framework'`, delete `test/support/framework-06.ts` and the hand-bound catalog in `test/support/app.ts`, drop `test/model-catalog.test.ts`'s mocks.

## Not done (needs framework 0.6 or a server)
- **Real-catalog integration (release blocker, review finding):** on the real 0.6 `Application`, prove the screen is absent for a resource behind `can:`/`role`, a generated admin-only resource, a table claimed by two classes, and an app policy whose `viewAny` refuses someone the PermissionProvider allows. The mock can't express those cases.
- **§13 item 8:** the range and move integration suites on server PostgreSQL and MySQL (Docker; name and remove our containers only).
- ui renderers (G4) and list view modes (G3): hub#102, separate repo.

## Gate (agent-reported, 2026-12-29, at 4f69930)
`npm ci` then `npm run ci` 3x in a row, lane c: all exit 0. Each run: 20 test files, 188 tests passed; coverage 99.2 / 95.94 / 100 / 99.65 (thresholds 90/90/85/90). The coordinator re-runs it before any merge.

## Framework gaps (RFC-0037 §10)
G1 no ETag / bulk reorder; G2 metadata per model class (policy now from `ModelCatalogToken`); G3 no ui view-mode registry; G4 ui drops unknown screen types; G5 type members (lane labels) not resolved per request until the framework knows the two types; G6 no status colour tokens; G7 no OR filter; G8 the CRUD permission type comes from an internal inflector; G9 the framework doesn't know which resource a screen depends on (the add-on closes it with `visible`).

## How to verify
`npm ci && npm run ci` (no Docker). Vectors: `UPDATE_VECTORS=1 npx vitest run test/client/vectors.test.ts` then `npx biome check --write vectors` after an intended behaviour change.
