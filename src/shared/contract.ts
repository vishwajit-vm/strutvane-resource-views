/**
 * The wire contract of the two screen types this package adds to the RFC-0016 family
 * (hub RFC-0037 §4.3): `resource-board` and `resource-calendar`, type version 1.
 *
 * The provider builds these members from a checked view and registers them in the framework's
 * screen registry. The framework serves them in the manifest (`/.well-known/strutvane.json`) to
 * the actors who may see the screen. A renderer (`@strutvane/ui`, or an app's own shell) reads
 * them, finds the resource by `resource` in the same manifest, and calls **that resource's own
 * CRUD API** (`/client` builds the requests). That is why nothing here is an endpoint: the
 * add-on has none.
 *
 * Plain types, no runtime imports, so the browser-side `/client` module can share them without
 * loading the framework.
 *
 * @module
 */

/** The screen type of a board. */
export const BOARD_SCREEN_TYPE = 'resource-board'

/** The screen type of a calendar. */
export const CALENDAR_SCREEN_TYPE = 'resource-calendar'

/** The version of both types' members described here (bumped only on a breaking change). */
export const SCREEN_TYPE_VERSION = 1

/**
 * A label as a catalog key with its fallback text: the shape of the framework's `ScreenText`,
 * restated here so the browser-side `/client` module needs no framework types. A renderer shows
 * the app's translation of `key` when it has one, else `fallback`.
 *
 * @example
 * const label: LabelText = { key: 'resource-views.view.pipeline.lane.won', fallback: 'Won' }
 */
export interface LabelText {
  readonly key: string
  readonly fallback: string
}

/**
 * One lane of a board: an enum value and its label (RFC-0037 §4.3). The label's key is
 * `resource-views.view.<name>.lane.<value>`, resolved per request like every screen text once
 * the framework knows the type (gap G5); until then its `fallback` shows.
 *
 * @example
 * const lane: BoardLane = {
 *   value: 'in_progress',
 *   label: { key: 'resource-views.view.pipeline.lane.in_progress', fallback: 'In progress' },
 * }
 */
export interface BoardLane {
  readonly value: string
  readonly label: LabelText
}

/** The column kinds a position may have (sent as JSON numbers by the API). */
export type PositionKind = 'integer' | 'double'

/**
 * What a `resource-board` v1 entry carries besides the common screen members.
 *
 * @example
 * const members: BoardMembers = {
 *   resource: 'Deal', primaryKey: 'id', groupBy: 'stage',
 *   lanes: [{ value: 'won', label: { key: 'resource-views.view.pipeline.lane.won', fallback: 'Won' } }],
 *   position: 'position', positionKind: 'integer', sort: ['position', 'id'],
 *   titleField: 'name', cardFields: ['amount'], pageSize: 25, movable: true,
 * }
 */
export interface BoardMembers {
  /** The resource's name in the same manifest (`ResourceDescriptor.name`), e.g. `Deal`. */
  readonly resource: string
  /** The row member that identifies a card (the model's primary key). */
  readonly primaryKey: string
  /** The enum column whose values are the lanes. */
  readonly groupBy: string
  /** The lanes, in order. */
  readonly lanes: readonly BoardLane[]
  /** The numeric column holding the order inside a lane, when there is one. */
  readonly position?: string
  /** Its kind, present exactly when `position` is. */
  readonly positionKind?: PositionKind
  /** The list API's `sort=` keys, ending with the primary key as a tie-breaker. */
  readonly sort: readonly string[]
  /** The column shown as a card's title. */
  readonly titleField: string
  /** More columns shown on a card (at most 6). */
  readonly cardFields: readonly string[]
  /** Cards per lane request (1–100); a renderer clamps it to the server's maximum page size. */
  readonly pageSize: number
  /** Whether cards may be dragged at all (the columns a move writes are fillable). */
  readonly movable: boolean
}

/** A calendar view. */
export type CalendarViewName = 'month' | 'week'

/**
 * What a `resource-calendar` v1 entry carries besides the common screen members.
 *
 * @example
 * const members: CalendarMembers = {
 *   resource: 'Visit', primaryKey: 'id', start: 'starts_at', end: 'ends_at', allDay: false,
 *   titleField: 'title', cardFields: [], views: ['month', 'week'], weekStartsOn: 1,
 *   slotMinutes: 30, pageSize: 100, maxEvents: 500, movable: true,
 * }
 */
export interface CalendarMembers {
  readonly resource: string
  readonly primaryKey: string
  /** The `date` or `timestamp` column where an event starts. */
  readonly start: string
  /** The column where it ends (same kind as `start`), when there is one. */
  readonly end?: string
  /** Whether `end` may be null (an event without an end is a point in time). */
  readonly endNullable?: boolean
  /** `true` for `date` columns: events are whole days and move by days only. */
  readonly allDay: boolean
  readonly titleField: string
  readonly cardFields: readonly string[]
  /** The views offered, the first being the default. */
  readonly views: readonly CalendarViewName[]
  /** 0 = Sunday, 1 = Monday. */
  readonly weekStartsOn: 0 | 1
  /** The week view's slot length in minutes. */
  readonly slotMinutes: 15 | 30 | 60
  /** Events per list request (1–100). */
  readonly pageSize: number
  /** Events per visible range (1–1000); past it the calendar says it shows only part. */
  readonly maxEvents: number
  readonly movable: boolean
}
