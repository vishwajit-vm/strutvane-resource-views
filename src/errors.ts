/**
 * The package's coded errors (RFC-0037 §4.4). None ever reaches an HTTP response: the add-on
 * serves no endpoint, so there are no HTTP problem codes of its own. The codes are still
 * registered with the framework's error registry (the `errors.register` seam, RFC-0003), so
 * `node strut doctor` and the docs list them, and their titles come from the catalog
 * (`errors.<code>.title`).
 *
 * @module
 */

/** One of the codes this package owns. */
export type ResourceViewsErrorCode =
  | 'resource_views_invalid_definition'
  | 'resource_views_invalid_config'
  | 'resource_views_duplicate_source'

/** The codes this package owns. */
export const RESOURCE_VIEWS_ERROR_CODES: Readonly<{
  invalidDefinition: 'resource_views_invalid_definition'
  invalidConfig: 'resource_views_invalid_config'
  duplicateSource: 'resource_views_duplicate_source'
}> = Object.freeze({
  invalidDefinition: 'resource_views_invalid_definition',
  invalidConfig: 'resource_views_invalid_config',
  duplicateSource: 'resource_views_duplicate_source',
})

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
  readonly code: ResourceViewsErrorCode = RESOURCE_VIEWS_ERROR_CODES.invalidDefinition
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
  readonly code: ResourceViewsErrorCode = RESOURCE_VIEWS_ERROR_CODES.invalidConfig
}

/**
 * The views were given twice: bound under `ResourceViewsToken` **and** passed to
 * `createResourceViewsProvider({ views })` (RFC-0037 §4.1, one source of views). It stops the
 * boot naming both, so there is never a question of which list wins.
 *
 * @example
 * createResourceViewsProvider({ views }) // plus app.container.value(ResourceViewsToken, other) → throws
 */
export class ResourceViewsDuplicateSourceError extends Error {
  override readonly name = 'ResourceViewsDuplicateSourceError'
  readonly code: ResourceViewsErrorCode = RESOURCE_VIEWS_ERROR_CODES.duplicateSource
}
