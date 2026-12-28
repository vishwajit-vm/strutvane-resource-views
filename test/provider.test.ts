/**
 * The provider through a real booted Application: settings, switched-off views, the screens the
 * framework serves (validated by its real screen registry), and the warnings an operator needs.
 */
import { createApp, LoggerToken } from '@strutvane/framework/core'
import { describe, expect, test } from 'vitest'
import { defineBoard, defineCalendar } from '../src/define.ts'
import provider, {
  createResourceViewsProvider,
  ResourceViewsToken,
  usableViews,
} from '../src/provider.ts'
import { viewScreenRegistration } from '../src/screens.ts'
import { actor, Holiday, MemoryLogger, Task, useTestSchema, viewsApp } from './support/app.ts'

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
): Promise<Record<string, unknown>[]> {
  const { body } = await t.json('GET', '/.well-known/strutvane.json', { actor: actor('1') })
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

  test('a view with its own permission is served under it, with a warning', async () => {
    const custom = defineBoard({
      name: 'custom',
      label: 'Custom',
      model: Task,
      groupBy: 'status',
      permission: 'boards.view',
    })
    const t = await viewsApp({ views: [custom], granted: ['boards.view'] })
    expect((await screens(t)).map((screen) => screen['id'])).toEqual(['resource-views.custom'])
    const warning = t.logger.entries.find(
      (entry) => entry.message === 'resource_views.custom_permission',
    )
    expect(warning?.fields).toMatchObject({ view: 'custom', permission: 'boards.view' })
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
    // The token was read (the broken view was checked and reported).
    expect(logger.messages('error')).toEqual(['resource_views.view_invalid'])
    // A core app without the v2 screen registry: nothing to register, said at debug level.
    expect(logger.messages('debug')).toContain('resource_views.no_screen_registry')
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
    expect(() => usableViews([exploding], undefined, false)).toThrow(TypeError)
  })

  test('a registration clips a long sidebar group', async () => {
    await useTestSchema()
    const [checked] = usableViews([tasks], undefined, false)
    if (checked === undefined) throw new Error('not usable')
    const registration = viewScreenRegistration(checked, {
      enabled: true,
      uiPath: '/views',
      navigation: true,
      navigationGroup: 'g'.repeat(60),
    })
    const nav = registration.screen['nav'] as { group: { fallback: string } }
    expect([...nav.group.fallback]).toHaveLength(40)
    expect(nav.group.fallback.endsWith('…')).toBe(true)
    expect(registration.audience).toBe('any')
    expect(registration.permission).toBe('task.viewAny')
  })
})
