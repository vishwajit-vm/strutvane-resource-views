/**
 * Reporting a view that is switched off at boot (RFC-0037 §4.2): once to the framework logger
 * (`resource_views.view_invalid`, error level, with the view, the file and line it was defined
 * at, and the reason), and, with `APP_ENV=local`, also framed on the terminal, where a developer
 * who just ran `node strut dev` will see it. This is the one file that writes to the console
 * (package.json `strutvane.allowConsole`).
 *
 * @module
 */
import type { Logger } from '@strutvane/framework/contracts'

/** One switched-off view. */
export interface ViewReport {
  readonly view: string
  /** `file:line` of the definition, when known. */
  readonly source: string | null
  /** Why it is off and how to fix it. */
  readonly problem: string
}

/** What the reader is told happens to the view. */
const EFFECT =
  'This view is switched off (no screen) until it is fixed; the app and every other view keep working.'

/**
 * The framed terminal text of a report.
 *
 * @example
 * frame({ view: 'pipeline', source: 'app/views/pipeline.ts:4', problem: '…' })
 */
export function frame(report: ViewReport): string {
  const lines = [
    `resource view "${report.view}"${report.source === null ? '' : ` (${report.source})`}`,
    report.problem,
    EFFECT,
  ]
  const rule = '-'.repeat(72)
  return `${rule}\n${lines.join('\n')}\n${rule}`
}

/**
 * Log a switched-off view, and print it framed when the app runs locally.
 *
 * @example
 * reportInvalidView({ view: 'pipeline', source: null, problem: 'groupBy … is not an enum' }, logger, true)
 */
export function reportInvalidView(
  report: ViewReport,
  logger: Logger | undefined,
  local: boolean,
): void {
  logger?.error('resource_views.view_invalid', {
    view: report.view,
    ...(report.source === null ? {} : { source: report.source }),
    detail: `${report.problem} ${EFFECT}`,
  })
  if (local) console.error(frame(report))
}
