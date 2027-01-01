/**
 * The installer through the framework's real installer kit (staged, transactional writes), on a
 * skeleton-shaped app, plus the text patcher on every shape it must (and must not) edit.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { checkIdempotent, runInstaller } from '@strutvane/framework/devkit'
import { afterEach, describe, expect, test } from 'vitest'
import { addConfigKey, addProvider, removeConfigKey, removeProvider } from '../src/install/patch.ts'
import installerDefault, {
  CONFIG_TEMPLATE,
  INSTALL_PATHS,
  installer,
  NEXT_STEPS,
  PROVIDER_TEMPLATE,
  VIEWS_TEMPLATE,
} from '../src/installer.ts'

const PROVIDERS = `// The service providers that run at boot.
import type { AnyProvider } from '@strutvane/framework'
import { AppServiceProvider } from '../app/providers/app.provider.ts'

const providers: readonly AnyProvider[] = [AppServiceProvider]

export default providers
`

const CONFIG_INDEX = `import type { ConfigFiles } from '@strutvane/framework'
import app from './app.ts'
import cache from './cache.ts'

export default { app, cache } satisfies ConfigFiles
`

const temps: string[] = []
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

function skeleton(): string {
  const root = mkdtempSync(join(tmpdir(), 'resource-views-install-'))
  temps.push(root)
  mkdirSync(join(root, 'bootstrap'), { recursive: true })
  mkdirSync(join(root, 'config'), { recursive: true })
  mkdirSync(join(root, 'app', 'models'), { recursive: true })
  writeFileSync(join(root, 'bootstrap', 'providers.ts'), PROVIDERS)
  writeFileSync(join(root, 'config', 'index.ts'), CONFIG_INDEX)
  writeFileSync(join(root, '.env'), 'APP_NAME=Crm\n')
  writeFileSync(join(root, '.env.example'), 'APP_NAME=\n')
  writeFileSync(join(root, 'package.json'), '{ "name": "crm", "private": true }\n')
  return root
}

const read = (root: string, path: string): string => readFileSync(join(root, path), 'utf8')

function messages(
  result: { messages: readonly { level: string; message: string }[] },
  level: string,
): string {
  return result.messages
    .filter((message) => message.level === level)
    .map((message) => message.message)
    .join('\n')
}

describe('installer', () => {
  test('writes config, views and provider, and registers provider and config', async () => {
    const root = skeleton()
    const result = await runInstaller(installer, { projectRoot: root })
    expect(result.committed).toBe(true)
    expect(read(root, INSTALL_PATHS.config)).toBe(CONFIG_TEMPLATE)
    expect(read(root, INSTALL_PATHS.views)).toBe(VIEWS_TEMPLATE)
    expect(read(root, INSTALL_PATHS.provider)).toBe(PROVIDER_TEMPLATE)
    expect(read(root, 'bootstrap/providers.ts')).toContain(
      "import resourceViewsProvider from '../app/providers/resource-views.provider.ts'",
    )
    expect(read(root, 'bootstrap/providers.ts')).toContain(
      '[AppServiceProvider, resourceViewsProvider]',
    )
    expect(read(root, 'config/index.ts')).toContain(
      "import resourceViews from './resource-views.ts'",
    )
    expect(read(root, 'config/index.ts')).toContain('{ app, cache, resourceViews }')
    // No .env keys: the views have no settings of their own there.
    expect(read(root, '.env')).toBe('APP_NAME=Crm\n')
    expect(read(root, '.env.example')).toBe('APP_NAME=\n')
    expect(messages(result, 'info')).toContain(NEXT_STEPS)
    expect(installerDefault).toBe(installer)
  })

  test('the generated views file and provider load and give an empty, working provider', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'resource-views-templates-'))
    temps.push(dir)
    const src = pathToFileURL(resolve('src')).href
    mkdirSync(join(dir, 'views'))
    mkdirSync(join(dir, 'providers'))
    writeFileSync(
      join(dir, 'views', 'index.ts'),
      VIEWS_TEMPLATE.replace("'@strutvane/resource-views'", `'${src}/index.ts'`),
    )
    writeFileSync(
      join(dir, 'providers', 'resource-views.provider.ts'),
      PROVIDER_TEMPLATE.replace("'@strutvane/resource-views/provider'", `'${src}/provider.ts'`),
    )
    const views = (await import(pathToFileURL(join(dir, 'views', 'index.ts')).href)) as {
      views: unknown
    }
    expect(views.views).toEqual([])
    const provider = (await import(
      pathToFileURL(join(dir, 'providers', 'resource-views.provider.ts')).href
    )) as { default: { name: string } }
    expect(provider.default.name).toBe('@strutvane/resource-views')
  })

  test('is idempotent and keeps the app-owned files', async () => {
    const root = skeleton()
    await checkIdempotent(installer, { projectRoot: root })
    writeFileSync(join(root, INSTALL_PATHS.config), '// mine\n')
    await runInstaller(installer, { projectRoot: root })
    expect(read(root, INSTALL_PATHS.config)).toBe('// mine\n')
  })

  test('leaves unrecognised files alone and says what to add', async () => {
    const root = skeleton()
    writeFileSync(join(root, 'bootstrap', 'providers.ts'), 'export default loadProviders()\n')
    writeFileSync(join(root, 'config', 'index.ts'), 'export default loadConfig()\n')
    const result = await runInstaller(installer, { projectRoot: root })
    expect(read(root, 'bootstrap/providers.ts')).toBe('export default loadProviders()\n')
    expect(read(root, 'config/index.ts')).toBe('export default loadConfig()\n')
    const warnings = messages(result, 'warn')
    expect(warnings).toContain('bootstrap/providers.ts has an unexpected shape')
    expect(warnings).toContain('config/index.ts has an unexpected shape')
  })

  test('missing files: a warning, never a guess', async () => {
    const root = skeleton()
    rmSync(join(root, 'bootstrap', 'providers.ts'))
    rmSync(join(root, 'config', 'index.ts'))
    const result = await runInstaller(installer, { projectRoot: root })
    const warnings = messages(result, 'warn')
    expect(warnings).toContain('config/index.ts was not found')
    expect(warnings).toContain('Neither bootstrap/providers.ts nor strutvane.config.ts')
    const undone = await runInstaller(installer, { projectRoot: root, mode: 'uninstall' })
    expect(undone.committed).toBe(true)
  })

  test('an older app with strutvane.config.ts gets the provider through the config patcher', async () => {
    const root = skeleton()
    rmSync(join(root, 'bootstrap', 'providers.ts'))
    writeFileSync(
      join(root, 'strutvane.config.ts'),
      "import { defineConfig } from '@strutvane/framework'\nexport default defineConfig({ providers: [] })\n",
    )
    const result = await runInstaller(installer, { projectRoot: root })
    expect(result.committed).toBe(true)
    expect(read(root, 'strutvane.config.ts')).toContain('resource-views.provider')
    await runInstaller(installer, { projectRoot: root, mode: 'uninstall' })
    expect(read(root, 'strutvane.config.ts')).not.toContain('resource-views.provider')
  })

  test('uninstall restores provider and config byte for byte and deletes unchanged files', async () => {
    const root = skeleton()
    await runInstaller(installer, { projectRoot: root })
    const result = await runInstaller(installer, { projectRoot: root, mode: 'uninstall' })
    expect(result.committed).toBe(true)
    expect(read(root, 'bootstrap/providers.ts')).toBe(PROVIDERS)
    expect(read(root, 'config/index.ts')).toBe(CONFIG_INDEX)
    for (const path of [INSTALL_PATHS.config, INSTALL_PATHS.views, INSTALL_PATHS.provider])
      expect(existsSync(join(root, path)), path).toBe(false)
  })

  test('uninstall keeps changed files and names the ones that will stop compiling', async () => {
    const root = skeleton()
    await runInstaller(installer, { projectRoot: root })
    writeFileSync(join(root, INSTALL_PATHS.config), '// my settings\nexport default {}\n')
    writeFileSync(join(root, INSTALL_PATHS.views), `${VIEWS_TEMPLATE}// my board\n`)
    // A CRLF checkout of an untouched file is still "unchanged".
    writeFileSync(join(root, INSTALL_PATHS.provider), PROVIDER_TEMPLATE.replace(/\n/g, '\r\n'))
    const result = await runInstaller(installer, { projectRoot: root, mode: 'uninstall' })
    expect(existsSync(join(root, INSTALL_PATHS.config))).toBe(true)
    expect(existsSync(join(root, INSTALL_PATHS.views))).toBe(true)
    expect(existsSync(join(root, INSTALL_PATHS.provider))).toBe(false)
    expect(messages(result, 'info')).toContain(`Kept ${INSTALL_PATHS.config}`)
    expect(messages(result, 'warn')).toContain(`Kept ${INSTALL_PATHS.views}`)
    expect(messages(result, 'warn')).toContain('npm run typecheck fails')
  })

  test('a CRLF checkout round-trips byte for byte and leaves no import to a deleted file', async () => {
    const root = skeleton()
    const providers = PROVIDERS.replace(/\n/g, '\r\n')
    const config = CONFIG_INDEX.replace(/\n/g, '\r\n')
    writeFileSync(join(root, 'bootstrap', 'providers.ts'), providers)
    writeFileSync(join(root, 'config', 'index.ts'), config)
    await runInstaller(installer, { projectRoot: root })
    expect(read(root, 'bootstrap/providers.ts')).not.toMatch(/[^\r]\n/)
    // Git turns the installed files into CRLF too.
    for (const [path, template] of [
      [INSTALL_PATHS.config, CONFIG_TEMPLATE],
      [INSTALL_PATHS.views, VIEWS_TEMPLATE],
      [INSTALL_PATHS.provider, PROVIDER_TEMPLATE],
    ] as const)
      writeFileSync(join(root, path), template.replace(/\n/g, '\r\n'))
    const result = await runInstaller(installer, { projectRoot: root, mode: 'uninstall' })
    expect(result.committed).toBe(true)
    expect(read(root, 'bootstrap/providers.ts')).toBe(providers)
    expect(read(root, 'config/index.ts')).toBe(config)
    for (const path of [INSTALL_PATHS.config, INSTALL_PATHS.views, INSTALL_PATHS.provider])
      expect(existsSync(join(root, path)), path).toBe(false)
  })

  test("uninstall never splices a developer's use of the provider, and keeps the file it imports", async () => {
    const root = skeleton()
    await runInstaller(installer, { projectRoot: root })
    const edited = read(root, 'bootstrap/providers.ts').replace(
      ', resourceViewsProvider]',
      ', resourceViewsProvider.withDebug(true)]',
    )
    writeFileSync(join(root, 'bootstrap', 'providers.ts'), edited)
    const result = await runInstaller(installer, { projectRoot: root, mode: 'uninstall' })
    expect(read(root, 'bootstrap/providers.ts')).toBe(edited)
    expect(messages(result, 'warn')).toContain("can't undo safely")
    expect(messages(result, 'warn')).toContain(
      `Kept ${INSTALL_PATHS.provider}: bootstrap/providers.ts still imports it`,
    )
    expect(existsSync(join(root, INSTALL_PATHS.provider))).toBe(true)
    // The views file the kept provider imports stays too.
    expect(existsSync(join(root, INSTALL_PATHS.views))).toBe(true)
  })

  test('a name already bound in the app is never imported twice', async () => {
    const root = skeleton()
    const config = CONFIG_INDEX.replace(
      "import cache from './cache.ts'\n",
      "import cache from './cache.ts'\nimport resourceViews from './resource-views.js'\n",
    ).replace('{ app, cache }', '{ app, cache, resourceViews }')
    writeFileSync(join(root, 'config', 'index.ts'), config)
    const result = await runInstaller(installer, { projectRoot: root })
    expect(read(root, 'config/index.ts')).toBe(config)
    expect(messages(result, 'warn')).toContain('config/index.ts has an unexpected shape')
  })

  test('a dry run writes nothing', async () => {
    const root = skeleton()
    const result = await runInstaller(installer, { projectRoot: root, dryRun: true })
    expect(result.committed).toBe(false)
    expect(existsSync(join(root, INSTALL_PATHS.config))).toBe(false)
    expect(read(root, 'bootstrap/providers.ts')).toBe(PROVIDERS)
  })
})

describe('patch', () => {
  test('adds to one-line, empty and multi-line lists, following their layout', () => {
    expect(addProvider('const providers = [ A ]\n')).toBe(
      "import resourceViewsProvider from '../app/providers/resource-views.provider.ts'\nconst providers = [ A, resourceViewsProvider ]\n",
    )
    expect(addProvider("import x from 'x'\nconst providers = []\n")).toBe(
      "import x from 'x'\nimport resourceViewsProvider from '../app/providers/resource-views.provider.ts'\nconst providers = [resourceViewsProvider]\n",
    )
    expect(addProvider('const providers = [A,]\n')).toContain('[A, resourceViewsProvider,]')
    expect(addProvider('const providers = [\n    A,\n    B,\n]\n')).toContain(
      '[\n    A,\n    B,\n    resourceViewsProvider,\n]',
    )
    expect(addProvider('const providers = [\n  A\n]\n')).toContain(
      '[\n  A,\n  resourceViewsProvider\n]',
    )
    expect(addProvider('const providers = [\n]\n')).toContain('[\n  resourceViewsProvider,\n]')
  })

  test('is idempotent and refuses unknown shapes', () => {
    const once = addProvider(PROVIDERS) ?? ''
    expect(addProvider(once)).toBe(once)
    expect(addProvider('export default []\n')).toBeUndefined()
    expect(addProvider('const providers = [A]\nconst providers = [B]\n')).toBeUndefined()
    const config = addConfigKey(CONFIG_INDEX) ?? ''
    expect(addConfigKey(config)).toBe(config)
    expect(addConfigKey('export default config\n')).toBeUndefined()
    // The name is taken by another import: adding ours would not compile.
    expect(
      addProvider("import resourceViewsProvider from './other.ts'\nconst providers = [A]\n"),
    ).toBeUndefined()
  })

  test('removal refuses shapes it would have to guess at', () => {
    const added = addProvider("import x from 'x'\nconst providers = [\n  A,\n]\n") ?? ''
    expect(added).toContain('  resourceViewsProvider,\n]')
    expect(
      removeProvider(
        added.replace('resourceViewsProvider,\n]', 'resourceViewsProvider.withDebug(true),\n]'),
      ),
    ).toBeUndefined()
    expect(removeProvider(`${added}providers.push(resourceViewsProvider)\n`)).toBeUndefined()
    const config = addConfigKey(CONFIG_INDEX) ?? ''
    expect(
      removeConfigKey(config.replace('resourceViews }', 'resourceViews: other }')),
    ).toBeUndefined()
    // Our import is still there, but the developer uses it as another key's value: splicing
    // ` resourceViews,` out would silently re-point `alias` at the next item.
    const aliased = `import resourceViews from './resource-views.ts'\nexport default { app, alias: resourceViews, logging } satisfies ConfigFiles\n`
    expect(removeConfigKey(aliased)).toBeUndefined()
    // A mixed-ending file is edited as it is; its import still goes with either ending.
    const mixed = `import x from 'x'\r\nimport resourceViewsProvider from '../app/providers/resource-views.provider.ts'\r\nconst providers = [A, resourceViewsProvider]\n`
    expect(removeProvider(mixed)).toBe("import x from 'x'\r\nconst providers = [A]\n")
  })

  test('removal restores the original byte for byte, in every list shape', () => {
    for (const source of [
      PROVIDERS,
      "import x from 'x'\nconst providers = [\n  A,\n  B,\n]\n",
      "import x from 'x'\nconst providers = [\n  A\n]\n",
      "import x from 'x'\nconst providers = []\n",
      "import x from 'x'\nconst providers = [A,]\n",
    ]) {
      const added = addProvider(source) ?? ''
      expect(removeProvider(added), source).toBe(source)
    }
    const config = addConfigKey(CONFIG_INDEX) ?? ''
    expect(removeConfigKey(config)).toBe(CONFIG_INDEX)
    expect(removeConfigKey(CONFIG_INDEX)).toBe(CONFIG_INDEX)
    expect(removeProvider(PROVIDERS)).toBe(PROVIDERS)
    expect(
      removeProvider(
        "import resourceViewsProvider from '../app/providers/resource-views.provider.ts'\nexport default x\n",
      ),
    ).toBe('export default x\n')
  })
})
