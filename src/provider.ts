/**
 * `@strutvane/resource-views/provider`: the provider an app lists in `bootstrap/providers.ts`
 * (the installer adds it). It checks every view against its model and registers a screen per
 * usable view, which `@strutvane/ui` draws (hub RFC-0037).
 *
 * It serves **no endpoint and reads no request**. Every read and move a screen causes goes to the
 * resource's own CRUD API, so the resource's policy, validation, tenancy, CSRF and throttling
 * apply. The provider connects to the app only through the framework's public seams
 * (integration map §2), never through another add-on:
 * - **container tokens** (mechanism 2): `ScreenRegistryToken` (one screen per usable view),
 *   `ModelCatalogToken` (the resource's own policy for each screen's `visible` check),
 *   `ResourceCatalogToken` (confirms the default permission's resource type),
 *   `PermissionProviderToken` (presence only, for one warning), `LoggerToken`; and this package's
 *   own `ResourceViewsToken` (the app's views);
 * - **hook `errors.register`** (3): the package's error codes, through the error registry;
 * - **HTTP + manifest** (6): the framework serves the screens.
 *
 * Failure scenarios:
 * - **no `config/resource-views.ts`:** the defaults;
 * - **an invalid or unknown setting:** the boot fails, naming it;
 * - **views given twice** (bound under `ResourceViewsToken` and passed as `views`): the boot
 *   fails naming both (`resource_views_duplicate_source`);
 * - **a view whose columns don't fit its model, a model whose table isn't migrated, two views with
 *   one name:** that view (both, for a duplicate) is switched off and reported once with its file
 *   and line (`report.ts`), and the app boots. Columns change with every migration, so a view must
 *   never take an app down;
 * - **no screen registry or no model catalog** (the v1 runtime or a bare core app, not the v2
 *   `Application`): nothing is registered (a warning when there are views to serve, else debug);
 * - **the model catalog has no usable class for a view's table:** that screen is hidden and the
 *   view reported once (`visibility.ts`);
 * - **no `PermissionProvider` bound:** the framework hides every screen; a warning says why;
 * - **a view with its own `permission`:** checked in addition to the resource's own list check,
 *   so it only narrows who sees the screen; an info log names it once;
 * - **no resource catalog, or a default permission it doesn't confirm:** that view is switched off
 *   and reported, never gated by the wrong permission;
 * - **a screen path another page has:** the framework stops the boot (`screen_path_conflict`); move
 *   `uiPath`.
 *
 * @module
 */
import { ModelCatalogToken } from '@strutvane/framework'
import type { Logger } from '@strutvane/framework/contracts'
import {
  type Application,
  defineMessages,
  defineProvider,
  type ErrorRegistry,
  ErrorRegistryToken,
  LoggerToken,
  PermissionProviderToken,
  type Provider,
  ResourceCatalogToken,
  type Token,
  token,
} from '@strutvane/framework/core'
import { type CheckedView, checkView, type PermissionCatalog } from './check.ts'
import type { ResourceView } from './define.ts'
import {
  RESOURCE_VIEWS_ERROR_CODES,
  ResourceViewsDefinitionError,
  ResourceViewsDuplicateSourceError,
} from './errors.ts'
import type { ModelCatalogLike } from './model-catalog.ts'
import { reportInvalidView } from './report.ts'
import { RESOURCE_VIEWS_PACKAGE, registerViewScreens } from './screens.ts'
import { CONFIG_KEY, readSettings } from './settings.ts'
import { RESOURCE_VIEWS_MESSAGES_EN } from './shared/messages.ts'

/**
 * The app's views: the one source of views (RFC-0037 §4.1). The app binds it in its own provider,
 * or passes `views` to {@link createResourceViewsProvider}, which binds it; never both.
 *
 * @example
 * app.container.value(ResourceViewsToken, [pipeline, visits])
 */
export const ResourceViewsToken: Token<readonly ResourceView[]> = token<readonly ResourceView[]>(
  'strutvane.resource-views.views',
)

/** Options for {@link createResourceViewsProvider}. */
export interface ResourceViewsProviderOptions {
  /** The views: a shorthand that binds {@link ResourceViewsToken}. Giving both stops the boot. */
  readonly views?: readonly ResourceView[]
}

/** Register the catalog when the app takes messages (the v2 Application does). */
function addCatalog(app: object): void {
  const add: unknown = Reflect.get(app, 'addMessages')
  if (typeof add === 'function')
    Reflect.apply(add, app, [defineMessages('en', { ...RESOURCE_VIEWS_MESSAGES_EN })])
}

/**
 * Register the package's error codes (RFC-0037 §4.4), once: a second provider instance finds
 * them already registered by this package and adds nothing. A code another package owns throws
 * (the registry's rule: two packages may never disagree about a code).
 *
 * @example
 * registerErrorCodes(app.make(ErrorRegistryToken))
 */
export function registerErrorCodes(registry: ErrorRegistry): void {
  for (const code of Object.values(RESOURCE_VIEWS_ERROR_CODES)) {
    if (registry.get(code)?.owner === RESOURCE_VIEWS_PACKAGE) continue
    const title = RESOURCE_VIEWS_MESSAGES_EN[`errors.${code}.title`] ?? code
    registry.register({ code, status: 500, title, owner: RESOURCE_VIEWS_PACKAGE })
  }
}

/** The boot error for views given twice. */
function duplicateSource(): ResourceViewsDuplicateSourceError {
  return new ResourceViewsDuplicateSourceError(
    'The resource views were given twice: bound under ResourceViewsToken and passed to createResourceViewsProvider({ views }). Keep one: either bind the token in your provider, or pass views.',
  )
}

/**
 * The views that fit their models; every other one is reported and left out.
 *
 * @example
 * usableViews([pipeline], logger, catalog) // [{ view: pipeline, table: 'deals', permission: 'deal.viewAny', … }]
 */
export function usableViews(
  views: readonly ResourceView[],
  logger: Logger | undefined,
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
        )
      reported.add(view.name)
      continue
    }
    try {
      const checked = checkView(view, catalog)
      if (checked.customPermission)
        logger?.info('resource_views.custom_permission', {
          view: view.name,
          permission: checked.permission,
          detail: `The screen needs ${checked.permission} in addition to the resource's own list check, so it only narrows who sees it.`,
        })
      usable.push(checked)
    } catch (error) {
      // Only a definition problem switches a view off; anything else is a bug and must surface.
      if (!(error instanceof ResourceViewsDefinitionError)) throw error
      reportInvalidView({ view: view.name, source: view.source, problem: error.message }, logger)
    }
  }
  return usable
}

/**
 * The model catalog, when the app bound it. The v2 `Application` always does; the v1 runtime and a
 * bare core app don't, and then no screen is registered (fail closed, see `registerViewScreens`).
 */
function modelCatalogOf(
  app: Pick<Application, 'container' | 'make'>,
): ModelCatalogLike | undefined {
  return app.container.has(ModelCatalogToken) ? app.make(ModelCatalogToken) : undefined
}

/**
 * The provider. `views` is a shorthand that binds {@link ResourceViewsToken}; without it the
 * provider reads the views the app bound.
 *
 * @example
 * // app/providers/resource-views.provider.ts
 * export default createResourceViewsProvider({ views })
 */
export function createResourceViewsProvider(options: ResourceViewsProviderOptions = {}): Provider {
  return defineProvider({
    name: RESOURCE_VIEWS_PACKAGE,
    register(app: Application) {
      if (app.container.has(ErrorRegistryToken)) registerErrorCodes(app.make(ErrorRegistryToken))
      if (options.views === undefined) return
      if (app.container.has(ResourceViewsToken)) throw duplicateSource()
      app.container.value(ResourceViewsToken, options.views)
    },
    boot(app: Application) {
      const settings = readSettings(Reflect.get(app.settings, CONFIG_KEY))
      if (!settings.enabled) return
      const bound = app.container.has(ResourceViewsToken) ? app.make(ResourceViewsToken) : []
      // Another provider rebound the token after this one bound `views`: two sources.
      if (options.views !== undefined && bound !== options.views) throw duplicateSource()
      const logger = app.container.has(LoggerToken)
        ? app.make(LoggerToken).child({ component: 'resource-views' })
        : undefined
      addCatalog(app)
      const catalog = app.container.has(ResourceCatalogToken)
        ? app.make(ResourceCatalogToken)
        : undefined
      const checked = usableViews(bound, logger, catalog)
      if (checked.length > 0 && !app.container.has(PermissionProviderToken))
        logger?.warn('resource_views.no_permission_provider', {
          detail:
            'No PermissionProvider is bound, so the framework shows the view screens to nobody. Install @strutvane/auth or bind one.',
        })
      registerViewScreens(app, checked, settings, logger, modelCatalogOf(app))
    },
  })
}

/** The provider with the views bound under {@link ResourceViewsToken} (for `bootstrap/providers.ts`). */
const provider: Provider = createResourceViewsProvider()
export default provider
