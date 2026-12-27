import fs from 'fs';
import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Docs: el buscador de páginas (⌘P) filtra por fecha de edición, por teamspace y por solo títulos, y
 * ordena por mejor coincidencia, última edición o creación.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-search-filters-${name}.png` });
}

test('Docs: la búsqueda filtra por fecha, teamspace y títulos, y cambia el orden', async ({ browser }) => {
  test.setTimeout(process.env.CI ? 120_000 : 480_000);
  const baseURL = test.info().project.use.baseURL as string;
  // Persona nueva con su workspace: el teamspace de la prueba no queda en el de las demás.
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
  try {
    const email = `srch-${uid()}@${uid()}.docs-search-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'personal', name: 'Busca', locale: 'en', apps: ['docs'] } });
    expect(onb.ok(), await onb.text()).toBe(true);

    const tag = `zq${uid()}`;
    const tsRes = await ctx.request.post('/api/docs/teamspaces', { data: { name: `Equipo ${tag}` } });
    expect(tsRes.ok(), await tsRes.text()).toBe(true);
    const tsId = ((await tsRes.json()) as { id: string }).id;
    const create = async (title: string, text: string, teamspace?: string) => {
      const doc = (await (await ctx.request.post('/api/docs/pages', { data: { title, ...(teamspace ? { teamspace_id: teamspace } : {}) } })).json()) as { id: string };
      const res = await ctx.request.patch(`/api/docs/pages/${doc.id}`, { data: { content: [{ id: 'p', type: 'paragraph', content: text }] } });
      expect(res.ok(), await res.text()).toBeTruthy();
      return doc.id;
    };
    const old = await create(`Vieja ${tag}`, 'Nada');
    const fresh = await create('Reciente', `Habla de ${tag} en el texto`);
    const team = await create(`Equipo ${tag}`, 'Nada', tsId);
    // Fechas que la interfaz no deja armar: una página editada hace 40 días y otra hace 3.
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const db = e2eDb();
    try {
      await db.execute({ sql: 'UPDATE docs_pages SET created_at = ?, updated_at = ? WHERE id = ?', args: [daysAgo(90), daysAgo(40), old] });
      await db.execute({ sql: 'UPDATE docs_pages SET created_at = ?, updated_at = ? WHERE id = ?', args: [daysAgo(10), daysAgo(3), team] });
    } finally {
      db.close();
    }

    const page = await ctx.newPage();
    await page.goto(`/en/app/docs/${fresh}`, { waitUntil: 'networkidle' });
    await page.getByRole('navigation', { name: 'Docs' }).getByRole('button', { name: /^Search/ }).click();
    const dialog = page.getByTestId('docs-switcher');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox', { name: 'Search pages' }).fill(tag);
    const titles = () => dialog.getByRole('listbox').getByRole('option').locator('.docs-switcher-title');
    // Sin filtros: los títulos primero (el más nuevo arriba) y después el que lo tiene en el texto.
    // Con next dev la primera búsqueda compila la ruta: más margen fuera de CI.
    await expect(titles()).toHaveText([`Equipo ${tag}`, `Vieja ${tag}`, 'Reciente'], { timeout: process.env.CI ? 30_000 : 180_000 });
    await shot(page, 'all');

    const filters = dialog.getByRole('group', { name: 'Search filters' });
    await filters.getByLabel('Edited', { exact: true }).selectOption('7');
    await expect(titles()).toHaveText([`Equipo ${tag}`, 'Reciente']);
    await filters.getByLabel('Titles only').check();
    await expect(titles()).toHaveText([`Equipo ${tag}`]);
    await shot(page, 'filtered');
    // Quitar filtros vuelve a todo.
    await filters.getByRole('button', { name: 'Clear filters' }).click();
    await expect(titles()).toHaveCount(3);
    await expect(filters.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);

    await filters.getByLabel('In', { exact: true }).selectOption({ label: `Equipo ${tag}` });
    await expect(titles()).toHaveText([`Equipo ${tag}`]);
    await filters.getByLabel('In', { exact: true }).selectOption({ label: 'Outside teamspaces' });
    await expect(titles()).toHaveText([`Vieja ${tag}`, 'Reciente']);
    await filters.getByLabel('In', { exact: true }).selectOption({ label: 'Everywhere' });

    await filters.getByLabel('Sort', { exact: true }).selectOption('edited');
    await expect(titles()).toHaveText(['Reciente', `Equipo ${tag}`, `Vieja ${tag}`]);
    await filters.getByLabel('Sort', { exact: true }).selectOption('edited_asc');
    await expect(titles()).toHaveText([`Vieja ${tag}`, `Equipo ${tag}`, 'Reciente']);

    // Sin resultados con filtros: el mensaje lo dice.
    await filters.getByLabel('Edited', { exact: true }).selectOption('1');
    await filters.getByLabel('Titles only').check();
    await expect(dialog.getByText('No pages match your search with these filters.')).toBeVisible();

    // Con el teclado: Tab pasa del cuadro a los filtros y vuelve; el foco no sale del buscador.
    await dialog.getByRole('combobox', { name: 'Search pages' }).focus();
    await page.keyboard.press('Tab');
    await expect(filters.getByLabel('Sort', { exact: true })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('combobox', { name: 'Search pages' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(filters.getByRole('button', { name: 'Clear filters' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('combobox', { name: 'Search pages' })).toBeFocused();
    // Las flechas en un filtro no mueven la lista, y Esc cierra el buscador desde un filtro.
    await filters.getByLabel('Sort', { exact: true }).focus();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Al reabrir, los filtros arrancan limpios.
    await page.getByRole('navigation', { name: 'Docs' }).getByRole('button', { name: /^Search/ }).click();
    await expect(dialog.getByLabel('Titles only')).not.toBeChecked();
    await page.keyboard.press('Escape');

    // 390 px: los filtros entran sin scroll lateral y con 40 px de alto para el dedo.
    const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    try {
      await phone.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
      const m = await phone.newPage();
      await m.goto(`/en/app/docs/${fresh}`, { waitUntil: 'networkidle' });
      await m.evaluate(() => window.dispatchEvent(new Event('zs:docs-switcher')));
      const md = m.getByTestId('docs-switcher');
      await expect(md).toBeVisible();
      await md.getByRole('combobox', { name: 'Search pages' }).fill(tag);
      await expect(md.getByRole('listbox').getByRole('option')).toHaveCount(3);
      expect(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const box = await md.getByTestId('docs-switcher-filters').boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      for (const id of ['docs-switcher-sort', 'docs-switcher-days', 'docs-switcher-teamspace']) {
        const b = await md.getByTestId(id).boundingBox();
        expect(b!.height, id).toBeGreaterThanOrEqual(40);
      }
      await shot(m, '390');
    } finally {
      await phone.close();
    }
  } finally {
    await ctx.close();
  }
});
