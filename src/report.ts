/**
 * Reporting a view that is switched off (RFC-0037 §4.2): once, through the framework logger only
 * (ADR-0022), as `resource_views.view_invalid` at error level, with the view, the file and line it
 * was defined at, the reason and how to fix it. With `APP_ENV=local` the framework's console
 * channel shows it in the terminal, so the package itself never writes to the console.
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
export const SWITCHED_OFF =
  'This view is switched off (no screen) until it is fixed; the app and every other view keep working.'

/**
 * Log a switched-off view.
 *
 * @example
 * reportInvalidView({ view: 'pipeline', source: null, problem: 'groupBy … is not an enum' }, logger)
 */
export function reportInvalidView(report: ViewReport, logger: Logger | undefined): void {
  logger?.error('resource_views.view_invalid', {
    view: report.view,
    ...(report.source === null ? {} : { source: report.source }),
    detail: `${report.problem} ${SWITCHED_OFF}`,
  })
}
