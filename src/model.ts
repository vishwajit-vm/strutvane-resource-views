/**
 * The bridge to the framework's model metadata: the one place that reads `Model.metadata()`.
 *
 * The facts (column kinds, enum values, fillable, sortable, filter operators, hidden, the
 * primary key and tenant column) are the ones the generated CRUD API enforces, derived from the
 * same schema snapshot (`.strutvane/resources.json`). A view checked against them can't promise a
 * read or a move that the API refuses. There is no public metadata token yet (RFC-0037 gap G2),
 * so views take model classes, as `@strutvane/dashboards` does.
 *
 * @module
 */
import { ModelBase, type OrmResourceMetadata } from '@strutvane/framework/database'
import { ResourceViewsDefinitionError } from './errors.ts'

/**
 * Any class made with the framework's `Model(…)`. Typed loosely on purpose (each app model has its
 * own generated type); {@link asModel} checks the real thing at runtime.
 *
 * @example
 * const model: ViewModel = Deal
 */
export interface ViewModel {
  readonly name: string
  readonly prototype: object
}

/** The metadata of one column, as the CRUD API sees it. */
export type ColumnFacts = OrmResourceMetadata['fields'][number]

/**
 * The framework model class behind a {@link ViewModel}. The check is the class chain, so an object
 * that merely looks like a model is refused.
 *
 * @throws ResourceViewsDefinitionError when `model` is not a framework model class
 *
 * @example
 * const runtime = asModel(Deal)
 */
export function asModel(model: ViewModel): typeof ModelBase {
  const value: unknown = model
  if (
    typeof value === 'function' &&
    (value === ModelBase || value.prototype instanceof ModelBase) &&
    typeof Reflect.get(value, 'table') === 'string'
  )
    return value as typeof ModelBase
  throw new ResourceViewsDefinitionError(
    `${String(Reflect.get(Object(model), 'name'))} is not a Strutvane model. Pass a class made with Model('table') from @strutvane/framework/database.`,
  )
}

/**
 * The model's resource metadata.
 *
 * @throws ResourceViewsDefinitionError when the model's table is not in the registered schema
 *   (the migrations haven't run, or the table was renamed)
 *
 * @example
 * metadataOf(Deal).primaryKey // 'id'
 */
export function metadataOf(model: ViewModel): OrmResourceMetadata {
  const runtime = asModel(model)
  try {
    return runtime.metadata()
  } catch (error) {
    throw new ResourceViewsDefinitionError(
      `the table "${String(Reflect.get(runtime, 'table'))}" of model ${runtime.name} is not in the app's schema (${error instanceof Error ? error.message : String(error)}). Run node strut migrate, or check the model's table name.`,
    )
  }
}

/**
 * The resource type the CRUD API's permissions use: `camelCase(singular(table))`
 * (`order_items` → `orderItem`, framework `resource-catalog.ts`). The framework doesn't export its
 * inflector, so it is read back from the singular label it builds from the same words
 * (`humanize(singularize(table))`, `"Order item"`). The integration suite checks it against the
 * framework's own `ResourceCatalog` for irregular plurals.
 *
 * @example
 * permissionTypeOf({ label: { singular: 'Order item', plural: 'Order items' } }) // 'orderItem'
 */
export function permissionTypeOf(meta: Pick<OrmResourceMetadata, 'label'>): string {
  const words = meta.label.singular.split(' ').filter((word) => word !== '')
  return words
    .map((word, index) =>
      index === 0
        ? word.charAt(0).toLowerCase() + word.slice(1)
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join('')
}
