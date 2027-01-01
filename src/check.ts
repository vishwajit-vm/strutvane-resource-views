/**
 * Boot-time checks of a view against its model (hub RFC-0037 §4.2), and the screen members a
 * checked view yields.
 *
 * Every rule mirrors what the generated CRUD API will accept, read from the model's metadata
 * (`model.ts`): a lane query must be a filter the API allows, a sort must be one it allows, and a
 * move may write only fillable columns. A view that breaks a rule throws
 * {@link ResourceViewsDefinitionError}, which the provider turns into "this view is off" plus a
 * report. One broken view never takes the app down.
 *
 * Columns a view may never use, whatever their kind:
 * - hidden ones (`.hidden()`, `.secret()`, the model's `hidden`, sensitive names): the API never
 *   returns, filters or sorts them, so a view can't either;
 * - the tenant column (it comes from the request, never from a client) and, for a column a move
 *   writes, the primary key and `deleted_at`.
 *
 * @module
 */

import { createHash } from 'node:crypto'
import type { Permission } from '@strutvane/framework/contracts'
import type { OrmResourceMetadata } from '@strutvane/framework/database'
import type { BoardView, CalendarView, ResourceView } from './define.ts'
import { isInertLabel, LIMITS } from './define.ts'
import { ResourceViewsDefinitionError } from './errors.ts'
import { type ColumnFacts, metadataOf, permissionTypeOf } from './model.ts'
import type { BoardMembers, CalendarMembers, PositionKind } from './shared/contract.ts'

/** A view whose columns fit its model, with what its screen serves. */
export type CheckedView = (
  | { readonly view: BoardView; readonly members: BoardMembers }
  | { readonly view: CalendarView; readonly members: CalendarMembers }
) & {
  /** The model's table: what the resource's own policy is looked up by (`ModelCatalogToken`). */
  readonly table: string
  readonly permission: Permission
  /** Whether the permission is not the CRUD API's own `<type>.viewAny` (see the provider). */
  readonly customPermission: boolean
}

/** What {@link checkView} needs of the framework's resource catalog (`ResourceCatalogToken`). */
export interface PermissionCatalog {
  describe(type: string): { readonly table: string } | undefined
}

const POSITION_KINDS: ReadonlySet<string> = new Set<PositionKind>(['integer', 'double'])
const DATE_KINDS: ReadonlySet<string> = new Set(['date', 'timestamp'])

/** Context for one view's checks: its metadata and how to name it in errors. */
class ViewChecker {
  readonly #view: ResourceView
  readonly #meta: OrmResourceMetadata

  constructor(view: ResourceView, meta: OrmResourceMetadata) {
    this.#view = view
    this.#meta = meta
  }

  fail(problem: string): never {
    throw new ResourceViewsDefinitionError(
      `resource view "${this.#view.name}" on table "${this.#meta.table}": ${problem}`,
    )
  }

  /** A column the API serves (present, not hidden, not the tenant column). */
  readable(member: string, name: string): ColumnFacts {
    const field = this.#meta.fields.find((candidate) => candidate.name === name)
    if (field === undefined)
      this.fail(
        `${member} "${name}" is not a column of ${this.#meta.table}. Use one of: ${this.#meta.fields
          .filter((candidate) => !candidate.hidden)
          .map((candidate) => candidate.name)
          .join(', ')}.`,
      )
    if (field.hidden)
      this.fail(
        `${member} "${name}" is hidden from the API (hidden, secret or sensitive), so no view may show it.`,
      )
    if (name === this.#meta.tenant)
      this.fail(
        `${member} "${name}" is the tenant column; it comes from the request, never from a view.`,
      )
    return field
  }

  /** A column a move writes: readable, fillable, not the primary key or `deleted_at`. */
  writable(member: string, name: string): ColumnFacts {
    const field = this.readable(member, name)
    if (name === this.#meta.primaryKey || name === 'deleted_at')
      this.fail(
        `${member} "${name}" can't be changed by a drag (primary key or soft-delete column).`,
      )
    if (!field.fillable)
      this.fail(
        `${member} "${name}" is not fillable, so the API refuses to change it. Add it to the model's fillable list; a column named like a privilege (*_at, *_by, is_*, owner_id, user_id) must also be in allowSensitive.`,
      )
    return field
  }

  sortable(member: string, name: string): ColumnFacts {
    const field = this.readable(member, name)
    if (!field.sortable) this.fail(`${member} "${name}" is not sortable in the API.`)
    return field
  }

  filterable(member: string, field: ColumnFacts, operators: readonly string[]): void {
    for (const operator of operators)
      if (!field.filterOperators.includes(operator as ColumnFacts['filterOperators'][number]))
        this.fail(`${member} "${field.name}" can't be filtered with ${operator} in the API.`)
  }

  title(): string {
    const name = this.#view.title ?? this.#meta.titleField
    this.readable('title', name)
    return name
  }

  fields(): readonly string[] {
    for (const name of this.#view.fields) this.readable('fields', name)
    return this.#view.fields
  }

  /** `sort` keys with the primary key appended as a tie-breaker (stable paging). */
  withTieBreaker(keys: readonly string[]): readonly string[] {
    const pk = this.#meta.primaryKey
    const names = keys.map((key) => (key.startsWith('-') ? key.slice(1) : key))
    return names.includes(pk) ? keys : [...keys, pk]
  }
}

/** A catalog key, as the framework's screen validation accepts it (RFC-0016 §3.8). */
const MESSAGE_KEY_CAP = 128
/**
 * A lane value usable as one key segment; never starts with `-`, so it can't look like a digest.
 * Lowercase only: the framework accepts uppercase keys, but `@strutvane/ui` (0.6) accepts only
 * `^[a-z][a-z0-9_.-]*$` and drops the whole screen otherwise, so `Won` gets a digest key.
 */
const KEY_SEGMENT = /^[a-z0-9_][a-z0-9_-]*$/

/** Control and format characters (zero-width, soft hyphen, BOM, bidi): invisible in a lane name. */
const FORMAT_CHARACTERS = /[\p{Cc}\p{Cf}]/u

/**
 * Whether an enum value can be served as a lane's value: a renderer sends it back unchanged as a
 * filter and a write, so it must be exactly the text it shows. Besides inert text of at most 64
 * characters, that means no control or format characters, and no whitespace to trim or collapse
 * (leading, trailing, repeated, or anything but a plain space). `@strutvane/ui` drops a board
 * whose lane values don't meet this, so the boot check refuses it first, with a message.
 *
 * @example
 * isServableLaneValue('On hold') // true
 * isServableLaneValue('On  hold ') // false
 */
export function isServableLaneValue(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 64 &&
    isInertLabel(value) &&
    !FORMAT_CHARACTERS.test(value) &&
    value.replace(/\s+/g, ' ').trim() === value
  )
}

/**
 * The catalog key of a lane's label: `resource-views.view.<name>.lane.<value>`. A value that
 * can't be one key segment (an uppercase letter, a space, a dot, a non-ASCII letter) or that would make the key longer
 * than 128 characters uses a digest of the value instead, `lane.-<16 hex>` (the first 16 hex
 * digits of its SHA-256). The key always follows the value, never its position, so reordering
 * lanes or adding an enum value never moves a translation to another lane. A valid value never
 * starts with `-`, so the two forms can't collide.
 *
 * @example
 * laneLabelKey('pipeline', 'won') // 'resource-views.view.pipeline.lane.won'
 * laneLabelKey('pipeline', 'On hold') // 'resource-views.view.pipeline.lane.-' + 16 hex digits
 */
export function laneLabelKey(view: string, value: string): string {
  const prefix = `resource-views.view.${view}.lane.`
  if (KEY_SEGMENT.test(value) && prefix.length + value.length <= MESSAGE_KEY_CAP)
    return `${prefix}${value}`
  return `${prefix}-${createHash('sha256').update(value).digest('hex').slice(0, 16)}`
}

/**
 * `in_progress` → `In progress`: a lane label when the definition gives none.
 *
 * @example
 * laneLabel('on_hold') // 'On hold'
 */
export function laneLabel(value: string): string {
  const words = value.replace(/[_-]+/g, ' ').trim()
  return words === '' ? value : words.charAt(0).toUpperCase() + words.slice(1)
}

function checkBoard(view: BoardView, meta: OrmResourceMetadata, check: ViewChecker): BoardMembers {
  const group = check.writable('groupBy', view.groupBy)
  const values = group.options ?? []
  if (group.kind !== 'enum' || values.length === 0)
    check.fail(`groupBy "${view.groupBy}" must be an enum column (t.enum(…)); it is ${group.kind}.`)
  check.filterable('groupBy', group, ['eq'])
  for (const value of values)
    if (!isServableLaneValue(value))
      check.fail(
        `the enum value ${JSON.stringify(value.slice(0, 40))} can't be served as a lane name: use plain text of 1 to 64 characters, without control or invisible characters and without leading, trailing or repeated spaces.`,
      )
  if (view.lanes === null && values.length > LIMITS.lanes)
    check.fail(
      `"${view.groupBy}" has ${values.length} values, more than ${LIMITS.lanes} lanes. List the lanes to show with lanes: [...].`,
    )
  const lanes = (view.lanes ?? values.map((value) => ({ value, label: null }))).map((lane) => {
    if (!values.includes(lane.value))
      check.fail(`lane "${lane.value}" is not a value of ${view.groupBy} (${values.join(', ')}).`)
    // A humanized value can come out address-like (`_https:x` → `Https:x`), which the framework's
    // screen validation would refuse at boot: fall back to the value itself, already checked inert.
    const label = lane.label ?? laneLabel(lane.value)
    const fallback = isInertLabel(label) ? label : lane.value
    return {
      value: lane.value,
      label: { key: laneLabelKey(view.name, lane.value), fallback },
    }
  })
  let position: { readonly position: string; readonly positionKind: PositionKind } | undefined
  let sort: readonly string[]
  if (view.position !== null) {
    const field = check.writable('position', view.position)
    if (!POSITION_KINDS.has(field.kind))
      check.fail(
        `position "${view.position}" must be an integer or double column (t.integer / t.double); it is ${field.kind}.`,
      )
    check.sortable('position', view.position)
    position = { position: view.position, positionKind: field.kind as PositionKind }
    sort = check.withTieBreaker([view.position])
  } else {
    const keys = view.sort ?? meta.defaultSort.split(',').filter((key) => key !== '')
    for (const key of keys) check.sortable('sort', key.startsWith('-') ? key.slice(1) : key)
    sort = check.withTieBreaker(keys)
  }
  return {
    resource: meta.model,
    primaryKey: meta.primaryKey,
    groupBy: view.groupBy,
    lanes,
    ...position,
    sort,
    titleField: check.title(),
    cardFields: check.fields(),
    pageSize: view.pageSize,
    movable: true,
  }
}

function checkCalendar(
  view: CalendarView,
  meta: OrmResourceMetadata,
  check: ViewChecker,
): CalendarMembers {
  const start = check.sortable('start', view.start)
  if (!DATE_KINDS.has(start.kind))
    check.fail(`start "${view.start}" must be a date or timestamp column; it is ${start.kind}.`)
  check.filterable('start', start, ['gte', 'lt'])
  let movable = start.fillable && view.start !== 'deleted_at'
  let end: ColumnFacts | undefined
  if (view.end !== null) {
    end = check.readable('end', view.end)
    if (end.kind !== start.kind)
      check.fail(
        `end "${view.end}" must be the same kind as start (${start.kind}); it is ${end.kind}.`,
      )
    check.filterable('end', end, end.nullable ? ['gte', 'null'] : ['gte'])
    movable = movable && end.fillable && view.end !== 'deleted_at'
  }
  return {
    resource: meta.model,
    primaryKey: meta.primaryKey,
    start: view.start,
    ...(end === undefined ? {} : { end: end.name, endNullable: end.nullable }),
    allDay: start.kind === 'date',
    titleField: check.title(),
    cardFields: check.fields(),
    views: view.views,
    weekStartsOn: view.weekStartsOn,
    slotMinutes: view.slotMinutes,
    pageSize: view.pageSize,
    maxEvents: view.maxEvents,
    movable,
  }
}

/**
 * Check a view against its model and build its screen members.
 *
 * @throws ResourceViewsDefinitionError naming the view, the table and the column, with the fix
 *
 * @example
 * const checked = checkView(pipeline)
 * checked.members.lanes[0] // { value: 'lead', label: { key: 'resource-views.view.pipeline.lane.lead', fallback: 'Lead' } }
 */
export function checkView(view: ResourceView, catalog?: PermissionCatalog): CheckedView {
  const meta = metadataOf(view.model)
  const check = new ViewChecker(view, meta)
  const type = permissionTypeOf(meta)
  const own: Permission = `${type}.viewAny`
  const permission: Permission = view.permission ?? own
  // The type is derived from the label (the framework's inflector is internal, RFC-0037 G8). When
  // the catalog says it names another table (or none), the default would gate the screen with the
  // wrong resource's permission: refuse instead of guessing. No catalog at all: nothing can
  // confirm it, so refuse too (fail closed, RFC-0037 §7).
  if (view.permission === null && catalog === undefined)
    check.fail(
      `no resource catalog (ResourceCatalogToken) is bound, so the CRUD API's permission name for ${meta.table} can't be confirmed. Set permission: '<type>.viewAny' on the view, or run the app on the v2 Application, which binds the catalog.`,
    )
  if (view.permission === null && catalog?.describe(type)?.table !== meta.table)
    check.fail(
      `the CRUD API's permission name for ${meta.table} could not be derived (got "${type}"). Set permission: '<type>.viewAny' on the view, with the type your PermissionProvider uses for ${meta.table}.`,
    )
  const customPermission = permission !== own
  if (view.kind === 'board')
    return {
      view,
      table: meta.table,
      permission,
      customPermission,
      members: Object.freeze(checkBoard(view, meta, check)),
    }
  return {
    view,
    table: meta.table,
    permission,
    customPermission,
    members: Object.freeze(checkCalendar(view, meta, check)),
  }
}
