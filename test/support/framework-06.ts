/**
 * Framework 0.6's `ModelCatalogToken` on top of the published framework this repo builds against
 * (0.5.8), for the test files that mock `@strutvane/framework` with it. The package reads the token
 * through its seam (`src/model-catalog.ts`), so the seam itself runs in every such test; the test
 * app binds a catalog that answers with the same policies its CRUD API serves.
 *
 * Remove once `@strutvane/framework` 0.6 is the dev dependency (NEXT.md).
 *
 * @example
 * vi.mock('@strutvane/framework', async (importOriginal) =>
 *   (await import('./support/framework-06.ts')).frameworkWithModelCatalog(importOriginal))
 */
export async function frameworkWithModelCatalog(
  importOriginal: () => Promise<object>,
): Promise<object> {
  const { token } = await import('@strutvane/framework/core')
  return {
    ...(await importOriginal()),
    ModelCatalogToken: token('strutvane.framework.modelCatalog'),
  }
}
