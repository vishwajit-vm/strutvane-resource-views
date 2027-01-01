/**
 * The two small source edits the installer makes in an app (blueprint §3.3: a package installs
 * itself completely), kept pure so they are easy to test. Copied from @strutvane/dashboards' (itself from @strutvane/charts')
 * `src/install/patch.ts` (add-ons never import each other); both should move to the framework
 * devkit (RFC "Framework gaps"):
 *
 * - `bootstrap/providers.ts`: import the app's resource-views provider (`app/providers/resource-views.provider.ts`,
 *   written by the installer) and add it to the `providers` array.
 * - `config/index.ts`: import `config/resource-views.ts` and list it under the `resourceViews` key.
 *
 * Every edit is **text-level and minimal** (one import line, one array or object item), so the
 * developer's formatting and comments stay untouched, and every edit is:
 * - **idempotent:** applying it to an already-edited file returns the file unchanged;
 * - **reversible:** the `remove*` function undoes exactly what the `add*` function added;
 * - **refused on an unknown shape:** when the file doesn't look like the skeleton's (no single
 *   `providers` array, no single `export default { … }` object), the function returns `undefined`
 *   and the installer prints the manual step instead of guessing. Guessing could corrupt a file
 *   the developer wrote by hand.
 *
 * @module
 */

/** The import specifier of the app's resource-views provider, relative to `bootstrap/providers.ts`. */
export const PROVIDER_SPECIFIER = '../app/providers/resource-views.provider.ts'
/** The local name the provider is imported as. */
export const PROVIDER_LOCAL = 'resourceViewsProvider'
/** The local name (and config key) `config/resource-views.ts` is imported as. */
export const CONFIG_LOCAL = 'resourceViews'
/** The config file's path relative to `config/index.ts`. */
export const CONFIG_SPECIFIER = './resource-views.ts'

const PROVIDER_IMPORT = `import ${PROVIDER_LOCAL} from '${PROVIDER_SPECIFIER}'`
const CONFIG_IMPORT = `import ${CONFIG_LOCAL} from '${CONFIG_SPECIFIER}'`

/**
 * A top-level import statement, single- or multi-line, up to the end of the line of its module
 * specifier: `import a from 'x'`, `import type {\n  A,\n} from 'x'`, `import 'x'`.
 */
const IMPORT_STATEMENT = /^import\b[^'"]*['"][^'"\n]+['"][^\n]*\n/gm

/** Insert an import line after the last top-level import (or at the top). */
function addImport(source: string, line: string): string {
  const imports = [...source.matchAll(IMPORT_STATEMENT)]
  const last = imports.at(-1)
  if (last === undefined) return `${line}\n${source}`
  const at = last.index + last[0].length
  return `${source.slice(0, at)}${line}\n${source.slice(at)}`
}

/** `text` as a literal inside a regular expression. */
function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
}

/** Remove an exact import line with its line ending (LF or CRLF). */
function removeImport(source: string, line: string): string {
  return source.replace(new RegExp(`^${literal(line)}\\r?\\n`, 'm'), '')
}

/** Does `source` use `name` as a whole identifier anywhere? */
function usesIdentifier(source: string, name: string): boolean {
  return new RegExp(`(?<![\\w$])${literal(name)}(?![\\w$])`).test(source)
}

/**
 * Run `edit` on the LF form of a file whose every line ends in CRLF (a Windows checkout with
 * `core.autocrlf`), and give CRLF back, so add and remove round-trip byte for byte there too. A
 * file with mixed endings is edited as it is.
 */
function withLf<T extends string | undefined>(source: string, edit: (lf: string) => T): T {
  const crlf = source.includes('\r\n') && !/(?:^|[^\r])\n/.test(source)
  if (!crlf) return edit(source)
  const out = edit(source.replace(/\r\n/g, '\n'))
  return (out === undefined ? out : out.replace(/\n/g, '\r\n')) as T
}

/**
 * Add an item to the end of a bracketed list (`[a, b]` or `{ a, b }`), following its layout:
 * one item per line when the list is multi-line (keeping a trailing comma habit), inline
 * otherwise.
 */
function appendItem(body: string, item: string): string {
  const trimmed = body.trimEnd()
  const tail = body.slice(trimmed.length)
  if (body.includes('\n')) {
    if (trimmed.trim() === '') return `\n  ${item},${tail}`
    const indent = /\n([ \t]*)\S/.exec(body)?.[1] ?? '  '
    // `A,` + `\n  item,` keeps the trailing-comma habit; `A` + `,\n  item` keeps its absence.
    return trimmed.endsWith(',')
      ? `${trimmed}\n${indent}${item},${tail}`
      : `${trimmed},\n${indent}${item}${tail}`
  }
  if (trimmed.trim() === '') return `${item}${body}`
  return trimmed.endsWith(',') ? `${trimmed} ${item},${tail}` : `${trimmed}, ${item}${tail}`
}

/**
 * Remove exactly what {@link appendItem} added (tried from its most to least specific form). The
 * item must stand alone in the list: followed by a comma, a line break or the end of the list,
 * never by `.`, `(` or `:` (a developer's `item.withDebug(true)` is not ours to splice away).
 * `undefined` when the item is in the list in a shape that can't be removed safely.
 */
function dropItem(body: string, item: string): string | undefined {
  const name = literal(item)
  for (const pattern of [
    `\\n[ \\t]*${name},`,
    `,\\n[ \\t]*${name}(?=[ \\t]*(?:\\n|$))`,
    `, ${name}(?=[ \\t]*(?:,|\\n|$))`,
    // First in the list only (after the opening bracket or a line break): never the value of a
    // developer's `key: item` entry, which splicing would silently re-point at the next item.
    `(?<=^|\\n[ \\t]*) ${name},`,
  ]) {
    const re = new RegExp(pattern)
    if (re.test(body)) return body.replace(re, '')
  }
  if (body.trim() === item) return body.replace(item, '')
  return usesIdentifier(body, item) ? undefined : body
}

/**
 * The `providers` array of `bootstrap/providers.ts`: a flat list (no nested brackets, so an
 * expression like `[a[0]]` is never cut in half).
 */
const PROVIDERS_ARRAY = /(\bconst\s+providers\b[^=]*=\s*\[)([^[\]]*)(\])/g

/** The `export default { … }` object of `config/index.ts`: a flat list of keys. */
const DEFAULT_OBJECT = /(\bexport\s+default\s+\{)([^{}]*)(\})/g

/** Apply `edit` to the body of the single match of `pattern`; `undefined` unless exactly one. */
function editBody(
  source: string,
  pattern: RegExp,
  edit: (body: string) => string,
): string | undefined {
  const matches = [...source.matchAll(pattern)]
  const match = matches[0]
  if (matches.length !== 1 || match === undefined) return undefined
  const [whole, open = '', body = '', close = ''] = match
  return `${source.slice(0, match.index)}${open}${edit(body)}${close}${source.slice(match.index + whole.length)}`
}

/** Does `source` already import `specifier`? */
function imports(source: string, specifier: string): boolean {
  return source.includes(`'${specifier}'`) || source.includes(`"${specifier}"`)
}

/**
 * Add `item` to the single list `pattern` finds, with its import. The same source when the
 * specifier is already imported; `undefined` when there isn't exactly one list, or when the name
 * is already bound to something else (a second import would not compile).
 */
function addTo(
  source: string,
  pattern: RegExp,
  item: string,
  specifier: string,
  importLine: string,
): string | undefined {
  return withLf(source, (lf) => {
    if (imports(lf, specifier)) return lf
    if (usesIdentifier(lf, item)) return undefined
    const edited = editBody(lf, pattern, (body) => appendItem(body, item))
    return edited === undefined ? undefined : addImport(edited, importLine)
  })
}

/**
 * Undo {@link addTo}: drop the item and its import. The same source when our import isn't there;
 * `undefined` when the item is used in a way that can't be removed safely (then nothing changes,
 * and the caller tells the developer what to remove).
 */
function removeFrom(
  source: string,
  pattern: RegExp,
  item: string,
  importLine: string,
): string | undefined {
  return withLf(source, (lf) => {
    if (!new RegExp(`^${literal(importLine)}\\r?$`, 'm').test(lf)) return lf
    let unsafe = false
    const edited =
      editBody(lf, pattern, (body) => {
        const dropped = dropItem(body, item)
        if (dropped !== undefined) return dropped
        unsafe = true
        return body
      }) ?? lf
    if (unsafe) return undefined
    const without = removeImport(edited, importLine)
    // Still used elsewhere (`providers.push(item)`): removing the import would break the file.
    return usesIdentifier(without, item) ? undefined : without
  })
}

/**
 * Register the resource-views provider in `bootstrap/providers.ts`.
 *
 * @returns the edited source, the same source when it is already registered, or `undefined` when
 *   the file doesn't have exactly one `const providers = [ … ]` array or already binds the name
 *
 * @example
 * addProvider("const providers = [AppServiceProvider]\n")
 */
export function addProvider(source: string): string | undefined {
  return addTo(source, PROVIDERS_ARRAY, PROVIDER_LOCAL, PROVIDER_SPECIFIER, PROVIDER_IMPORT)
}

/**
 * Undo {@link addProvider}. A file without the resource-views provider is returned unchanged;
 * `undefined` when the provider is used in a shape the uninstaller must not guess at.
 *
 * @example
 * removeProvider(addProvider(source) ?? source) === source
 */
export function removeProvider(source: string): string | undefined {
  return removeFrom(source, PROVIDERS_ARRAY, PROVIDER_LOCAL, PROVIDER_IMPORT)
}

/**
 * List `config/resource-views.ts` in `config/index.ts` under the `resourceViews` key.
 *
 * @returns the edited source, the same source when it is already listed, or `undefined` when the
 *   file doesn't have exactly one `export default { … }` object or already binds the name
 *
 * @example
 * addConfigKey("export default { app, logging } satisfies ConfigFiles\n")
 */
export function addConfigKey(source: string): string | undefined {
  return addTo(source, DEFAULT_OBJECT, CONFIG_LOCAL, CONFIG_SPECIFIER, CONFIG_IMPORT)
}

/**
 * Undo {@link addConfigKey}. A file without the key is returned unchanged; `undefined` when the
 * key is used in a shape the uninstaller must not guess at.
 *
 * @example
 * removeConfigKey(addConfigKey(source) ?? source) === source
 */
export function removeConfigKey(source: string): string | undefined {
  return removeFrom(source, DEFAULT_OBJECT, CONFIG_LOCAL, CONFIG_IMPORT)
}
