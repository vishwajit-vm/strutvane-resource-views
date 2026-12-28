/**
 * Calendars end to end, on SQLite and PGlite: range requests built by `/client` (all three
 * overlap variants) answered by the framework's real CRUD API, and reschedules sent as `PATCH`
 * bodies built by `/client`, for timestamp and date columns.
 */
import { describe, expect, test, vi } from 'vitest'
import { rangeFilterValues, reschedule } from '../../src/client/calendar.ts'
import { calendarMoveBody } from '../../src/client/moves.ts'
import { rangeQueries } from '../../src/client/query.ts'
import { defineCalendar } from '../../src/define.ts'
import type { CalendarMembers } from '../../src/shared/contract.ts'
import { actor, ENGINES, Holiday, type ViewsApp, Visit, viewsApp } from '../support/app.ts'

// Framework 0.6's model catalog on the published framework (see support/framework-06.ts).
vi.mock('@strutvane/framework', async (importOriginal) =>
  (await import('../support/framework-06.ts')).frameworkWithModelCatalog(importOriginal),
)

const visits = defineCalendar({
  name: 'visits',
  label: 'Visits',
  model: Visit,
  start: 'starts_at',
  end: 'ends_at',
})
const starts = defineCalendar({ name: 'starts', label: 'Starts', model: Visit, start: 'starts_at' })
const holidays = defineCalendar({
  name: 'holidays',
  label: 'Holidays',
  model: Holiday,
  start: 'day',
})

async function screen(t: ViewsApp, id: string): Promise<CalendarMembers> {
  const { body } = await t.json('GET', '/.well-known/strutvane.json', { actor: actor('1') })
  const found = ((body['screens'] ?? []) as { id: string }[]).find((item) => item.id === id)
  if (found === undefined) throw new Error(`no screen ${id}`)
  return found as unknown as CalendarMembers
}

/** Every event of a range, merged by id across the variant queries (as a renderer does). */
async function events(
  t: ViewsApp,
  path: string,
  calendar: CalendarMembers,
  from: string,
  to: string,
): Promise<Record<string, unknown>[]> {
  const range = rangeFilterValues(calendar, from, to, 'UTC')
  const byId = new Map<unknown, Record<string, unknown>>()
  for (const query of rangeQueries(calendar, range)) {
    const { status, body } = await t.json('GET', `/api/${path}?${query}`, { actor: actor('1') })
    expect(status).toBe(200)
    for (const row of body['data'] as Record<string, unknown>[]) byId.set(row['id'], row)
  }
  return [...byId.values()].sort((a, b) => Number(a['id']) - Number(b['id']))
}

describe.each(ENGINES)('calendar on %s', (engine) => {
  test('serves timestamp and date calendars with their members', async () => {
    const t = await viewsApp({ engine, views: [visits, starts, holidays] })
    expect(await screen(t, 'resource-views.visits')).toMatchObject({
      type: 'resource-calendar',
      resource: 'Visit',
      start: 'starts_at',
      end: 'ends_at',
      endNullable: true,
      allDay: false,
      movable: true,
      views: ['month', 'week'],
    })
    expect(await screen(t, 'resource-views.holidays')).toMatchObject({
      allDay: true,
      movable: true,
    })
    expect(await screen(t, 'resource-views.starts')).not.toHaveProperty('end')
  })

  test('a range finds overlapping events, events without an end, and nothing outside', async () => {
    const t = await viewsApp({ engine, views: [visits] })
    await t.insert('visits', [
      // 1: inside December.
      {
        title: 'in',
        starts_at: '2026-12-10T09:00:00.000Z',
        ends_at: '2026-12-10T10:00:00.000Z',
        owner_id: '1',
      },
      // 2: starts in November, ends in December (overlaps).
      {
        title: 'across',
        starts_at: '2026-11-30T22:00:00.000Z',
        ends_at: '2026-12-01T02:00:00.000Z',
        owner_id: '1',
      },
      // 3: no end, in December.
      { title: 'open', starts_at: '2026-12-20T09:00:00.000Z', ends_at: null, owner_id: '1' },
      // 4: no end, in January (outside).
      { title: 'later', starts_at: '2027-01-02T09:00:00.000Z', ends_at: null, owner_id: '1' },
      // 5: ended before December.
      {
        title: 'before',
        starts_at: '2026-11-01T09:00:00.000Z',
        ends_at: '2026-11-01T10:00:00.000Z',
        owner_id: '1',
      },
      // 6: someone else's.
      { title: 'theirs', starts_at: '2026-12-10T09:00:00.000Z', ends_at: null, owner_id: '2' },
    ])
    const calendar = await screen(t, 'resource-views.visits')
    const found = await events(t, 'visits', calendar, '2026-12-01', '2027-01-01')
    expect(found.map((row) => row['title'])).toEqual(['in', 'across', 'open'])
  })

  test('a calendar without an end column filters on the start alone', async () => {
    const t = await viewsApp({ engine, views: [starts] })
    await t.insert('visits', [
      { title: 'in', starts_at: '2026-12-31T23:59:00.000Z', owner_id: '1' },
      { title: 'out', starts_at: '2027-01-01T00:00:00.000Z', owner_id: '1' },
    ])
    const calendar = await screen(t, 'resource-views.starts')
    expect(rangeQueries(calendar, { from: 'a', to: 'b' })).toHaveLength(1)
    const found = await events(t, 'visits', calendar, '2026-12-01', '2027-01-01')
    expect(found.map((row) => row['title'])).toEqual(['in'])
  })

  test('a reschedule keeps the duration and saves through PATCH', async () => {
    const t = await viewsApp({ engine, views: [visits] })
    await t.insert('visits', [
      {
        title: 'v',
        starts_at: '2026-12-10T09:00:00.000Z',
        ends_at: '2026-12-10T10:30:00.000Z',
        owner_id: '1',
      },
    ])
    const calendar = await screen(t, 'resource-views.visits')
    const [event] = await events(t, 'visits', calendar, '2026-12-01', '2027-01-01')
    if (event === undefined) throw new Error('no event')
    const moved = reschedule(
      calendar,
      { start: String(event['starts_at']), end: String(event['ends_at']) },
      { days: 2, slots: 1 },
      'UTC',
    )
    expect(moved).toEqual({ start: '2026-12-12T09:30:00.000Z', end: '2026-12-12T11:00:00.000Z' })
    const response = await t.json('PATCH', `/api/visits/${String(event['id'])}`, {
      actor: actor('1'),
      body: calendarMoveBody(calendar, moved),
    })
    expect(response.status).toBe(200)
    const saved = response.body['data'] as Record<string, unknown>
    expect(Date.parse(String(saved['starts_at']))).toBe(Date.parse(moved.start))
    expect(Date.parse(String(saved['ends_at']))).toBe(Date.parse(moved.end ?? ''))
  })

  test('a date calendar moves by whole days', async () => {
    const t = await viewsApp({ engine, views: [holidays] })
    await t.insert('holidays', [{ name: 'h', day: '2026-12-25' }])
    const calendar = await screen(t, 'resource-views.holidays')
    const [event] = await events(t, 'holidays', calendar, '2026-12-01', '2027-01-01')
    expect(event).toMatchObject({ name: 'h' })
    const moved = reschedule(calendar, { start: '2026-12-25' }, { days: 7, slots: 3 }, 'UTC')
    expect(moved).toEqual({ start: '2027-01-01' })
    const response = await t.json('PATCH', '/api/holidays/1', {
      actor: actor('1'),
      body: calendarMoveBody(calendar, moved),
    })
    expect(response.status).toBe(200)
    expect(String((response.body['data'] as Record<string, unknown>)['day'])).toContain(
      '2027-01-01',
    )
  })

  test("another owner's event can't be rescheduled (404), a read-only actor's is refused (403)", async () => {
    const t = await viewsApp({ engine, views: [visits] })
    await t.insert('visits', [
      { title: 'theirs', starts_at: '2026-12-10T09:00:00.000Z', owner_id: '2' },
      { title: 'mine', starts_at: '2026-12-10T09:00:00.000Z', owner_id: '1' },
    ])
    const body = { starts_at: '2026-12-11T09:00:00.000Z' }
    expect((await t.json('PATCH', '/api/visits/1', { actor: actor('1'), body })).status).toBe(404)
    expect(
      (await t.json('PATCH', '/api/visits/2', { actor: actor('1', ['readonly']), body })).status,
    ).toBe(403)
    const forged = await t.json('PATCH', '/api/visits/2', {
      actor: actor('1'),
      body: { ...body, owner_id: '9' },
    })
    expect(forged.status).toBe(422)
  })
})
