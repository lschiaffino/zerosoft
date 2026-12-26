import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { LOOKS } from '../../lib/look';
import { switchLook } from './helpers/look';

/** Docs: combinar y separar celdas de una tabla simple (como en Notion). */

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; rows?: string[][]; cell_merges?: number[][] };

async function tablePage(request: APIRequestContext, rows: string[][], extra: Record<string, unknown> = {}) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Combinar ${uid()}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: { content: [{ id: 'tb', type: 'table', content: '', cells: 'html', rows, ...extra }, { id: 'p', type: 'paragraph', content: 'Debajo' }] },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return doc;
}

async function savedTable(request: APIRequestContext, id: string) {
  const p = (await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] };
  return p.content.find((b) => b.type === 'table');
}

const cell = (page: Page, r: number, c: number) => page.locator(`.docs-table [data-cell="${r}:${c}"]`);

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-table-merge-${name}.png` });
}

test('Docs table: merge with the next cell, merge a Shift+click range, Tab skips covered cells, unmerge', async ({ request, page }) => {
  test.setTimeout(180_000);
  const doc = await tablePage(request, [
    ['a', 'b', 'c'],
    ['d', 'e', 'f'],
    ['g', 'h', 'i'],
  ]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const menu = page.getByRole('menu', { name: 'Table actions' });
  await expect(page.locator('.docs-table [data-cell]')).toHaveCount(9);

  // Con la de la derecha: queda una celda de dos columnas con el texto de las dos.
  await cell(page, 0, 0).click();
  await page.getByTestId('docs-table-menu').click();
  await expect(menu).toBeVisible();
  await expect(page.getByTestId('docs-table-unmerge')).toHaveCount(0);
  await page.getByTestId('docs-table-merge-right').click();
  await expect(menu).toHaveCount(0);
  await expect(cell(page, 0, 1)).toHaveCount(0);
  await expect(page.locator('.docs-table td[data-col="0"]').first()).toHaveAttribute('colspan', '2');
  await expect(cell(page, 0, 0)).toHaveText('a\nb');
  await expect(cell(page, 0, 0)).toBeFocused();
  await expect.poll(async () => (await savedTable(request, doc.id))?.cell_merges, { timeout: 30_000 }).toEqual([[0, 0, 1, 2]]);

  // Tab desde la combinada saltea la tapada.
  await page.keyboard.press('Tab');
  await expect(cell(page, 0, 2)).toBeFocused();

  // Shift+clic elige un rango; Esc lo suelta y otro Shift+clic lo vuelve a elegir.
  await cell(page, 1, 0).click();
  await cell(page, 2, 1).click({ modifiers: ['Shift'] });
  await expect(page.locator('.docs-table .is-in-range')).toHaveCount(4);
  await page.keyboard.press('Escape');
  await expect(page.locator('.docs-table .is-in-range')).toHaveCount(0);
  await cell(page, 1, 0).click();
  await cell(page, 2, 1).click({ modifiers: ['Shift'] });
  await expect(page.locator('.docs-table .is-in-range')).toHaveCount(4);
  await shot(page, 'range');
  await page.getByTestId('docs-table-menu').click();
  await expect(page.getByTestId('docs-table-merge-right')).toHaveCount(0);
  await page.getByTestId('docs-table-merge').click();
  await expect(page.locator('.docs-table .is-in-range')).toHaveCount(0);
  await expect(page.locator('.docs-table [data-cell]')).toHaveCount(5);
  await expect(cell(page, 1, 0)).toHaveText('d\ne\ng\nh');
  await expect.poll(async () => (await savedTable(request, doc.id))?.cell_merges, { timeout: 30_000 }).toEqual([
    [0, 0, 1, 2],
    [1, 0, 2, 2],
  ]);
  await shot(page, 'merged');

  // Abajo de una combinada, ArrowDown y Enter saltan su alto: desde la fila 0 se baja a la 1 y de ahí, Enter crea una fila nueva.
  await cell(page, 1, 0).click();
  await page.keyboard.press('Enter');
  await expect(page.locator('.docs-table tbody > tr')).toHaveCount(4);
  await expect(cell(page, 3, 0)).toBeFocused();

  // Exportado a HTML lleva colspan y rowspan.
  await expect.poll(async () => (await savedTable(request, doc.id))?.rows?.length, { timeout: 30_000 }).toBe(4);
  const html = await (await request.get(`/api/docs/pages/${doc.id}/export?format=html`)).text();
  expect(html).toContain('colspan="2"');
  expect(html).toMatch(/rowspan="2" colspan="2"|colspan="2" rowspan="2"/);

  // Separar: el ancla conserva el texto y las demás vuelven vacías.
  await cell(page, 1, 0).click();
  await page.getByTestId('docs-table-menu').click();
  await page.getByTestId('docs-table-unmerge').click();
  await expect(cell(page, 2, 1)).toHaveText('');
  await expect(cell(page, 1, 0)).toHaveText('d\ne\ng\nh');
  await expect.poll(async () => (await savedTable(request, doc.id))?.cell_merges, { timeout: 30_000 }).toEqual([[0, 0, 1, 2]]);

  // El menú cierra con Esc y con un clic afuera.
  await page.getByTestId('docs-table-menu').click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.getByTestId('docs-table-menu').click();
  await page.locator('.docs-blocks .docs-editable', { hasText: 'Debajo' }).click();
  await expect(menu).toHaveCount(0);
});

test('Docs table: inserting a row inside a merged cell grows it, and the merged table reads right after a reload', async ({ request, page }) => {
  const doc = await tablePage(request, [['Grupo', '', 'x'], ['', '', 'y'], ['m', 'n', 'z']], { cell_merges: [[0, 0, 2, 2]] });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.docs-table [data-cell]')).toHaveCount(6);
  await cell(page, 0, 2).click();
  await page.getByTestId('docs-table-menu').click();
  await page.getByTestId('docs-table-row-below').click();
  await expect.poll(async () => (await savedTable(request, doc.id))?.cell_merges, { timeout: 30_000 }).toEqual([[0, 0, 3, 2]]);
  await page.reload({ waitUntil: 'networkidle' });
  const anchor = page.locator('.docs-table td[data-col="0"]').first();
  await expect(anchor).toHaveAttribute('rowspan', '3');
  await expect(anchor).toHaveAttribute('colspan', '2');
  await expect(cell(page, 0, 0)).toHaveText('Grupo');
});

test('Docs table: merged cells look right in the five looks, light and dark, at 1280 and 390', async ({ request, page, baseURL }) => {
  // Diez pasadas (cinco aspectos por dos anchos), cada una con su carga de página.
  test.setTimeout(300_000);
  const doc = await tablePage(request, [['Plan', '', 'Precio'], ['Básico', 'Mensual', '10'], ['', 'Anual', '100']], { header_row: true, cell_merges: [[0, 0, 1, 2], [1, 0, 2, 1]] });
  try {
    for (const [i, look] of LOOKS.entries()) {
      await switchLook(page, look, request);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.locator('.docs-table [data-cell]')).toHaveCount(7);
          // El ancla ocupa lo mismo que las celdas que tapa: la de dos columnas mide como las dos de abajo.
          const wide = (await page.locator('.docs-table th[data-col="0"]').boundingBox())!;
          const a = (await page.locator('.docs-table td[data-col="1"]').first().boundingBox())!;
          const tall = (await page.locator('.docs-table td[data-col="0"]').boundingBox())!;
          expect(Math.abs(wide.x + wide.width - (a.x + a.width))).toBeLessThanOrEqual(2);
          const rowsBox = await page.locator('.docs-table tbody > tr').evaluateAll((trs) => trs.map((tr) => tr.getBoundingClientRect().bottom));
          expect(Math.abs(tall.y + tall.height - rowsBox[2])).toBeLessThanOrEqual(2);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await shot(page, `${look}-${theme}-${width}`);
        });
      }
    }
  } finally {
    expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  }
});
