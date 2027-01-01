/**
 * The bodies of moves and what a renderer does with the server's answer (RFC-0037 §5.2, §5.3).
 *
 * A move is `PATCH {api}/{resource.path}/{id}` on the resource's own API, with **only** the
 * view's own columns: a board writes its enum column and position, a calendar its start and
 * end. The builders refuse anything else, so a renderer can't turn a drag into a wider update
 * (mass assignment through a drag). The server stays the authority: its `fillable`, form request
 * and policy decide every request, whatever a client sends.
 *
 * @module
 */
import type { BoardMembers, CalendarMembers } from '../shared/contract.ts'
import { plainText } from '../shared/messages.ts'

/** A JSON body of a move. */
export type MoveBody = Readonly<Record<string, string | number | null>>

/**
 * The columns a move of this view may write.
 *
 * @example
 * moveColumns(board) // Set { 'stage', 'position' }
 */
export function moveColumns(view: BoardMembers | CalendarMembers): ReadonlySet<string> {
  if ('groupBy' in view)
    return new Set(view.position === undefined ? [view.groupBy] : [view.groupBy, view.position])
  return new Set(view.end === undefined ? [view.start] : [view.start, view.end])
}

/**
 * Throw when `body` writes anything but the view's own columns, or nothing at all.
 *
 * @throws RangeError naming the refused column
 *
 * @example
 * assertMoveBody(board, { stage: 'won', owner_id: 1 }) // throws: owner_id
 */
export function assertMoveBody(view: BoardMembers | CalendarMembers, body: object): void {
  const allowed = moveColumns(view)
  const keys = Object.keys(body)
  if (keys.length === 0) throw new RangeError('A move must change at least one column.')
  for (const key of keys)
    if (!allowed.has(key))
      throw new RangeError(`A move may not write "${key}"; only ${[...allowed].join(', ')}.`)
}

/**
 * Refuse to build a move for a view the server marked read-only: its columns aren't writable
 * through the API, so the request could only fail (and a renderer should not offer the drag).
 */
function assertMovable(view: BoardMembers | CalendarMembers): void {
  if (!view.movable)
    throw new RangeError('This view is read-only (movable: false); no move can be sent.')
}

/**
 * The body of a board move: the new lane and/or position.
 *
 * @throws RangeError on a board the server marked read-only (`movable: false`), for a lane the
 *   board doesn't have, a position on a board without one, or a position that isn't a finite
 *   number (a whole number for an integer column)
 *
 * @example
 * boardMoveBody(board, { lane: 'won', position: 1536 }) // { stage: 'won', position: 1536 }
 */
export function boardMoveBody(
  board: BoardMembers,
  move: { readonly lane?: string; readonly position?: number },
): MoveBody {
  assertMovable(board)
  const body: Record<string, string | number> = {}
  if (move.lane !== undefined) {
    if (!board.lanes.some((lane) => lane.value === move.lane))
      throw new RangeError(`"${move.lane}" is not a lane of this board.`)
    body[board.groupBy] = move.lane
  }
  if (move.position !== undefined) {
    if (board.position === undefined) throw new RangeError('This board has no position column.')
    const whole = board.positionKind === 'integer'
    if (!Number.isFinite(move.position) || (whole && !Number.isSafeInteger(move.position)))
      throw new RangeError(`Position ${move.position} is not a valid ${board.positionKind} value.`)
    body[board.position] = move.position
  }
  assertMoveBody(board, body)
  return body
}

/** `YYYY-MM-DD` */
const DATE = /^\d{4}-\d{2}-\d{2}$/
/** An ISO 8601 instant in UTC, as `Date#toISOString()` writes it. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/

/**
 * The body of a calendar move: the new start and, with an end column, the new end.
 *
 * @throws RangeError on a calendar the server marked read-only (`movable: false`), for a value in
 *   the wrong format for the column, or an end on a calendar without one
 *
 * @example
 * calendarMoveBody(calendar, { start: '2026-12-02T09:00:00.000Z', end: '2026-12-02T10:00:00.000Z' })
 */
export function calendarMoveBody(
  calendar: CalendarMembers,
  move: { readonly start: string; readonly end?: string | null },
): MoveBody {
  assertMovable(calendar)
  const format = calendar.allDay ? DATE : INSTANT
  const check = (value: string, column: string): void => {
    if (!format.test(value) || Number.isNaN(Date.parse(value)))
      throw new RangeError(
        `${column} must be ${calendar.allDay ? 'a date (YYYY-MM-DD)' : 'an ISO 8601 UTC time'}; got ${JSON.stringify(value)}.`,
      )
  }
  check(move.start, calendar.start)
  const body: Record<string, string | null> = { [calendar.start]: move.start }
  if (move.end !== undefined) {
    if (calendar.end === undefined) throw new RangeError('This calendar has no end column.')
    if (move.end === null) {
      if (calendar.endNullable !== true) throw new RangeError(`${calendar.end} can't be empty.`)
    } else check(move.end, calendar.end)
    body[calendar.end] = move.end
  }
  assertMoveBody(calendar, body)
  return body
}

/**
 * What a renderer does after the server answered a move:
 * - `confirm` (2xx): show the server's row;
 * - `reauth` (401): roll back, let the app's sign-in flow take over;
 * - `reject` (403, 422 and other 4xx): roll back, show the problem's reason;
 * - `gone` (404, 410): remove the card and reload its lane;
 * - `stale` (409, 412): roll back and reload;
 * - `throttled` (429): roll back; offer to try again only after `Retry-After`
 *   ({@link retryAfterSeconds});
 * - `retry` (network failure, 5xx): roll back and offer to try again.
 *
 * After any rollback that may have left a lane or range stale, the renderer reloads it; it never
 * sends compensating writes.
 */
export type MoveOutcome = 'confirm' | 'reauth' | 'reject' | 'gone' | 'stale' | 'throttled' | 'retry'

/**
 * The outcome for an HTTP status, or `'network'` when no response arrived.
 *
 * @example
 * moveOutcome(422) // 'reject'
 */
export function moveOutcome(status: number | 'network'): MoveOutcome {
  if (status === 'network') return 'retry'
  if (status >= 200 && status < 300) return 'confirm'
  if (status === 401) return 'reauth'
  if (status === 404 || status === 410) return 'gone'
  if (status === 409 || status === 412) return 'stale'
  if (status === 429) return 'throttled'
  if (status >= 500) return 'retry'
  return 'reject'
}

/** The wait when a 429 carries no usable `Retry-After`, in seconds. */
export const DEFAULT_RETRY_AFTER_SECONDS = 5

/** The longest wait honoured, in seconds: a larger value is capped, so the retry stays reachable. */
export const MAX_RETRY_AFTER_SECONDS = 3600

/**
 * How many seconds to wait before offering a retry after a 429, from its `Retry-After` header
 * (RFC 9110 §10.2.3): either a number of seconds or an HTTP date. A missing or unreadable header
 * gives {@link DEFAULT_RETRY_AFTER_SECONDS}; a date in the past and `0` give 1 (never an instant
 * retry button); anything longer than {@link MAX_RETRY_AFTER_SECONDS} is capped.
 *
 * @example
 * retryAfterSeconds('30') // 30
 * retryAfterSeconds('Wed, 21 Oct 2026 07:28:00 GMT', Date.parse('2026-10-21T07:27:00Z')) // 60
 */
export function retryAfterSeconds(
  header: string | null | undefined,
  now: number = Date.now(),
): number {
  const value = header?.trim() ?? ''
  let seconds: number
  if (/^\d{1,10}$/.test(value)) seconds = Number(value)
  else {
    const at = /^[A-Za-z]{3}, \d{2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)
      ? Date.parse(value)
      : Number.NaN
    if (Number.isNaN(at)) return DEFAULT_RETRY_AFTER_SECONDS
    seconds = Math.max(0, Math.ceil((at - now) / 1000))
  }
  return Math.min(Math.max(seconds, 1), MAX_RETRY_AFTER_SECONDS)
}

/**
 * The reason to show for a refused move, from an RFC 9457 problem body: its first issue's
 * message, else its `detail`, else its `title`, as {@link plainText} (control and bidirectional
 * characters removed, capped), because a renderer shows it in a live region. `null` when the
 * body has no usable text (show `resource-views.client.failed_generic` instead).
 *
 * @example
 * problemReason({ title: 'Invalid', issues: [{ message: 'Stage is not allowed.' }] }) // 'Stage is not allowed.'
 */
export function problemReason(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const issues: unknown = Reflect.get(body, 'issues')
  const first: unknown = Array.isArray(issues) ? issues[0] : undefined
  const candidates: unknown[] = [
    typeof first === 'object' && first !== null ? Reflect.get(first, 'message') : undefined,
    Reflect.get(body, 'detail'),
    Reflect.get(body, 'title'),
  ]
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue
    const clean = plainText(candidate)
    if (clean !== '') return clean
  }
  return null
}
