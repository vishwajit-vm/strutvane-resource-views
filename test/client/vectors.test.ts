/**
 * The JSON test vectors `/client` publishes for renderers (RFC-0037 §1): `@strutvane/ui` can't
 * import this package (decision #144), so it re-implements the behaviour and runs these cases in
 * its own tests. The vectors are built here from the reference implementation and must equal the
 * committed `vectors/client.json` (compared as data, so the formatter may lay it out);
 * `UPDATE_VECTORS=1 npx vitest run test/client/vectors.test.ts` rewrites the file after an intended
 * change, then `npx biome check --write vectors` formats it (the diff is reviewed like code).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { monthGrid, rangeFilterValues, reschedule } from '../../src/client/calendar.ts'
import { assertMoveBody, moveOutcome, retryAfterSeconds } from '../../src/client/moves.ts'
import { MAX_PLAN_UPDATES, type PlanInput, planBoardMove } from '../../src/client/positions.ts'
import { laneQuery, rangeQueries } from '../../src/client/query.ts'
import type { BoardMembers, CalendarMembers } from '../../src/shared/contract.ts'

const FILE = new URL('../../vectors/client.json', import.meta.url)

const board: BoardMembers = {
  resource: 'Deal',
  primaryKey: 'id',
  groupBy: 'stage',
  lanes: [
    { value: 'lead', label: { key: 'resource-views.view.pipeline.lane.lead', fallback: 'Lead' } },
    { value: 'won', label: { key: 'resource-views.view.pipeline.lane.won', fallback: 'Won' } },
  ],
  position: 'position',
  positionKind: 'integer',
  sort: ['position', 'id'],
  titleField: 'name',
  cardFields: ['amount'],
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
  views: ['month', 'week'],
  weekStartsOn: 1,
  slotMinutes: 30,
  pageSize: 100,
  maxEvents: 500,
  movable: true,
}

const cards = (...positions: (number | null)[]) =>
  positions.map((position, index) => ({ id: index + 1, position }))

/** Move plans: one case per rule of RFC-0037 §5.2. */
const PLANS: readonly (PlanInput & { readonly case: string })[] = [
  { case: 'empty lane', cards: [], index: 0, movingId: 9, kind: 'integer', complete: true },
  {
    case: 'midpoint',
    cards: cards(1024, 2048),
    index: 1,
    movingId: 9,
    kind: 'integer',
    complete: true,
  },
  { case: 'top', cards: cards(1024), index: 0, movingId: 9, kind: 'integer', complete: true },
  { case: 'bottom', cards: cards(1024), index: 1, movingId: 9, kind: 'integer', complete: true },
  {
    case: 'no room: shift',
    cards: cards(1, 2, 3, 5000),
    index: 1,
    movingId: 9,
    kind: 'integer',
    complete: true,
  },
  {
    case: 'double midpoint',
    cards: cards(1, 2),
    index: 1,
    movingId: 9,
    kind: 'double',
    complete: true,
  },
  {
    case: 'after the last loaded card of an incomplete lane',
    cards: cards(1024),
    index: 1,
    movingId: 9,
    kind: 'integer',
    complete: false,
  },
  {
    case: 'too crowded',
    cards: cards(...Array.from({ length: MAX_PLAN_UPDATES + 2 }, (_, index) => index)),
    index: 1,
    movingId: 999,
    kind: 'integer',
    complete: true,
  },
]

function build(): unknown {
  return {
    version: 1,
    description:
      'Reference cases for resource-board / resource-calendar v1 renderers (hub RFC-0037). Generated from @strutvane/resource-views/client; every renderer must produce the same outputs.',
    constants: { maxPlanUpdates: MAX_PLAN_UPDATES },
    board,
    calendar,
    movePlans: PLANS.map(({ case: name, ...input }) => ({
      case: name,
      input,
      expected: planBoardMove(input),
    })),
    laneQueries: [
      { lane: 'won', page: 1, serverMax: 100 },
      { lane: 'lead', page: 3, serverMax: 10 },
    ].map((input) => ({
      input,
      expected: laneQuery(board, input.lane, input.page, input.serverMax).toString(),
    })),
    rangeQueries: [
      { variant: 'nullable end', calendar },
      { variant: 'required end', calendar: { ...calendar, endNullable: false } },
      { variant: 'no end', calendar: { ...calendar, end: undefined, endNullable: undefined } },
    ].map(({ variant, calendar: members }) => {
      const { end: _end, endNullable: _nullable, ...rest } = members
      const used: CalendarMembers =
        members.end === undefined
          ? rest
          : { ...rest, end: members.end, endNullable: members.endNullable === true }
      const range = rangeFilterValues(used, '2026-03-01', '2026-04-01', 'Europe/Berlin')
      return {
        variant,
        input: { end: used.end ?? null, endNullable: used.endNullable ?? null, range },
        expected: rangeQueries(used, range).map((query) => query.toString()),
      }
    }),
    monthGrids: [
      [2026, 2, 1],
      [2026, 3, 0],
      [2028, 2, 1],
    ].map(([year = 0, month = 0, weekStartsOn = 1]) => ({
      input: { year, month, weekStartsOn },
      expected: monthGrid(year, month, weekStartsOn === 0 ? 0 : 1),
    })),
    reschedules: [
      {
        case: 'week view: two slots later',
        event: { start: '2026-12-01T09:00:00.000Z', end: '2026-12-01T10:00:00.000Z' },
        move: { days: 0, slots: 2 },
        timeZone: 'UTC',
      },
      {
        case: 'month view across the DST change keeps the wall-clock time',
        event: { start: '2026-03-28T08:00:00.000Z', end: '2026-03-28T09:30:00.000Z' },
        move: { days: 1, slots: 0 },
        timeZone: 'Europe/Berlin',
      },
    ].map((input) => ({
      ...input,
      expected: reschedule(calendar, input.event, input.move, input.timeZone),
    })),
    moveOutcomes: [200, 204, 401, 403, 404, 409, 410, 412, 422, 429, 500, 503, 'network'].map(
      (status) => ({ status, expected: moveOutcome(status as number | 'network') }),
    ),
    retryAfter: [
      { header: '30', now: '2026-10-21T07:27:00Z' },
      { header: 'Wed, 21 Oct 2026 07:28:00 GMT', now: '2026-10-21T07:27:00Z' },
      { header: null, now: '2026-10-21T07:27:00Z' },
      { header: '99999999', now: '2026-10-21T07:27:00Z' },
      { header: '0', now: '2026-10-21T07:27:00Z' },
    ].map((input) => ({
      input,
      expected: retryAfterSeconds(input.header, Date.parse(input.now)),
    })),
    moveBodies: [
      { body: { stage: 'won', position: 1536 } },
      { body: { stage: 'won', owner_id: 1 } },
      { body: { tenant_id: 'x' } },
      { body: {} },
    ].map(({ body }) => {
      let allowed = true
      try {
        assertMoveBody(board, body)
      } catch {
        allowed = false
      }
      return { body, expected: { allowed } }
    }),
  }
}

describe('client test vectors', () => {
  test('the committed vectors equal what the reference implementation produces', () => {
    const fresh = JSON.stringify(build(), null, 2)
    if (process.env['UPDATE_VECTORS'] === '1') {
      // Rewriting and then comparing the file with itself proves nothing: never in CI.
      if (process.env['CI'] !== undefined) throw new Error('UPDATE_VECTORS is not allowed in CI.')
      writeFileSync(FILE, `${fresh}\n`)
    }
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(JSON.parse(fresh))
  })
})
