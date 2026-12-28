/**
 * Each screen's `visible` check runs the resource's own policy `viewAny` (RFC-0037 §4.3, §7):
 * deny by default, `before()` decides first, and an unknown table hides the screen and is
 * reported once.
 */
import type { Policy } from '@strutvane/framework'
import type { ScreenVisibilityContext } from '@strutvane/framework/contracts'
import { describe, expect, test, vi } from 'vitest'
import type { ModelCatalogLike } from '../src/model-catalog.ts'
import { policyVisibility } from '../src/visibility.ts'
import { actor } from './support/app.ts'

function context(who: ReturnType<typeof actor> | null): ScreenVisibilityContext {
  return {
    actor: who,
    tenant: undefined,
    request: new Request('http://localhost/.well-known/strutvane.json'),
    clientAddress: undefined,
    signal: new AbortController().signal,
  }
}

function catalogOf(policies: Readonly<Record<string, Policy<unknown>>>): ModelCatalogLike {
  return {
    forTable: async (table) =>
      Object.hasOwn(policies, table) ? { policy: policies[table] ?? {} } : undefined,
  }
}

describe('policyVisibility', () => {
  test("the resource policy's viewAny decides, with before() first", async () => {
    const policy: Policy<unknown> = {
      before: (user) => (user?.roles.includes('admin') === true ? true : undefined),
      viewAny: (user) => user?.roles.includes('sales') === true,
    }
    const visible = policyVisibility(catalogOf({ deals: policy }), 'deals', () => undefined)
    expect(await visible(context(actor('1', ['sales'])))).toBe(true)
    expect(await visible(context(actor('2', ['support'])))).toBe(false)
    expect(await visible(context(actor('3', ['admin'])))).toBe(true)
    expect(await visible(context(null))).toBe(false)
  })

  test('a policy without viewAny allows nobody (deny by default)', async () => {
    const visible = policyVisibility(catalogOf({ deals: {} }), 'deals', () => undefined)
    expect(await visible(context(actor('1', ['admin'])))).toBe(false)
  })

  test('only exactly true allows', async () => {
    const loose = { viewAny: () => 'yes' } as unknown as Policy<unknown>
    const visible = policyVisibility(catalogOf({ deals: loose }), 'deals', () => undefined)
    expect(await visible(context(actor('1')))).toBe(false)
  })

  test('a table the catalog does not know: hidden, reported once', async () => {
    const onUnknown = vi.fn()
    const visible = policyVisibility(catalogOf({}), 'deals', onUnknown)
    expect(await visible(context(actor('1')))).toBe(false)
    expect(await visible(context(actor('2')))).toBe(false)
    expect(onUnknown).toHaveBeenCalledOnce()
  })

  test('a catalog that throws hides the screen (the framework treats a throw as hidden)', async () => {
    const visible = policyVisibility(
      {
        forTable: async () => {
          throw new Error('not_booted')
        },
      },
      'deals',
      () => undefined,
    )
    await expect(visible(context(actor('1')))).rejects.toThrow('not_booted')
  })
})
