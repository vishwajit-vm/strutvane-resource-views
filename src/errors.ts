/**
 * The package's two error classes. Neither ever reaches an HTTP response: the add-on serves no
 * endpoint (RFC-0037 §4.4), so there are no problem codes of its own.
 *
 * @module
 */

/**
 * A view definition that can't work: thrown by `defineBoard` / `defineCalendar` for a mistake in
 * its shape (shown on the first run, like a type error), and used internally for a mistake that
 * depends on the schema, which switches only that view off at boot. The message says how to fix it.
 *
 * @example
 * try { defineBoard({ ...options, pageSize: 500 }) } catch (error) { error instanceof ResourceViewsDefinitionError }
 */
export class ResourceViewsDefinitionError extends Error {
  override readonly name = 'ResourceViewsDefinitionError'
}

/**
 * An invalid or unknown key in `config/resource-views.ts`. It stops the boot, because a typo in a
 * setting must never be ignored silently.
 *
 * @example
 * readSettings({ uiPath: 'views' }) // throws ResourceViewsConfigError
 */
export class ResourceViewsConfigError extends Error {
  override readonly name = 'ResourceViewsConfigError'
}
