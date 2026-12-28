/**
 * `@strutvane/resource-views/installer`: what `node strut add resource-views` (and
 * `node strut install:resource-views`) runs, declared as `strutvane.installer` in package.json
 * (blueprint §3.3). It installs the package completely, in one transaction the framework's devkit
 * previews (`--dry-run --diff`) and commits or rolls back:
 *
 * 1. `config/resource-views.ts`: the settings (kept if it exists: it is the app's).
 * 2. `config/index.ts`: lists it under the `resourceViews` key, so the provider reads it.
 * 3. `app/views/index.ts`: the app's view list, empty, with a commented example on one of the
 *    app's own models (kept if it exists). Nothing is registered on `User`: the skeleton's
 *    `UserPolicy` lets nobody list users, so a view on it would be empty for everyone.
 * 4. `app/providers/resource-views.provider.ts`: the provider with that list (kept if it exists).
 * 5. `bootstrap/providers.ts`: registers that provider (an older app with `strutvane.config.ts`
 *    gets it through the framework's config patcher instead).
 *
 * No `.env` keys, no migration, no route: the views read and write through each resource's own
 * CRUD API. Nothing here hard-codes another package, install order never changes the result, and
 * running it twice changes nothing the second time. A file that doesn't look like the skeleton's
 * is never guessed at: the installer prints the line to add by hand instead.
 *
 * `uninstall` reverses steps 2 and 5, and deletes the files of steps 1, 3 and 4 while they are
 * exactly as installed. A changed file is kept (it may hold the developer's work); when it still
 * imports `@strutvane/resource-views` the uninstaller names it and says it will no longer compile.
 *
 * @module
 */
import {
  type DevkitInstallContext,
  type DevkitInstaller,
  defineInstaller,
} from '@strutvane/framework/devkit'
import {
  addConfigKey,
  addProvider,
  CONFIG_LOCAL,
  CONFIG_SPECIFIER,
  PROVIDER_LOCAL,
  PROVIDER_SPECIFIER,
  removeConfigKey,
  removeProvider,
} from './install/patch.ts'

/** Where the installer writes and edits files, relative to the project root. */
export const INSTALL_PATHS: {
  readonly config: string
  readonly configIndex: string
  readonly views: string
  readonly provider: string
  readonly providers: string
  readonly legacyConfig: string
} = Object.freeze({
  config: 'config/resource-views.ts',
  configIndex: 'config/index.ts',
  views: 'app/views/index.ts',
  provider: 'app/providers/resource-views.provider.ts',
  providers: 'bootstrap/providers.ts',
  legacyConfig: 'strutvane.config.ts',
})

/** The `config/resource-views.ts` the installer writes. */
export const CONFIG_TEMPLATE = `// Resource views (@strutvane/resource-views): Kanban boards and calendars over your models.
// Your views live in app/views/index.ts. They read and save through each model's own API.
import { defineConfig } from '@strutvane/framework'

export default defineConfig(() => ({
  /** Register the view screens at all. */
  enabled: true,
  /** Where the admin shows the views: <uiPath>/<name>. Letters, digits, _ and - only. */
  uiPath: '/views',
  /** Add a sidebar entry per view (shown to users who may list the view's model). */
  navigation: true,
}))
`

/**
 * `app/views/index.ts`: no view yet, and a commented example on one of the app's own models. It
 * loads as written (`test/installer.test.ts`).
 */
export const VIEWS_TEMPLATE = `// Your boards and calendars (@strutvane/resource-views), drawn by the admin UI.
//
// A board needs an enum column (its values are the lanes) and, to keep a manual order, a double
// (or integer) position column. Rows whose enum column is NULL are not on the board, and no drag
// sets NULL. A calendar needs a date or timestamp column. For a Deal and a Visit model:
//
//   import { defineBoard, defineCalendar, type ResourceView } from '@strutvane/resource-views'
//   import { Deal } from '../models/deal.ts'
//   import { Visit } from '../models/visit.ts'
//
//   export const views: readonly ResourceView[] = [
//     defineBoard({ name: 'pipeline', label: 'Pipeline', model: Deal,
//       groupBy: 'stage', position: 'position', fields: ['amount'] }),
//     defineCalendar({ name: 'visits', label: 'Site visits', model: Visit,
//       start: 'starts_at', end: 'ends_at' }),
//   ]
//
// A drag saves through the model's own API, so the columns it changes must be fillable; columns
// named like starts_at also need allowSensitive: ['starts_at', 'ends_at'] in the model.
//
// Indexes keep boards and calendars fast on big tables: (stage, position, id) for the board and
// (starts_at) for the calendar, in a migration of your own.
//
// Columns are checked when the app starts: a view that doesn't fit its model is switched off and
// logged with its file and line; the rest keep working.
//
// Who sees a view: users with the model's <model>.viewAny permission (deal.viewAny) whom the
// model's own policy also lets list it. Every card
// and every drag goes through the model's own API, so its policy decides what each user sees and
// may change; a refused drag snaps back with the reason.
import type { ResourceView } from '@strutvane/resource-views'

export const views: readonly ResourceView[] = []
`

/** `app/providers/resource-views.provider.ts`: the provider, with the app's views. */
export const PROVIDER_TEMPLATE = `// The resource-views provider, with your views (app/views/index.ts).
// Settings are in config/resource-views.ts.
import { createResourceViewsProvider } from '@strutvane/resource-views/provider'
import { views } from '../views/index.ts'

export default createResourceViewsProvider({ views })
`

/** The installer's last message: what to do next. */
export const NEXT_STEPS: string =
  "Resource views are installed; there is none yet. Next: declare a board or calendar on one of your own models in app/views/index.ts (the file shows how). A view appears in the admin for users with the model's <model>.viewAny permission whom the model's own policy lets list it, and every card and drag goes through the model's own API, so its policy decides. The admin draws views from the @strutvane/ui release that supports resource-board and resource-calendar screens (not released yet; until then the screens are served but not drawn). Needs @strutvane/framework 0.6. The installer never edits your models or policies."

async function readIfExists(ctx: DevkitInstallContext, path: string): Promise<string | undefined> {
  return (await ctx.fs.exists(path)) ? ctx.fs.read(path) : undefined
}

/** Write an app-owned file once; never overwrite the developer's version. */
async function writeOnce(ctx: DevkitInstallContext, path: string, content: string): Promise<void> {
  if (!(await ctx.fs.exists(path))) await ctx.fs.write(path, content)
}

async function registerConfig(ctx: DevkitInstallContext): Promise<void> {
  const source = await readIfExists(ctx, INSTALL_PATHS.configIndex)
  if (source === undefined) {
    ctx.log.warn(
      `${INSTALL_PATHS.configIndex} was not found, so resource views use their defaults. To use ${INSTALL_PATHS.config}, import it as ${CONFIG_LOCAL} from '${CONFIG_SPECIFIER}' and add ${CONFIG_LOCAL} to your config files.`,
    )
    return
  }
  const edited = addConfigKey(source)
  if (edited === undefined) {
    ctx.log.warn(
      `${INSTALL_PATHS.configIndex} has an unexpected shape, so it was not changed. Add these two lines yourself: import ${CONFIG_LOCAL} from '${CONFIG_SPECIFIER}', and ${CONFIG_LOCAL} in the exported object.`,
    )
    return
  }
  if (edited !== source) await ctx.fs.write(INSTALL_PATHS.configIndex, edited, { overwrite: true })
}

async function registerProvider(ctx: DevkitInstallContext): Promise<void> {
  const source = await readIfExists(ctx, INSTALL_PATHS.providers)
  if (source !== undefined) {
    const edited = addProvider(source)
    if (edited === undefined) {
      ctx.log.warn(
        `${INSTALL_PATHS.providers} has an unexpected shape, so it was not changed. Add the provider yourself: import ${PROVIDER_LOCAL} from '${PROVIDER_SPECIFIER}', and ${PROVIDER_LOCAL} in the providers array.`,
      )
      return
    }
    if (edited !== source) await ctx.fs.write(INSTALL_PATHS.providers, edited, { overwrite: true })
    return
  }
  if (await ctx.fs.exists(INSTALL_PATHS.legacyConfig)) {
    await ctx.config.registerProvider(`./${INSTALL_PATHS.provider}`)
    return
  }
  ctx.log.warn(
    `Neither ${INSTALL_PATHS.providers} nor ${INSTALL_PATHS.legacyConfig} was found. Register the provider yourself: import ${PROVIDER_LOCAL} from '${PROVIDER_SPECIFIER}' and add it to your providers.`,
  )
}

async function unregisterProvider(ctx: DevkitInstallContext): Promise<void> {
  const source = await readIfExists(ctx, INSTALL_PATHS.providers)
  if (source !== undefined) {
    const edited = removeProvider(source)
    if (edited === undefined) {
      ctx.log.warn(
        `${INSTALL_PATHS.providers} uses ${PROVIDER_LOCAL} in a way the uninstaller can't undo safely, so it was not changed. Remove the line import ${PROVIDER_LOCAL} from '${PROVIDER_SPECIFIER}' and every use of ${PROVIDER_LOCAL} yourself.`,
      )
      return
    }
    if (edited !== source) await ctx.fs.write(INSTALL_PATHS.providers, edited, { overwrite: true })
    return
  }
  if (await ctx.fs.exists(INSTALL_PATHS.legacyConfig))
    await ctx.config.unregisterProvider(`./${INSTALL_PATHS.provider}`)
}

async function unregisterConfig(ctx: DevkitInstallContext): Promise<void> {
  const index = await readIfExists(ctx, INSTALL_PATHS.configIndex)
  if (index === undefined) return
  const edited = removeConfigKey(index)
  if (edited === undefined) {
    ctx.log.warn(
      `${INSTALL_PATHS.configIndex} uses ${CONFIG_LOCAL} in a way the uninstaller can't undo safely, so it was not changed. Remove the line import ${CONFIG_LOCAL} from '${CONFIG_SPECIFIER}' and ${CONFIG_LOCAL} in the exported object yourself.`,
    )
    return
  }
  if (edited !== index) await ctx.fs.write(INSTALL_PATHS.configIndex, edited, { overwrite: true })
}

/** Line endings don't make a file "changed": a Windows checkout may have turned LF into CRLF. */
const sameText = (a: string, b: string): boolean =>
  a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n')

/** Imports of this package, the reason a kept file stops compiling once it is uninstalled. */
const IMPORTS_PACKAGE = /from\s+['"]@strutvane\/resource-views(?:\/[^'"]*)?['"]/

/**
 * The app file that still imports `path` after the patches were undone, if any. An owned file is
 * never deleted while something imports it: that would leave the app unable to compile or boot.
 */
async function importerOf(ctx: DevkitInstallContext, path: string): Promise<string | undefined> {
  const importers: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
    [INSTALL_PATHS.config]: [[INSTALL_PATHS.configIndex, 'resource-views.ts']],
    [INSTALL_PATHS.provider]: [
      [INSTALL_PATHS.providers, 'resource-views.provider'],
      [INSTALL_PATHS.legacyConfig, 'resource-views.provider'],
    ],
    [INSTALL_PATHS.views]: [[INSTALL_PATHS.provider, '../views/index']],
  }
  for (const [file, needle] of importers[path] ?? []) {
    const source = await readIfExists(ctx, file)
    if (source?.includes(needle) === true) return file
  }
  return undefined
}

/**
 * Delete the files install wrote while they are exactly as written and nothing imports them, and
 * name every kept file that still imports this package: once it is uninstalled those no longer
 * compile, and only the developer can say whether their work in them should go. The provider goes
 * before the views file it imports, so an unchanged pair is removed together.
 */
async function removeInstalledFiles(ctx: DevkitInstallContext): Promise<void> {
  const owned: readonly (readonly [string, string])[] = [
    [INSTALL_PATHS.config, CONFIG_TEMPLATE],
    [INSTALL_PATHS.provider, PROVIDER_TEMPLATE],
    [INSTALL_PATHS.views, VIEWS_TEMPLATE],
  ]
  const kept: string[] = []
  for (const [path, template] of owned) {
    const source = await readIfExists(ctx, path)
    if (source === undefined) continue
    if (!sameText(source, template)) {
      kept.push(path)
      continue
    }
    const importer = await importerOf(ctx, path)
    if (importer === undefined) await ctx.fs.remove(path)
    else ctx.log.warn(`Kept ${path}: ${importer} still imports it. Remove that import first.`)
  }
  const breaking: string[] = []
  for (const path of kept) {
    const source = await readIfExists(ctx, path)
    if (source !== undefined && IMPORTS_PACKAGE.test(source)) breaking.push(path)
  }
  const harmless = kept.filter((path) => !breaking.includes(path))
  if (harmless.length > 0)
    ctx.log.info(`Kept ${harmless.join(', ')}: you changed it since install.`)
  if (breaking.length > 0)
    ctx.log.warn(
      `Kept ${breaking.join(', ')} because you changed them, but they import @strutvane/resource-views, which is being uninstalled: npm run typecheck fails until you delete them (or remove those imports).`,
    )
}

/**
 * The installer, loaded by `node strut add resource-views` / `node strut remove resource-views`.
 *
 * @example
 * await runInstaller(installer, { projectRoot: '/srv/crm', dryRun: true })
 */
export const installer: DevkitInstaller = defineInstaller({
  name: 'resource-views',
  description: 'Kanban boards and calendars over your own models.',
  async install(ctx: DevkitInstallContext): Promise<void> {
    await writeOnce(ctx, INSTALL_PATHS.config, CONFIG_TEMPLATE)
    await registerConfig(ctx)
    await writeOnce(ctx, INSTALL_PATHS.views, VIEWS_TEMPLATE)
    await writeOnce(ctx, INSTALL_PATHS.provider, PROVIDER_TEMPLATE)
    await registerProvider(ctx)
    ctx.log.info(NEXT_STEPS)
  },
  async uninstall(ctx: DevkitInstallContext): Promise<void> {
    await unregisterProvider(ctx)
    await unregisterConfig(ctx)
    await removeInstalledFiles(ctx)
  },
})

export default installer
