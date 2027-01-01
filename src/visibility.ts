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
 * - **the view is declared on another class than the one the API serves the table with** (a
 *   second `Model('deals', …)` with other `hidden` or `fillable` options): hidden and reported
 *   once, because the screen would advertise that class's columns under the served class's
 *   policy;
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

/** Why a view's screen can't be gated: the catalog has no entry, or one for another class. */
export type UnusableReason = 'unknown-table' | 'other-class'

/**
 * A `visible` check for a view declared on `model` over `table`. `onUnusable` runs at most once,
 * the first time the catalog has no usable entry for the view.
 *
 * @example
 * visible: policyVisibility(catalog, { table: 'deals', model: Deal }, (reason) => report(...))
 */
export function policyVisibility(
  catalog: ModelCatalogLike,
  view: { readonly table: string; readonly model: object },
  onUnusable: (reason: UnusableReason) => void,
): (context: ScreenVisibilityContext) => Promise<boolean> {
  let reported = false
  const unusable = (reason: UnusableReason): false => {
    if (!reported) {
      reported = true
      onUnusable(reason)
    }
    return false
  }
  return async ({ actor }) => {
    const entry = await catalog.forTable(view.table)
    if (entry === undefined) return unusable('unknown-table')
    if (entry.model !== view.model) return unusable('other-class')
    return allows(entry.policy, 'viewAny', actor)
  }
}
