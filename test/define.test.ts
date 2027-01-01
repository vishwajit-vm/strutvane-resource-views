/**
 * `defineBoard` / `defineCalendar`: the shape checks that throw where the view is defined, and
 * the frozen result with its defaults and source location.
 */
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { defineBoard, defineCalendar, isInertLabel, LIMITS, TEXT_CAPS } from '../src/define.ts'
import { ResourceViewsDefinitionError } from '../src/errors.ts'
import { Task, Visit } from './support/app.ts'

const board = { name: 'pipeline', label: 'Pipeline', model: Task, groupBy: 'status' } as const
const calendar = { name: 'visits', label: 'Visits', model: Visit, start: 'starts_at' } as const

function refused(define: () => unknown, message: RegExp): void {
  expect(define).toThrow(ResourceViewsDefinitionError)
  expect(define).toThrow(message)
}

describe('defineBoard', () => {
  test('defaults, freezing and the source line', () => {
    const view = defineBoard(board)
    expect(view).toMatchObject({
      kind: 'board',
      name: 'pipeline',
      label: 'Pipeline',
      description: null,
      title: null,
      fields: [],
      permission: null,
      icon: 'layout-kanban',
      order: 100,
      groupBy: 'status',
      lanes: null,
      position: null,
      sort: null,
      pageSize: 25,
    })
    expect(Object.isFrozen(view)).toBe(true)
    expect(Object.isFrozen(view.fields)).toBe(true)
    expect(view.source, String(view.source)).toMatch(/define\.test\.ts:\d+$/)
  })

  test('every option, lanes as a list or a value → label map', () => {
    const view = defineBoard({
      ...board,
      description: 'Open deals by stage',
      title: 'title',
      fields: ['owner_id', 'position'],
      permission: 'views.pipeline',
      icon: 'chart-dots',
      order: 5,
      lanes: { todo: 'To do', done: 'Done' },
      sort: ['-created_at', 'title'],
      pageSize: 100,
    })
    expect(view.lanes).toEqual([
      { value: 'todo', label: 'To do' },
      { value: 'done', label: 'Done' },
    ])
    expect(view.sort).toEqual(['-created_at', 'title'])
    expect(defineBoard({ ...board, lanes: ['done'] }).lanes).toEqual([
      { value: 'done', label: null },
    ])
  })

  test('refuses names, labels and options that are wrong in shape', () => {
    refused(() => defineBoard(null as never), /options object/)
    refused(() => defineBoard({ ...board, name: 'Pipeline' }), /name must match/)
    refused(() => defineBoard({ ...board, name: 'a'.repeat(50) }), /name must match/)
    refused(() => defineBoard({ ...board, label: ' ' }), /label must be non-empty text/)
    refused(
      () => defineBoard({ ...board, label: 'x'.repeat(TEXT_CAPS.title + 1) }),
      /longer than 80/,
    )
    refused(() => defineBoard({ ...board, label: 'javascript:alert(1)' }), /starts like an address/)
    refused(() => defineBoard({ ...board, description: 'a\u202Eb' }), /control character/)
    refused(() => defineBoard({ ...board, model: {} as never }), /model must be a model class/)
    refused(() => defineBoard({ ...board, permission: 'admin' as never }), /permission must be/)
    refused(() => defineBoard({ ...board, icon: 'Bad Icon' }), /icon must be/)
    refused(() => defineBoard({ ...board, order: Number.NaN }), /order must be a number/)
    refused(() => defineBoard({ ...board, title: 'a b' }), /title must be a column name/)
    refused(() => defineBoard({ ...board, groupBy: '1x' }), /groupBy must be a column name/)
    for (const name of ['__proto__', 'constructor', 'prototype'])
      refused(
        () => defineBoard({ ...board, groupBy: name }),
        /not __proto__, constructor or prototype/,
      )
    refused(() => defineBoard({ ...board, fields: 'title' as never }), /list of column names/)
    refused(
      () =>
        defineBoard({
          ...board,
          fields: Array.from({ length: LIMITS.fields + 1 }, (_, i) => `f${i}`),
        }),
      /at most 6/,
    )
    refused(() => defineBoard({ ...board, fields: ['title', 'title'] }), /twice/)
    refused(() => defineBoard({ ...board, pageSize: 0 }), /pageSize must be a whole number/)
    refused(() => defineBoard({ ...board, pageSize: 101 }), /pageSize/)
    refused(() => defineBoard({ ...board, extra: true } as never), /"extra" is not an option/)
  })

  test('refuses bad lanes and sorts, and sort together with position', () => {
    refused(() => defineBoard({ ...board, lanes: [] }), /lanes is empty/)
    refused(() => defineBoard({ ...board, lanes: 'todo' as never }), /lanes must be a list/)
    refused(() => defineBoard({ ...board, lanes: [''] }), /every lane must be/)
    refused(() => defineBoard({ ...board, lanes: ['a', 'a'] }), /twice/)
    refused(() => defineBoard({ ...board, lanes: { a: '' } }), /must be non-empty text/)
    refused(
      () => defineBoard({ ...board, lanes: Array.from({ length: 21 }, (_, i) => `l${i}`) }),
      /at most 20/,
    )
    refused(() => defineBoard({ ...board, sort: [] }), /sort must list 1 to 3/)
    refused(() => defineBoard({ ...board, sort: [1] as never }), /sort\[0\] must be a column name/)
    refused(() => defineBoard({ ...board, sort: ['a', '-a'] }), /twice/)
    refused(
      () => defineBoard({ ...board, sort: ['title'], position: 'position' }),
      /sort and position exclude each other/,
    )
  })
})

describe('defineCalendar', () => {
  test('defaults and every option', () => {
    expect(defineCalendar(calendar)).toMatchObject({
      kind: 'calendar',
      icon: 'calendar',
      start: 'starts_at',
      end: null,
      views: ['month', 'week'],
      weekStartsOn: 1,
      slotMinutes: 30,
      pageSize: 100,
      maxEvents: 500,
    })
    expect(
      defineCalendar({
        ...calendar,
        end: 'ends_at',
        views: ['week'],
        weekStartsOn: 0,
        slotMinutes: 15,
        pageSize: 10,
        maxEvents: 1000,
      }),
    ).toMatchObject({ end: 'ends_at', views: ['week'], weekStartsOn: 0, slotMinutes: 15 })
  })

  test('refuses wrong views, week starts, slots, caps and an end equal to the start', () => {
    refused(() => defineCalendar({ ...calendar, end: 'starts_at' }), /end must be another column/)
    refused(() => defineCalendar({ ...calendar, views: [] }), /views must list/)
    refused(() => defineCalendar({ ...calendar, views: ['day'] as never }), /views must list/)
    refused(() => defineCalendar({ ...calendar, views: ['week', 'week'] }), /views must list/)
    refused(() => defineCalendar({ ...calendar, weekStartsOn: 2 as never }), /weekStartsOn/)
    refused(() => defineCalendar({ ...calendar, slotMinutes: 20 as never }), /slotMinutes/)
    refused(() => defineCalendar({ ...calendar, maxEvents: 1001 }), /maxEvents/)
    refused(
      () => defineCalendar({ ...calendar, groupBy: 'x' } as never),
      /"groupBy" is not an option/,
    )
  })
})

describe('isInertLabel', () => {
  test('plain text passes, addresses and controls do not', () => {
    expect(isInertLabel('In progress')).toBe(true)
    expect(isInertLabel('Due 10:30')).toBe(true)
    for (const bad of ['http://x', ' mailto:a', '//host', 'a\\b', 'a\nb', 'a\u0085b', 'a\u2066b'])
      expect(isInertLabel(bad), bad).toBe(false)
  })

  test('property: anything with a control character is refused', () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 0, max: 0x1f }), fc.string(), (a, code, b) => {
        expect(isInertLabel(`${a}${String.fromCharCode(code)}${b}`)).toBe(false)
      }),
    )
  })
})
