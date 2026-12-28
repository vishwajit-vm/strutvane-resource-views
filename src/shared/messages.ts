/**
 * Every sentence the package shows to people, in one catalog (RFC-0003: messages come from
 * catalogs, never hard-coded). The provider registers it with the app (`app.addMessages`), so an
 * app translates any key by defining it in its own catalog, which always wins. Renderers use the
 * `resource-views.client.*` keys for their announcements and notices (RFC-0037 §5.3, §5.4).
 *
 * Placeholders are `{name}`; a missing parameter stays visible as `{name}` instead of becoming
 * "undefined" ({@link formatMessage}). Browser-safe: no imports.
 *
 * View titles and descriptions are the app's own text: their keys are
 * `resource-views.view.<name>.title` / `.description`, with the definition's `label` and
 * `description` as the fallback.
 *
 * @module
 */

/** A message catalog: key → text with `{placeholders}`. */
export type MessageCatalog = Readonly<Record<string, string>>

/** The English catalog. */
export const RESOURCE_VIEWS_MESSAGES_EN: MessageCatalog = Object.freeze({
  // The sidebar group of the view screens.
  'resource-views.nav.group': 'Views',
  // Keyboard drag and drop (WCAG 2.1.1, 4.1.3): announced in a polite live region.
  'resource-views.client.instructions':
    'Press Space or Enter to pick up. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.',
  'resource-views.client.lifted':
    'Picked up {title}. It is in {lane}, position {position} of {count}.',
  'resource-views.client.over': '{title}: {lane}, position {position} of {count}.',
  'resource-views.client.dropped': 'Moved {title} to {lane}, position {position} of {count}.',
  'resource-views.client.cancelled': 'Move cancelled. {title} is back in {lane}.',
  'resource-views.client.event_lifted': 'Picked up {title}, on {when}.',
  'resource-views.client.event_over': '{title}: {when}.',
  'resource-views.client.event_dropped': 'Rescheduled {title} to {when}.',
  'resource-views.client.event_cancelled': 'Reschedule cancelled. {title} stays on {when}.',
  // What happened to a move after the server answered (RFC-0037 §5.3).
  'resource-views.client.failed': '{title} could not be moved: {reason}',
  'resource-views.client.failed_generic':
    '{title} could not be moved. Your change was undone; try again.',
  'resource-views.client.gone': '{title} was removed or is no longer visible to you.',
  'resource-views.client.stale': 'Someone else changed this list. It was reloaded.',
  'resource-views.client.signed_out': 'Your session ended. Sign in again to keep working.',
  'resource-views.client.retry': 'Try again',
  // Single-pointer alternatives (WCAG 2.5.7).
  'resource-views.client.move_to': 'Move to…',
  'resource-views.client.reschedule': 'Reschedule…',
  // Limits.
  'resource-views.client.load_more': 'Load more',
  'resource-views.client.lane_count': '{count} cards',
  'resource-views.client.too_crowded':
    'This lane is too crowded to reorder here. Renumber its positions, then try again.',
  'resource-views.client.too_deep': 'This lane has more cards than can be shown. Narrow the board.',
  'resource-views.client.truncated': 'There are more events than shown. Narrow the range.',
  'resource-views.client.empty_lane': 'No cards',
})

/** Values a placeholder accepts. */
export type MessageParams = Readonly<Record<string, string | number>>

/**
 * The text of `key` in `catalog` with its placeholders filled. An unknown key returns the key
 * itself (a visible, searchable bug rather than an empty string); a missing parameter stays
 * `{name}`.
 *
 * @example
 * formatMessage(RESOURCE_VIEWS_MESSAGES_EN, 'resource-views.client.lane_count', { count: 3 }) // '3 cards'
 */
export function formatMessage(
  catalog: MessageCatalog,
  key: string,
  params: MessageParams = {},
): string {
  const text = Object.hasOwn(catalog, key) ? catalog[key] : undefined
  if (text === undefined) return key
  return text.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : whole,
  )
}
