/**
 * A switched-off view is logged once through the framework logger, and never printed by the
 * package itself (ADR-0022: the framework's console channel shows logs locally).
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { reportInvalidView, SWITCHED_OFF } from '../src/report.ts'
import { MemoryLogger } from './support/app.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('reportInvalidView', () => {
  const report = { view: 'pipeline', source: 'app/views/index.ts:4', problem: 'groupBy is wrong.' }

  test('logs the view, its source and the problem with the effect, and prints nothing', () => {
    const logger = new MemoryLogger()
    const print = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    reportInvalidView(report, logger)
    expect(logger.entries).toEqual([
      {
        level: 'error',
        message: 'resource_views.view_invalid',
        fields: {
          view: 'pipeline',
          source: 'app/views/index.ts:4',
          detail: `groupBy is wrong. ${SWITCHED_OFF}`,
        },
      },
    ])
    expect(print).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
  })

  test('works without a logger and without a source', () => {
    expect(() => reportInvalidView({ ...report, source: null }, undefined)).not.toThrow()
    const logger = new MemoryLogger()
    reportInvalidView({ ...report, source: null }, logger)
    expect(logger.entries[0]?.fields).not.toHaveProperty('source')
  })
})
