/**
 * `@strutvane/resource-views/client`: the reference behaviour of the `resource-board` and
 * `resource-calendar` screen types (hub RFC-0037 §5), framework-free and browser-safe.
 *
 * A renderer (`@strutvane/ui`, or an app's own shell) reads a screen entry from the manifest and
 * uses these pure functions to build the list queries for the resource's own CRUD API, plan
 * positions, show moves optimistically and roll them back, drive keyboard drag and drop, and do
 * calendar arithmetic. Nothing here touches the network or the DOM.
 *
 * @example
 * import { laneQuery, planBoardMove, boardMoveBody } from '@strutvane/resource-views/client'
 * const query = laneQuery(screen, 'won') // GET /api/deals?{query}
 *
 * @module
 */

export {
  BOARD_SCREEN_TYPE,
  type BoardLane,
  type BoardMembers,
  CALENDAR_SCREEN_TYPE,
  type CalendarMembers,
  type CalendarViewName,
  type LabelText,
  type PositionKind,
  SCREEN_TYPE_VERSION,
} from '../shared/contract.ts'
export {
  formatMessage,
  type MessageCatalog,
  type MessageParams,
  plainText,
  RESOURCE_VIEWS_MESSAGES_EN,
} from '../shared/messages.ts'
export {
  addDays,
  dayOfWeek,
  type EventTimes,
  eventDays,
  monthGrid,
  rangeFilterValues,
  reschedule,
  startOfWeek,
  weekDays,
  zonedParts,
  zonedToUtc,
} from './calendar.ts'
export {
  type BoardDragState,
  type BoardKeyResult,
  type BoardSlot,
  boardKey,
  calendarKey,
  type EventDragState,
  type EventKeyResult,
  IDLE,
} from './keyboard.ts'
export {
  assertMoveBody,
  boardMoveBody,
  calendarMoveBody,
  DEFAULT_RETRY_AFTER_SECONDS,
  MAX_RETRY_AFTER_SECONDS,
  type MoveBody,
  type MoveOutcome,
  moveColumns,
  moveOutcome,
  problemReason,
  retryAfterSeconds,
} from './moves.ts'
export {
  type CardId,
  MAX_PLAN_UPDATES,
  type MovePlan,
  type PlacedCard,
  type PlanInput,
  POSITION_STEP,
  type PositionUpdate,
  planBoardMove,
} from './positions.ts'
export {
  type CalendarRange,
  canLoadPage,
  DEFAULT_MAX_PAGE_SIZE,
  effectivePageSize,
  laneQuery,
  MAX_LIST_DEPTH,
  rangeQueries,
} from './query.ts'
export {
  applyBoardMove,
  applyReschedule,
  type BoardMove,
  type BoardState,
  boardState,
  type CalendarState,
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
} from './state.ts'
