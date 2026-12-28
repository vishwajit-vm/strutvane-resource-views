/**
 * Each screen's `visible` check (RFC-0037 §4.3, §7): the resource's **own policy** `viewAny`, the
 * same decision the CRUD API's list route and the manifest's `capabilities.list` make. The
 * framework runs it per request, after the view's permission, and serves the screen only when
 * both hold. So a screen entry, which names the resource, its columns and its lane values, never
 * reaches an actor the API would refuse to list the resource for: an app policy with its own
 * `viewAny`, or a generated resource served to admins only. A custom `permission` therefore only
 * narrows the audience, never widens it.
 *
 * Failure scenarios (all fail closed: the screen is hidden):
 * - **the catalog doesn't know the table** (no class, two classes, admins only): hidden, and the
 *   view is reported once as switched off;
 * - **the catalog or the policy throws, or takes longer than the framework's 250 ms budget:** the
 *   framework hides the screen for that request. The policy call can't take the request's abort
 *   `signal` (`allows` has no such parameter), so a slow policy finishes in the background; that is
 *   at most one call per view and request;
 * - **a table the API serves to admins only** (a route gate): the catalog answers no entry, so the
 *   screen is hidden from everyone, admins included; the report says to move the rule into the
 *   policy;
 * - **a guest:** the framework never runs the check for an `audience: 'any'` screen without an
 *   actor; a policy called with `null` decides like the API would.
 *
 * @module
 */
import { allows } from '@strutvane/framework'
import type { ScreenVisibilityContext } from '@strutvane/framework/contracts'
import type { ModelCatalogLike } from './model-catalog.ts'

/**
 * A `visible` check for the views over `table`. `onUnknownTable` runs at most once, the first
 * time the catalog has no usable entry for the table.
 *
 * @example
 * visible: policyVisibility(catalog, 'deals', () => report(...))
 */
export function policyVisibility(
  catalog: ModelCatalogLike,
  table: string,
  onUnknownTable: () => void,
): (context: ScreenVisibilityContext) => Promise<boolean> {
  let reported = false
  return async ({ actor }) => {
    const entry = await catalog.forTable(table)
    if (entry === undefined) {
      if (!reported) {
        reported = true
        onUnknownTable()
      }
      return false
    }
    return allows(entry.policy, 'viewAny', actor)
  }
}
