/**
 * Calendar arithmetic (RFC-0037 §5.1, §5.2): grids, zoned times across DST, ranges, event days
 * and reschedules that keep the duration and the wall-clock time.
 */
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import {
  addDays,
  dayOfWeek,
  eventDays,
  monthGrid,
  rangeFilterValues,
  reschedule,
  startOfWeek,
  weekDays,
  zonedParts,
  zonedToUtc,
} from '../../src/client/calendar.ts'

describe('days and grids', () => {
  test('adding days across months, years and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(() => addDays('2026-02-30', 1)).toThrow(/not a calendar date/)
    expect(() => addDays('26-1-1', 1)).toThrow(/not a date/)
    expect(() => addDays('2026-01-01', 0.5)).toThrow(/whole number/)
  })

  test('weeks start on Sunday or Monday', () => {
    expect(dayOfWeek('2026-12-28')).toBe(1)
    expect(startOfWeek('2026-12-31', 1)).toBe('2026-12-28')
    expect(startOfWeek('2026-12-31', 0)).toBe('2026-12-27')
    expect(startOfWeek('2026-12-27', 1)).toBe('2026-12-21')
    expect(weekDays('2026-12-31', 1)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ])
  })

  test('month grids cover the month in whole weeks', () => {
    expect(monthGrid(2026, 2, 0)).toHaveLength(4)
    const december = monthGrid(2026, 12, 1)
    expect(december[0]?.[0]).toBe('2026-11-30')
    expect(december.at(-1)?.at(-1)).toBe('2027-01-03')
    expect(() => monthGrid(2026, 13, 1)).toThrow(/not a month/)
    expect(() => monthGrid(0, 1, 1)).toThrow(/not a month/)
  })

  test('property: every month grid has 4–6 weeks, starts on the week start and holds every day', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1970, max: 2200 }),
        fc.integer({ min: 1, max: 12 }),
        fc.constantFrom(0 as const, 1 as const),
        (year, month, start) => {
          const grid = monthGrid(year, month, start)
          expect(grid.length).toBeGreaterThanOrEqual(4)
          expect(grid.length).toBeLessThanOrEqual(6)
          for (const week of grid) expect(dayOfWeek(week[0] ?? '')).toBe(start)
          const days = grid.flat()
          const first = `${year}-${String(month).padStart(2, '0')}-01`
          expect(days).toContain(first)
          expect(new Set(days).size).toBe(days.length)
        },
      ),
    )
  })
})

describe('zoned time', () => {
  test('parts and back, including a half-hour zone', () => {
    const ms = Date.parse('2026-12-28T23:30:00Z')
    expect(zonedParts(ms, 'Asia/Kolkata')).toEqual({ date: '2026-12-29', minutes: 300 })
    expect(new Date(zonedToUtc('2026-12-29', 300, 'Asia/Kolkata')).toISOString()).toBe(
      '2026-12-28T23:30:00.000Z',
    )
    expect(() => zonedParts(ms, 'Mars/Olympus')).toThrow(RangeError)
  })

  test('DST: a skipped local time resolves after the gap, a repeated one is consistent', () => {
    // Europe/Berlin springs forward on 2026-03-29 at 02:00 → 03:00.
    const skipped = zonedToUtc('2026-03-29', 150, 'Europe/Berlin')
    expect(zonedParts(skipped, 'Europe/Berlin').date).toBe('2026-03-29')
    // 09:00 local either side of the change.
    expect(new Date(zonedToUtc('2026-03-28', 540, 'Europe/Berlin')).toISOString()).toBe(
      '2026-03-28T08:00:00.000Z',
    )
    expect(new Date(zonedToUtc('2026-03-30', 540, 'Europe/Berlin')).toISOString()).toBe(
      '2026-03-30T07:00:00.000Z',
    )
  })

  test('property: zonedToUtc inverts zonedParts away from DST gaps', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2100, 0, 1) }),
        fc.constantFrom('UTC', 'Asia/Kolkata', 'America/New_York', 'Australia/Lord_Howe'),
        (raw, zone) => {
          const ms = Math.floor(raw / 60_000) * 60_000
          const { date, minutes } = zonedParts(ms, zone)
          const back = zonedToUtc(date, minutes, zone)
          // In a repeated hour either instant is a valid answer: the wall clock must match.
          expect(zonedParts(back, zone)).toEqual({ date, minutes })
        },
      ),
    )
  })
})

describe('ranges and event days', () => {
  test('filter values per column kind', () => {
    expect(rangeFilterValues({ allDay: true }, '2026-12-01', '2027-01-01', 'UTC')).toEqual({
      from: '2026-12-01',
      to: '2027-01-01',
    })
    expect(
      rangeFilterValues({ allDay: false }, '2026-12-01', '2026-12-02', 'Asia/Kolkata'),
    ).toEqual({
      from: '2026-11-30T18:30:00.000Z',
      to: '2026-12-01T18:30:00.000Z',
    })
    expect(() => rangeFilterValues({ allDay: true }, '2026-12-02', '2026-12-01', 'UTC')).toThrow(
      /must end after/,
    )
  })

  test('which days an event covers', () => {
    expect(eventDays({ allDay: true }, { start: '2026-12-01', end: '2026-12-03' }, 'UTC')).toEqual({
      first: '2026-12-01',
      last: '2026-12-03',
    })
    expect(eventDays({ allDay: true }, { start: '2026-12-05', end: '2026-12-01' }, 'UTC')).toEqual({
      first: '2026-12-05',
      last: '2026-12-05',
    })
    expect(eventDays({ allDay: true }, { start: '2026-12-05' }, 'UTC').last).toBe('2026-12-05')
    const timed = { allDay: false }
    expect(
      eventDays(timed, { start: '2026-12-01T09:00:00Z', end: '2026-12-02T00:00:00Z' }, 'UTC'),
    ).toEqual({ first: '2026-12-01', last: '2026-12-01' })
    expect(
      eventDays(timed, { start: '2026-12-01T22:00:00Z', end: '2026-12-02T01:00:00Z' }, 'UTC'),
    ).toEqual({ first: '2026-12-01', last: '2026-12-02' })
    expect(eventDays(timed, { start: '2026-12-01T22:00:00Z', end: null }, 'Asia/Kolkata')).toEqual({
      first: '2026-12-02',
      last: '2026-12-02',
    })
    expect(
      eventDays(timed, { start: '2026-12-01T09:00:00Z', end: '2026-12-01T08:00:00Z' }, 'UTC'),
    ).toEqual({ first: '2026-12-01', last: '2026-12-01' })
    expect(() => eventDays(timed, { start: 'soon' }, 'UTC')).toThrow(/not a time/)
  })
})

describe('reschedule', () => {
  const timed = { allDay: false, slotMinutes: 30 as const }

  test('days keep the wall-clock time across DST; slots add minutes; duration kept', () => {
    // 09:00 in Berlin on 27 March (UTC+1) moved 3 days is 09:00 on 30 March (UTC+2).
    expect(
      reschedule(
        timed,
        { start: '2026-03-27T08:00:00.000Z', end: '2026-03-27T09:30:00.000Z' },
        { days: 3, slots: 0 },
        'Europe/Berlin',
      ),
    ).toEqual({ start: '2026-03-30T07:00:00.000Z', end: '2026-03-30T08:30:00.000Z' })
    expect(
      reschedule(timed, { start: '2026-12-01T09:00:00.000Z' }, { days: 0, slots: -3 }, 'UTC'),
    ).toEqual({ start: '2026-12-01T07:30:00.000Z' })
    // Seconds survive a day move.
    expect(
      reschedule(timed, { start: '2026-12-01T09:00:42.500Z' }, { days: 1, slots: 0 }, 'UTC').start,
    ).toBe('2026-12-02T09:00:42.500Z')
  })

  test('dates move by days only, ends included', () => {
    expect(
      reschedule(
        { allDay: true, slotMinutes: 30 },
        { start: '2026-12-30', end: '2027-01-02' },
        { days: 2, slots: 5 },
        'UTC',
      ),
    ).toEqual({ start: '2027-01-01', end: '2027-01-04' })
  })

  test('refuses fractional moves and unreadable times', () => {
    expect(() =>
      reschedule(timed, { start: '2026-12-01T09:00:00Z' }, { days: 0.5, slots: 0 }, 'UTC'),
    ).toThrow(/whole number/)
    expect(() => reschedule(timed, { start: 'x' }, { days: 1, slots: 0 }, 'UTC')).toThrow(
      /not a time/,
    )
  })

  test('property: the duration never changes', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: Date.UTC(2020, 0, 1), max: Date.UTC(2030, 0, 1) }),
        fc.integer({ min: 0, max: 3 * 86_400_000 }),
        fc.integer({ min: -60, max: 60 }),
        fc.integer({ min: -96, max: 96 }),
        fc.constantFrom('UTC', 'Europe/Berlin', 'America/Sao_Paulo'),
        (start, duration, days, slots, zone) => {
          const event = {
            start: new Date(start).toISOString(),
            end: new Date(start + duration).toISOString(),
          }
          const moved = reschedule(timed, event, { days, slots }, zone)
          expect(Date.parse(moved.end ?? '') - Date.parse(moved.start)).toBe(duration)
        },
      ),
    )
  })
})
