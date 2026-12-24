import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { settle } from './responsive-audit';

/**
 * Track: Favoritos del sidebar en el orden que elige la persona, como en Linear.
 * Se arrastra una fila sobre otra o se usa Alt+↑/↓ con el foco en el favorito;
 * el orden se guarda (vuelve igual al recargar) y un favorito nuevo va al final.
 * A 1280 con capturas en los cinco aspectos, claro y oscuro; a 390 el árbol del
 * sidebar no se cuelga (useShellBranch, solo escritorio) y el menú abre sin
 * scroll lateral.
 *
 * Workspace propio: los favoritos de la persona son solo los de este archivo.
 */

ownWorkspace('track-fav-order');
test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function star(request: APIRequestContext, kind: 'plan' | 'initiative', id: string) {
  const r = await request.put('/api/track/favorites', { data: { kind, id, favorite: true } });
  expect(r.ok(), await r.text()).toBeTruthy();
}

const favRows = (page: Page): Locator => page.locator('#side-branch-favorites [data-testid="track-branch-fav-row"]');
const favLink = (page: Page, key: string): Locator => page.locator(`#side-branch-favorites [data-fav-key="${key}"] a`);
const patched = (page: Page) =>
  page.waitForResponse((r) => new URL(r.url()).pathname === '/api/track/favorites' && r.request().method() === 'PATCH');

/** Claves de Favoritos en el orden del sidebar. */
async function order(page: Page): Promise<string[]> {
  return favRows(page).evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.favKey ?? ''));
}

/** El orden guardado en el servidor (sin mirar la pantalla). */
async function savedOrder(request: APIRequestContext): Promise<string[]> {
  return ((await (await request.get('/api/track/favorites')).json()) as { order: string[] }).order;
}

async function shots(page: Page, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      await expect(favRows(page).first()).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-favorites-reorder-${name}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test('arrastrar y Alt+flechas reordenan Favoritos, el orden queda guardado y lo nuevo va al final', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const request = page.request;
  const tag = uid();
  const a = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Alpha ${tag}` } }));
  const b = await ok<{ id: string }>(request.post('/api/track/initiatives', { data: { name: `Bravo ${tag}` } }));
  const c = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Charlie ${tag}` } }));
  // Uno por vez: sin orden guardado, salen en el orden en que se marcaron.
  await star(request, 'plan', a.id);
  await star(request, 'initiative', b.id);
  await star(request, 'plan', c.id);
  const A = `plan:${a.id}`;
  const B = `initiative:${b.id}`;
  const C = `plan:${c.id}`;

  await page.goto('/en/app/track');
  await expect(favRows(page)).toHaveCount(3);
  expect(await order(page)).toEqual([A, B, C]);

  // Arrastrar Charlie sobre Alpha lo sube al primer lugar.
  const saved = patched(page);
  await favRows(page).nth(2).dragTo(favRows(page).nth(0));
  expect((await saved).ok()).toBeTruthy();
  expect(await order(page)).toEqual([C, A, B]);
  expect(await savedOrder(request)).toEqual([C, A, B]);
  await expect(page.getByTestId('track-branch-fav-status')).not.toBeEmpty();

  // Con el teclado: Alt+↓ baja Charlie un lugar y el foco lo sigue, sin navegar.
  await favLink(page, C).focus();
  const savedKey = patched(page);
  await page.keyboard.press('Alt+ArrowDown');
  await savedKey;
  expect(await order(page)).toEqual([A, C, B]);
  await expect(favLink(page, C)).toBeFocused();
  await expect(page).toHaveURL(/\/app\/track$/);
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(() => order(page)).toEqual([C, A, B]);
  await expect.poll(() => savedOrder(request)).toEqual([C, A, B]);

  // Al recargar vuelve igual.
  await page.reload();
  await expect(favRows(page)).toHaveCount(3);
  expect(await order(page)).toEqual([C, A, B]);

  // Un favorito nuevo va al final; los links siguen abriendo su página.
  const d = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Delta with a rather long name to fill the row ${tag}` } }));
  await star(request, 'plan', d.id);
  await page.reload();
  await expect(favRows(page)).toHaveCount(4);
  expect(await order(page)).toEqual([C, A, B, `plan:${d.id}`]);
  await shots(page, '1280');
  await favLink(page, A).click();
  await expect(page).toHaveURL(new RegExp(`/app/track/projects/${a.id}`));
  await expect(favLink(page, A)).toHaveAttribute('aria-current', 'page');
});

test('a 390 el menú lateral de Track abre sin scroll lateral (el árbol con Favoritos es solo de escritorio)', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/track');
  // useShellBranch cuelga el árbol solo en escritorio: el drawer del teléfono no lo trae.
  await page.locator('button[aria-controls="app-side"]').click();
  await expect(page.locator('button[aria-controls="app-side"]')).toHaveAttribute('aria-expanded', 'true');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-favorites-reorder-390-${look}-${scheme}.png` });
    }
  }
});
