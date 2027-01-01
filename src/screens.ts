/**
 * The admin screens (hub RFC-0037 §4.3): one `resource-board` or `resource-calendar` screen per
 * usable view, registered in the framework's screen registry (RFC-0016). `@strutvane/ui` draws
 * them; this package ships no UI code (decision #144).
 *
 * **Who sees a screen (both must hold):** `audience: 'any'` with the view's permission, by
 * default the CRUD API's own `<model>.viewAny`, checked by the framework with the app's
 * `PermissionProvider` (none bound → nobody, in every environment); **and** a `visible` check that
 * runs the resource's own policy `viewAny` from the framework's model catalog (`visibility.ts`).
 * Guests never see one. A renderer also shows "not found" when the resource is missing from the
 * actor's manifest, so a screen never leads anywhere the API would refuse.
 *
 * **Labels** are catalog keys with the definition's text as the fallback:
 * `resource-views.view.<name>.title` / `.description`, and the sidebar group
 * `resource-views.nav.group` ("Views"), or `resource-views.nav.configured_group` with the
 * configured text as its fallback. Lane labels are catalog texts too
 * (`resource-views.view.<name>.lane.<value>`); until the framework knows the two types it passes
 * them through unresolved, so their fallback shows (RFC-0037 gap G5).
 *
 * @module
 */
import type {
  Logger,
  ScreenRegistration,
  ScreenText,
  ScreenVisibilityContext,
} from '@strutvane/framework/contracts'
import { type Application, ScreenRegistryToken } from '@strutvane/framework/core'
import type { CheckedView } from './check.ts'
import type { ModelCatalogLike } from './model-catalog.ts'
import { reportInvalidView } from './report.ts'
import type { ResolvedSettings } from './settings.ts'
import { BOARD_SCREEN_TYPE, CALENDAR_SCREEN_TYPE, SCREEN_TYPE_VERSION } from './shared/contract.ts'
import { policyVisibility } from './visibility.ts'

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

/** A screen's `visible` check. */
export type VisibleCheck = (context: ScreenVisibilityContext) => Promise<boolean>

/**
 * The registration of one checked view's screen, with its `visible` check. Pure: the same input
 * gives the same entry.
 *
 * @example
 * viewScreenRegistration(checked, settings, visible).screen.path // '/views/pipeline'
 */
export function viewScreenRegistration(
  checked: CheckedView,
  settings: ResolvedSettings,
  visible: VisibleCheck,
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
    visible,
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
 * The hint when the app has no screen registry or no model catalog: the v1 runtime, a bare core app,
 * or two copies of the framework (RFC-0037 §4.3).
 */
const UPGRADE =
  'Boards and calendars need the screen registry and the model catalog of the v2 Application (@strutvane/framework 0.6 or later, one copy in the app). Boot the app with Application.configure(), run npm ls @strutvane/framework to find a second copy, or upgrade the framework; until then no view screen is registered.'

/**
 * Register a screen per checked view, in `boot()`. Returns `false` (and registers nothing) in an
 * app without a screen registry or without a model catalog (not the v2 Application): without the
 * resource's own policy a screen can't be gated correctly, so none is served (fail closed).
 *
 * @example
 * registerViewScreens(app, checked, settings, logger, catalog)
 */
export function registerViewScreens(
  app: Pick<Application, 'container' | 'make'>,
  checked: readonly CheckedView[],
  settings: ResolvedSettings,
  logger: Logger | undefined,
  catalog: ModelCatalogLike | undefined,
): boolean {
  if (!app.container.has(ScreenRegistryToken) || catalog === undefined) {
    // With views to serve this is an outage an operator must see (a v1 runtime, or two copies of
    // the framework); with none it is only a note.
    if (checked.length > 0) logger?.warn('resource_views.framework_too_old', { detail: UPGRADE })
    else logger?.debug('resource_views.framework_too_old', { detail: UPGRADE })
    return false
  }
  const registrar = app.make(ScreenRegistryToken).for(RESOURCE_VIEWS_PACKAGE)
  for (const view of checked) {
    const target = { table: view.table, model: view.view.model }
    const visible = policyVisibility(catalog, target, (reason) => {
      reportInvalidView(
        {
          view: view.view.name,
          source: view.view.source,
          problem:
            reason === 'unknown-table'
              ? `The model catalog has no usable class for the table "${view.table}" (no class, two classes, or the API serves it to admins only), so its policy can't decide who sees the screen. Serve the table with one ResourceController, or register its model in a provider's register().`
              : `The view is declared on another class than the one the API serves the table "${view.table}" with, so the screen would show one class's columns under the other's policy. Declare the view on the served model class (import it from app/models).`,
        },
        logger,
      )
    })
    registrar.add(viewScreenRegistration(view, settings, visible))
  }
  return true
}
