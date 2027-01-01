/**
 * Shared test setup: a real booted v2 `Application` with the resource-views provider, the
 * framework's real CRUD API (`Route.apiResource` + `ResourceController`) and a real database
 * (SQLite through `node:sqlite`, or PGlite: real PostgreSQL in WebAssembly). The migrations are
 * replayed through the framework's migration sandbox and run with its real migrator, so the
 * tenancy variant gets the framework's own tenant columns (and, on PostgreSQL, row-level security).
 *
 * Tables:
 * - `tasks`: a board (enum `status`, integer `position`, a hidden `secret_note`, a non-fillable
 *   `owner_id` that decides who may see and move a task);
 * - `visits`: a calendar over timestamps (`starts_at`, nullable `ends_at`);
 * - `holidays`: a calendar over dates (`day`);
 * - `site_visits`: a two-word table;
 * - `notes`: served by the framework's generated controller with no app policy (admins only).
 *
 * The model catalog is the framework's real one (v2 `Application`, framework 0.6): it answers with
 * the policy each served table's controller resolves.
 */
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import {
  Application,
  type AuthUser,
  DatabaseConnectionToken,
  defineConfig,
  defineRoutes,
  type HttpContext,
  type Middleware,
  ModelCatalogToken,
  type Next,
  type Policy,
  PolicyRegistryToken,
  ResourceController,
  Route,
  resourceController,
  ServiceProvider,
} from '@strutvane/framework'
import {
  type Actor,
  type Decision,
  HTTP_HOOKS,
  type HttpRequestHookPayload,
  type LogFields,
  type Logger,
  type LogLevel,
  type PermissionProvider,
  type QueryFilter,
} from '@strutvane/framework/contracts'
import {
  HooksToken,
  LoggerToken,
  PermissionProviderToken,
  type Provider,
} from '@strutvane/framework/core'
import {
  Connection,
  Model,
  type ModelClass,
  pgliteDriver,
  registerSchema,
  replayInSandbox,
  runMigrations,
  runWithoutTenant,
  sql,
  sqliteDriver,
  unsafeRaw,
} from '@strutvane/framework/database'
import { afterEach } from 'vitest'
import './tables.ts'
import type { ResourceView } from '../../src/define.ts'
import { createResourceViewsProvider } from '../../src/provider.ts'

/** A generated 32-byte key (never a fixed test value). */
export const APP_KEY: string = `base64:${randomBytes(32).toString('base64')}`

/** Tenant ids (the framework requires UUIDs). */
export const TENANT_A = '0193f1c0-0000-7000-8000-00000000000a'
export const TENANT_B = '0193f1c0-0000-7000-8000-00000000000b'

/** A logger that keeps every entry. */
export class MemoryLogger implements Logger {
  readonly entries: { level: LogLevel; message: string; fields: LogFields | undefined }[] = []
  trace(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'trace', message, fields })
  }
  debug(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'debug', message, fields })
  }
  info(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'info', message, fields })
  }
  warn(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'warn', message, fields })
  }
  error(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'error', message, fields })
  }
  fatal(message: string, fields?: LogFields): void {
    this.entries.push({ level: 'fatal', message, fields })
  }
  child(): Logger {
    return this
  }
  isLevelEnabled(): boolean {
    return true
  }
  async flush(): Promise<void> {}
  /** Messages at one level. */
  messages(level: LogLevel): string[] {
    return this.entries.filter((entry) => entry.level === level).map((entry) => entry.message)
  }
}

const temps: string[] = []
const cleanups: (() => Promise<void>)[] = []

/** A fresh temp folder, removed after the test. */
export function tempDir(prefix = 'resource-views-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  temps.push(dir)
  return dir
}

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup().catch(() => undefined)
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

/** An actor; `tenantId` becomes the request's tenant (the test hook below). */
export function actor(id: string, roles: readonly string[] = [], tenantId?: string): Actor {
  return {
    id,
    type: 'user',
    roles: [...roles],
    attrs: {},
    ...(tenantId === undefined ? {} : { tenantId }),
  } as Actor
}

const taskOptions = { fillable: ['title', 'status', 'position'], hidden: ['secret_note'] } as const
const TaskModel: ModelClass<'tasks', typeof taskOptions> = Model('tasks', taskOptions)
/** Tasks: a board. `owner_id` is not fillable, `secret_note` is hidden. */
export class Task extends TaskModel {}

// `*_at` names are privilege-like to the framework: writable only with allowSensitive.
const visitOptions = {
  fillable: ['title', 'starts_at', 'ends_at'],
  allowSensitive: ['starts_at', 'ends_at'],
} as const
const VisitModel: ModelClass<'visits', typeof visitOptions> = Model('visits', visitOptions)
/** Visits: a calendar over timestamps. */
export class Visit extends VisitModel {}

const holidayOptions = { fillable: ['name', 'day'] } as const
const HolidayModel: ModelClass<'holidays', typeof holidayOptions> = Model(
  'holidays',
  holidayOptions,
)
/** Holidays: a calendar over dates. */
export class Holiday extends HolidayModel {}

const siteVisitOptions = { fillable: ['title', 'day'] } as const
const SiteVisitModel: ModelClass<'site_visits', typeof siteVisitOptions> = Model(
  'site_visits',
  siteVisitOptions,
)
/** A two-word table: its CRUD permission type is `siteVisit`. */
export class SiteVisit extends SiteVisitModel {}

const lockedOptions = { fillable: ['title'] } as const
const LockedModel: ModelClass<'tasks', typeof lockedOptions> = Model('tasks', lockedOptions)
/** The tasks table with `status` NOT fillable: a board on it must be refused. */
export class LockedTask extends LockedModel {}

const noteOptions = { fillable: ['title', 'status'] } as const
const NoteModel: ModelClass<'notes', typeof noteOptions> = Model('notes', noteOptions)
/**
 * Notes: served by the framework's generated controller (`resourceController`) with no policy of
 * the app's own, so the API serves it to admins only (the generated fallback policy).
 */
export class Note extends NoteModel {}

/**
 * A `role:<name>` route gate, as apps write it: refuses anyone without one of the roles. The
 * framework treats any `role` middleware as a route gate (admins only in the model catalog).
 */
class EnsureRole implements Middleware {
  async handle(ctx: HttpContext, next: Next, ...roles: string[]): Promise<Response> {
    const user = ctx.user
    const held: readonly unknown[] = user !== null && Array.isArray(user.roles) ? user.roles : []
    return roles.some((role) => held.includes(role))
      ? next()
      : ctx.json({ type: 'about:blank', title: 'Forbidden', status: 403 }, 403)
  }
}

class TaskController extends ResourceController<typeof Task> {
  protected readonly model = Task
}
class VisitController extends ResourceController<typeof Visit> {
  protected readonly model = Visit
}
class HolidayController extends ResourceController<typeof Holiday> {
  protected readonly model = Holiday
}
class SiteVisitController extends ResourceController<typeof SiteVisit> {
  protected readonly model = SiteVisit
}

function has(user: AuthUser | null, role: string): boolean {
  return user !== null && Array.isArray(user.roles) && user.roles.includes(role)
}

/**
 * Tasks and visits: admins see and change everything; others see their own rows and change them
 * unless they have the `readonly` role. An actor with the `unlisted` role may not list them at
 * all (an app policy refusing someone the PermissionProvider would allow). Holidays: every
 * signed-in user.
 */
function ownedPolicy(): Policy<{ readonly owner_id?: unknown }> {
  return {
    before: (user) => (has(user, 'admin') ? true : undefined),
    viewAny: (user) => user !== null && !has(user, 'unlisted'),
    view: (user, row) => user !== null && row.owner_id === String(user.id),
    viewScope: (user) =>
      user === null ? false : [{ column: 'owner_id', equals: String(user.id) }],
    update: (user, row) =>
      user !== null && row.owner_id === String(user.id) && !has(user, 'readonly'),
  }
}

const TASK_POLICY = ownedPolicy()
const VISIT_POLICY = ownedPolicy()

const openPolicy: Policy<unknown> = {
  viewAny: (user) => user !== null,
  view: (user) => user !== null,
  viewScope: (user) => user !== null,
  update: (user) => user !== null,
}

/**
 * A deny-by-default PermissionProvider: `granted` lists the permissions `can` allows (`*` for
 * all); rows are left to the policies.
 */
export function permissions(granted: readonly string[] = ['*']): PermissionProvider {
  const allowed = (action: string): boolean => granted.includes('*') || granted.includes(action)
  return {
    async can(_actor: Actor | null, action: string): Promise<Decision> {
      const ok = allowed(action)
      return { allowed: ok, reason: ok ? 'allow:test' : 'default-deny' }
    },
    async filterFor(_actor: Actor | null, action: string): Promise<QueryFilter> {
      return allowed(action) ? { op: 'true' } : { op: 'false' }
    },
  }
}

const APP_TABLES = (tenancy: boolean): string => {
  const tenant = tenancy ? '      t.tenant()\n' : ''
  return `import { migration } from '@strutvane/framework/schema'
export default migration({
  up(schema) {
    schema.create('tasks', (t) => {
      t.id()
${tenant}      t.string('title')
      t.enum('status', ['todo', 'doing', 'done']).default('todo')
      t.integer('position').default(0)
      t.string('owner_id').nullable()
      t.text('secret_note').nullable()
      t.timestamps()
    })
    schema.create('visits', (t) => {
      t.id()
${tenant}      t.string('title')
      t.timestamp('starts_at')
      t.timestamp('ends_at').nullable()
      t.string('owner_id').nullable()
      t.timestamps()
    })
    schema.create('holidays', (t) => {
      t.id()
${tenant}      t.string('name')
      t.date('day')
    })
    schema.create('site_visits', (t) => {
      t.id()
${tenant}      t.string('title')
      t.date('day')
    })
    schema.create('notes', (t) => {
      t.id()
${tenant}      t.string('title')
      t.enum('status', ['open', 'closed']).default('open')
    })
  },
  down(schema) {
    schema.dropIfExists('notes')
    schema.dropIfExists('site_visits')
    schema.dropIfExists('holidays')
    schema.dropIfExists('visits')
    schema.dropIfExists('tasks')
  },
})
`
}

type Replay = Awaited<ReturnType<typeof replayInSandbox>>
const replays = new Map<boolean, Promise<Replay>>()

/** The replayed migrations for a variant (the sandbox runs once per variant per test file). */
function replayFor(tenancy: boolean): Promise<Replay> {
  let found = replays.get(tenancy)
  if (found === undefined) {
    found = (async () => {
      const dir = mkdtempSync(join(tmpdir(), 'resource-views-migrations-'))
      writeFileSync(join(dir, '2026_01_01_000000_create_app_tables.ts'), APP_TABLES(tenancy))
      try {
        // 60 s: on a loaded machine the sandbox child alone can take longer than the default.
        return await replayInSandbox(dir, { timeoutMs: 60_000 })
      } finally {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
      }
    })()
    replays.set(tenancy, found)
  }
  return found
}

/**
 * Register the test schema with the ORM (for unit tests that only need `Model.metadata()`).
 *
 * @example
 * await useTestSchema()
 */
export async function useTestSchema(tenancy = false): Promise<void> {
  const replay = await replayFor(tenancy)
  registerSchema({
    version: 1,
    tables: Object.fromEntries(replay.state.tables.map((table) => [table.name, table])),
  })
}

/** Database engines the suites run on. */
export type EngineName = 'sqlite' | 'pglite'
export const ENGINES: readonly EngineName[] = ['sqlite', 'pglite']

/** Options for {@link viewsApp}. */
export interface ViewsAppOptions {
  readonly engine?: EngineName
  readonly tenancy?: boolean
  readonly views?: readonly ResourceView[]
  /** `config/resource-views.ts`; `null` (default): none. */
  readonly settings?: Readonly<Record<string, unknown>> | null
  /** The PermissionProvider's grants; `null`: no provider bound. Default: everything. */
  readonly granted?: readonly string[] | null
  /**
   * PGlite only: after migrating, run as a NOSUPERUSER NOBYPASSRLS role, so PostgreSQL's
   * row-level-security policies apply (the default PGlite user is a superuser, which bypasses them).
   */
  readonly runtimeRole?: boolean
  /** Extra providers (after the views provider). */
  readonly providers?: readonly Provider[]
  /**
   * Route middleware in front of every action of a served resource, by resource name
   * (`{ tasks: ['can:manage-tasks'] }`). The ability `manage-tasks` (admins) and the alias `role`
   * are defined. A route gate makes the framework's model catalog answer `undefined` for the table
   * (the API serves it to admins only through the route, so no policy can speak for it).
   */
  readonly gates?: Readonly<Partial<Record<ServedResource, readonly string[]>>>
  /**
   * Model classes the app registers in the real model catalog in a provider's `register()`
   * (`[LockedTask]`: a second class for `tasks`, so the catalog answers neither).
   */
  readonly catalogModels?: readonly (typeof LockedTask)[]
}

/** The resources the test app serves through its CRUD API. */
export type ServedResource = 'tasks' | 'visits' | 'holidays' | 'site_visits' | 'notes'

/** What {@link viewsApp} returns. */
export interface ViewsApp {
  readonly app: Application
  readonly logger: MemoryLogger
  readonly connection: Connection
  /** Call the app as `actor` (anonymous by default) and parse JSON. */
  json(
    method: string,
    path: string,
    init?: { readonly actor?: Actor | null; readonly body?: unknown },
  ): Promise<{ status: number; body: Record<string, unknown> }>
  /** Insert rows directly (test setup, outside the API and any tenant). */
  insert(table: string, rows: readonly Readonly<Record<string, unknown>>[]): Promise<void>
  /** Read rows directly (test inspection). */
  rows(table: string): Promise<Record<string, unknown>[]>
}

/** A real Application with the resource-views provider and the CRUD API, booted. */
export async function viewsApp(options: ViewsAppOptions = {}): Promise<ViewsApp> {
  const tenancy = options.tenancy ?? false
  const engine = options.engine ?? 'sqlite'
  const basePath = tempDir('resource-views-app-')
  mkdirSync(join(basePath, 'storage', 'framework'), { recursive: true })
  mkdirSync(join(basePath, 'storage', 'logs'), { recursive: true })
  const replay = await replayFor(tenancy)
  const connection =
    engine === 'sqlite'
      ? new Connection(sqliteDriver(':memory:'))
      : new Connection(pgliteDriver(await PGlite.create()))
  cleanups.push(() => connection.close())
  await runMigrations(connection, replay)
  if (options.runtimeRole === true && engine === 'pglite')
    await runWithoutTenant('test setup', async () => {
      await connection.run(sql`CREATE ROLE app_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS`)
      await connection.run(sql`GRANT USAGE ON SCHEMA public TO app_runtime`)
      await connection.run(
        sql`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime`,
      )
      await connection.run(
        sql`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime`,
      )
      await connection.run(sql`SET ROLE app_runtime`)
    })
  registerSchema({
    version: 1,
    tables: Object.fromEntries(replay.state.tables.map((table) => [table.name, table])),
  })
  const granted = options.granted === undefined ? ['*'] : options.granted
  class TestProvider extends ServiceProvider {
    override boot(app: Application): void {
      // The auth package's job in a real app: the actor's tenant becomes the request's tenant.
      app.make(HooksToken).on(
        HTTP_HOOKS.request,
        (payload) => {
          const p = payload as HttpRequestHookPayload
          const tenantId = (p.actor as { tenantId?: string } | null)?.tenantId
          if (tenantId === undefined) return undefined
          return { ...p, tenant: { id: tenantId } } as HttpRequestHookPayload
        },
        { name: 'test.tenant' },
      )
      const registry = app.make(PolicyRegistryToken)
      registry.register(Task, TASK_POLICY)
      registry.register(Visit, VISIT_POLICY)
      registry.register(Holiday, openPolicy)
      registry.register(SiteVisit, openPolicy)
    }
  }
  const catalogModels = options.catalogModels ?? []
  class CatalogProvider extends ServiceProvider {
    override register(app: Application): void {
      // App code's way to add a class to the model catalog (framework 0.6, RFC-0029 §6).
      for (const model of catalogModels) app.make(ModelCatalogToken).register(model)
    }
  }
  const gates = options.gates ?? {}
  const served = <T extends { middleware(...references: string[]): T }>(
    name: ServedResource,
    routes: T,
  ): T => {
    const references = gates[name] ?? []
    return references.length === 0 ? routes : routes.middleware(...references)
  }
  const asRuntime = options.runtimeRole === true && engine === 'pglite'
  /** Test setup and inspection run as the owner: RLS would hide or refuse other tenants' rows. */
  const asOwner = async <T>(work: () => Promise<T>): Promise<T> => {
    if (!asRuntime) return work()
    await connection.run(sql`RESET ROLE`)
    try {
      return await work()
    } finally {
      await connection.run(sql`SET ROLE app_runtime`)
    }
  }
  const settings = options.settings ?? null
  const app = Application.configure({
    basePath,
    env: { APP_ENV: 'testing', APP_KEY, APP_URL: 'http://localhost' },
  })
    .withConfig({
      app: defineConfig(() => ({
        name: 'views',
        env: 'testing',
        debug: false,
        url: 'http://localhost',
        key: APP_KEY,
      })),
      tenancy: defineConfig(() => ({ enabled: tenancy, column: 'tenant_id' })),
      ...(settings === null ? {} : { resourceViews: defineConfig(() => settings) }),
    })
    .withProviders([
      createResourceViewsProvider({ views: options.views ?? [] }),
      TestProvider,
      CatalogProvider,
      ...(options.providers ?? []),
    ])
    .withRouting({
      api: defineRoutes([
        served('tasks', Route.apiResource('tasks', TaskController)),
        served('visits', Route.apiResource('visits', VisitController)),
        served('holidays', Route.apiResource('holidays', HolidayController)),
        served('site_visits', Route.apiResource('site_visits', SiteVisitController)),
        served('notes', Route.apiResource('notes', resourceController(Note))),
      ]),
    })
    .withMiddleware((middleware) => {
      middleware.rateLimiter('api', { maxAttempts: 100_000, decaySeconds: 60 })
      middleware.alias({ role: EnsureRole })
      middleware.defineAbility('manage-tasks', (user) => has(user, 'admin'))
    })
    .create()
  const logger = new MemoryLogger()
  app.container.value(LoggerToken, logger)
  app.container.value(DatabaseConnectionToken, connection)
  if (granted !== null) app.container.value(PermissionProviderToken, permissions(granted))
  await app.boot()
  cleanups.push(() => app.shutdown().then(() => undefined))
  return {
    app,
    logger,
    connection,
    async json(method, path, init = {}) {
      const { actor: who = null, body } = init
      const response = await app.handle(
        new Request(`http://localhost${path}`, {
          method,
          ...(body === undefined
            ? {}
            : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
        }),
        { testing: { withoutCsrf: true, ...(who === null ? {} : { actor: who }) } },
      )
      const text = await response.text()
      return {
        status: response.status,
        body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>),
      }
    },
    async insert(table, rows) {
      await runWithoutTenant('test setup', () =>
        asOwner(async () => {
          for (const row of rows) {
            const columns = Object.keys(row)
            const names = sql.join(
              columns.map((name) => sql.id(name)),
              ', ',
            )
            const values = sql.join(
              columns.map((name) => sql`${row[name] ?? null}`),
              ', ',
            )
            await connection.run(
              unsafeRaw(
                'test setup',
                sql`INSERT INTO ${sql.id(table)} (${names}) VALUES (${values})`,
              ),
            )
          }
        }),
      )
    },
    async rows(table) {
      const result = await runWithoutTenant('test inspection', () =>
        asOwner(() =>
          connection.run(
            unsafeRaw('test inspection', sql`SELECT * FROM ${sql.id(table)} ORDER BY "id"`),
          ),
        ),
      )
      return result.rows.map((row) => ({ ...row }))
    },
  }
}
