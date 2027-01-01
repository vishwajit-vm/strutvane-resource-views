/**
 * `@strutvane/resource-views`: Kanban boards and calendars over any resource (hub RFC-0037).
 *
 * Declare views with {@link defineBoard} and {@link defineCalendar} in `app/views/index.ts`; the
 * provider (`@strutvane/resource-views/provider`) checks them against their models at boot and
 * registers a `resource-board` / `resource-calendar` screen for each, which `@strutvane/ui` draws.
 * Every read and drag goes through the resource's own CRUD API. Renderers implement the behaviour
 * of `@strutvane/resource-views/client`.
 *
 * @example
 * import { defineBoard, type ResourceView } from '@strutvane/resource-views'
 * export const views: readonly ResourceView[] = [
 *   defineBoard({ name: 'pipeline', label: 'Pipeline', model: Deal, groupBy: 'stage', position: 'position' }),
 * ]
 *
 * @module
 */
export {
  type CheckedView,
  checkView,
  laneLabel,
  laneLabelKey,
  type PermissionCatalog,
} from './check.ts'
export {
  type BoardOptions,
  type BoardView,
  type CalendarOptions,
  type CalendarView,
  defineBoard,
  defineCalendar,
  isInertLabel,
  LIMITS,
  type ResourceView,
  TEXT_CAPS,
  type ViewCommonOptions,
} from './define.ts'
export {
  RESOURCE_VIEWS_ERROR_CODES,
  ResourceViewsConfigError,
  ResourceViewsDefinitionError,
  ResourceViewsDuplicateSourceError,
  type ResourceViewsErrorCode,
} from './errors.ts'
export { asModel, metadataOf, permissionTypeOf, type ViewModel } from './model.ts'
export {
  RESOURCE_VIEWS_PACKAGE,
  registerViewScreens,
  type VisibleCheck,
  viewScreenRegistration,
} from './screens.ts'
export {
  CONFIG_KEY,
  DEFAULT_UI_PATH,
  type ResolvedSettings,
  type ResourceViewsSettings,
  readSettings,
} from './settings.ts'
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
} from './shared/contract.ts'
export {
  formatMessage,
  type MessageCatalog,
  type MessageParams,
  plainText,
  RESOURCE_VIEWS_MESSAGES_EN,
} from './shared/messages.ts'
