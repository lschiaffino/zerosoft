import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Hoja de atajos de Track (como Linear): ? la abre desde la lista de un team,
 * con los grupos y la búsqueda; Esc, la X y el clic en el telón la cierran; en
 * un campo de texto ? se escribe y no la abre; ⌘K › Atajos de teclado también
 * la abre. A 390 entra sin scroll lateral, en claro y oscuro.
 */

ownWorkspace('track-shortcuts-help');

const uid = () => Math.random().toString(36).slice(2, 8);

async function seedTeam(page: Page): Promise<{ key: string; issue: string }> {
  const t = await page.request.post('/api/track/projects', { data: { name: `Keys ${uid()}` } });
  expect(t.ok(), await t.text()).toBeTruthy();
  const team = (await t.json()) as { id: string; slug: string };
  const i = await page.request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Shortcut issue ${uid()}` } });
  expect(i.ok(), await i.text()).toBeTruthy();
  return { key: team.slug.toUpperCase(), issue: ((await i.json()) as { id: string }).id };
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const blur = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

/** ? abre la hoja (se repite hasta que la página hidrató y escucha). */
async function openWithKey(page: Page) {
  const sheet = page.getByTestId('track-shortcuts-help');
  await expect(async () => {
    await blur(page);
    await page.keyboard.press('?');
    await expect(sheet).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  return sheet;
}

test('? abre la hoja de atajos, busca y cierra con Esc, la X y afuera', async ({ page }) => {
  const s = await seedTeam(page);
  await page.goto(`/en/app/track/team/${s.key}`);
  await expect(page.locator(`[data-issue-key="${s.issue}"]`).first()).toBeVisible({ timeout: 90_000 });

  const sheet = await openWithKey(page);
  for (const g of ['general', 'navigation', 'list', 'properties', 'relations', 'copy']) {
    await expect(sheet.getByTestId(`track-shortcuts-group-${g}`)).toBeVisible();
  }
  const search = sheet.getByTestId('track-shortcuts-help-search');
  await expect(search).toBeFocused();

  // Buscar por lo que hace: "status" deja el cambio de estado y saca el resto.
  await search.fill('status');
  await expect(sheet.getByTestId('track-shortcut-status')).toBeVisible();
  await expect(sheet.getByTestId('track-shortcut-copyId')).toHaveCount(0);
  // Sin coincidencias: el aviso.
  await search.fill('zzzzqq');
  await expect(sheet.getByTestId('track-shortcuts-help-empty')).toBeVisible();

  // Esc con texto borra la búsqueda y la hoja sigue abierta; Esc otra vez la cierra.
  await page.keyboard.press('Escape');
  await expect(search).toHaveValue('');
  await expect(sheet.getByTestId('track-shortcut-copyId')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  // La X cierra; al volver a abrir, la búsqueda está vacía.
  await openWithKey(page);
  await sheet.getByTestId('track-shortcuts-help-search').fill('status');
  await sheet.getByTestId('track-shortcuts-help-close').click();
  await expect(sheet).toBeHidden();
  await openWithKey(page);
  await expect(sheet.getByTestId('track-shortcuts-help-search')).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  // Clic en el telón (a la izquierda del panel).
  await openWithKey(page);
  await page.mouse.click(20, 400);
  await expect(sheet).toBeHidden();

  // En un campo de texto, ? se escribe.
  const listSearch = page.locator('.track-filter-search input[type="search"]');
  await listSearch.click();
  await page.keyboard.press('?');
  await expect(sheet).toBeHidden();
  await expect(listSearch).toHaveValue(/\?/);
});

test('⌘K › Keyboard shortcuts abre la hoja', async ({ page }) => {
  const s = await seedTeam(page);
  await page.goto(`/en/app/track/team/${s.key}`);
  await expect(page.locator(`[data-issue-key="${s.issue}"]`).first()).toBeVisible({ timeout: 90_000 });
  await expect(async () => {
    await blur(page);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.locator('.cmdk')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  // "hotkeys" es una palabra clave de la opción (no su texto visible).
  await page.locator('.cmdk-input').fill('hotkeys');
  const option = page.locator('.cmdk [data-event="zs:track-shortcuts-help"]');
  await expect(option).toHaveCount(1);
  await option.click();
  await expect(page.locator('.cmdk')).toHaveCount(0);
  await expect(page.getByTestId('track-shortcuts-help')).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`la hoja entra a 390 sin scroll lateral (${theme})`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    await page.setViewportSize({ width: 390, height: 844 });
    const s = await seedTeam(page);
    await page.goto(`/en/app/track/team/${s.key}`);
    await expect(page.locator(`[data-issue-key="${s.issue}"]`).first()).toBeAttached({ timeout: 90_000 });
    const sheet = await openWithKey(page);
    const box = await sheet.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(391);
    // Ninguna fila se sale del panel.
    const overflow = await sheet.evaluate((el) =>
      Array.from(el.querySelectorAll('.track-shortcuts-row')).filter((r) => r.scrollWidth > r.clientWidth + 1).length,
    );
    expect(overflow).toBe(0);
    expect(await sideScroll(page)).toBeLessThanOrEqual(1);
  });
}
