/**
 * The seam to the framework's model catalog (`ModelCatalogToken`, RFC-0029 §6), which ships in
 * framework 0.6 (framework#76). RFC-0037 §4.3 uses it for one decision: the resource's **own
 * policy** `viewAny`, run in each screen's `visible` check, so a screen reaches exactly the actors
 * the CRUD API would let list the resource.
 *
 * **Why a seam:** the token is read from the framework's root entry by name instead of imported,
 * so this package builds and tests against the published framework while 0.6 is not on npm yet.
 * On a framework without the token the answer is `undefined`, and the provider registers no screen
 * (fail closed). Once 0.6 is published this becomes a plain
 * `import { ModelCatalogToken } from '@strutvane/framework'` (tracked in NEXT.md).
 *
 * Only the members this package uses are typed here; they match framework 0.6's `ModelCatalog`.
 *
 * @module
 */

import type { Policy } from '@strutvane/framework'
import * as framework from '@strutvane/framework'
import type { Token } from '@strutvane/framework/core'

/** One table's answer: the policy the API serves the table under (frozen, shared). */
export interface ModelCatalogEntryLike {
  readonly policy: Policy<unknown>
}

/**
 * What this package reads from the model catalog. `forTable` answers `undefined` when no class is
 * known, when two classes claim the table, or when the API serves it to admins only; it throws
 * before the app booted.
 */
export interface ModelCatalogLike {
  forTable(table: string): Promise<ModelCatalogEntryLike | undefined>
}

/** A container token: what `token(name)` returns (a frozen `{ id: symbol, name }`). */
function isToken(value: unknown): value is Token<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'id') === 'symbol' &&
    typeof Reflect.get(value, 'name') === 'string'
  )
}

/**
 * The framework's `ModelCatalogToken`, or `undefined` on a framework older than 0.6.
 *
 * @example
 * const catalogToken = modelCatalogToken()
 * const catalog = catalogToken && app.container.has(catalogToken) ? app.make(catalogToken) : undefined
 */
export function modelCatalogToken(): Token<ModelCatalogLike> | undefined {
  const candidate: unknown = Reflect.get(framework, 'ModelCatalogToken')
  return isToken(candidate) ? (candidate as Token<ModelCatalogLike>) : undefined
}
