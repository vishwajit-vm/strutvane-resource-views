/**
 * A switched-off view is logged once through the framework logger, and printed framed only
 * when the app runs locally.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { frame, reportInvalidView } from '../src/report.ts'
import { MemoryLogger } from './support/app.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('reportInvalidView', () => {
  const report = { view: 'pipeline', source: 'app/views/index.ts:4', problem: 'groupBy is wrong.' }

  test('logs the view, its source and the problem with the effect', () => {
    const logger = new MemoryLogger()
    const print = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    reportInvalidView(report, logger, false)
    expect(logger.entries).toEqual([
      {
        level: 'error',
        message: 'resource_views.view_invalid',
        fields: {
          view: 'pipeline',
          source: 'app/views/index.ts:4',
          detail: expect.stringContaining('groupBy is wrong. This view is switched off'),
        },
      },
    ])
    expect(print).not.toHaveBeenCalled()
  })

  test('prints a frame locally; works without a logger and without a source', () => {
    const print = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    reportInvalidView({ ...report, source: null }, undefined, true)
    expect(print).toHaveBeenCalledOnce()
    const text = String(print.mock.calls[0]?.[0])
    expect(text).toBe(frame({ ...report, source: null }))
    expect(text).toContain('resource view "pipeline"\ngroupBy is wrong.')
    expect(frame(report)).toContain('(app/views/index.ts:4)')
  })
})
