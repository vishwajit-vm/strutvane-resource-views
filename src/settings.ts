/**
 * `config/resource-views.ts` (config key `resourceViews`), validated strictly: an unknown key or
 * a wrong value stops the boot, naming it, because a typo must never be ignored silently.
 *
 * Views are not settings: they hold model classes (code), so they live in `app/views/index.ts`
 * and reach the provider directly, never through config, which may be cached as JSON.
 *
 * @module
 */
import { isInertLabel } from './define.ts'
import { ResourceViewsConfigError } from './errors.ts'

/** The settings, all optional. */
export interface ResourceViewsSettings {
  /** Register the screens at all. Default `true`. */
  readonly enabled?: boolean
  /** Where `@strutvane/ui` shows the views: `<uiPath>/<name>`. Default `/views`. */
  readonly uiPath?: string
  /** Show each view in the sidebar. Default `true` (`false`: reachable by link only). */
  readonly navigation?: boolean
  /** Sidebar group heading (at most 40 characters are shown). Default `Views`, from the catalog. */
  readonly navigationGroup?: string
}

/** The settings with every default applied. */
export interface ResolvedSettings {
  readonly enabled: boolean
  readonly uiPath: string
  readonly navigation: boolean
  readonly navigationGroup: string | null
}

/** The config key the installer registers `config/resource-views.ts` under. */
export const CONFIG_KEY = 'resourceViews'

/** Where the screens live unless `uiPath` says otherwise. */
export const DEFAULT_UI_PATH = '/views'

/** An in-app path: one leading `/`, plain segments, no trailing `/`. */
const UI_PATH = /^(?:\/[A-Za-z0-9_-]{1,40}){1,4}$/

const KEYS: ReadonlySet<string> = new Set(['enabled', 'uiPath', 'navigation', 'navigationGroup'])

function fail(key: string, problem: string): never {
  throw new ResourceViewsConfigError(`config/resource-views.ts: ${key} ${problem}`)
}

/**
 * Validate the raw settings (`config('resource-views')`, or `undefined` without the file).
 *
 * @throws ResourceViewsConfigError on an unknown key or an invalid value
 *
 * @example
 * readSettings({ uiPath: '/boards' }).uiPath // '/boards'
 */
export function readSettings(raw: unknown): ResolvedSettings {
  if (raw === undefined || raw === null)
    return { enabled: true, uiPath: DEFAULT_UI_PATH, navigation: true, navigationGroup: null }
  if (typeof raw !== 'object' || Array.isArray(raw))
    throw new ResourceViewsConfigError(
      'config/resource-views.ts must export an object (defineConfig(() => ({ … }))).',
    )
  for (const key of Object.keys(raw))
    if (!KEYS.has(key)) fail(`"${key}"`, `is not a setting. Use one of: ${[...KEYS].join(', ')}.`)
  const enabled: unknown = Reflect.get(raw, 'enabled') ?? true
  if (typeof enabled !== 'boolean') fail('enabled', 'must be true or false.')
  const uiPath: unknown = Reflect.get(raw, 'uiPath') ?? DEFAULT_UI_PATH
  if (typeof uiPath !== 'string' || !UI_PATH.test(uiPath))
    fail('uiPath', "must be an in-app path such as '/views' (letters, digits, _ and -).")
  const navigation: unknown = Reflect.get(raw, 'navigation') ?? true
  if (typeof navigation !== 'boolean') fail('navigation', 'must be true or false.')
  const group: unknown = Reflect.get(raw, 'navigationGroup')
  if (group !== undefined && (typeof group !== 'string' || group.trim() === ''))
    fail('navigationGroup', 'must be non-empty text.')
  if (typeof group === 'string' && !isInertLabel(group))
    fail(
      'navigationGroup',
      'must be plain text: no control character or backslash, and no "word:" or "//" start.',
    )
  return {
    enabled,
    uiPath,
    navigation,
    navigationGroup: typeof group === 'string' ? group : null,
  }
}
