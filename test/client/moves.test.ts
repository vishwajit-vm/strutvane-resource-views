/**
 * Move bodies (only the view's own columns, RFC-0037 §7 mass assignment), response outcomes and
 * problem reasons shown to the user.
 */
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  assertMoveBody,
  boardMoveBody,
  calendarMoveBody,
  DEFAULT_RETRY_AFTER_SECONDS,
  MAX_RETRY_AFTER_SECONDS,
  moveColumns,
  moveOutcome,
  problemReason,
  retryAfterSeconds,
} from '../../src/client/moves.ts'
import type { BoardMembers, CalendarMembers } from '../../src/shared/contract.ts'

const board: BoardMembers = {
  resource: 'Task',
  primaryKey: 'id',
  groupBy: 'status',
  lanes: [
    { value: 'todo', label: { key: 'resource-views.view.t.lane.todo', fallback: 'Todo' } },
    { value: 'done', label: { key: 'resource-views.view.t.lane.done', fallback: 'Done' } },
  ],
  position: 'position',
  positionKind: 'integer',
  sort: ['position', 'id'],
  titleField: 'title',
  cardFields: [],
  pageSize: 25,
  movable: true,
}
const { position: _position, positionKind: _kind, ...unpositioned } = board

const calendar: CalendarMembers = {
  resource: 'Visit',
  primaryKey: 'id',
  start: 'starts_at',
  end: 'ends_at',
  endNullable: true,
  allDay: false,
  titleField: 'title',
  cardFields: [],
  views: ['month', 'week'],
  weekStartsOn: 1,
  slotMinutes: 30,
  pageSize: 100,
  maxEvents: 500,
  movable: true,
}

describe('board bodies', () => {
  test('lane and/or position, nothing else', () => {
    expect(boardMoveBody(board, { lane: 'done', position: 3 })).toEqual({
      status: 'done',
      position: 3,
    })
    expect(boardMoveBody(board, { position: -4 })).toEqual({ position: -4 })
    expect(boardMoveBody(unpositioned, { lane: 'todo' })).toEqual({ status: 'todo' })
    expect(moveColumns(board)).toEqual(new Set(['status', 'position']))
    expect(moveColumns(unpositioned)).toEqual(new Set(['status']))
  })

  test('a read-only board (movable: false) builds no body at all', () => {
    const readOnly = { ...board, movable: false }
    expect(() => boardMoveBody(readOnly, { lane: 'won' })).toThrow(/read-only/)
    expect(() =>
      calendarMoveBody({ ...calendar, movable: false }, { start: '2026-12-02T09:00:00.000Z' }),
    ).toThrow(/read-only/)
  })

  test('refuses unknown lanes, positions on boards without one, and bad numbers', () => {
    expect(() => boardMoveBody(board, { lane: 'archived' })).toThrow(/not a lane/)
    expect(() => boardMoveBody(unpositioned, { position: 1 })).toThrow(/no position column/)
    expect(() => boardMoveBody(board, { position: 1.5 })).toThrow(/not a valid integer/)
    expect(() => boardMoveBody(board, { position: Number.NaN })).toThrow(/not a valid/)
    expect(() =>
      boardMoveBody({ ...board, positionKind: 'double' }, { position: Number.POSITIVE_INFINITY }),
    ).toThrow(/not a valid double/)
    expect(boardMoveBody({ ...board, positionKind: 'double' }, { position: 1.5 })).toEqual({
      position: 1.5,
    })
    expect(() => boardMoveBody(board, {})).toThrow(/at least one column/)
  })

  test('assertMoveBody refuses any other key, whatever its name', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }).filter((key) => key !== 'status' && key !== 'position'),
        (key) => {
          expect(() => assertMoveBody(board, { status: 'done', [key]: 1 })).toThrow(RangeError)
        },
      ),
    )
    expect(() => assertMoveBody(board, { owner_id: 2 })).toThrow(/may not write "owner_id"/)
    expect(() => assertMoveBody(calendar, { tenant_id: 'x' })).toThrow(/tenant_id/)
  })
})

describe('calendar bodies', () => {
  test('start and end in the column format', () => {
    expect(
      calendarMoveBody(calendar, {
        start: '2026-12-02T09:00:00.000Z',
        end: '2026-12-02T10:00:00Z',
      }),
    ).toEqual({ starts_at: '2026-12-02T09:00:00.000Z', ends_at: '2026-12-02T10:00:00Z' })
    expect(calendarMoveBody(calendar, { start: '2026-12-02T09:00:00Z', end: null })).toEqual({
      starts_at: '2026-12-02T09:00:00Z',
      ends_at: null,
    })
    const { end: _end, endNullable: _nullable, ...startOnly } = calendar
    expect(calendarMoveBody({ ...startOnly, allDay: true }, { start: '2026-12-02' })).toEqual({
      starts_at: '2026-12-02',
    })
    expect(moveColumns(calendar)).toEqual(new Set(['starts_at', 'ends_at']))
  })

  test('refuses wrong formats, impossible dates, and ends the calendar cannot take', () => {
    expect(() => calendarMoveBody(calendar, { start: '2026-12-02' })).toThrow(/ISO 8601 UTC time/)
    expect(() => calendarMoveBody(calendar, { start: '2026-12-02T09:00:00+05:30' })).toThrow()
    expect(() =>
      calendarMoveBody({ ...calendar, allDay: true }, { start: '2026-02-30T00:00:00Z' }),
    ).toThrow(/a date/)
    expect(() => calendarMoveBody({ ...calendar, allDay: true }, { start: '2026-13-01' })).toThrow(
      /a date/,
    )
    expect(() =>
      calendarMoveBody(
        { ...calendar, endNullable: false },
        { start: '2026-12-02T09:00:00Z', end: null },
      ),
    ).toThrow(/can't be empty/)
    const { end: _end, endNullable: _nullable, ...noEnd } = calendar
    expect(() =>
      calendarMoveBody(noEnd, { start: '2026-12-02T09:00:00Z', end: '2026-12-02T10:00:00Z' }),
    ).toThrow(/no end column/)
  })
})

describe('outcomes', () => {
  test('every status class', () => {
    expect(moveOutcome(200)).toBe('confirm')
    expect(moveOutcome(204)).toBe('confirm')
    expect(moveOutcome(401)).toBe('reauth')
    expect(moveOutcome(403)).toBe('reject')
    expect(moveOutcome(422)).toBe('reject')
    expect(moveOutcome(400)).toBe('reject')
    expect(moveOutcome(404)).toBe('gone')
    expect(moveOutcome(410)).toBe('gone')
    expect(moveOutcome(409)).toBe('stale')
    expect(moveOutcome(412)).toBe('stale')
    expect(moveOutcome(429)).toBe('throttled')
    expect(moveOutcome(503)).toBe('retry')
    expect(moveOutcome('network')).toBe('retry')
    expect(moveOutcome(302)).toBe('reject')
  })

  test('Retry-After: seconds or an HTTP date; missing or unreadable gives the default; capped', () => {
    const now = Date.parse('2026-10-21T07:27:00Z')
    expect(retryAfterSeconds('30', now)).toBe(30)
    expect(retryAfterSeconds(' 0 ', now)).toBe(1)
    expect(retryAfterSeconds('Wed, 21 Oct 2026 07:28:00 GMT', now)).toBe(60)
    expect(retryAfterSeconds('Wed, 21 Oct 2026 07:26:00 GMT', now)).toBe(1)
    expect(retryAfterSeconds('99999999', now)).toBe(MAX_RETRY_AFTER_SECONDS)
    for (const header of [
      null,
      undefined,
      '',
      '-5',
      '1.5',
      'soon',
      'Wed, 99 Oct 2026 07:28:00 GMT',
    ])
      expect(retryAfterSeconds(header, now)).toBe(DEFAULT_RETRY_AFTER_SECONDS)
    expect(retryAfterSeconds('2')).toBe(2)
  })

  test('problem reasons: first issue, then detail, then title; cleaned and capped', () => {
    expect(problemReason({ title: 'T', detail: 'D', issues: [{ message: 'I' }] })).toBe('I')
    expect(problemReason({ title: 'T', detail: 'D', issues: [] })).toBe('D')
    expect(problemReason({ title: 'T', issues: [{ code: 'x' }] })).toBe('T')
    expect(problemReason({ title: 'a\u202Eb\u0007c' })).toBe('abc')
    expect(problemReason({ title: ' \n ' })).toBeNull()
    expect(problemReason('nope')).toBeNull()
    expect(problemReason(null)).toBeNull()
    const long = problemReason({ title: 'x'.repeat(400) }) ?? ''
    expect([...long]).toHaveLength(300)
    expect(long.endsWith('…')).toBe(true)
  })
})
