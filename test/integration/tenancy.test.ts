/**
 * Tenant isolation through the views (RFC-0037 §7): with tenancy on, a board's lanes show only
 * the request tenant's rows, a move on another tenant's row is a 404 (it doesn't exist for the
 * caller), and the screen never exposes the tenant column. On PGlite the app runs as a
 * NOSUPERUSER NOBYPASSRLS role, so PostgreSQL's row-level-security policies apply as well as the
 * ORM's tenant scope (asserted below: the default PGlite user is a superuser and bypasses RLS).
 */
import { runWithoutTenant, sql, unsafeRaw } from '@strutvane/framework/database'
import { describe, expect, test, vi } from 'vitest'
import { laneQuery } from '../../src/client/query.ts'
import { defineBoard } from '../../src/define.ts'
import type { BoardMembers } from '../../src/shared/contract.ts'
import { actor, ENGINES, Task, TENANT_A, TENANT_B, viewsApp } from '../support/app.ts'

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
})

describe.each(ENGINES)('tenancy on %s', (engine) => {
  test('lanes and moves stay inside the request tenant', async () => {
    const t = await viewsApp({ engine, tenancy: true, views: [board], runtimeRole: true })
    if (engine === 'pglite') {
      const [role] = await runWithoutTenant('test inspection', () =>
        t.connection.run(
          unsafeRaw(
            'test inspection',
            sql`SELECT rolsuper, rolbypassrls, (SELECT relrowsecurity FROM pg_class WHERE relname = 'tasks') AS rls FROM pg_roles WHERE rolname = current_user`,
          ),
        ),
      ).then((result) => result.rows)
      expect(role).toEqual({ rolsuper: false, rolbypassrls: false, rls: true })
    }
    await t.insert('tasks', [
      { title: 'a-1', status: 'todo', position: 1, owner_id: '1', tenant_id: TENANT_A },
      { title: 'b-1', status: 'todo', position: 1, owner_id: '1', tenant_id: TENANT_B },
    ])
    const inA = actor('1', [], TENANT_A)
    const manifest = await t.json('GET', '/.well-known/strutvane.json', { actor: inA })
    const screen = ((manifest.body['screens'] ?? []) as { id: string }[]).find(
      (item) => item.id === 'resource-views.tasks',
    ) as unknown as BoardMembers | undefined
    if (screen === undefined) throw new Error('no screen')
    expect(JSON.stringify(screen)).not.toContain('tenant_id')
    const lane = await t.json('GET', `/api/tasks?${laneQuery(screen, 'todo')}`, { actor: inA })
    expect(lane.status).toBe(200)
    expect((lane.body['data'] as { title: string }[]).map((row) => row.title)).toEqual(['a-1'])
    // Row 2 belongs to tenant B: for tenant A it doesn't exist.
    const move = await t.json('PATCH', '/api/tasks/2', { actor: inA, body: { status: 'done' } })
    expect(move.status).toBe(404)
    // A forged tenant column is refused, never applied.
    const forged = await t.json('PATCH', '/api/tasks/1', {
      actor: inA,
      body: { status: 'done', tenant_id: TENANT_B },
    })
    expect(forged.status).toBe(422)
    const rows = await t.rows('tasks')
    expect(rows.map((row) => [row['title'], row['status'], row['tenant_id']])).toEqual([
      ['a-1', 'todo', TENANT_A],
      ['b-1', 'todo', TENANT_B],
    ])
  })

  test('a view whose groupBy is the tenant column is switched off', async () => {
    const bad = defineBoard({
      name: 'by-tenant',
      label: 'By tenant',
      model: Task,
      groupBy: 'tenant_id',
    })
    const t = await viewsApp({ engine, tenancy: true, views: [bad, board] })
    expect(t.logger.messages('error')).toContain('resource_views.view_invalid')
    const manifest = await t.json('GET', '/.well-known/strutvane.json', {
      actor: actor('1', [], TENANT_A),
    })
    const ids = ((manifest.body['screens'] ?? []) as { id: string }[]).map((item) => item.id)
    expect(ids).toEqual(['resource-views.tasks'])
  })
})
