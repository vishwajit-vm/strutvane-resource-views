/**
 * The seam to framework 0.6's model catalog: the token is read from the framework's root entry,
 * and anything that isn't a container token counts as "no catalog" (fail closed).
 */
import { afterEach, describe, expect, test, vi } from 'vitest'

afterEach(() => {
  vi.doUnmock('@strutvane/framework')
  vi.resetModules()
})

async function seamWith(value: unknown): Promise<typeof import('../src/model-catalog.ts')> {
  vi.resetModules()
  vi.doMock('@strutvane/framework', async (importOriginal) => ({
    ...(await importOriginal<object>()),
    ModelCatalogToken: value,
  }))
  return import('../src/model-catalog.ts')
}

describe('modelCatalogToken', () => {
  test('the published framework this repo builds against (0.5.x) has no model catalog', async () => {
    const { modelCatalogToken } = await import('../src/model-catalog.ts')
    expect(modelCatalogToken()).toBeUndefined()
  })

  test('a framework with the token (0.6): the token itself', async () => {
    const { token } = await import('@strutvane/framework/core')
    const catalogToken = token('strutvane.framework.modelCatalog')
    const { modelCatalogToken } = await seamWith(catalogToken)
    expect(modelCatalogToken()).toBe(catalogToken)
  })

  test('something that is not a container token: no catalog', async () => {
    for (const value of [null, 'strutvane.framework.modelCatalog', { id: 'x', name: 'y' }, {}]) {
      const { modelCatalogToken } = await seamWith(value)
      expect(modelCatalogToken()).toBeUndefined()
    }
  })
})
