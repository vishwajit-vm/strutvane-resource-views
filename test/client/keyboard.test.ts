/**
 * Keyboard drag and drop (RFC-0037 §5.4, WCAG 2.1.1 and 4.1.3): every key of both machines,
 * the announcements a live region gets, and a property that the target never leaves the board.
 */
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { type BoardDragState, boardKey, calendarKey, IDLE } from '../../src/client/keyboard.ts'

const focused = { id: 7, lane: 0, index: 1 }
const counts = [3, 0, 2]

function press(keys: readonly string[], start: BoardDragState = IDLE) {
  let state = start
  let last = boardKey(state, keys[0] ?? '', focused, counts)
  state = last.state
  for (const key of keys.slice(1)) {
    last = boardKey(state, key, focused, counts)
    state = last.state
  }
  return last
}

describe('board keys', () => {
  test('Space lifts, arrows move, Enter drops', () => {
    const lifted = boardKey(IDLE, ' ', focused, counts)
    expect(lifted).toMatchObject({
      handled: true,
      effect: { kind: 'lift', id: 7 },
      announce: 'lifted',
    })
    expect(press([' ', 'ArrowRight'])).toMatchObject({
      announce: 'over',
      state: { mode: 'lifted', over: { lane: 1, index: 0 } },
    })
    expect(press([' ', 'ArrowRight', 'ArrowRight', 'End', 'Enter'])).toMatchObject({
      effect: { kind: 'drop', id: 7, lane: 2, index: 2 },
      announce: 'dropped',
      state: { mode: 'idle' },
    })
  })

  test('Up/Down/Home/End stay inside the lane; the own lane has one slot fewer', () => {
    expect(press([' ', 'ArrowDown', 'ArrowDown', 'ArrowDown'])).toMatchObject({
      state: { over: { lane: 0, index: 2 } },
    })
    expect(press([' ', 'ArrowUp', 'ArrowUp'])).toMatchObject({
      state: { over: { lane: 0, index: 0 } },
    })
    expect(press([' ', 'Home'])).toMatchObject({ state: { over: { index: 0 } } })
    expect(press([' ', 'End'])).toMatchObject({ state: { over: { index: 2 } } })
    expect(press([' ', 'ArrowLeft'])).toMatchObject({ state: { over: { lane: 0 } } })
    // Crossing the empty lane 1 clamps the index to 0, and it stays there in lane 2.
    expect(press([' ', 'ArrowRight', 'ArrowRight', 'ArrowRight'])).toMatchObject({
      state: { over: { lane: 2, index: 0 } },
    })
  })

  test('Escape cancels (handled), Tab cancels and lets focus move, a drop in place cancels', () => {
    expect(press([' ', 'ArrowRight', 'Escape'])).toMatchObject({
      handled: true,
      effect: { kind: 'cancel', id: 7 },
      announce: 'cancelled',
      state: { mode: 'idle' },
    })
    expect(press([' ', 'Tab'])).toMatchObject({ handled: false, effect: { kind: 'cancel' } })
    expect(press([' ', 'Enter'])).toMatchObject({
      effect: { kind: 'cancel' },
      announce: 'cancelled',
    })
  })

  test('other keys are left to the browser', () => {
    expect(boardKey(IDLE, 'a', focused, counts)).toEqual({ state: IDLE, handled: false })
    const lifted = boardKey(IDLE, 'Enter', focused, counts).state
    expect(boardKey(lifted, 'x', focused, counts)).toEqual({ state: lifted, handled: false })
  })

  test('property: the target slot is always on the board', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.constantFrom('ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'q'),
          {
            maxLength: 40,
          },
        ),
        (keys) => {
          let state = boardKey(IDLE, ' ', focused, counts).state
          for (const key of keys) state = boardKey(state, key, focused, counts).state
          if (state.mode !== 'lifted') throw new Error('dropped unexpectedly')
          const { lane, index } = state.over
          expect(lane).toBeGreaterThanOrEqual(0)
          expect(lane).toBeLessThan(counts.length)
          const max = lane === focused.lane ? (counts[lane] ?? 0) - 1 : (counts[lane] ?? 0)
          expect(index).toBeGreaterThanOrEqual(0)
          expect(index).toBeLessThanOrEqual(Math.max(max, 0))
        },
      ),
    )
  })
})

describe('calendar keys', () => {
  const week = { view: 'week' as const, allDay: false }
  const month = { view: 'month' as const, allDay: false }

  function run(
    keys: readonly string[],
    options: typeof week | typeof month | { view: 'week'; allDay: true },
  ) {
    let state = calendarKey({ mode: 'idle' }, 'Enter', 3, options).state
    let last = calendarKey(state, keys[0] ?? '', 3, options)
    state = last.state
    for (const key of keys.slice(1)) {
      last = calendarKey(state, key, 3, options)
      state = last.state
    }
    return last
  }

  test('lift, days, weeks and slots, drop', () => {
    expect(calendarKey({ mode: 'idle' }, ' ', 3, week)).toMatchObject({
      effect: { kind: 'lift', id: 3 },
      announce: 'event_lifted',
    })
    expect(run(['ArrowRight', 'ArrowDown', 'ArrowDown', 'Enter'], week)).toMatchObject({
      effect: { kind: 'drop', id: 3, days: 1, slots: 2 },
      announce: 'event_dropped',
    })
    expect(run(['ArrowDown', 'ArrowLeft', 'Enter'], month)).toMatchObject({
      effect: { kind: 'drop', days: 6, slots: 0 },
    })
    expect(run(['ArrowUp'], month)).toMatchObject({ state: { days: -7 }, announce: 'event_over' })
  })

  test('all-day events ignore Up/Down in the week view', () => {
    expect(run(['ArrowDown'], { view: 'week', allDay: true })).toMatchObject({ handled: false })
  })

  test('cancel with Escape, Tab or a drop in place; offsets are bounded', () => {
    expect(run(['ArrowRight', 'Escape'], week)).toMatchObject({
      handled: true,
      effect: { kind: 'cancel' },
      announce: 'event_cancelled',
    })
    expect(run(['Tab'], week)).toMatchObject({ handled: false, effect: { kind: 'cancel' } })
    expect(run(['Enter'], week)).toMatchObject({ effect: { kind: 'cancel' } })
    expect(run(['x'], week)).toMatchObject({ handled: false })
    expect(calendarKey({ mode: 'idle' }, 'x', 3, week)).toMatchObject({ handled: false })
    const far = run(
      Array.from({ length: 400 }, () => 'ArrowRight'),
      week,
    )
    expect(far.state).toMatchObject({ days: 366 })
    const low = run(
      Array.from({ length: 800 }, () => 'ArrowUp'),
      week,
    )
    expect(low.state).toMatchObject({ slots: -672 })
  })
})
