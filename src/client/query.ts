/**
 * The list requests a renderer sends to the **resource's own CRUD API** (RFC-0037 §5.1), built
 * from a screen's members. Nothing here talks to the network: a renderer sends
 * `GET {api}/{resource.path}?{query}` with its own client, so the resource's policy, list scope,
 * readable fields and tenancy decide what comes back.
 *
 * Wire format: the framework's list query (ADR-0011): `filter[field][op]=v`, `sort=a,-b`,
 * `page[size]`, `page[number]`, `page[total]=true`, `fields=a,b`.
 *
 * @module
 */
import type { BoardMembers, CalendarMembers } from '../shared/contract.ts'

/** The framework refuses pages that reach past this many rows (`page_too_deep`). */
export const MAX_LIST_DEPTH = 10_000

/** The list API's largest page when the app doesn't lower it (the ORM's default cap). */
export const DEFAULT_MAX_PAGE_SIZE = 100

/**
 * The page size to request: the view's, clamped to the server's maximum page size, which an app
 * may set below 100 (RFC-0037 §5.1). A server maximum that isn't a positive whole number is
 * ignored.
 *
 * @throws RangeError when `pageSize` itself isn't a positive whole number (a malformed entry)
 *
 * @example
 * effectivePageSize(50, 25) // 25
 */
export function effectivePageSize(
  pageSize: number,
  serverMax: number = DEFAULT_MAX_PAGE_SIZE,
): number {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1)
    throw new RangeError(`Page size ${pageSize} is not a positive whole number.`)
  return Number.isSafeInteger(serverMax) && serverMax >= 1
    ? Math.min(pageSize, serverMax)
    : pageSize
}

/**
 * Whether page `page` of a lane can still be requested (the framework's depth cap).
 *
 * @example
 * canLoadPage({ pageSize: 25 }, 400) // true; page 401 would reach row 10,025
 */
export function canLoadPage(
  view: Pick<BoardMembers, 'pageSize'>,
  page: number,
  serverMax: number = DEFAULT_MAX_PAGE_SIZE,
): boolean {
  return (
    Number.isSafeInteger(view.pageSize) &&
    view.pageSize >= 1 &&
    Number.isSafeInteger(page) &&
    page >= 1 &&
    page * effectivePageSize(view.pageSize, serverMax) <= MAX_LIST_DEPTH
  )
}

/** `fields=`: only what a card shows and what a move needs (the API adds the primary key). */
function fieldsParam(names: readonly (string | undefined)[]): string {
  const unique: string[] = []
  for (const name of names) if (name !== undefined && !unique.includes(name)) unique.push(name)
  return unique.join(',')
}

function assertPage(view: Pick<BoardMembers, 'pageSize'>, page: number, serverMax: number): void {
  if (!canLoadPage(view, page, serverMax))
    throw new RangeError(
      `Page ${page} is past the list API's depth of ${MAX_LIST_DEPTH} rows; narrow the view instead.`,
    )
}

/**
 * The query for page `page` of one lane. `serverMax` is the resource's maximum page size from the
 * manifest, when it says.
 *
 * @throws RangeError when `lane` is not one of the board's lanes, or the page is past the depth cap
 *
 * @example
 * laneQuery(board, 'won').toString()
 * // 'filter%5Bstage%5D%5Beq%5D=won&sort=position%2Cid&page%5Bsize%5D=25&page%5Bnumber%5D=1&page%5Btotal%5D=true&fields=name%2Cstage%2Cposition'
 */
export function laneQuery(
  board: BoardMembers,
  lane: string,
  page = 1,
  serverMax: number = DEFAULT_MAX_PAGE_SIZE,
): URLSearchParams {
  if (!board.lanes.some((candidate) => candidate.value === lane))
    throw new RangeError(`"${lane}" is not a lane of this board.`)
  assertPage(board, page, serverMax)
  const query = new URLSearchParams()
  query.set(`filter[${board.groupBy}][eq]`, lane)
  query.set('sort', board.sort.join(','))
  query.set('page[size]', String(effectivePageSize(board.pageSize, serverMax)))
  query.set('page[number]', String(page))
  query.set('page[total]', 'true')
  query.set(
    'fields',
    fieldsParam([board.titleField, board.groupBy, board.position, ...board.cardFields]),
  )
  return query
}

/**
 * A visible calendar range as filter values: `from` inclusive, `to` exclusive, already in the
 * column's format (`YYYY-MM-DD` for dates, ISO 8601 UTC for timestamps; see `rangeFilterValues`).
 */
export interface CalendarRange {
  readonly from: string
  readonly to: string
}

/**
 * The queries for page `page` of a calendar range (RFC-0037 §5.1). An event overlaps the range
 * when `start < to` and `end ≥ from`; the list API has no OR, so a nullable end needs a second
 * query for events without an end. Merge the results by primary key.
 *
 * @example
 * rangeQueries(calendar, { from: '2026-12-01', to: '2027-01-01' }).length // 1, or 2 with a nullable end
 */
export function rangeQueries(
  calendar: CalendarMembers,
  range: CalendarRange,
  page = 1,
  serverMax: number = DEFAULT_MAX_PAGE_SIZE,
): URLSearchParams[] {
  assertPage(calendar, page, serverMax)
  const base = (): URLSearchParams => {
    const query = new URLSearchParams()
    query.set('sort', `${calendar.start},${calendar.primaryKey}`)
    query.set('page[size]', String(effectivePageSize(calendar.pageSize, serverMax)))
    query.set('page[number]', String(page))
    query.set(
      'fields',
      fieldsParam([calendar.titleField, calendar.start, calendar.end, ...calendar.cardFields]),
    )
    return query
  }
  if (calendar.end === undefined) {
    const query = base()
    query.set(`filter[${calendar.start}][gte]`, range.from)
    query.set(`filter[${calendar.start}][lt]`, range.to)
    return [query]
  }
  const overlapping = base()
  overlapping.set(`filter[${calendar.start}][lt]`, range.to)
  overlapping.set(`filter[${calendar.end}][gte]`, range.from)
  if (calendar.endNullable !== true) return [overlapping]
  const pointInTime = base()
  pointInTime.set(`filter[${calendar.start}][gte]`, range.from)
  pointInTime.set(`filter[${calendar.start}][lt]`, range.to)
  pointInTime.set(`filter[${calendar.end}][null]`, 'true')
  return [overlapping, pointInTime]
}
