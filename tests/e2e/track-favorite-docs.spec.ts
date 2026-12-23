import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { settle } from './responsive-audit';

/**
 * Track: documentos favoritos, como en Linear. La estrella de un documento en
 * la lista de su project lo suma a Favoritos en el sidebar (con el ícono de
 * documento) y abre la página en Docs; otro clic lo saca. La estrella se
 * prende sola al recargar si ya era favorito, y un documento entra a una
 * carpeta de Favoritos como cualquier favorito.
 * A 1280 con capturas en los cinco aspectos, claro y oscuro; a 390 la fila del
 * documento entra entera con su estrella, sin scroll lateral.
 *
 * Workspace propio: los favoritos son solo los de este archivo.
 */

ownWorkspace('track-fav-docs');
test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function seed(request: APIRequestContext) {
  const tag = uid();
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Docs fav ${tag}` } }));
  const doc = await ok<{ id: string }>(request.post(`/api/track/plans/${plan.id}/documents`, { data: { title: `Spec with a fairly long title ${tag}` } }));
  return { tag, plan, doc };
}

const docRow = (page: Page, id: string): Locator => page.locator(`[data-testid="tp-doc-row"][data-doc-id="${id}"]`);
const star = (page: Page, id: string): Locator => docRow(page, id).getByTestId('tp-doc-favorite');
const favDoc = (page: Page, id: string): Locator => page.locator(`#side-branch-favorites [data-testid="track-branch-favorite-doc"][data-id="${id}"]`);

async function shots(page: Page, name: string, id: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      await expect(star(page, id)).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-favorite-docs-${name}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test('la estrella de un documento lo suma a Favoritos y lo abre en Docs', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const s = await seed(page.request);
  await page.goto(`/en/app/track/projects/${s.plan.id}`);
  await expect(docRow(page, s.doc.id)).toBeVisible({ timeout: 120_000 });

  const put = () => page.waitForResponse((r) => new URL(r.url()).pathname === '/api/track/favorites' && r.request().method() === 'PUT');
  await expect(star(page, s.doc.id)).toHaveAttribute('aria-pressed', 'false');
  const on = put();
  await star(page, s.doc.id).click();
  expect((await on).ok()).toBeTruthy();
  await expect(star(page, s.doc.id)).toHaveAttribute('aria-pressed', 'true');
  await expect(favDoc(page, s.doc.id)).toBeVisible();
  await expect(favDoc(page, s.doc.id)).toHaveAttribute('href', new RegExp(`/app/docs/${s.doc.id}$`));
  await shots(page, '1280', s.doc.id);

  // Al recargar la estrella ya está prendida (una sola consulta para toda la lista).
  await page.reload();
  await expect(star(page, s.doc.id)).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });

  // Entra a una carpeta de Favoritos como cualquier favorito.
  const r = await page.request.patch('/api/track/favorites', {
    data: { order: ['folder:fdocs001'], folders: [{ id: 'fdocs001', name: 'Specs', keys: [`doc:${s.doc.id}`] }] },
  });
  expect(r.ok(), await r.text()).toBeTruthy();
  await page.reload();
  await expect(page.locator('#side-branch-favorites [data-testid="track-branch-folder"]').locator(`[data-testid="track-branch-favorite-doc"][data-id="${s.doc.id}"]`)).toBeVisible({
    timeout: 60_000,
  });
  // La estrella espera a saber si ya es favorito antes de dejarse apretar.
  await expect(star(page, s.doc.id)).toHaveAttribute('aria-pressed', 'true');

  // Otro clic lo saca de Favoritos.
  const off = put();
  await star(page, s.doc.id).click();
  expect((await off).ok()).toBeTruthy();
  await expect(star(page, s.doc.id)).toHaveAttribute('aria-pressed', 'false');
  await expect(favDoc(page, s.doc.id)).toHaveCount(0);

  // De nuevo con estrella: desde el sidebar se abre la página en Docs.
  await star(page, s.doc.id).click();
  await expect(favDoc(page, s.doc.id)).toBeVisible();
  await favDoc(page, s.doc.id).click();
  await page.waitForURL(new RegExp(`/app/docs/${s.doc.id}$`), { timeout: 120_000 });
});

test('a 390 la fila del documento entra entera con su estrella', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const s = await seed(page.request);
  await page.goto(`/en/app/track/projects/${s.plan.id}`);
  await expect(docRow(page, s.doc.id)).toBeVisible({ timeout: 120_000 });
  await docRow(page, s.doc.id).scrollIntoViewIfNeeded();
  const box = await star(page, s.doc.id).boundingBox();
  expect(box && box.x + box.width).toBeLessThanOrEqual(390);
  await star(page, s.doc.id).click();
  await expect(star(page, s.doc.id)).toHaveAttribute('aria-pressed', 'true');
  await shots(page, '390', s.doc.id);
});
