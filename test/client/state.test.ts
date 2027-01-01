/**
 * Optimistic state (RFC-0037 §5.3): a move shows at once, a confirm keeps it (with the server's
 * row), a rollback restores exactly what the move changed, and two moves never undo each other.
 */
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  applyBoardMove,
  applyReschedule,
  boardState,
  type Card,
  calendarState,
  confirmBoardMove,
  confirmReschedule,
  findCard,
  isPending,
  removeCard,
  removeEvent,
  rollbackBoardMove,
  rollbackReschedule,
} from '../../src/client/state.ts'

const card = (id: number, status: string, position: number): Card => ({
  id,
  row: { id, title: `t${id}`, status, position },
})

const initial = () =>
  boardState({
    todo: [card(1, 'todo', 1024), card(2, 'todo', 2048)],
    done: [card(3, 'done', 1), card(4, 'done', 2)],
  })

const titles = (state: ReturnType<typeof initial>, lane: string): unknown[] =>
  (state.lanes[lane] ?? []).map((item) => item.row['title'])

describe('board state', () => {
  test('apply moves the card, sets its lane and position, and marks it pending', () => {
    const state = applyBoardMove(initial(), {
      id: 1,
      toLane: 'done',
      toIndex: 1,
      groupBy: 'status',
      position: 'position',
      updates: [
        { id: 1, position: 2 },
        { id: 4, position: 3 },
      ],
    })
    expect(titles(state, 'todo')).toEqual(['t2'])
    expect(titles(state, 'done')).toEqual(['t3', 't1', 't4'])
    expect(state.lanes['done']?.[1]?.row).toMatchObject({ status: 'done', position: 2 })
    expect(state.lanes['done']?.[2]?.row).toMatchObject({ position: 3 })
    expect(isPending(state, 1)).toBe(true)
    expect(findCard(state, 1)).toEqual({ lane: 'done', index: 1 })
    expect(findCard(state, 42)).toBeUndefined()
  })

  test('rollback restores the card, its row, and the cards it shifted', () => {
    const before = initial()
    const moved = applyBoardMove(before, {
      id: 1,
      toLane: 'done',
      toIndex: 0,
      groupBy: 'status',
      position: 'position',
      updates: [
        { id: 1, position: 0 },
        { id: 3, position: 5 },
      ],
    })
    expect(rollbackBoardMove(moved, 1)).toEqual(before)
    // Rolling back a settled or unknown move changes nothing.
    expect(rollbackBoardMove(before, 1)).toBe(before)
  })

  test('confirm keeps the move and shows the server row', () => {
    const moved = applyBoardMove(initial(), {
      id: 2,
      toLane: 'done',
      toIndex: 2,
      groupBy: 'status',
    })
    const confirmed = confirmBoardMove(moved, 2, { status: 'done', updated_at: 'now' })
    expect(isPending(confirmed, 2)).toBe(false)
    expect(confirmed.lanes['done']?.[2]?.row).toMatchObject({ status: 'done', updated_at: 'now' })
    expect(confirmBoardMove(moved, 2).lanes).toBe(moved.lanes)
    // The card vanished meanwhile (removed): confirming is harmless.
    expect(confirmBoardMove(removeCard(moved, 2), 2, { status: 'done' }).pending).toEqual({})
  })

  test('one move in flight per card; unknown cards and lanes throw', () => {
    const moved = applyBoardMove(initial(), {
      id: 1,
      toLane: 'done',
      toIndex: 0,
      groupBy: 'status',
    })
    expect(() =>
      applyBoardMove(moved, { id: 1, toLane: 'todo', toIndex: 0, groupBy: 'status' }),
    ).toThrow(/already has a move in flight/)
    expect(() =>
      applyBoardMove(initial(), { id: 9, toLane: 'done', toIndex: 0, groupBy: 'status' }),
    ).toThrow(/not on the board/)
    expect(() =>
      applyBoardMove(initial(), { id: 1, toLane: 'nope', toIndex: 0, groupBy: 'status' }),
    ).toThrow(/not a lane/)
  })

  test('removeCard takes it off every lane and forgets its move', () => {
    const moved = applyBoardMove(initial(), {
      id: 1,
      toLane: 'done',
      toIndex: 0,
      groupBy: 'status',
    })
    const removed = removeCard(moved, 1)
    expect(findCard(removed, 1)).toBeUndefined()
    expect(isPending(removed, 1)).toBe(false)
  })

  test('lane values and ids that are prototype keys are plain entries', () => {
    const own = boardState(
      Object.fromEntries([
        ['__proto__', [card(1, '__proto__', 1)]],
        ['constructor', []],
      ]),
    )
    const state = applyBoardMove(own, {
      id: 1,
      toLane: 'constructor',
      toIndex: 0,
      groupBy: 'status',
    })
    expect(findCard(state, 1)).toEqual({ lane: 'constructor', index: 0 })
    const back = rollbackBoardMove(state, 1)
    expect(findCard(back, 1)).toEqual({ lane: '__proto__', index: 0 })
    expect(Object.hasOwn(back.lanes, '__proto__')).toBe(true)
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
    expect(() =>
      applyBoardMove(own, { id: 1, toLane: 'toString', toIndex: 0, groupBy: 'status' }),
    ).toThrow(/not a lane/)
  })

  test('property: rolling back one of two independent moves leaves the other in place', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(1, 2),
        fc.constantFrom(3, 4),
        fc.nat(3),
        fc.nat(3),
        (a, b, i, j) => {
          let state = initial()
          state = applyBoardMove(state, {
            id: a,
            toLane: 'done',
            toIndex: i % 3,
            groupBy: 'status',
          })
          state = applyBoardMove(state, {
            id: b,
            toLane: 'todo',
            toIndex: j % 2,
            groupBy: 'status',
          })
          state = confirmBoardMove(state, b)
          const after = rollbackBoardMove(state, a)
          expect(findCard(after, b)?.lane).toBe('todo')
          expect(findCard(after, a)?.lane).toBe('todo')
          expect(after.lanes['todo']?.find((item) => item.id === a)?.row['status']).toBe('todo')
        },
      ),
    )
  })
})

describe('calendar state', () => {
  const events = () =>
    calendarState([
      { id: 1, row: { id: 1, starts_at: '2026-12-01T09:00:00.000Z' } },
      { id: 2, row: { id: 2, starts_at: '2026-12-02T09:00:00.000Z' } },
    ])

  test('apply, confirm and rollback', () => {
    const before = events()
    const moved = applyReschedule(before, 1, { starts_at: '2026-12-05T09:00:00.000Z' })
    expect(moved.events[0]?.row['starts_at']).toBe('2026-12-05T09:00:00.000Z')
    expect(isPending(moved, 1)).toBe(true)
    expect(rollbackReschedule(moved, 1)).toEqual(before)
    expect(rollbackReschedule(before, 1)).toBe(before)
    const confirmed = confirmReschedule(moved, 1, { starts_at: '2026-12-05T09:00:00Z' })
    expect(confirmed.events[0]?.row['starts_at']).toBe('2026-12-05T09:00:00Z')
    expect(confirmed.events[1]).toBe(moved.events[1])
    expect(confirmReschedule(moved, 1).events).toBe(moved.events)
  })

  test('one reschedule in flight per event; remove; unknown events throw', () => {
    const moved = applyReschedule(events(), 1, { starts_at: 'x' })
    expect(() => applyReschedule(moved, 1, { starts_at: 'y' })).toThrow(/in flight/)
    expect(() => applyReschedule(events(), 9, {})).toThrow(/not on the calendar/)
    const removed = removeEvent(moved, 1)
    expect(removed.events.map((event) => event.id)).toEqual([2])
    expect(isPending(removed, 1)).toBe(false)
  })
})
