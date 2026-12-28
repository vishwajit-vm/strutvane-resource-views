/**
 * Position planning (RFC-0037 §5.2): examples for each case, and properties over random lanes:
 * applying a plan always yields the intended order, with positions that fit the column, and a
 * plan never relies on a card that isn't loaded.
 */
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  MAX_PLAN_UPDATES,
  type PlacedCard,
  POSITION_STEP,
  planBoardMove,
} from '../../src/client/positions.ts'

const cards = (...positions: (number | null)[]): PlacedCard[] =>
  positions.map((position, index) => ({ id: index + 1, position }))

describe('planBoardMove', () => {
  test('empty lane, top, bottom and between', () => {
    const base = { movingId: 99, kind: 'integer' as const, complete: true }
    expect(planBoardMove({ ...base, cards: [], index: 0 })).toEqual({
      kind: 'ok',
      updates: [{ id: 99, position: POSITION_STEP }],
    })
    expect(planBoardMove({ ...base, cards: cards(1024, 2048), index: 0 })).toEqual({
      kind: 'ok',
      updates: [{ id: 99, position: 0 }],
    })
    expect(planBoardMove({ ...base, cards: cards(1024, 2048), index: 2 })).toEqual({
      kind: 'ok',
      updates: [{ id: 99, position: 3072 }],
    })
    expect(planBoardMove({ ...base, cards: cards(1024, 2048), index: 1 })).toEqual({
      kind: 'ok',
      updates: [{ id: 99, position: 1536 }],
    })
  })

  test('no room: the cards after the drop shift until a gap', () => {
    expect(
      planBoardMove({
        cards: cards(1, 2, 3, 10),
        index: 1,
        movingId: 99,
        kind: 'integer',
        complete: true,
      }),
    ).toEqual({
      kind: 'ok',
      updates: [
        { id: 99, position: 2 },
        { id: 2, position: 3 },
        { id: 3, position: 4 },
      ],
    })
  })

  test('doubles split until floating point runs out', () => {
    expect(
      planBoardMove({ cards: cards(1, 2), index: 1, movingId: 9, kind: 'double', complete: true }),
    ).toEqual({ kind: 'ok', updates: [{ id: 9, position: 1.5 }] })
    const tight = cards(1, 1 + Number.EPSILON)
    const plan = planBoardMove({
      cards: tight,
      index: 1,
      movingId: 9,
      kind: 'double',
      complete: true,
    })
    expect(plan.kind).toBe('ok')
  })

  test('a drop after the last loaded card of an incomplete lane asks for the next page', () => {
    expect(
      planBoardMove({
        cards: cards(1024),
        index: 1,
        movingId: 9,
        kind: 'integer',
        complete: false,
      }),
    ).toEqual({ kind: 'load-more' })
    // A shift that runs off the loaded cards needs them too.
    expect(
      planBoardMove({
        cards: cards(1, 2, 3),
        index: 1,
        movingId: 9,
        kind: 'integer',
        complete: false,
      }),
    ).toEqual({ kind: 'load-more' })
  })

  test('cards without a position, and the integer column limits', () => {
    expect(
      planBoardMove({
        cards: cards(null, null),
        index: 1,
        movingId: 9,
        kind: 'integer',
        complete: true,
      }),
    ).toMatchObject({ kind: 'ok' })
    expect(
      planBoardMove({
        cards: cards(2_147_483_647),
        index: 1,
        movingId: 9,
        kind: 'integer',
        complete: true,
      }),
    ).toEqual({ kind: 'too-crowded' })
    expect(
      planBoardMove({
        cards: cards(-2_147_483_648),
        index: 0,
        movingId: 9,
        kind: 'integer',
        complete: true,
      }).kind,
    ).toBe('ok')
  })

  test('more than the update cap is too crowded', () => {
    const packed = cards(...Array.from({ length: MAX_PLAN_UPDATES + 5 }, (_, index) => index))
    expect(
      planBoardMove({ cards: packed, index: 1, movingId: 999, kind: 'integer', complete: true }),
    ).toEqual({ kind: 'too-crowded' })
  })

  test('refuses an index outside the lane', () => {
    expect(() =>
      planBoardMove({ cards: cards(1), index: 2, movingId: 9, kind: 'integer', complete: true }),
    ).toThrow(RangeError)
    expect(() =>
      planBoardMove({ cards: [], index: -1, movingId: 9, kind: 'integer', complete: true }),
    ).toThrow(RangeError)
  })

  test('property: applying an ok plan gives the intended order with valid positions', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: -1000, max: 1000 }), { maxLength: 30 }),
        fc.nat(),
        fc.constantFrom('integer' as const, 'double' as const),
        (raw, at, kind) => {
          const sorted = [...raw].sort((a, b) => a - b)
          const lane = cards(...sorted)
          const index = at % (lane.length + 1)
          const plan = planBoardMove({ cards: lane, index, movingId: 0, kind, complete: true })
          if (plan.kind !== 'ok') return
          expect(plan.updates.length).toBeLessThanOrEqual(MAX_PLAN_UPDATES)
          expect(plan.updates[0]?.id).toBe(0)
          const positions = new Map(lane.map((card) => [card.id, card.position ?? 0]))
          for (const update of plan.updates) {
            if (kind === 'integer') expect(Number.isSafeInteger(update.position)).toBe(true)
            positions.set(update.id, update.position)
          }
          const intended = [
            ...lane.slice(0, index).map((card) => card.id),
            0,
            ...lane.slice(index).map((card) => card.id),
          ]
          // The moving card sits strictly between its new neighbours; the rest keep their order
          // (cards with equal old positions may tie, which the id tie-breaker orders).
          const values = intended.map((id) => positions.get(id) ?? 0)
          for (let i = 1; i < values.length; i += 1)
            expect(values[i] ?? 0).toBeGreaterThanOrEqual(values[i - 1] ?? 0)
          const own = positions.get(0) ?? 0
          if (index > 0) expect(own).toBeGreaterThan(values[index - 1] ?? 0)
          if (index < lane.length) expect(own).toBeLessThan(values[index + 1] ?? 0)
        },
      ),
    )
  })
})
