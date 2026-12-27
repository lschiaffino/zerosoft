import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { settle } from './responsive-audit';

/**
 * Track: carpetas de Favoritos en el sidebar, como en Linear.
 * - El ⋯ de un favorito (o clic derecho, o Shift+F10) abre su menú: Mover a
 *   carpeta › Carpeta nueva crea la carpeta con el favorito adentro y deja el
 *   nombre listo para cambiar (Enter guarda, Esc cancela).
 * - Arrastrar un favorito sobre la carpeta lo mete; Alt+flechas lo mueve dentro
 *   de su carpeta; "Sacar de la carpeta" lo deja debajo de ella.
 * - La carpeta se pliega (con el número de favoritos) y queda plegada al recargar.
 * - Borrar la carpeta no saca nada de Favoritos.
 * - Los menús cierran con Esc (el foco vuelve) y con un clic afuera; pasar el
 *   mouse no cambia el ancho del título.
 * A 1280 con capturas en los cinco aspectos, claro y oscuro; a 390 el menú lateral
 * abre sin scroll lateral (el árbol con Favoritos es solo de escritorio).
 *
 * Workspace propio: los favoritos y carpetas son solo los de este archivo.
 */

ownWorkspace('track-fav-folders');
test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

type Folder = { id: string; name: string; keys: string[] };

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function star(request: APIRequestContext, id: string) {
  const r = await request.put('/api/track/favorites', { data: { kind: 'plan', id, favorite: true } });
  expect(r.ok(), await r.text()).toBeTruthy();
}

async function saved(request: APIRequestContext): Promise<{ order: string[]; folders: Folder[] }> {
  return (await (await request.get('/api/track/favorites')).json()) as { order: string[]; folders: Folder[] };
}

const side = (page: Page) => page.locator('#side-branch-favorites');
const row = (page: Page, key: string): Locator => side(page).locator(`[data-testid="track-branch-fav-row"][data-fav-key="${key}"]`);
const folders = (page: Page) => side(page).getByTestId('track-branch-folder');
const menu = (page: Page) => page.getByTestId('context-menu');
const submenu = (page: Page) => page.getByTestId('context-submenu');
const patched = (page: Page) =>
  page.waitForResponse((r) => new URL(r.url()).pathname === '/api/track/favorites' && r.request().method() === 'PATCH');

/** Claves de favoritos dentro de la carpeta, en el orden en que se ven. */
async function inside(folder: Locator): Promise<string[]> {
  return folder.getByTestId('track-branch-fav-row').evaluateAll((rows) => rows.map((r) => (r as HTMLElement).dataset.favKey ?? ''));
}

async function shots(page: Page, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      await expect(folders(page).first()).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-favorite-folders-${name}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test('crear, llenar, plegar, renombrar y borrar carpetas de Favoritos', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const request = page.request;
  const tag = uid();
  const a = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Alpha ${tag}` } }));
  const b = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Bravo ${tag}` } }));
  const c = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Charlie with a rather long name to fill the row ${tag}` } }));
  await star(request, a.id);
  await star(request, b.id);
  await star(request, c.id);
  const A = `plan:${a.id}`;
  const B = `plan:${b.id}`;
  const C = `plan:${c.id}`;

  await page.goto('/en/app/track');
  await expect(side(page).getByTestId('track-branch-fav-row')).toHaveCount(3, { timeout: 120_000 });
  await expect(folders(page)).toHaveCount(0);

  // Favoritos es su propia sección, arriba de "Your teams" (antes colgaba debajo de ese título),
  // con el título alineado al de las otras secciones.
  const favTitle = side(page).locator('.track-branch-fav-title');
  const teamsTitle = page.locator('.side-group:has(#side-branch) > .side-section');
  await expect(page.locator('#side-branch').getByTestId('track-branch-fav-row')).toHaveCount(0);
  const favBox = (await side(page).boundingBox())!;
  const teamsBox = (await teamsTitle.boundingBox())!;
  expect(favBox.y + favBox.height).toBeLessThanOrEqual(teamsBox.y + 1);
  expect(Math.abs((await favTitle.boundingBox())!.x - teamsBox.x)).toBeLessThanOrEqual(1);

  // Pasar el mouse muestra el ⋯ sin cambiar el ancho del título (hover estable).
  const title = row(page, C).locator('.docs-tree-title');
  const before = (await title.boundingBox())!.width;
  await row(page, C).hover();
  await expect(row(page, C).getByTestId('track-branch-fav-more')).toBeVisible();
  expect((await title.boundingBox())!.width).toBe(before);

  // ⋯ › Mover a carpeta › Carpeta nueva: la carpeta queda donde estaba Alpha, con Alpha adentro.
  await row(page, A).hover();
  await row(page, A).getByTestId('track-branch-fav-more').click();
  await expect(menu(page)).toBeVisible();
  await menu(page).locator('[data-key="move"]').click();
  await expect(submenu(page)).toBeVisible();
  const created = patched(page);
  await submenu(page).locator('[data-key="new-folder"]').click();
  expect((await created).ok()).toBeTruthy();
  await expect(menu(page)).toHaveCount(0);
  await expect(folders(page)).toHaveCount(1);
  const folder = folders(page).first();
  expect(await inside(folder)).toEqual([A]);

  // El nombre queda listo para cambiar: Enter lo guarda.
  const input = side(page).getByTestId('track-branch-folder-name-input');
  await expect(input).toBeFocused();
  const renamed = patched(page);
  await input.fill(`Roadmap ${tag}`);
  await input.press('Enter');
  expect((await renamed).ok()).toBeTruthy();
  await expect(folder.getByTestId('track-branch-folder-toggle')).toBeFocused();
  const s1 = await saved(request);
  expect(s1.folders).toHaveLength(1);
  expect(s1.folders[0].name).toBe(`Roadmap ${tag}`);
  expect(s1.folders[0].keys).toEqual([A]);
  expect(s1.order.slice(0, 1)).toEqual([`folder:${s1.folders[0].id}`]);
  const F = `folder:${s1.folders[0].id}`;

  // Arrastrar Charlie sobre la carpeta lo mete al final.
  const dropped = patched(page);
  await row(page, C).dragTo(folder.locator('.track-branch-folder-row'));
  expect((await dropped).ok()).toBeTruthy();
  expect(await inside(folder)).toEqual([A, C]);
  await expect(page.getByTestId('track-branch-fav-status')).not.toBeEmpty();

  // Alt+↑ lo sube dentro de su carpeta, y el foco lo sigue.
  await row(page, C).locator('a').focus();
  const stepped = patched(page);
  await page.keyboard.press('Alt+ArrowUp');
  await stepped;
  expect(await inside(folder)).toEqual([C, A]);
  await expect(row(page, C).locator('a')).toBeFocused();
  await expect(page).toHaveURL(/\/app\/track$/);
  expect((await saved(request)).folders[0].keys).toEqual([C, A]);

  // Plegar: los favoritos se esconden y se ve cuántos tiene; queda plegada al recargar.
  const toggle = folder.getByTestId('track-branch-folder-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(folder.getByTestId('track-branch-fav-row')).toHaveCount(0);
  await expect(folder.getByTestId('track-branch-folder-count')).toHaveText('2');
  await page.reload();
  await expect(folders(page)).toHaveCount(1);
  await expect(folders(page).first().getByTestId('track-branch-folder-toggle')).toHaveAttribute('aria-expanded', 'false');
  await folders(page).first().getByTestId('track-branch-folder-toggle').click();
  await expect(folders(page).first().getByTestId('track-branch-fav-row')).toHaveCount(2);

  // Shift+F10 abre el menú del favorito; Esc lo cierra y el foco vuelve al favorito.
  await row(page, A).locator('a').focus();
  await page.keyboard.press('Shift+F10');
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(row(page, A).locator('a')).toBeFocused();

  // "Sacar de la carpeta" lo deja justo debajo de ella.
  await row(page, A).click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  const out = patched(page);
  await menu(page).locator('[data-key="out"]').click();
  expect((await out).ok()).toBeTruthy();
  expect(await inside(folders(page).first())).toEqual([C]);
  expect((await saved(request)).order.slice(0, 3)).toEqual([F, A, B]);

  // El menú de la carpeta cierra con un clic afuera.
  const more = folders(page).first().getByTestId('track-branch-folder-more');
  await folders(page).first().locator('.track-branch-folder-row').hover();
  await more.click();
  await expect(menu(page)).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await side(page).locator('.track-branch-fav-head .track-branch-fav-title').click();
  await expect(menu(page)).toHaveCount(0);

  // Renombrar y Esc: el nombre no cambia.
  await folders(page).first().locator('.track-branch-folder-row').hover();
  await more.click();
  await menu(page).locator('[data-key="rename"]').click();
  await expect(input).toBeFocused();
  await input.fill('Never saved');
  await input.press('Escape');
  await expect(input).toHaveCount(0);
  expect((await saved(request)).folders[0].name).toBe(`Roadmap ${tag}`);

  // Carpeta nueva desde la cabecera: vacía, con su aviso, y Enter deja el nombre de siempre.
  const head = side(page).getByTestId('track-branch-new-folder');
  const made = patched(page);
  await head.click();
  expect((await made).ok()).toBeTruthy();
  await expect(folders(page)).toHaveCount(2);
  await expect(folders(page).nth(1).getByTestId('track-branch-folder-empty')).toBeVisible();
  await expect(input).toBeFocused();
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  expect((await saved(request)).folders).toHaveLength(2);

  // El submenú de Mover a carpeta lista la otra carpeta: Bravo entra en la nueva.
  const empty = (await saved(request)).folders[1];
  await row(page, B).click({ button: 'right' });
  await menu(page).locator('[data-key="move"]').click();
  const moved = patched(page);
  await submenu(page).locator(`[data-key="folder-${empty.id}"]`).click();
  expect((await moved).ok()).toBeTruthy();
  expect(await inside(folders(page).nth(1))).toEqual([B]);

  await shots(page, '1280');

  // Borrar una carpeta no saca nada de Favoritos.
  await folders(page).first().locator('.track-branch-folder-row').hover();
  await more.click();
  const deleted = patched(page);
  await menu(page).locator('[data-key="delete"]').click();
  expect((await deleted).ok()).toBeTruthy();
  await expect(folders(page)).toHaveCount(1);
  await expect(side(page).getByTestId('track-branch-fav-row')).toHaveCount(3);
  const s2 = await saved(request);
  expect(s2.folders.map((f) => f.id)).toEqual([empty.id]);
  expect(s2.order.slice(0, 2)).toEqual([C, A]);

  // Los favoritos siguen abriendo su página desde la carpeta.
  await row(page, B).locator('a').click();
  await expect(page).toHaveURL(new RegExp(`/app/track/projects/${b.id}`), { timeout: 120_000 });
  await expect(row(page, B).locator('a')).toHaveAttribute('aria-current', 'page');
});

test('a 390 el menú lateral de Track abre sin scroll lateral con carpetas en Favoritos', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const p = await ok<{ id: string }>(page.request.post('/api/track/plans', { data: { name: `Mobile ${uid()}` } }));
  await star(page.request, p.id);
  const r = await page.request.patch('/api/track/favorites', {
    data: { order: ['folder:fmobile1', `plan:${p.id}`], folders: [{ id: 'fmobile1', name: 'A folder with a long name for a phone', keys: [`plan:${p.id}`] }] },
  });
  expect(r.ok(), await r.text()).toBeTruthy();
  await page.goto('/en/app/track');
  await page.locator('button[aria-controls="app-side"]').click();
  await expect(page.locator('button[aria-controls="app-side"]')).toHaveAttribute('aria-expanded', 'true');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-favorite-folders-390-${look}-${scheme}.png` });
    }
  }
});
