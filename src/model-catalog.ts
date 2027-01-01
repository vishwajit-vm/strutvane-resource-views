/**
 * What this package reads from the framework's model catalog (`ModelCatalogToken`, RFC-0029 §6,
 * framework 0.6). RFC-0037 §4.3 uses it for one decision: the resource's **own policy** `viewAny`,
 * run in each screen's `visible` check, so a screen reaches exactly the actors the CRUD API would
 * let list the resource.
 *
 * **Why a narrower type than the framework's `ModelCatalog`:** this package only ever calls
 * `forTable()` and only reads the entry's `policy` (never the model class, never `register()`:
 * add-ons only read the catalog). Depending on just that keeps the visibility check honest about
 * what it uses, and lets its unit tests hand in a catalog without building model classes. The
 * framework's catalog is assignable to it (checked in `test/types.test-d.ts`).
 *
 * @module
 */

import type { Policy } from '@strutvane/framework'

/** One table's answer: the policy the API serves the table under (frozen, shared). */
export interface ModelCatalogEntryLike {
  readonly policy: Policy<unknown>
}

/**
 * What this package reads from the model catalog. `forTable` answers `undefined` when no class is
 * known, when two classes claim the table, or when the API serves it to admins only; it throws
 * before the app booted.
 *
 * @example
 * const catalog: ModelCatalogLike = app.make(ModelCatalogToken)
 * const entry = await catalog.forTable('deals')
 */
export interface ModelCatalogLike {
  forTable(table: string): Promise<ModelCatalogEntryLike | undefined>
}
