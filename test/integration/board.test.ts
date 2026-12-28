/**
 * A board end to end, on SQLite and PGlite: the screen the framework serves in the manifest, the
 * lane requests built by `/client` answered by the framework's real CRUD API, and moves sent as
 * `PATCH` bodies built by `/client`. Plus the attack cases of RFC-0037 §7: a wider body than the
 * view's columns, another owner's row, a read-only actor, a value outside the enum, and screens
 * for actors without the permission.
 */
import { ResourceCatalogToken } from '@strutvane/framework/core'
import { describe, expect, test, vi } from 'vitest'
import { boardMoveBody } from '../../src/client/moves.ts'
import { planBoardMove } from '../../src/client/positions.ts'
import { canLoadPage, laneQuery } from '../../src/client/query.ts'
import { defineBoard } from '../../src/define.ts'
import { metadataOf, permissionTypeOf } from '../../src/model.ts'
import type { BoardMembers } from '../../src/shared/contract.ts'
import { actor, ENGINES, SiteVisit, Task, type ViewsApp, viewsApp } from '../support/app.ts'

// Framework 0.6's model catalog on the published framework (see support/framework-06.ts).
vi.mock('@strutvane/framework', async (importOriginal) =>
  (await import('../support/framework-06.ts')).frameworkWithModelCatalog(importOriginal),
)

const board = defineBoard({
  name: 'tasks',
  label: 'Tasks',
  model: Task,
  groupBy: 'status',
  position: 'position',
  fields: ['owner_id'],
})

/** The board screen this actor gets from the manifest, or `undefined`. */
async function boardScreen(
  t: ViewsApp,
  who: ReturnType<typeof actor> | null,
): Promise<(BoardMembers & { id: string; type: string; path: string }) | undefined> {
  const { body } = await t.json('GET', '/.well-known/strutvane.json', { actor: who })
  const screens = (body['screens'] ?? []) as { id: string }[]
  return screens.find((screen) => screen.id === 'resource-views.tasks') as never
}

interface Lane {
  readonly data: { id: number; position: number; title: string; [key: string]: unknown }[]
  readonly meta: { page: { total: number; hasMore: boolean } }
}

async function lane(
  t: ViewsApp,
  screen: BoardMembers,
  value: string,
  who = actor('1'),
  page = 1,
): Promise<Lane> {
  const { status, body } = await t.json('GET', `/api/tasks?${laneQuery(screen, value, page)}`, {
    actor: who,
  })
  expect(status).toBe(200)
  return body as unknown as Lane
}

describe.each(ENGINES)('board on %s', (engine) => {
  test('serves the screen to actors with task.viewAny, with the checked members', async () => {
    const t = await viewsApp({ engine, views: [board] })
    const screen = await boardScreen(t, actor('1'))
    expect(screen).toMatchObject({
      type: 'resource-board',
      path: '/views/tasks',
      resource: 'Task',
      primaryKey: 'id',
      groupBy: 'status',
      // Until the framework knows the type (gap G5) the lane labels are served unresolved.
      lanes: [
        { value: 'todo', label: { key: 'resource-views.view.tasks.lane.todo', fallback: 'Todo' } },
        {
          value: 'doing',
          label: { key: 'resource-views.view.tasks.lane.doing', fallback: 'Doing' },
        },
        { value: 'done', label: { key: 'resource-views.view.tasks.lane.done', fallback: 'Done' } },
      ],
      position: 'position',
      positionKind: 'integer',
      sort: ['position', 'id'],
      titleField: 'title',
      cardFields: ['owner_id'],
      movable: true,
    })
    expect(t.logger.messages('error')).toEqual([])
  })

  test('hides the screen from actors without the permission, and from anonymous callers', async () => {
    const t = await viewsApp({ engine, views: [board], granted: ['visit.viewAny'] })
    expect(await boardScreen(t, actor('1'))).toBeUndefined()
    expect(await boardScreen(t, null)).toBeUndefined()
  })

  test('the default permission is the CRUD API permission of the model (parity)', async () => {
    const t = await viewsApp({ engine, views: [board] })
    const catalog = t.app.make(ResourceCatalogToken)
    for (const model of [Task, SiteVisit]) {
      const type = permissionTypeOf(metadataOf(model))
      expect(catalog.describe(type)).toBeDefined()
    }
    expect(permissionTypeOf(metadataOf(SiteVisit))).toBe('siteVisit')
  })

  test('lane requests return only the rows the policy shows, in position order, with only the card fields', async () => {
    const t = await viewsApp({ engine, views: [board] })
    await t.insert('tasks', [
      { title: 'a', status: 'todo', position: 2048, owner_id: '1', secret_note: 'x' },
      { title: 'b', status: 'todo', position: 1024, owner_id: '1' },
      { title: 'c', status: 'todo', position: 10, owner_id: '2' },
      { title: 'd', status: 'done', position: 1024, owner_id: '1' },
    ])
    const screen = await boardScreen(t, actor('1'))
    if (screen === undefined) throw new Error('no screen')
    const todo = await lane(t, screen, 'todo')
    expect(todo.data.map((row) => row.title)).toEqual(['b', 'a'])
    expect(todo.meta.page.total).toBe(2)
    for (const row of todo.data) {
      expect(Object.keys(row).sort()).toEqual(['id', 'owner_id', 'position', 'status', 'title'])
      expect(row).not.toHaveProperty('secret_note')
    }
    expect((await lane(t, screen, 'done')).data.map((row) => row.title)).toEqual(['d'])
    expect((await lane(t, screen, 'doing')).data).toEqual([])
    // An admin sees every owner's cards.
    expect((await lane(t, screen, 'todo', actor('9', ['admin']))).data).toHaveLength(3)
  })

  test('lanes page within the API depth cap', async () => {
    const t = await viewsApp({ engine, views: [defineBoard({ ...boardOptions(), pageSize: 2 })] })
    await t.insert(
      'tasks',
      Array.from({ length: 5 }, (_, index) => ({
        title: `t${index}`,
        status: 'todo',
        position: (index + 1) * 1024,
        owner_id: '1',
      })),
    )
    const screen = await boardScreen(t, actor('1'))
    if (screen === undefined) throw new Error('no screen')
    const pages = [1, 2, 3].map((page) => lane(t, screen, 'todo', actor('1'), page))
    const titles = (await Promise.all(pages)).flatMap((page) => page.data.map((row) => row.title))
    expect(titles).toEqual(['t0', 't1', 't2', 't3', 't4'])
    expect(canLoadPage(screen, 5000)).toBe(true)
    expect(canLoadPage(screen, 5001)).toBe(false)
  })

  test('a planned move saves through PATCH and the server confirms the row', async () => {
    const t = await viewsApp({ engine, views: [board] })
    await t.insert('tasks', [
      { title: 'a', status: 'todo', position: 1024, owner_id: '1' },
      { title: 'b', status: 'done', position: 1024, owner_id: '1' },
      { title: 'c', status: 'done', position: 2048, owner_id: '1' },
    ])
    const screen = await boardScreen(t, actor('1'))
    if (screen === undefined) throw new Error('no screen')
    const done = await lane(t, screen, 'done')
    const plan = planBoardMove({
      cards: done.data.map((row) => ({ id: row.id, position: row.position })),
      index: 1,
      movingId: 1,
      kind: 'integer',
      complete: !done.meta.page.hasMore,
    })
    expect(plan).toEqual({ kind: 'ok', updates: [{ id: 1, position: 1536 }] })
    if (plan.kind !== 'ok') return
    const [update] = plan.updates
    if (update === undefined) return
    const response = await t.json('PATCH', `/api/tasks/${update.id}`, {
      actor: actor('1'),
      body: boardMoveBody(screen, { lane: 'done', position: update.position }),
    })
    expect(response.status).toBe(200)
    expect(response.body['data']).toMatchObject({ status: 'done', position: 1536 })
    expect((await lane(t, screen, 'done')).data.map((row) => row.title)).toEqual(['b', 'a', 'c'])
  })

  test('a crowded lane is renumbered by shifting, each update through PATCH', async () => {
    const t = await viewsApp({ engine, views: [board] })
    await t.insert('tasks', [
      { title: 'a', status: 'todo', position: 1, owner_id: '1' },
      { title: 'b', status: 'todo', position: 2, owner_id: '1' },
      { title: 'c', status: 'todo', position: 3, owner_id: '1' },
      { title: 'm', status: 'done', position: 1, owner_id: '1' },
    ])
    const screen = await boardScreen(t, actor('1'))
    if (screen === undefined) throw new Error('no screen')
    const todo = await lane(t, screen, 'todo')
    const plan = planBoardMove({
      cards: todo.data.map((row) => ({ id: row.id, position: row.position })),
      index: 1,
      movingId: 4,
      kind: 'integer',
      complete: true,
    })
    if (plan.kind !== 'ok') throw new Error(plan.kind)
    for (const [index, update] of plan.updates.entries()) {
      const body = boardMoveBody(screen, {
        ...(index === 0 ? { lane: 'todo' } : {}),
        position: update.position,
      })
      const response = await t.json('PATCH', `/api/tasks/${update.id}`, { actor: actor('1'), body })
      expect(response.status).toBe(200)
    }
    expect((await lane(t, screen, 'todo')).data.map((row) => row.title)).toEqual([
      'a',
      'm',
      'b',
      'c',
    ])
  })

  describe('attacks (RFC-0037 §7)', () => {
    test('a body wider than the view is refused by the server', async () => {
      const t = await viewsApp({ engine, views: [board] })
      await t.insert('tasks', [{ title: 'a', status: 'todo', position: 1, owner_id: '1' }])
      const screen = await boardScreen(t, actor('1'))
      if (screen === undefined) throw new Error('no screen')
      // The builder only ever writes the view's columns (its input has no other member); a
      // hand-made body still reaches the server, which refuses it.
      expect(Object.keys(boardMoveBody(screen, { lane: 'done', position: 5 }))).toEqual([
        'status',
        'position',
      ])
      const forged = await t.json('PATCH', '/api/tasks/1', {
        actor: actor('1'),
        body: { status: 'done', owner_id: '2' },
      })
      expect(forged.status).toBe(422)
      const hidden = await t.json('PATCH', '/api/tasks/1', {
        actor: actor('1'),
        body: { status: 'done', secret_note: 'pwned' },
      })
      expect(hidden.status).toBe(422)
      const [row] = await t.rows('tasks')
      expect(row).toMatchObject({ status: 'todo', owner_id: '1' })
      expect(row?.['secret_note']).toBeNull()
    })

    test("another owner's card can't be moved, and looks like it doesn't exist", async () => {
      const t = await viewsApp({ engine, views: [board] })
      await t.insert('tasks', [{ title: 'theirs', status: 'todo', position: 1, owner_id: '2' }])
      const response = await t.json('PATCH', '/api/tasks/1', {
        actor: actor('1'),
        body: { status: 'done' },
      })
      expect(response.status).toBe(404)
      expect((await t.rows('tasks'))[0]).toMatchObject({ status: 'todo' })
    })

    test('a read-only actor sees the card but its move is refused (403)', async () => {
      const t = await viewsApp({ engine, views: [board] })
      await t.insert('tasks', [{ title: 'mine', status: 'todo', position: 1, owner_id: '1' }])
      const response = await t.json('PATCH', '/api/tasks/1', {
        actor: actor('1', ['readonly']),
        body: { status: 'done' },
      })
      expect(response.status).toBe(403)
      expect((await t.rows('tasks'))[0]).toMatchObject({ status: 'todo' })
    })

    test('a lane value outside the enum is refused by the builder and the server (422)', async () => {
      const t = await viewsApp({ engine, views: [board] })
      await t.insert('tasks', [{ title: 'mine', status: 'todo', position: 1, owner_id: '1' }])
      const screen = await boardScreen(t, actor('1'))
      if (screen === undefined) throw new Error('no screen')
      expect(() => boardMoveBody(screen, { lane: 'archived' })).toThrow(RangeError)
      expect(() => laneQuery(screen, 'archived')).toThrow(RangeError)
      const response = await t.json('PATCH', '/api/tasks/1', {
        actor: actor('1'),
        body: { status: 'archived' },
      })
      expect(response.status).toBe(422)
    })

    test('lane counts never include rows the actor may not see (no enumeration)', async () => {
      const t = await viewsApp({ engine, views: [board] })
      await t.insert(
        'tasks',
        Array.from({ length: 4 }, (_, index) => ({
          title: `x${index}`,
          status: 'doing',
          position: index,
          owner_id: '2',
        })),
      )
      const screen = await boardScreen(t, actor('1'))
      if (screen === undefined) throw new Error('no screen')
      expect((await lane(t, screen, 'doing')).meta.page.total).toBe(0)
    })

    test('anonymous lane requests are refused (401 or 403, never rows)', async () => {
      const t = await viewsApp({ engine, views: [board] })
      const screen = await boardScreen(t, actor('1'))
      if (screen === undefined) throw new Error('no screen')
      const response = await t.json('GET', `/api/tasks?${laneQuery(screen, 'todo')}`)
      expect([401, 403]).toContain(response.status)
      expect(response.body).not.toHaveProperty('data')
    })
  })
})

function boardOptions(): Parameters<typeof defineBoard>[0] {
  return { name: 'tasks', label: 'Tasks', model: Task, groupBy: 'status', position: 'position' }
}
