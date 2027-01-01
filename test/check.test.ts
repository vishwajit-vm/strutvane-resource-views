/**
 * The boot checks (RFC-0037 §4.2) against the framework's real model metadata of the test
 * schema: every refusal names the view, the table and how to fix it, and a view that passes
 * carries exactly the members a renderer needs.
 */
import { createHash } from 'node:crypto'
import { Model, type ModelClass } from '@strutvane/framework/database'
import fc from 'fast-check'
import { beforeAll, describe, expect, test } from 'vitest'
import {
  checkView as checkWith,
  isServableLaneValue,
  laneLabel,
  laneLabelKey,
  type PermissionCatalog,
} from '../src/check.ts'
import { defineBoard, defineCalendar, isInertLabel } from '../src/define.ts'
import { ResourceViewsDefinitionError } from '../src/errors.ts'
import { asModel, metadataOf, permissionTypeOf } from '../src/model.ts'
import { Holiday, LockedTask, SiteVisit, Task, useTestSchema, Visit } from './support/app.ts'

beforeAll(async () => {
  await useTestSchema(true)
})

/** The resource catalog of the test app: each test table's permission type. */
const TABLES: PermissionCatalog = {
  describe: (type) => {
    const table = (
      { task: 'tasks', visit: 'visits', holiday: 'holidays', siteVisit: 'site_visits' } as const
    )[type as 'task']
    return table === undefined ? undefined : { table }
  },
}

/** {@link checkWith} with the test app's resource catalog unless another one is given. */
function checkView(view: Parameters<typeof checkWith>[0], catalog: PermissionCatalog = TABLES) {
  return checkWith(view, catalog)
}

/** A served lane: its value and its label as catalog text. */
function lane(value: string, fallback: string, key = value, view = 'tasks') {
  return { value, label: { key: `resource-views.view.${view}.lane.${key}`, fallback } }
}

/** The digest form of a lane key segment: `-` and the first 16 hex digits of SHA-256. */
function digestKey(value: string): string {
  return `-${createHash('sha256').update(value).digest('hex').slice(0, 16)}`
}

/** The framework's message-key rule (RFC-0016 §3.8). */
const MESSAGE_KEY = /^[A-Za-z][A-Za-z0-9_.-]{0,127}$/

/** The catalog-key rule of `@strutvane/ui` 0.6's screen parser (stricter: lowercase only). */
const UI_CATALOG_KEY = /^[a-z][a-z0-9_.-]{0,199}$/

/**
 * What `@strutvane/ui` 0.6 requires of a lane value before it draws the board (its `laneValue`):
 * no control or format characters and nothing its text cleaning would change.
 */
function uiAcceptsLaneValue(value: string): boolean {
  const cleaned = value
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return value.length > 0 && value.length <= 64 && cleaned === value
}

function refused(view: Parameters<typeof checkView>[0], message: RegExp): void {
  expect(() => checkView(view)).toThrow(ResourceViewsDefinitionError)
  expect(() => checkView(view)).toThrow(message)
}

const board = { name: 'tasks', label: 'Tasks', model: Task, groupBy: 'status' } as const

describe('boards', () => {
  test('a board with a position: lanes from the enum, sort by position then id', () => {
    const checked = checkView(defineBoard({ ...board, position: 'position', fields: ['owner_id'] }))
    expect(checked.permission).toBe('task.viewAny')
    expect(checked.members).toEqual({
      resource: 'Task',
      primaryKey: 'id',
      groupBy: 'status',
      lanes: [lane('todo', 'Todo'), lane('doing', 'Doing'), lane('done', 'Done')],
      position: 'position',
      positionKind: 'integer',
      sort: ['position', 'id'],
      titleField: 'title',
      cardFields: ['owner_id'],
      pageSize: 25,
      movable: true,
    })
    expect(Object.isFrozen(checked.members)).toBe(true)
  })

  test('without a position: the given sort or the model default, plus the id tie-breaker', () => {
    expect(checkView(defineBoard(board)).members).toMatchObject({ sort: ['-created_at', 'id'] })
    expect(checkView(defineBoard({ ...board, sort: ['title'] })).members).toMatchObject({
      sort: ['title', 'id'],
    })
    expect(checkView(defineBoard({ ...board, sort: ['-id'] })).members).toMatchObject({
      sort: ['-id'],
    })
    expect(checkView(defineBoard(board)).members).not.toHaveProperty('position')
  })

  test('explicit lanes keep their order and labels; a permission overrides the default', () => {
    const checked = checkView(
      defineBoard({
        ...board,
        lanes: { done: 'Shipped', todo: 'Backlog' },
        permission: 'views.tasks',
      }),
    )
    expect(checked.permission).toBe('views.tasks')
    expect(checked.members).toMatchObject({
      lanes: [lane('done', 'Shipped'), lane('todo', 'Backlog')],
    })
  })

  test('refuses columns that would bypass the API or can never move', () => {
    refused(defineBoard({ ...board, groupBy: 'nope' }), /"nope" is not a column of tasks/)
    refused(defineBoard({ ...board, groupBy: 'secret_note' }), /hidden from the API/)
    refused(defineBoard({ ...board, groupBy: 'tenant_id' }), /tenant column/)
    refused(defineBoard({ ...board, groupBy: 'id' }), /primary key/)
    refused(defineBoard({ ...board, groupBy: 'owner_id' }), /not fillable/)
    refused(defineBoard({ ...board, groupBy: 'title' }), /must be an enum column/)
    refused(defineBoard({ ...board, model: LockedTask }), /not fillable/)
    refused(defineBoard({ ...board, lanes: ['archived'] }), /lane "archived" is not a value/)
    refused(defineBoard({ ...board, position: 'title' }), /not fillable|integer or double/)
    refused(defineBoard({ ...board, position: 'status' }), /must be an integer or double/)
    refused(defineBoard({ ...board, sort: ['secret_note'] }), /hidden/)
    refused(defineBoard({ ...board, fields: ['secret_note'] }), /hidden/)
    refused(defineBoard({ ...board, title: 'tenant_id' }), /tenant column/)
  })

  test('an enum with more than 20 values needs explicit lanes', () => {
    const many = Array.from({ length: 21 }, (_, index) => `v${index}`)
    const fake = fakeModel({ status: { kind: 'enum', options: many, fillable: true } })
    refused(defineBoard({ ...board, model: fake }), /more than 20 lanes/)
    expect(
      checkView(defineBoard({ ...board, model: fake, lanes: ['v0', 'v1'] })).members,
    ).toMatchObject({
      lanes: [lane('v0', 'V0'), lane('v1', 'V1')],
    })
  })

  test('an enum value that is not inert text is refused', () => {
    const fake = fakeModel({
      status: { kind: 'enum', options: ['ok', 'javascript:x'], fillable: true },
    })
    refused(defineBoard({ ...board, model: fake }), /can't be served as a lane name/)
  })

  test('an enum value a renderer would have to clean is refused (ui drops such a board)', () => {
    for (const bad of [
      ' ok',
      'ok ',
      'on  hold',
      'on\u00a0hold',
      'zero\u200bwidth',
      'soft\u00adhyphen',
      '\ufeffbom',
    ]) {
      const fake = fakeModel({ status: { kind: 'enum', options: ['ok', bad], fillable: true } })
      refused(
        defineBoard({ ...board, model: fake }),
        /can't be served as a lane name: use plain text/,
      )
      expect(uiAcceptsLaneValue(bad)).toBe(false)
    }
  })

  test('property: a lane value passes the boot check exactly when ui 0.6 would draw it', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 70, unit: 'grapheme-composite' }), (value) => {
        // Inert-text rules (addresses, backslash) are this package's own, on top of ui's.
        if (!isInertLabel(value)) return
        expect(isServableLaneValue(value)).toBe(uiAcceptsLaneValue(value))
      }),
    )
  })

  test('a humanized lane label that comes out address-like falls back to the value', () => {
    const fake = fakeModel({
      status: { kind: 'enum', options: ['_https:x', '-//cdn', 'in_review'], fillable: true },
    })
    expect(checkView(defineBoard({ ...board, model: fake })).members).toMatchObject({
      lanes: [
        lane('_https:x', '_https:x', digestKey('_https:x')),
        lane('-//cdn', '-//cdn', digestKey('-//cdn')),
        lane('in_review', 'In review'),
      ],
    })
  })

  test('property: every served lane label is inert text under a valid, unique catalog key', () => {
    fc.assert(
      fc.property(
        fc
          .array(fc.string({ minLength: 1, maxLength: 64 }), { minLength: 1, maxLength: 5 })
          .map((values) => [...new Set(values)])
          .filter((values) => values.every((value) => isServableLaneValue(value))),
        (values) => {
          const fake = fakeModel({ status: { kind: 'enum', options: values, fillable: true } })
          const { members } = checkView(defineBoard({ ...board, model: fake }))
          if (!('lanes' in members)) throw new Error('not a board')
          for (const served of members.lanes) {
            expect(isInertLabel(served.label.fallback), served.label.fallback).toBe(true)
            expect(served.label.key).toMatch(MESSAGE_KEY)
            expect(served.label.key).toMatch(UI_CATALOG_KEY)
            expect(uiAcceptsLaneValue(served.value), served.value).toBe(true)
          }
          const keys = members.lanes.map((served) => served.label.key)
          expect(new Set(keys).size).toBe(keys.length)
        },
      ),
    )
  })

  test('a column the API cannot filter or sort is refused', () => {
    const noEq = fakeModel({
      status: { kind: 'enum', options: ['a'], fillable: true, filterOperators: [] },
    })
    refused(defineBoard({ ...board, model: noEq }), /can't be filtered with eq/)
    const unsorted = fakeModel({
      status: { kind: 'enum', options: ['a'], fillable: true },
      position: { kind: 'integer', fillable: true, sortable: false },
    })
    refused(defineBoard({ ...board, model: unsorted, position: 'position' }), /not sortable/)
  })
})

describe('calendars', () => {
  test('timestamps with a nullable end; movable when both are fillable', () => {
    const checked = checkView(
      defineCalendar({
        name: 'visits',
        label: 'Visits',
        model: Visit,
        start: 'starts_at',
        end: 'ends_at',
      }),
    )
    expect(checked.permission).toBe('visit.viewAny')
    expect(checked.members).toEqual({
      resource: 'Visit',
      primaryKey: 'id',
      start: 'starts_at',
      end: 'ends_at',
      endNullable: true,
      allDay: false,
      titleField: 'title',
      cardFields: [],
      views: ['month', 'week'],
      weekStartsOn: 1,
      slotMinutes: 30,
      pageSize: 100,
      maxEvents: 500,
      movable: true,
    })
  })

  test('dates are all-day; a non-fillable start makes the calendar read-only', () => {
    expect(
      checkView(defineCalendar({ name: 'h', label: 'H', model: Holiday, start: 'day' })).members,
    ).toMatchObject({ allDay: true, movable: true })
    expect(
      checkView(defineCalendar({ name: 'c', label: 'C', model: Task, start: 'created_at' }))
        .members,
    ).toMatchObject({ allDay: false, movable: false })
  })

  test('refuses starts and ends of the wrong kind', () => {
    const base = { name: 'v', label: 'V', model: Visit } as const
    refused(defineCalendar({ ...base, start: 'title' }), /must be a date or timestamp column/)
    refused(defineCalendar({ ...base, start: 'nope' }), /not a column of visits/)
    refused(
      defineCalendar({ name: 'h', label: 'H', model: Holiday, start: 'day', end: 'name' }),
      /must be the same kind as start/,
    )
    const noLt = fakeModel({
      day: { kind: 'date', fillable: true, filterOperators: ['eq', 'gte'] },
    })
    refused(
      defineCalendar({ name: 'x', label: 'X', model: noLt, start: 'day' }),
      /filtered with lt/,
    )
  })
})

describe('models and permissions', () => {
  test('a class that is not a model, or a table that is not migrated, is refused with a fix', () => {
    expect(() => asModel(class NotAModel {} as never)).toThrow(/is not a Strutvane model/)
    const options = { fillable: ['title'] } as const
    const Ghost: ModelClass<'tasks', typeof options> = Model('ghosts' as 'tasks', options)
    expect(() => metadataOf(Ghost)).toThrow(/Run node strut migrate/)
  })

  test('the resource catalog must confirm a derived permission; a custom one is flagged', () => {
    const view = defineBoard(board)
    expect(checkView(view, { describe: () => ({ table: 'tasks' }) })).toMatchObject({
      permission: 'task.viewAny',
      customPermission: false,
    })
    expect(() => checkView(view, { describe: () => undefined })).toThrow(
      /permission name for tasks could not be derived \(got "task"\)/,
    )
    expect(() => checkView(view, { describe: () => ({ table: 'other' }) })).toThrow(
      ResourceViewsDefinitionError,
    )
    // A permission of the app's own choosing isn't derived: no catalog check, but flagged.
    const custom = defineBoard({ ...board, permission: 'boards.view' })
    expect(checkView(custom, { describe: () => undefined })).toMatchObject({
      permission: 'boards.view',
      customPermission: true,
    })
    expect(checkView(defineBoard({ ...board, permission: 'task.viewAny' })).customPermission).toBe(
      false,
    )
  })

  test('without a resource catalog a derived permission is refused; a custom one is kept', () => {
    expect(() => checkWith(defineBoard(board))).toThrow(
      /no resource catalog \(ResourceCatalogToken\)/,
    )
    expect(checkWith(defineBoard({ ...board, permission: 'boards.view' })).permission).toBe(
      'boards.view',
    )
  })

  test('the checked view names its table (what the model catalog is asked for)', () => {
    expect(checkView(defineBoard(board)).table).toBe('tasks')
    expect(
      checkView(defineCalendar({ name: 'h', label: 'H', model: Holiday, start: 'day' })).table,
    ).toBe('holidays')
  })

  test('lane label keys: the value when it is one key segment and fits, else its digest', () => {
    expect(laneLabelKey('pipeline', 'won')).toBe('resource-views.view.pipeline.lane.won')
    expect(laneLabelKey('pipeline', 'in-review_2')).toBe(
      'resource-views.view.pipeline.lane.in-review_2',
    )
    // Uppercase can't be a segment: ui 0.6 accepts lowercase catalog keys only.
    for (const value of ['On hold', 'Won', 'HIGH', 'a.b', '-x', 'été', '']) {
      const key = laneLabelKey('pipeline', value)
      expect(key).toBe(`resource-views.view.pipeline.lane.${digestKey(value)}`)
      expect(key).toMatch(MESSAGE_KEY)
      expect(key).toMatch(UI_CATALOG_KEY)
    }
    expect(laneLabelKey('pipeline', 'On hold')).not.toBe(laneLabelKey('pipeline', 'On Hold'))
    const name = 'n'.repeat(49)
    const fits = 'v'.repeat(128 - `resource-views.view.${name}.lane.`.length)
    expect(laneLabelKey(name, fits)).toHaveLength(128)
    expect(laneLabelKey(name, `${fits}v`)).toBe(
      `resource-views.view.${name}.lane.${digestKey(`${fits}v`)}`,
    )
  })

  test('a lane keeps its key when lanes are reordered or an enum value is added before it', () => {
    const keysOf = (options: readonly string[], lanes?: readonly string[]) => {
      const fake = fakeModel({ status: { kind: 'enum', options, fillable: true } })
      const { members } = checkView(
        defineBoard({ ...board, model: fake, ...(lanes === undefined ? {} : { lanes }) }),
      )
      if (!('lanes' in members)) throw new Error('not a board')
      return Object.fromEntries(members.lanes.map((served) => [served.value, served.label.key]))
    }
    const first = keysOf(['On hold', 'Done now'])
    expect(keysOf(['Done now', 'On hold'])).toEqual(first)
    expect(keysOf(['New one', 'On hold', 'Done now'])).toMatchObject(first)
    expect(keysOf(['On hold', 'Done now'], ['Done now', 'On hold'])).toEqual(first)
  })

  test('the permission type follows the CRUD API: camelCase of the singular table name', () => {
    expect(permissionTypeOf(metadataOf(SiteVisit))).toBe('siteVisit')
    expect(permissionTypeOf({ label: { singular: 'Line Item', plural: 'Line items' } })).toBe(
      'lineItem',
    )
    expect(laneLabel('in_progress')).toBe('In progress')
    expect(laneLabel('on-hold')).toBe('On hold')
    expect(laneLabel('__')).toBe('__')
  })
})

/** A model-like class whose metadata is the given fields over a minimal valid table. */
function fakeModel(
  fields: Readonly<
    Record<
      string,
      {
        kind: string
        options?: readonly string[]
        fillable?: boolean
        sortable?: boolean
        filterOperators?: readonly string[]
      }
    >
  >,
): typeof Task {
  const base = metadataOf(Task)
  const operators: Readonly<Record<string, readonly string[]>> = {
    enum: ['eq', 'ne', 'in'],
    integer: ['eq', 'gt', 'gte', 'lt', 'lte'],
    date: ['eq', 'gt', 'gte', 'lt', 'lte'],
  }
  const meta = {
    ...base,
    fields: [
      ...base.fields.filter((field) => !(field.name in fields)),
      ...Object.entries(fields).map(([name, spec]) => ({
        ...(base.fields.find((field) => field.name === 'title') ?? {}),
        name,
        kind: spec.kind,
        fillable: spec.fillable ?? false,
        hidden: false,
        sortable: spec.sortable ?? true,
        filterOperators: spec.filterOperators ?? operators[spec.kind] ?? ['eq'],
        ...(spec.options === undefined ? {} : { options: spec.options }),
      })),
    ],
  }
  class Fake extends Task {
    static override metadata(): never {
      return meta as never
    }
  }
  return Fake
}
