/**
 * The provider through a real booted Application: settings, switched-off views, the screens the
 * framework serves (validated by its real screen registry and gated by the resource's own policy
 * through the model catalog), one source of views, error codes, and the warnings an operator needs.
 */
import {
  createApp,
  defineProvider,
  ErrorRegistryToken,
  LoggerToken,
  ScreenRegistryToken,
} from '@strutvane/framework/core'
import { Model } from '@strutvane/framework/database'
import { describe, expect, test } from 'vitest'
import { defineBoard, defineCalendar } from '../src/define.ts'
import { RESOURCE_VIEWS_ERROR_CODES, ResourceViewsDuplicateSourceError } from '../src/errors.ts'
import provider, {
  createResourceViewsProvider,
  ResourceViewsToken,
  registerErrorCodes,
  usableViews,
} from '../src/provider.ts'
import { registerViewScreens, viewScreenRegistration } from '../src/screens.ts'
import { readSettings } from '../src/settings.ts'
import {
  actor,
  Holiday,
  LockedTask,
  MemoryLogger,
  Note,
  Task,
  useTestSchema,
  type ViewsApp,
  viewsApp,
} from './support/app.ts'

/** A resource catalog that confirms the test tables' permission types. */
const resources = {
  describe: (type: string) => ({ task: { table: 'tasks' }, holiday: { table: 'holidays' } })[type],
}

const tasks = defineBoard({ name: 'tasks', label: 'Tasks', model: Task, groupBy: 'status' })
const holidays = defineCalendar({
  name: 'holidays',
  label: 'Holidays',
  description: 'Office closures',
  model: Holiday,
  start: 'day',
  icon: 'beach',
  order: 3,
})

async function screens(
  t: Awaited<ReturnType<typeof viewsApp>>,
  who = actor('1'),
): Promise<Record<string, unknown>[]> {
  const { body } = await t.json('GET', '/.well-known/strutvane.json', { actor: who })
  return (body['screens'] ?? []) as Record<string, unknown>[]
}

describe('provider', () => {
  test('registers one screen per usable view, with title, description and sidebar entry', async () => {
    const t = await viewsApp({ views: [tasks, holidays] })
    const served = await screens(t)
    expect(served.map((screen) => screen['id']).sort()).toEqual([
      'resource-views.holidays',
      'resource-views.tasks',
    ])
    expect(served.find((screen) => screen['id'] === 'resource-views.holidays')).toMatchObject({
      type: 'resource-calendar',
      typeVersion: 1,
      path: '/views/holidays',
      title: 'Holidays',
      description: 'Office closures',
      nav: { group: 'Views', icon: 'beach', order: 3 },
    })
    expect(t.logger.messages('warn')).toEqual([])
  })

  test('uiPath, navigation and navigationGroup settings', async () => {
    const custom = await viewsApp({
      views: [tasks],
      settings: { uiPath: '/admin/boards', navigationGroup: 'Work' },
    })
    expect((await screens(custom))[0]).toMatchObject({
      path: '/admin/boards/tasks',
      nav: { group: 'Work' },
    })
    const hidden = await viewsApp({ views: [tasks], settings: { navigation: false } })
    expect((await screens(hidden))[0]).not.toHaveProperty('nav')
  })

  test('enabled: false registers nothing', async () => {
    const t = await viewsApp({ views: [tasks], settings: { enabled: false } })
    expect(await screens(t)).toEqual([])
  })

  test('an unknown setting stops the boot, naming it', async () => {
    await expect(viewsApp({ views: [tasks], settings: { uipath: '/x' } })).rejects.toThrow(
      /"uipath" is not a setting/,
    )
  })

  test('an invalid view is switched off and reported; the others keep working', async () => {
    const broken = defineBoard({ name: 'broken', label: 'Broken', model: Task, groupBy: 'title' })
    const t = await viewsApp({ views: [broken, holidays] })
    expect((await screens(t)).map((screen) => screen['id'])).toEqual(['resource-views.holidays'])
    const report = t.logger.entries.find((entry) => entry.message === 'resource_views.view_invalid')
    expect(report?.fields).toMatchObject({
      view: 'broken',
      detail: expect.stringContaining('must be an enum column'),
    })
    expect(String(report?.fields?.['source'])).toMatch(/provider\.test\.ts:\d+$/)
  })

  test('a view with its own permission is served under it, logged once at info level', async () => {
    const custom = defineBoard({
      name: 'custom',
      label: 'Custom',
      model: Task,
      groupBy: 'status',
      permission: 'boards.view',
    })
    const t = await viewsApp({ views: [custom], granted: ['boards.view'] })
    expect((await screens(t)).map((screen) => screen['id'])).toEqual(['resource-views.custom'])
    const notes = t.logger.entries.filter(
      (entry) => entry.message === 'resource_views.custom_permission',
    )
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({
      level: 'info',
      fields: { view: 'custom', permission: 'boards.view' },
    })
    expect(t.logger.messages('warn')).toEqual([])
  })

  test('a custom permission narrows only: the resource policy still has to let the actor list', async () => {
    const custom = defineBoard({
      name: 'custom',
      label: 'Custom',
      model: Task,
      groupBy: 'status',
      permission: 'boards.view',
    })
    const t = await viewsApp({ views: [custom], granted: ['boards.view'] })
    expect(await screens(t, actor('2', ['unlisted']))).toEqual([])
  })

  test('the permission alone is not enough: an actor the resource policy refuses gets no entry', async () => {
    const t = await viewsApp({ views: [tasks, holidays] })
    const refused = actor('2', ['unlisted'])
    // The API refuses this actor the list too: the screen and the API agree.
    expect((await t.json('GET', '/api/tasks', { actor: refused })).status).toBe(403)
    expect((await screens(t, refused)).map((screen) => screen['id'])).toEqual([
      'resource-views.holidays',
    ])
    const admin = actor('3', ['admin', 'unlisted'])
    expect((await screens(t, admin)).map((screen) => screen['id']).sort()).toEqual([
      'resource-views.holidays',
      'resource-views.tasks',
    ])
  })

  /** The ids of the screens `who` is served, sorted. */
  async function ids(t: ViewsApp, who = actor('1')): Promise<string[]> {
    return (await screens(t, who)).map((screen) => String(screen['id'])).sort()
  }

  /** The `view_invalid` reports for one view. */
  function reportsFor(t: ViewsApp, view: string) {
    return t.logger.entries.filter(
      (entry) => entry.message === 'resource_views.view_invalid' && entry.fields?.['view'] === view,
    )
  }

  // RFC-0037 §13 item 1 on the framework's real model catalog (framework 0.6): the cases a
  // hand-bound catalog could not express.
  describe('the real model catalog decides who sees a screen', () => {
    test('a resource behind a can: route gate: hidden from everyone, admins included, reported once', async () => {
      const t = await viewsApp({ views: [tasks, holidays], gates: { tasks: ['can:manage-tasks'] } })
      const admin = actor('3', ['admin'])
      // The API still serves admins through the gate; the catalog can't name a policy for it.
      expect((await t.json('GET', '/api/tasks', { actor: admin })).status).toBe(200)
      expect((await t.json('GET', '/api/tasks', { actor: actor('1') })).status).toBe(403)
      expect(await ids(t)).toEqual(['resource-views.holidays'])
      expect(await ids(t, admin)).toEqual(['resource-views.holidays'])
      const reports = reportsFor(t, 'tasks')
      expect(reports).toHaveLength(1)
      expect(reports[0]?.fields).toMatchObject({
        detail: expect.stringContaining('no usable class for the table "tasks"'),
      })
    })

    test('a resource behind a role route gate: hidden from everyone', async () => {
      const t = await viewsApp({ views: [tasks, holidays], gates: { tasks: ['role:admin'] } })
      expect((await t.json('GET', '/api/tasks', { actor: actor('1') })).status).toBe(403)
      expect(await ids(t)).toEqual(['resource-views.holidays'])
      expect(await ids(t, actor('3', ['admin']))).toEqual(['resource-views.holidays'])
    })

    test('a generated resource with no app policy (admins only): only admins see it', async () => {
      const notes = defineBoard({ name: 'notes', label: 'Notes', model: Note, groupBy: 'status' })
      const t = await viewsApp({ views: [notes, holidays] })
      const admin = actor('3', ['admin'])
      // The screen and the API agree for both actors.
      expect((await t.json('GET', '/api/notes', { actor: actor('1') })).status).toBe(403)
      expect((await t.json('GET', '/api/notes', { actor: admin })).status).toBe(200)
      expect(await ids(t)).toEqual(['resource-views.holidays'])
      expect(await ids(t, admin)).toEqual(['resource-views.holidays', 'resource-views.notes'])
      expect(reportsFor(t, 'notes')).toEqual([])
    })

    test('a table two classes claim: the catalog answers neither, the screen is hidden', async () => {
      const t = await viewsApp({ views: [tasks, holidays], catalogModels: [LockedTask] })
      expect(await ids(t)).toEqual(['resource-views.holidays'])
      expect(await ids(t, actor('3', ['admin']))).toEqual(['resource-views.holidays'])
      expect(reportsFor(t, 'tasks')).toHaveLength(1)
    })

    test('a view on an unregistered second class for a served table: hidden, reported once', async () => {
      // Same table, looser options than the served Task (nothing hidden): the screen would
      // advertise this class's columns under Task's policy, so it is not served at all.
      class LooseTask extends Model('tasks', { fillable: ['title', 'status', 'position'] }) {}
      const loose = defineBoard({
        name: 'loose',
        label: 'Loose',
        model: LooseTask,
        groupBy: 'status',
      })
      const t = await viewsApp({ views: [loose, holidays] })
      expect(await ids(t, actor('3', ['admin']))).toEqual(['resource-views.holidays'])
      const reports = reportsFor(t, 'loose')
      expect(reports).toHaveLength(1)
      expect(reports[0]?.fields).toMatchObject({
        detail: expect.stringContaining('declared on another class'),
      })
    })

    test('the app policy refuses someone the PermissionProvider allows: no entry for them', async () => {
      // `granted: ['*']`: the PermissionProvider allows `task.viewAny` to everyone; the policy
      // refuses the `unlisted` role, exactly as the API does.
      const t = await viewsApp({ views: [tasks] })
      const refused = actor('2', ['unlisted'])
      expect((await t.json('GET', '/api/tasks', { actor: refused })).status).toBe(403)
      expect(await ids(t, refused)).toEqual([])
      expect(await ids(t)).toEqual(['resource-views.tasks'])
    })
  })

  test('without a model catalog (not the v2 Application) no screen is registered, loudly', () => {
    const logger = new MemoryLogger()
    const registered: unknown[] = []
    // A screen registry but no catalog: the screens can't be gated, so none is served.
    const app = {
      container: { has: (key: unknown) => key === ScreenRegistryToken },
      make: (() => ({ for: () => ({ add: (entry: unknown) => registered.push(entry) }) })) as never,
    }
    const checked = usableViews([tasks], logger, resources)
    expect(checked).toHaveLength(1)
    expect(
      registerViewScreens(app as never, checked, readSettings(undefined), logger, undefined),
    ).toBe(false)
    expect(registered).toEqual([])
    // Views to serve but no way to gate them: an outage an operator must see.
    expect(logger.messages('warn')).toContain('resource_views.framework_too_old')
  })

  test('two views with one name are both switched off, reported once', async () => {
    const again = defineBoard({ name: 'tasks', label: 'Again', model: Task, groupBy: 'status' })
    const t = await viewsApp({ views: [tasks, again, holidays] })
    expect((await screens(t)).map((screen) => screen['id'])).toEqual(['resource-views.holidays'])
    const reports = t.logger.entries.filter(
      (entry) => entry.message === 'resource_views.view_invalid',
    )
    expect(reports).toHaveLength(1)
    expect(String(reports[0]?.fields?.['detail'])).toContain('2 views are named "tasks"')
  })

  test('without a PermissionProvider it warns, and the framework shows the screens to nobody', async () => {
    const t = await viewsApp({ views: [tasks], granted: null })
    expect(t.logger.messages('warn')).toContain('resource_views.no_permission_provider')
    expect(await screens(t)).toEqual([])
  })

  test('the default export reads views bound under ResourceViewsToken', async () => {
    await useTestSchema()
    const app = createApp({ config: {}, providers: [provider] })
    const logger = new MemoryLogger()
    app.container.value(LoggerToken, logger)
    const broken = defineBoard({ name: 'broken', label: 'Broken', model: Task, groupBy: 'title' })
    app.container.value(ResourceViewsToken, [tasks, broken])
    await app.boot()
    expect(provider.name).toBe('@strutvane/resource-views')
    // The token was read: both views were checked. A core app binds no resource catalog, so the
    // derived permission can't be confirmed and that view is off too (fail closed).
    const reports = logger.entries.filter(
      (entry) => entry.message === 'resource_views.view_invalid',
    )
    expect(reports.map((entry) => entry.fields?.['view']).sort()).toEqual(['broken', 'tasks'])
    expect(
      String(reports.find((entry) => entry.fields?.['view'] === 'tasks')?.fields?.['detail']),
    ).toContain('no resource catalog')
    // A core app without the v2 screen registry: nothing to register, said at debug level.
    expect(logger.messages('debug')).toContain('resource_views.framework_too_old')
  })

  test('views bound before the provider registers, and passed as views: the boot stops', async () => {
    await useTestSchema()
    const app = createApp({
      config: {},
      providers: [createResourceViewsProvider({ views: [tasks] })],
    })
    app.container.value(ResourceViewsToken, [holidays])
    const error = await app.boot().then(
      () => undefined,
      (caught: unknown) => caught,
    )
    // The framework wraps a provider's error; ours is the cause.
    expect((error as Error).cause).toBeInstanceOf(ResourceViewsDuplicateSourceError)
  })

  test('views rebound by a later provider, and passed as views: the boot stops naming both', async () => {
    await useTestSchema()
    const rebinding = defineProvider({
      name: 'test.rebinding',
      register(app) {
        app.container.value(ResourceViewsToken, [holidays])
      },
    })
    const app = createApp({
      config: {},
      providers: [createResourceViewsProvider({ views: [tasks] }), rebinding],
    })
    const error = await app.boot().then(
      () => undefined,
      (caught: unknown) => caught,
    )
    const cause = (error as Error).cause
    expect(cause).toBeInstanceOf(ResourceViewsDuplicateSourceError)
    expect(cause).toMatchObject({
      code: 'resource_views_duplicate_source',
      message: expect.stringMatching(/ResourceViewsToken.*createResourceViewsProvider/),
    })
  })

  test('registers its error codes with catalog titles; registering again adds nothing', async () => {
    const app = createApp({ config: {}, providers: [createResourceViewsProvider()] })
    await app.boot()
    const registry = app.make(ErrorRegistryToken)
    const before = registry.list().length
    registerErrorCodes(registry)
    expect(registry.list()).toHaveLength(before)
    for (const code of Object.values(RESOURCE_VIEWS_ERROR_CODES))
      expect(registry.get(code)).toMatchObject({ owner: '@strutvane/resource-views', status: 500 })
    expect(registry.get('resource_views_duplicate_source')?.title).toBe(
      'Resource views given twice',
    )
  })

  test('a code another package owns is never taken over', () => {
    const registered: unknown[] = []
    const registry = {
      register: (definition: unknown) => {
        registered.push(definition)
        throw new Error('already registered by @someone/else')
      },
      get: () => ({ code: 'x', status: 400, title: 'x', owner: '@someone/else' }),
      list: () => [],
    }
    expect(() => registerErrorCodes(registry)).toThrow(/@someone\/else/)
    expect(registered).toHaveLength(1)
  })

  test('no views bound and none passed: nothing happens', async () => {
    const app = createApp({ config: {}, providers: [createResourceViewsProvider()] })
    const logger = new MemoryLogger()
    app.container.value(LoggerToken, logger)
    await app.boot()
    expect(logger.messages('error')).toEqual([])
    expect(logger.messages('warn')).toEqual([])
  })
})

describe('usableViews', () => {
  test('a bug that is not a definition problem surfaces instead of switching the view off', async () => {
    await useTestSchema()
    const exploding = Object.freeze({
      ...tasks,
      get fields(): readonly string[] {
        throw new TypeError('boom')
      },
    })
    expect(() => usableViews([exploding], undefined, resources)).toThrow(TypeError)
  })

  test('a registration clips a long sidebar group', async () => {
    await useTestSchema()
    const [checked] = usableViews([tasks], undefined, resources)
    if (checked === undefined) throw new Error('not usable')
    const visible = async (): Promise<boolean> => true
    const registration = viewScreenRegistration(
      checked,
      { enabled: true, uiPath: '/views', navigation: true, navigationGroup: 'g'.repeat(60) },
      visible,
    )
    expect(registration.visible).toBe(visible)
    const nav = registration.screen['nav'] as { group: { fallback: string } }
    expect([...nav.group.fallback]).toHaveLength(40)
    expect(nav.group.fallback.endsWith('…')).toBe(true)
    expect(registration.audience).toBe('any')
    expect(registration.permission).toBe('task.viewAny')
  })
})
