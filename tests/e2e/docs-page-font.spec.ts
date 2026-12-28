import fs from 'fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Docs: la tipografía de la página (menú de la página): la de siempre, con serifa o monoespaciada.
 * Cambia el título y el texto, se guarda y quien la lee la ve igual.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-page-font-${name}.png` });
}

const family = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontFamily);

test('Docs: elegir la tipografía de la página cambia el título y el texto, y queda guardada', async ({ request, page }) => {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Tipografía ${uid()}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: {
      content: [
        { id: 'h', type: 'heading', level: 2, content: 'Un encabezado' },
        { id: 'p', type: 'paragraph', content: 'Un párrafo con texto para leer.' },
        { id: 'c', type: 'code', content: 'const a = 1;' },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const base = { title: await family(page, '.docs-title'), text: await family(page, '.docs-paragraph'), code: await family(page, '.docs-block-code .docs-editable') };

  await page.getByRole('button', { name: 'Page options' }).click();
  const menu = page.getByRole('menu', { name: 'Page options' });
  const fonts = menu.getByRole('group', { name: 'Font' });
  await expect(fonts.getByRole('menuitemradio', { name: 'Default' })).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'menu');
  await fonts.getByRole('menuitemradio', { name: 'Serif' }).click();
  // El menú sigue abierto para probar otra, y la página ya cambió.
  await expect(fonts.getByRole('menuitemradio', { name: 'Serif' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => family(page, '.docs-title')).toMatch(/serif$/);
  expect(await family(page, '.docs-paragraph')).toMatch(/serif$/);
  expect(await family(page, '.docs-heading')).toMatch(/serif$/);
  expect(await family(page, '.docs-paragraph')).not.toBe(base.text);
  // El código sigue con su letra.
  expect(await family(page, '.docs-block-code .docs-editable')).toBe(base.code);
  await shot(page, 'serif');
  await expect.poll(async () => ((await (await request.get(`/api/docs/pages/${doc.id}`)).json()) as { font?: string }).font, { timeout: 15_000 }).toBe('serif');

  await fonts.getByRole('menuitemradio', { name: 'Mono' }).click();
  await expect.poll(() => family(page, '.docs-paragraph')).toMatch(/monospace$/);
  await shot(page, 'mono');
  await expect.poll(async () => ((await (await request.get(`/api/docs/pages/${doc.id}`)).json()) as { font?: string }).font, { timeout: 15_000 }).toBe('mono');
  // Esc cierra el menú.
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  // Al recargar sigue.
  await page.reload({ waitUntil: 'networkidle' });
  await expect.poll(() => family(page, '.docs-title')).toMatch(/monospace$/);

  // Volver a la de siempre.
  await page.getByRole('button', { name: 'Page options' }).click();
  await menu.getByRole('menuitemradio', { name: 'Default' }).click();
  await expect.poll(() => family(page, '.docs-title')).toBe(base.title);
  expect(await family(page, '.docs-paragraph')).toBe(base.text);
  await expect.poll(async () => ((await (await request.get(`/api/docs/pages/${doc.id}`)).json()) as { font?: string }).font, { timeout: 15_000 }).toBe('default');

  // Un valor desconocido no se guarda.
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { font: 'comic' } })).status()).toBe(400);

  // 390 px: las tres opciones entran en el menú, sin scroll lateral.
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Page options' }).click();
  const box = (await menu.getByTestId('docs-page-fonts').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, '390');
});
