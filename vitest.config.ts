import { defineConfig, mergeConfig } from 'vitest/config'
import { sharedConfig } from './vitest.shared.ts'

// Every suite runs without Docker: SQLite (`node:sqlite`, through the framework's real driver) and
// PGlite (real PostgreSQL in WebAssembly) run in process; the integration tests boot a real
// Application and call its generated CRUD API.
export default mergeConfig(
  sharedConfig,
  defineConfig({
    test: {
      // PGlite boots a real PostgreSQL per suite; on a loaded machine a sibling add-on's suite took
      // 36 s, so 30 s was too tight. A hung test still fails, later.
      testTimeout: 90_000,
      hookTimeout: 90_000,
    },
  }),
)
