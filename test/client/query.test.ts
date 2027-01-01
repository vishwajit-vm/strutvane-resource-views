/**
 * The list requests (RFC-0037 §5.1): wire format, the depth cap, and the three calendar overlap
 * variants. The integration suites prove the framework's real API accepts them.
 */
import { describe, expect, test } from 'vitest'
import {
  canLoadPage,
  DEFAULT_MAX_PAGE_SIZE,
  effectivePageSize,
  laneQuery,
  MAX_LIST_DEPTH,
  rangeQueries,
} from '../../src/client/query.ts'
import type { BoardMembers, CalendarMembers } from '../../src/shared/contract.ts'

const board: BoardMembers = {
  resource: 'Task',
  primaryKey: 'id',
  groupBy: 'status',
  lanes: [{ value: 'todo', label: { key: 'resource-views.view.t.lane.todo', fallback: 'Todo' } }],
  position: 'position',
  positionKind: 'integer',
  sort: ['position', 'id'],
  titleField: 'title',
  cardFields: ['owner_id', 'title'],
  pageSize: 25,
  movable: true,
}

const calendar: CalendarMembers = {
  resource: 'Visit',
  primaryKey: 'id',
  start: 'starts_at',
  end: 'ends_at',
  endNullable: true,
  allDay: false,
  titleField: 'title',
  cardFields: [],
  views: ['month'],
  weekStartsOn: 1,
  slotMinutes: 30,
  pageSize: 100,
  maxEvents: 500,
  movable: true,
}

describe('laneQuery', () => {
  test('the wire format, with each field once', () => {
    const query = laneQuery(board, 'todo', 2)
    expect([...query.entries()]).toEqual([
      ['filter[status][eq]', 'todo'],
      ['sort', 'position,id'],
      ['page[size]', '25'],
      ['page[number]', '2'],
      ['page[total]', 'true'],
      ['fields', 'title,status,position,owner_id'],
    ])
  })

  test('refuses unknown lanes and pages past the depth cap', () => {
    expect(() => laneQuery(board, 'done')).toThrow(/not a lane/)
    expect(() => laneQuery(board, 'todo', 0)).toThrow(/depth/)
    expect(() => laneQuery(board, 'todo', MAX_LIST_DEPTH / 25 + 1)).toThrow(/depth/)
    expect(canLoadPage(board, 1.5)).toBe(false)
  })
})

describe('page size', () => {
  test('clamped to the server maximum, which an app may lower; a bogus maximum is ignored', () => {
    expect(effectivePageSize(50, 25)).toBe(25)
    expect(effectivePageSize(25, 100)).toBe(25)
    expect(effectivePageSize(25)).toBe(25)
    expect(effectivePageSize(25, 0)).toBe(25)
    expect(effectivePageSize(25, 2.5)).toBe(25)
    expect(laneQuery(board, 'todo', 1, 10).get('page[size]')).toBe('10')
    const [first] = rangeQueries(calendar, { from: 'a', to: 'b' }, 1, 40)
    expect(first?.get('page[size]')).toBe('40')
    // The depth cap follows the clamped size: 10 per page reaches row 10,000 at page 1000.
    expect(canLoadPage(board, 1000, 10)).toBe(true)
    expect(canLoadPage(board, 1001, 10)).toBe(false)
    expect(DEFAULT_MAX_PAGE_SIZE).toBe(100)
  })

  test('a malformed page size is refused, never sent as page[size]=NaN', () => {
    for (const pageSize of [0, -1, 2.5, Number.NaN]) {
      expect(() => effectivePageSize(pageSize)).toThrow(/not a positive whole number/)
      expect(canLoadPage({ pageSize }, 1)).toBe(false)
      expect(() => laneQuery({ ...board, pageSize }, 'todo')).toThrow(RangeError)
    }
  })
})

describe('rangeQueries', () => {
  const range = { from: '2026-12-01T00:00:00.000Z', to: '2027-01-01T00:00:00.000Z' }

  test('a nullable end: overlap plus events without an end', () => {
    const [overlap, open] = rangeQueries(calendar, range)
    expect(overlap?.get('filter[starts_at][lt]')).toBe(range.to)
    expect(overlap?.get('filter[ends_at][gte]')).toBe(range.from)
    expect(overlap?.get('sort')).toBe('starts_at,id')
    expect(overlap?.get('fields')).toBe('title,starts_at,ends_at')
    expect(open?.get('filter[starts_at][gte]')).toBe(range.from)
    expect(open?.get('filter[ends_at][null]')).toBe('true')
  })

  test('a required end: the overlap alone; no end: the start alone', () => {
    expect(rangeQueries({ ...calendar, endNullable: false }, range)).toHaveLength(1)
    const { end: _end, endNullable: _nullable, ...startOnly } = calendar
    const [only] = rangeQueries(startOnly, range, 3)
    expect(only?.get('filter[starts_at][gte]')).toBe(range.from)
    expect(only?.get('filter[starts_at][lt]')).toBe(range.to)
    expect(only?.get('page[number]')).toBe('3')
    expect(() => rangeQueries(startOnly, range, 101)).toThrow(/depth/)
  })
})
