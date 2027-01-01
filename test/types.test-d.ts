/**
 * Type-level tests: misuse of the public API fails to compile (checked by `tsc` and by vitest's
 * typecheck mode). Each `@ts-expect-error` must stay an error, or the build fails.
 */
import type { ModelCatalog } from '@strutvane/framework'
import type { Permission } from '@strutvane/framework/contracts'
import { describe, expectTypeOf, test } from 'vitest'
import {
  type BoardMembers,
  boardMoveBody,
  calendarKey,
  type MoveOutcome,
  moveOutcome,
  planBoardMove,
} from '../src/client/index.ts'
import {
  type BoardView,
  type CalendarView,
  defineBoard,
  defineCalendar,
  type ResourceView,
} from '../src/index.ts'
import type { ModelCatalogLike } from '../src/model-catalog.ts'
import { Task, Visit } from './support/app.ts'

describe('definition types', () => {
  test('valid definitions compile to their view kinds', () => {
    const board = defineBoard({ name: 'b', label: 'B', model: Task, groupBy: 'status' })
    const calendar = defineCalendar({ name: 'c', label: 'C', model: Visit, start: 'starts_at' })
    expectTypeOf(board).toEqualTypeOf<BoardView>()
    expectTypeOf(calendar).toEqualTypeOf<CalendarView>()
    expectTypeOf(board).toMatchTypeOf<ResourceView>()
    expectTypeOf(board.kind).toEqualTypeOf<'board'>()
    expectTypeOf(board.permission).toEqualTypeOf<Permission | null>()
  })

  test('misuse fails to compile', () => {
    // @ts-expect-error a board needs groupBy
    defineBoard({ name: 'b', label: 'B', model: Task })
    // @ts-expect-error a calendar needs start
    defineCalendar({ name: 'c', label: 'C', model: Visit })
    // @ts-expect-error a permission is `<type>.<action>`
    defineBoard({ name: 'b', label: 'B', model: Task, groupBy: 'status', permission: 'admin' })
    // @ts-expect-error views are 'month' or 'week'
    defineCalendar({ name: 'c', label: 'C', model: Visit, start: 'starts_at', views: ['day'] })
    // @ts-expect-error slots are 15, 30 or 60 minutes
    defineCalendar({ name: 'c', label: 'C', model: Visit, start: 'starts_at', slotMinutes: 20 })
    // @ts-expect-error weeks start on Sunday (0) or Monday (1)
    defineCalendar({ name: 'c', label: 'C', model: Visit, start: 'starts_at', weekStartsOn: 2 })
    // @ts-expect-error unknown options are refused
    defineBoard({ name: 'b', label: 'B', model: Task, groupBy: 'status', colour: 'red' })
  })
})

describe('client types', () => {
  test('a move body takes only a lane and a position', () => {
    const board = {} as BoardMembers
    expectTypeOf(boardMoveBody(board, { lane: 'done' })).toMatchTypeOf<
      Readonly<Record<string, string | number | null>>
    >()
    // @ts-expect-error a drag can't write other columns through the builder
    boardMoveBody(board, { lane: 'done', owner_id: 2 })
    // @ts-expect-error positions are numbers
    boardMoveBody(board, { position: '3' })
  })

  test('outcomes and plans are closed unions', () => {
    expectTypeOf(moveOutcome(200)).toEqualTypeOf<MoveOutcome>()
    const plan = planBoardMove({
      cards: [],
      index: 0,
      movingId: 1,
      kind: 'integer',
      complete: true,
    })
    expectTypeOf(plan.kind).toEqualTypeOf<'ok' | 'load-more' | 'too-crowded'>()
    // @ts-expect-error the calendar views are month and week
    calendarKey({ mode: 'idle' }, ' ', 1, { view: 'day', allDay: false })
  })
})

describe('the model catalog', () => {
  test("the framework's catalog is what the visibility check reads", () => {
    expectTypeOf<ModelCatalog>().toExtend<ModelCatalogLike>()
    // @ts-expect-error a catalog without a policy per entry can't gate a screen
    const broken: ModelCatalogLike = { forTable: async () => ({ model: 'x' }) }
    expectTypeOf(broken).toEqualTypeOf<ModelCatalogLike>()
  })
})
