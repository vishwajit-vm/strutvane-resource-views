# NEXT.md: `feat/resource-views-0.1`

Branch progress for `@strutvane/resource-views` 0.1 (hub RFC-0037, draft hub#90).

## Done
- Scaffold: synced library files copied verbatim from strutvane-tooling `origin/main` `canonical/` (this repo is not a manifest target yet), package.json, lockfile, `minor` changeset for 0.1.0.

## Half-done
- Source: definitions, model checks, screens, provider, settings (in progress).

## Next
- `/client` reference module, installer, tests (unit, client, integration on SQLite + PGlite, type-level), README, gate 3×, security review, PR.

## How to verify
`npm ci && npm run ci` (no Docker needed).
