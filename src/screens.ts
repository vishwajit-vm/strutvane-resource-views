/**
 * The admin screens (hub RFC-0037 §4.3): one `resource-board` or `resource-calendar` screen per
 * usable view, registered in the framework's screen registry (RFC-0016). `@strutvane/ui` draws
 * them; this package ships no UI code (decision #144).
 *
 * **Who sees a screen:** `audience: 'any'` with the view's permission, by default the CRUD API's
 * own `<model>.viewAny`, checked by the framework with the app's `PermissionProvider` (none bound
 * → nobody, in every environment). Guests never see one. The manifest also lists the resource
 * only for actors who may list it, and a renderer shows "not found" when it's missing, so a
 * screen never leads anywhere the API would refuse.
 *
 * **Labels** are catalog keys with the definition's text as the fallback:
 * `resource-views.view.<name>.title` / `.description`, and the sidebar group
 * `resource-views.nav.group` ("Views"), or `resource-views.nav.configured_group` with the
 * configured text as its fallback. Lane labels are plain text inside the type's own members,
 * which the framework does not resolve per request (RFC-0037 gap G5).
 *
 * @module
 */
import type { Logger, ScreenRegistration, ScreenText } from '@strutvane/framework/contracts'
import { type Application, ScreenRegistryToken } from '@strutvane/framework/core'
import type { CheckedView } from './check.ts'
import type { ResolvedSettings } from './settings.ts'
import { BOARD_SCREEN_TYPE, CALENDAR_SCREEN_TYPE, SCREEN_TYPE_VERSION } from './shared/contract.ts'

/** The package name the screens are registered for (it owns the id prefix `resource-views`). */
export const RESOURCE_VIEWS_PACKAGE = '@strutvane/resource-views'

/** The served length of a sidebar group, in characters (RFC-0016 §3.1). */
const GROUP_CAP = 40

/**
 * `text` cut to `max` code points, ending in `…` when cut.
 *
 * @example
 * clip('Quarterly revenue by region', 10) // 'Quarterly…'
 */
export function clip(text: string, max: number): string {
  const chars = [...text]
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('')}…`
}

/**
 * The registration of one checked view's screen. Pure: the same input gives the same entry.
 *
 * @example
 * viewScreenRegistration(checked, settings).screen.path // '/views/pipeline'
 */
export function viewScreenRegistration(
  checked: CheckedView,
  settings: ResolvedSettings,
): ScreenRegistration {
  const { view } = checked
  const key = `resource-views.view.${view.name}`
  const group: ScreenText =
    settings.navigationGroup === null
      ? { key: 'resource-views.nav.group', fallback: 'Views' }
      : {
          key: 'resource-views.nav.configured_group',
          fallback: clip(settings.navigationGroup, GROUP_CAP),
        }
  return {
    audience: 'any',
    permission: checked.permission,
    screen: {
      id: `resource-views.${view.name}`,
      type: view.kind === 'board' ? BOARD_SCREEN_TYPE : CALENDAR_SCREEN_TYPE,
      typeVersion: SCREEN_TYPE_VERSION,
      path: `${settings.uiPath}/${view.name}`,
      title: { key: `${key}.title`, fallback: view.label },
      ...(view.description === null
        ? {}
        : { description: { key: `${key}.description`, fallback: view.description } }),
      ...(settings.navigation ? { nav: { group, icon: view.icon, order: view.order } } : {}),
      ...checked.members,
    },
  }
}

/**
 * Register a screen per checked view, in `boot()`. Returns `false` (and registers nothing) on a
 * framework without a screen registry (older than 0.5): there is nothing to draw the views with.
 *
 * @example
 * registerViewScreens(app, checked, settings, logger)
 */
export function registerViewScreens(
  app: Pick<Application, 'container' | 'make'>,
  checked: readonly CheckedView[],
  settings: ResolvedSettings,
  logger: Logger | undefined,
): boolean {
  if (!app.container.has(ScreenRegistryToken)) {
    logger?.debug('resource_views.no_screen_registry', {
      detail:
        'No screen registry (framework older than 0.5): boards and calendars need it. Upgrade @strutvane/framework to 0.5 or later.',
    })
    return false
  }
  const registrar = app.make(ScreenRegistryToken).for(RESOURCE_VIEWS_PACKAGE)
  for (const view of checked) registrar.add(viewScreenRegistration(view, settings))
  return true
}
