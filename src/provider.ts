/**
 * `@strutvane/resource-views/provider`: the provider an app lists in `bootstrap/providers.ts`
 * (the installer adds it). It checks every view against its model and registers a screen per
 * usable view, which `@strutvane/ui` draws (hub RFC-0037).
 *
 * It serves **no endpoint and reads no request**. Every read and move a screen causes goes to the
 * resource's own CRUD API, so the resource's policy, validation, tenancy, CSRF and throttling
 * apply. The provider connects to the app only through the framework's public seams
 * (integration map §2), never through another add-on:
 * - **container token `ScreenRegistryToken`** (mechanism 2): one screen per usable view;
 * - **container token `ResourceViewsToken`** (2): the app's views, when it binds them instead of
 *   passing them to {@link createResourceViewsProvider};
 * - **`ResourceCatalogToken`** (2) when present: confirms the default permission's resource type;
 * - **`LoggerToken`** (2) when present; **HTTP + manifest** (6): the framework serves the screens.
 *
 * Failure scenarios:
 * - **no `config/resource-views.ts`:** the defaults;
 * - **an invalid or unknown setting:** the boot fails, naming it;
 * - **a view whose columns don't fit its model, a model whose table isn't migrated, two views with
 *   one name:** that view (both, for a duplicate) is switched off and reported once with its file
 *   and line (`report.ts`), and the app boots. Columns change with every migration, so a view must
 *   never take an app down;
 * - **no screen registry** (framework older than 0.5): nothing is registered (debug log);
 * - **no `PermissionProvider` bound:** the framework hides every screen; a warning says why;
 * - **a view with its own `permission`:** a warning, because its screen (column names, lane
 *   values) then reaches actors who may not list the resource; rows stay protected by the API;
 * - **a default permission the resource catalog doesn't confirm** (the derived type names another
 *   table): that view is switched off and reported, never gated by the wrong permission;
 * - **a screen path another page has:** the framework stops the boot (`screen_path_conflict`); move
 *   `uiPath`.
 *
 * @module
 */
import type { Logger } from '@strutvane/framework/contracts'
import {
  type Application,
  defineMessages,
  defineProvider,
  LoggerToken,
  PermissionProviderToken,
  type Provider,
  ResourceCatalogToken,
  type Token,
  token,
} from '@strutvane/framework/core'
import { type CheckedView, checkView, type PermissionCatalog } from './check.ts'
import type { ResourceView } from './define.ts'
import { ResourceViewsDefinitionError } from './errors.ts'
import { reportInvalidView } from './report.ts'
import { registerViewScreens } from './screens.ts'
import { CONFIG_KEY, readSettings } from './settings.ts'
import { RESOURCE_VIEWS_MESSAGES_EN } from './shared/messages.ts'

/**
 * The app's views, when bound in the container instead of passed to the provider.
 *
 * @example
 * app.container.value(ResourceViewsToken, [pipeline, visits])
 */
export const ResourceViewsToken: Token<readonly ResourceView[]> = token<readonly ResourceView[]>(
  'strutvane.resource-views.views',
)

/** Options for {@link createResourceViewsProvider}. */
export interface ResourceViewsProviderOptions {
  /** The views, instead of (and overriding) the ones bound with {@link ResourceViewsToken}. */
  readonly views?: readonly ResourceView[]
}

/** Is the app running locally (where reports are also printed)? */
function isLocal(app: object): boolean {
  const environment: unknown = Reflect.get(app, 'environment')
  if (typeof environment === 'string') return environment === 'local'
  return process.env['APP_ENV'] === 'local'
}

/** Register the catalog when the app takes messages (the v2 Application does). */
function addCatalog(app: object): void {
  const add: unknown = Reflect.get(app, 'addMessages')
  if (typeof add === 'function')
    Reflect.apply(add, app, [defineMessages('en', { ...RESOURCE_VIEWS_MESSAGES_EN })])
}

/**
 * The views that fit their models; every other one is reported and left out.
 *
 * @example
 * usableViews([pipeline], logger, false) // [{ view: pipeline, permission: 'deal.viewAny', members }]
 */
export function usableViews(
  views: readonly ResourceView[],
  logger: Logger | undefined,
  local: boolean,
  catalog?: PermissionCatalog,
): CheckedView[] {
  const counts = new Map<string, number>()
  for (const view of views) counts.set(view.name, (counts.get(view.name) ?? 0) + 1)
  const reported = new Set<string>()
  const usable: CheckedView[] = []
  for (const view of views) {
    const times = counts.get(view.name) ?? 0
    if (times > 1) {
      if (!reported.has(view.name))
        reportInvalidView(
          {
            view: view.name,
            source: view.source,
            problem: `${times} views are named "${view.name}". Names must be unique: rename all but one.`,
          },
          logger,
          local,
        )
      reported.add(view.name)
      continue
    }
    try {
      const checked = checkView(view, catalog)
      if (checked.customPermission)
        logger?.warn('resource_views.custom_permission', {
          view: view.name,
          permission: checked.permission,
          detail: `Actors with ${checked.permission} see this view's screen, including the resource name, column names and lane values, even when they may not list the resource. Rows stay protected by the resource's own API.`,
        })
      usable.push(checked)
    } catch (error) {
      // Only a definition problem switches a view off; anything else is a bug and must surface.
      if (!(error instanceof ResourceViewsDefinitionError)) throw error
      reportInvalidView(
        { view: view.name, source: view.source, problem: error.message },
        logger,
        local,
      )
    }
  }
  return usable
}

/**
 * The provider, with the app's views.
 *
 * @example
 * // app/providers/resource-views.provider.ts
 * export default createResourceViewsProvider({ views })
 */
export function createResourceViewsProvider(options: ResourceViewsProviderOptions = {}): Provider {
  return defineProvider({
    name: '@strutvane/resource-views',
    register() {
      // Nothing to bind: the views token is the app's to bind.
    },
    boot(app: Application) {
      const settings = readSettings(Reflect.get(app.settings, CONFIG_KEY))
      if (!settings.enabled) return
      const logger = app.container.has(LoggerToken)
        ? app.make(LoggerToken).child({ component: 'resource-views' })
        : undefined
      addCatalog(app)
      const views =
        options.views ?? (app.container.has(ResourceViewsToken) ? app.make(ResourceViewsToken) : [])
      const catalog = app.container.has(ResourceCatalogToken)
        ? app.make(ResourceCatalogToken)
        : undefined
      const checked = usableViews(views, logger, isLocal(app), catalog)
      if (checked.length > 0 && !app.container.has(PermissionProviderToken))
        logger?.warn('resource_views.no_permission_provider', {
          detail:
            'No PermissionProvider is bound, so the framework shows the view screens to nobody. Install @strutvane/auth or bind one.',
        })
      registerViewScreens(app, checked, settings, logger)
    },
  })
}

/** The provider with the views bound under {@link ResourceViewsToken} (for `bootstrap/providers.ts`). */
const provider: Provider = createResourceViewsProvider()
export default provider
