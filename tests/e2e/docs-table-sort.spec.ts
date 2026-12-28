import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Ordenar una tabla simple por la columna activa desde su menú de opciones (en Notion hay que pasarla a
 * base de datos para ordenar). El encabezado queda arriba, las filas se mueven enteras con su fondo, y
 * con celdas combinadas no se ofrece.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
type Block = { id: string; type: string; content: string; rows?: string[][]; cell_bg?: string[][] };

async function tablePage(request: APIRequestContext, rows: string[][], extra: Record<string, unknown> = {}) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Sort ${uid()}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: { content: [{ id: 'tb', type: 'table', content: '', rows, ...extra }, { id: 'p', type: 'paragraph', content: 'Below' }] },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return doc;
}
async function savedTable(request: APIRequestContext, id: string) {
  const p = (await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] };
  return p.content.find((b) => b.type === 'table');
}
const cell = (page: Page, r: number, c: number) => page.locator(`.docs-table [data-cell="${r}:${c}"]`);
const column = (page: Page, c: number, n: number) => Promise.all(Array.from({ length: n }, async (_, r) => (await cell(page, r, c).textContent()) ?? ''));

const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-table-sort-${name}.png` });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`Docs table: sort by the active column keeps the header and moves whole rows (${scheme})`, async ({ request, page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const doc = await tablePage(
      request,
      [
        ['Item', 'Qty'],
        ['item 10', '3'],
        ['Banana', '12'],
        ['', '7'],
        ['item 2', '1'],
      ],
      { header_row: true, cell_bg: [['', ''], ['', ''], ['red', 'red'], ['', ''], ['', '']] },
    );
    await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
    const menu = page.getByRole('menu', { name: 'Table actions' });

    // Por la primera columna, A → Z: natural ("item 2" antes que "item 10") y la vacía al final.
    await cell(page, 1, 0).click();
    await page.getByTestId('docs-table-menu').click();
    await shot(page, `menu-${scheme}`);
    await page.getByTestId('docs-table-sort-asc').click();
    await expect(menu).toHaveCount(0);
    await expect.poll(() => column(page, 0, 5)).toEqual(['Item', 'Banana', 'item 2', 'item 10', '']);
    expect(await column(page, 1, 5)).toEqual(['Qty', '12', '1', '3', '7']);
    await expect
      .poll(async () => {
        const t = await savedTable(request, doc.id);
        return { rows: t?.rows?.map((r) => r[0]), bg: t?.cell_bg?.map((r) => r[0] || '') };
      })
      .toEqual({ rows: ['Item', 'Banana', 'item 2', 'item 10', ''], bg: ['', 'red', '', '', ''] });

    // Por la segunda, Z → A: números de mayor a menor.
    await cell(page, 1, 1).click();
    await page.getByTestId('docs-table-menu').click();
    await page.getByTestId('docs-table-sort-desc').click();
    await expect.poll(() => column(page, 1, 5)).toEqual(['Qty', '12', '7', '3', '1']);
    await expect.poll(async () => (await savedTable(request, doc.id))?.rows?.map((r) => r[1])).toEqual(['Qty', '12', '7', '3', '1']);
    await shot(page, `sorted-${scheme}`);

    // 390px: sin scroll de costado y el menú sigue cerrando con Esc.
    await page.setViewportSize({ width: 390, height: 844 });
    await cell(page, 1, 0).click();
    await page.getByTestId('docs-table-menu').click();
    await page.getByTestId('docs-table-sort-asc').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('docs-table-sort-asc')).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await shot(page, `menu-390-${scheme}`);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  });
}

test('Docs table: sort is off with merged cells or a single row', async ({ request, page }) => {
  const merged = await tablePage(request, [['a', 'b'], ['c', 'd'], ['e', 'f']], { cell_merges: [[0, 0, 2, 1]] });
  await page.goto(`/en/app/docs/${merged.id}`, { waitUntil: 'networkidle' });
  await cell(page, 0, 1).click();
  await page.getByTestId('docs-table-menu').click();
  await expect(page.getByTestId('docs-table-sort-asc')).toBeDisabled();
  await expect(page.getByTestId('docs-table-sort-desc')).toBeDisabled();

  const single = await tablePage(request, [['Head'], ['only']], { header_row: true });
  await page.goto(`/en/app/docs/${single.id}`, { waitUntil: 'networkidle' });
  await cell(page, 1, 0).click();
  await page.getByTestId('docs-table-menu').click();
  await expect(page.getByTestId('docs-table-sort-asc')).toBeDisabled();
});
