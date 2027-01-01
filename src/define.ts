/**
 * `defineBoard` and `defineCalendar`: how an app declares a view (hub RFC-0037 §4.1).
 *
 * These functions check only the definition's **shape**: names, lengths, caps and label text.
 * A mistake there throws {@link ResourceViewsDefinitionError} where the function runs, because it
 * shows on the very first run, like a type error. Whether the columns fit the model is checked at
 * boot (`check.ts`), because columns change with every migration. A view that doesn't fit is
 * switched off there instead of failing the app.
 *
 * A view is frozen data plus the model class and the file and line it was defined at, so a boot
 * report can point at the exact definition.
 *
 * @module
 */
import { fileURLToPath } from 'node:url'
import type { Permission } from '@strutvane/framework/contracts'
import { ResourceViewsDefinitionError } from './errors.ts'
import type { ViewModel } from './model.ts'
import type { CalendarViewName } from './shared/contract.ts'

/** A view name: the screen id is `resource-views.<name>` (at most 64 characters in all). */
const NAME = /^[a-z][a-z0-9_-]{0,48}$/

/** A column name as the CRUD API spells it. */
const COLUMN = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/

/**
 * Names that reach `Object.prototype` when used as a key on a plain object (a move body, a
 * renderer's row map). Never a real column; refused so no body silently loses a member.
 */
const PROTOTYPE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype'])

/** A permission: `deal.viewAny`, `views.pipeline`. */
const PERMISSION = /^[A-Za-z][A-Za-z0-9_-]{0,63}(?:\.[A-Za-z][A-Za-z0-9_-]{0,63}){1,3}$/

/** The framework's served caps (RFC-0016 §3.1), in code points. */
export const TEXT_CAPS = { title: 80, description: 200, lane: 40 } as const

/** At most this many lanes, card fields and sort keys. */
export const LIMITS = { lanes: 20, fields: 6, sort: 3, pageSize: 100, maxEvents: 1000 } as const

/**
 * A `scheme:` or `//` start, a backslash or a control character: the framework refuses such
 * strings in a screen type it doesn't know (`isInertString`), so a label like that would stop the
 * boot later. Checked here instead, with a better message.
 */
const ADDRESS_LIKE = /^\s*(?:[A-Za-z][A-Za-z0-9+.-]*:|\/\/)/

/** What every view takes. */
export interface ViewCommonOptions {
  /** `^[a-z][a-z0-9_-]{0,48}$`. The screen id is `resource-views.<name>`, its path `<uiPath>/<name>`. */
  readonly name: string
  /** Page title (at most 80 characters). */
  readonly label: string
  /** One-line description (at most 200 characters). */
  readonly description?: string
  /** The model class whose rows the view shows. */
  readonly model: ViewModel
  /** The title column. Default: the model's title field. */
  readonly title?: string
  /** More columns shown on a card or event (at most 6). */
  readonly fields?: readonly string[]
  /** Who sees the screen. Default `<model>.viewAny`, the CRUD API's own permission. */
  readonly permission?: Permission
  /** Sidebar icon (a Tabler name). Default `layout-kanban` (board) or `calendar`. */
  readonly icon?: string
  /** Position in the sidebar group, lower first. Default 100. */
  readonly order?: number
}

/**
 * A board: one lane per value of an `enum` column.
 *
 * @example
 * const options: BoardOptions = { name: 'pipeline', label: 'Pipeline', model: Deal, groupBy: 'stage', position: 'position' }
 */
export interface BoardOptions extends ViewCommonOptions {
  /** The `enum` column whose values are the lanes. */
  readonly groupBy: string
  /**
   * The lanes in order: a subset of the enum values, or values mapped to labels. Default: every
   * value, labelled from the value (`in_progress` → `In progress`). At most 20.
   */
  readonly lanes?: readonly string[] | Readonly<Record<string, string>>
  /** An `integer` or `double` column holding the order inside a lane. */
  readonly position?: string
  /** Order without a position: at most 3 sortable columns, `-` for descending. */
  readonly sort?: readonly string[]
  /** Cards per lane request, 1–100. Default 25. */
  readonly pageSize?: number
}

/**
 * A calendar over a `date` or `timestamp` column.
 *
 * @example
 * const options: CalendarOptions = { name: 'visits', label: 'Site visits', model: Visit, start: 'starts_at', end: 'ends_at' }
 */
export interface CalendarOptions extends ViewCommonOptions {
  /** The `date` or `timestamp` column where an event starts. */
  readonly start: string
  /** A column of the same kind where it ends. */
  readonly end?: string
  /** The views offered, the first being the default. Default `['month', 'week']`. */
  readonly views?: readonly CalendarViewName[]
  /** 0 = Sunday, 1 = Monday (default). */
  readonly weekStartsOn?: 0 | 1
  /** The week view's slot length. Default 30. */
  readonly slotMinutes?: 15 | 30 | 60
  /** Events per request, 1–100. Default 100. */
  readonly pageSize?: number
  /** Events per visible range, 1–1000. Default 500. */
  readonly maxEvents?: number
}

/** What both kinds of view hold once defined. */
interface ViewBase {
  readonly name: string
  readonly label: string
  readonly description: string | null
  readonly model: ViewModel
  readonly title: string | null
  readonly fields: readonly string[]
  readonly permission: Permission | null
  readonly icon: string
  readonly order: number
  /** Where it was defined (`file:line`), for boot reports; `null` when the stack can't tell. */
  readonly source: string | null
}

/** A board as `defineBoard` returns it (frozen). */
export interface BoardView extends ViewBase {
  readonly kind: 'board'
  readonly groupBy: string
  /** `null`: every enum value. */
  readonly lanes: readonly { readonly value: string; readonly label: string | null }[] | null
  readonly position: string | null
  readonly sort: readonly string[] | null
  readonly pageSize: number
}

/** A calendar as `defineCalendar` returns it (frozen). */
export interface CalendarView extends ViewBase {
  readonly kind: 'calendar'
  readonly start: string
  readonly end: string | null
  readonly views: readonly CalendarViewName[]
  readonly weekStartsOn: 0 | 1
  readonly slotMinutes: 15 | 30 | 60
  readonly pageSize: number
  readonly maxEvents: number
}

/** Any view. */
export type ResourceView = BoardView | CalendarView

const BOARD_KEYS = new Set([
  'name',
  'label',
  'description',
  'model',
  'title',
  'fields',
  'permission',
  'icon',
  'order',
  'groupBy',
  'lanes',
  'position',
  'sort',
  'pageSize',
])
const CALENDAR_KEYS = new Set([
  'name',
  'label',
  'description',
  'model',
  'title',
  'fields',
  'permission',
  'icon',
  'order',
  'start',
  'end',
  'views',
  'weekStartsOn',
  'slotMinutes',
  'pageSize',
  'maxEvents',
])

/** Throw a definition error that names the view. */
function fail(view: string, problem: string): never {
  throw new ResourceViewsDefinitionError(`resource view "${view}": ${problem}`)
}

/**
 * Whether `text` can be served as a label: no control character, backslash, `scheme:` or `//`
 * start (see {@link ADDRESS_LIKE}).
 *
 * @example
 * isInertLabel('In progress') // true
 * isInertLabel('javascript:alert(1)') // false
 */
export function isInertLabel(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x5c) return false
    // Bidirectional controls can make a label read as something else (RFC-0016 §6.1).
    if ((code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) return false
  }
  return !ADDRESS_LIKE.test(text)
}

function label(view: string, member: string, value: unknown, cap: number): string {
  if (typeof value !== 'string' || value.trim() === '')
    fail(view, `${member} must be non-empty text.`)
  if ([...value].length > cap) fail(view, `${member} is longer than ${cap} characters. Shorten it.`)
  if (!isInertLabel(value))
    fail(
      view,
      `${member} contains a control character or backslash, or starts like an address ("word:" or "//"). Use plain text, for example "In progress" rather than "Status: in progress".`,
    )
  return value
}

function column(view: string, member: string, value: unknown): string {
  if (typeof value !== 'string' || !COLUMN.test(value) || PROTOTYPE_KEYS.has(value))
    fail(
      view,
      `${member} must be a column name such as "status" (letters, digits and _; not __proto__, constructor or prototype).`,
    )
  return value
}

function columns(view: string, member: string, value: unknown, max: number): readonly string[] {
  if (value === undefined) return Object.freeze([])
  if (!Array.isArray(value)) fail(view, `${member} must be a list of column names.`)
  if (value.length > max) fail(view, `${member} lists ${value.length} columns; at most ${max}.`)
  const seen = new Set<string>()
  const out = value.map((item: unknown, index) => {
    const name = column(view, `${member}[${index}]`, item)
    if (seen.has(name)) fail(view, `${member} lists "${name}" twice.`)
    seen.add(name)
    return name
  })
  return Object.freeze(out)
}

function integer(
  view: string,
  member: string,
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max)
    fail(view, `${member} must be a whole number from ${min} to ${max}.`)
  return value
}

function knownKeys(view: string, options: object, keys: ReadonlySet<string>): void {
  for (const key of Object.keys(options))
    if (!keys.has(key)) fail(view, `"${key}" is not an option. Check its spelling.`)
}

/** Where the caller of `defineBoard` / `defineCalendar` is: the first frame outside this module. */
function callerSource(): string | null {
  const stack = new Error().stack ?? ''
  // Stack frames and `fileURLToPath` disagree on Windows separators (`C:/…` vs `C:\…`).
  const slashes = (path: string): string => path.replace(/\\/g, '/')
  const own = slashes(fileURLToPath(import.meta.url))
  for (const line of stack.split('\n').slice(1)) {
    const match = /\(?((?:file:\/\/)?[^\s()]+):(\d+):\d+\)?\s*$/.exec(line.trim())
    if (match === null) continue
    const raw = match[1] ?? ''
    const file = raw.startsWith('file://') ? fileURLToPath(raw) : raw
    if (slashes(file) === own || file.startsWith('node:')) continue
    return `${file}:${match[2] ?? ''}`
  }
  return null
}

function common(view: string, options: ViewCommonOptions, icon: string): Omit<ViewBase, 'source'> {
  const model: unknown = options.model
  if (typeof model !== 'function')
    fail(view, 'model must be a model class made with Model(…) from @strutvane/framework/database.')
  const permission = options.permission
  if (permission !== undefined && (typeof permission !== 'string' || !PERMISSION.test(permission)))
    fail(view, 'permission must be a permission name such as "deal.viewAny".')
  const chosenIcon = options.icon ?? icon
  if (typeof chosenIcon !== 'string' || !/^[a-z0-9-]{1,40}$/.test(chosenIcon))
    fail(view, 'icon must be a Tabler icon name such as "layout-kanban".')
  const order = options.order ?? 100
  if (typeof order !== 'number' || !Number.isFinite(order)) fail(view, 'order must be a number.')
  return {
    name: view,
    label: label(view, 'label', options.label, TEXT_CAPS.title),
    description:
      options.description === undefined
        ? null
        : label(view, 'description', options.description, TEXT_CAPS.description),
    model: options.model,
    title: options.title === undefined ? null : column(view, 'title', options.title),
    fields: columns(view, 'fields', options.fields, LIMITS.fields),
    permission: permission === undefined ? null : (permission as Permission),
    icon: chosenIcon,
    order,
  }
}

function viewName(options: unknown): string {
  if (typeof options !== 'object' || options === null)
    throw new ResourceViewsDefinitionError('A resource view needs an options object.')
  const name: unknown = Reflect.get(options, 'name')
  if (typeof name !== 'string' || !NAME.test(name))
    throw new ResourceViewsDefinitionError(
      `A resource view's name must match ${NAME} (lowercase letters, digits, _ and -, starting with a letter, at most 49 characters); got ${JSON.stringify(String(name)).slice(0, 60)}.`,
    )
  return name
}

function lanes(view: string, value: BoardOptions['lanes']): BoardView['lanes'] {
  if (value === undefined) return null
  const entries: [string, string | null][] = Array.isArray(value)
    ? value.map((item: unknown) => [typeof item === 'string' ? item : '', null])
    : typeof value === 'object' && value !== null
      ? Object.entries(value)
      : fail(view, 'lanes must be a list of enum values or an object of value → label.')
  if (entries.length === 0) fail(view, 'lanes is empty. Leave it out to show every value.')
  if (entries.length > LIMITS.lanes)
    fail(view, `lanes has ${entries.length} entries; at most ${LIMITS.lanes}.`)
  const seen = new Set<string>()
  return Object.freeze(
    entries.map(([lane, text]) => {
      if (lane === '' || lane.length > 64 || !isInertLabel(lane))
        fail(view, 'every lane must be one of the enum values (non-empty plain text).')
      if (seen.has(lane)) fail(view, `lanes lists "${lane}" twice.`)
      seen.add(lane)
      return Object.freeze({
        value: lane,
        label: text === null ? null : label(view, `lanes["${lane}"]`, text, TEXT_CAPS.lane),
      })
    }),
  )
}

function sortKeys(view: string, value: unknown): readonly string[] | null {
  if (value === undefined) return null
  if (!Array.isArray(value) || value.length === 0 || value.length > LIMITS.sort)
    fail(view, `sort must list 1 to ${LIMITS.sort} columns, "-" first for descending.`)
  const seen = new Set<string>()
  return Object.freeze(
    value.map((item: unknown, index) => {
      if (typeof item !== 'string') fail(view, `sort[${index}] must be a column name.`)
      const name = item.startsWith('-') ? item.slice(1) : item
      column(view, `sort[${index}]`, name)
      if (seen.has(name)) fail(view, `sort lists "${name}" twice.`)
      seen.add(name)
      return item
    }),
  )
}

/**
 * Declare a Kanban board over a model: one lane per value of an `enum` column, cards ordered by
 * an optional numeric `position` column. Dragging a card is an update through the model's own
 * CRUD API, so its policy and validation decide.
 *
 * @throws ResourceViewsDefinitionError on a mistake in the options' shape
 *
 * @example
 * const pipeline = defineBoard({
 *   name: 'pipeline', label: 'Pipeline', model: Deal,
 *   groupBy: 'stage', position: 'position', fields: ['amount', 'owner_id'],
 * })
 */
export function defineBoard(options: BoardOptions): BoardView {
  const name = viewName(options)
  knownKeys(name, options, BOARD_KEYS)
  const base = common(name, options, 'layout-kanban')
  const position =
    options.position === undefined ? null : column(name, 'position', options.position)
  const sort = sortKeys(name, options.sort)
  if (position !== null && sort !== null)
    fail(
      name,
      'sort and position exclude each other: cards in a board with a position are ordered by it.',
    )
  return Object.freeze({
    kind: 'board',
    ...base,
    groupBy: column(name, 'groupBy', options.groupBy),
    lanes: lanes(name, options.lanes),
    position,
    sort,
    pageSize: integer(name, 'pageSize', options.pageSize, 1, LIMITS.pageSize, 25),
    source: callerSource(),
  })
}

const VIEW_NAMES: ReadonlySet<string> = new Set(['month', 'week'])

/**
 * Declare a calendar over a model's `date` or `timestamp` column, with month and week views.
 * Dragging an event is an update of its start (and end) through the model's own CRUD API.
 *
 * @throws ResourceViewsDefinitionError on a mistake in the options' shape
 *
 * @example
 * const visits = defineCalendar({ name: 'visits', label: 'Site visits', model: Visit, start: 'starts_at', end: 'ends_at' })
 */
export function defineCalendar(options: CalendarOptions): CalendarView {
  const name = viewName(options)
  knownKeys(name, options, CALENDAR_KEYS)
  const base = common(name, options, 'calendar')
  const start = column(name, 'start', options.start)
  const end = options.end === undefined ? null : column(name, 'end', options.end)
  if (end === start) fail(name, 'end must be another column than start.')
  const views = options.views ?? ['month', 'week']
  if (
    !Array.isArray(views) ||
    views.length === 0 ||
    views.length > 2 ||
    new Set(views).size !== views.length ||
    !views.every((view: unknown) => typeof view === 'string' && VIEW_NAMES.has(view))
  )
    fail(name, "views must list 'month' and/or 'week' once each, the default first.")
  const weekStartsOn = options.weekStartsOn ?? 1
  if (weekStartsOn !== 0 && weekStartsOn !== 1)
    fail(name, 'weekStartsOn must be 0 (Sunday) or 1 (Monday).')
  const slotMinutes = options.slotMinutes ?? 30
  if (slotMinutes !== 15 && slotMinutes !== 30 && slotMinutes !== 60)
    fail(name, 'slotMinutes must be 15, 30 or 60.')
  return Object.freeze({
    kind: 'calendar',
    ...base,
    start,
    end,
    views: Object.freeze([...views]),
    weekStartsOn,
    slotMinutes,
    pageSize: integer(name, 'pageSize', options.pageSize, 1, LIMITS.pageSize, 100),
    maxEvents: integer(name, 'maxEvents', options.maxEvents, 1, LIMITS.maxEvents, 500),
    source: callerSource(),
  })
}
