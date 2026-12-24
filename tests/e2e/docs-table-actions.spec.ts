import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; rows?: string[][]; header_col?: boolean; col_widths?: number[] };

async function tablePage(request: APIRequestContext, rows: string[][], extra: Record<string, unknown> = {}) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Tabla ${uid()}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: { content: [{ id: 'tb', type: 'table', content: '', rows, ...extra }, { id: 'p', type: 'paragraph', content: 'Debajo' }] },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return doc;
}

async function savedTable(request: APIRequestContext, id: string) {
  const p = (await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] };
  return p.content.find((b) => b.type === 'table');
}

const cell = (page: Page, r: number, c: number) => page.locator(`textarea[data-cell="${r}:${c}"]`);

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-table-${name}.png` });
}

async function paste(page: Page, data: Record<string, string>) {
  await page.evaluate((d) => {
    const dt = new DataTransfer();
    for (const [k, v] of Object.entries(d)) dt.setData(k, v);
    document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, data);
}

/** Una acción del menú de opciones de la tabla ("···"), sobre la celda activa. */
async function tableAction(page: Page, testId: string) {
  await page.getByTestId('docs-table-menu').click();
  await page.getByTestId(testId).click();
}

test('Docs table: insert and delete rows and columns at the active cell, header column', async ({ request, page }) => {
  const doc = await tablePage(request, [['a', 'b'], ['c', 'd']]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

  const cells = page.locator('textarea[data-cell]');
  await expect(cells).toHaveCount(4);
  // Debajo de la tabla no hay barra de botones: las acciones están en el menú de opciones.
  const menu = page.getByRole('menu', { name: 'Table actions' });
  await expect(menu).toHaveCount(0);
  await expect(page.locator('.docs-table-wrap').getByRole('button')).toHaveCount(3);
  // La tabla ocupa el ancho del texto (el "+" de columnas va en el margen) y la página no se desplaza de costado.
  const tableBox = (await page.locator('.docs-table').boundingBox())!;
  const textBox = (await page.locator('.docs-blocks .docs-editable', { hasText: 'Debajo' }).boundingBox())!;
  expect(Math.abs(tableBox.x + tableBox.width - (textBox.x + textBox.width))).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await cell(page, 0, 0).click();
  await page.getByTestId('docs-table-menu').click();
  await expect(menu).toBeVisible();
  // El foco entra al menú y las flechas lo recorren.
  await expect(page.getByTestId('docs-table-row-above')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('docs-table-row-below')).toBeFocused();
  await shot(page, 'menu');
  await page.keyboard.press('Enter');
  // La acción cierra el menú y el foco vuelve a la celda (la fila nueva quedó debajo de la activa).
  await expect(menu).toHaveCount(0);
  await expect(cells).toHaveCount(6);
  await expect(cell(page, 1, 0)).toBeFocused();
  await expect(cell(page, 1, 0)).toHaveValue('');
  await tableAction(page, 'docs-table-col-left');
  await expect(cells).toHaveCount(9);
  await tableAction(page, 'docs-table-del-col');
  await expect(cells).toHaveCount(6);
  await tableAction(page, 'docs-table-del-row');
  await expect(cells).toHaveCount(4);

  // Encabezado: una casilla del menú. Esc lo cierra y devuelve el foco al botón.
  await page.getByTestId('docs-table-menu').click();
  await expect(page.getByTestId('docs-table-header-col')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('docs-table-header-col').click();
  await expect(page.getByTestId('docs-table-header-col')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(page.getByTestId('docs-table-menu')).toBeFocused();
  // Un clic afuera también lo cierra.
  await page.getByTestId('docs-table-menu').click();
  await expect(menu).toBeVisible();
  await page.locator('.docs-title').click();
  await expect(menu).toHaveCount(0);
  // "+" debajo agrega una fila al final.
  await page.getByTestId('docs-table-add-row').click();
  await expect(cells).toHaveCount(6);
  await cell(page, 2, 0).click();
  await tableAction(page, 'docs-table-del-row');
  await expect(cells).toHaveCount(4);

  await expect
    .poll(
      async () => {
        const t = await savedTable(request, doc.id);
        return JSON.stringify([t?.rows, t?.header_col]);
      },
      { timeout: 10_000 },
    )
    .toBe(JSON.stringify([[['a', 'b'], ['c', 'd']], true]));
});

test('Docs table: una celda muestra todo su texto, Shift+Enter hace un salto y Enter baja de fila', async ({ request, page }) => {
  const long = 'Una oración larga que antes quedaba cortada porque la celda era de una sola línea y ahora se ve entera en varios renglones.';
  const doc = await tablePage(request, [['Corto', long], ['c', 'd']]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

  // La celda larga ocupa varios renglones y no esconde nada; la corta de al lado se estira con la fila.
  const longCell = cell(page, 0, 1);
  const box = (await longCell.boundingBox())!;
  expect(box.height).toBeGreaterThan(60);
  expect(await longCell.evaluate((el: HTMLTextAreaElement) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  expect((await cell(page, 0, 0).boundingBox())!.height).toBeGreaterThan(60);
  await shot(page, 'wrap');

  // Shift+Enter: salto dentro de la celda. Enter: a la fila de abajo. "<" es texto.
  await cell(page, 1, 0).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('a < b');
  await expect(cell(page, 1, 0)).toHaveValue('c\na < b');
  await cell(page, 0, 0).click();
  await page.keyboard.press('Enter');
  await expect(cell(page, 1, 0)).toBeFocused();
  // En una celda de varios renglones, flecha arriba primero recorre el texto y recién después cambia de fila.
  await page.keyboard.press('ArrowUp');
  await expect(cell(page, 1, 0)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(cell(page, 0, 0)).toBeFocused();
  // En una de un renglón baja de fila enseguida.
  await page.keyboard.press('Tab');
  await expect(cell(page, 0, 1)).toBeFocused();
  await cell(page, 1, 1).click();
  await page.keyboard.press('ArrowUp');
  await expect(cell(page, 0, 1)).toBeFocused();

  await expect.poll(async () => (await savedTable(request, doc.id))?.rows, { timeout: 10_000 }).toEqual([['Corto', long], ['c\na < b', 'd']]);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(cell(page, 1, 0)).toHaveValue('c\na < b');

  // 390px: la página no se desplaza de costado y la celda sigue mostrando todo.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(cell(page, 0, 1)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await cell(page, 0, 1).evaluate((el: HTMLTextAreaElement) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await shot(page, 'wrap-390');
});

test('Docs table: el borde de una columna se arrastra, con teclado y doble clic vuelve al ancho automático', async ({ request, page }) => {
  const doc = await tablePage(request, [['Nombre', 'Notas', 'Dueña'], ['Lanzamiento', 'Falta el texto del email', 'Ana']], { header_row: true });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

  const handle = page.getByTestId('docs-table-resize-0');
  await expect(handle).toHaveAttribute('role', 'separator');
  const before = (await cell(page, 0, 0).boundingBox())!.width;
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + 40, hb.y + hb.height / 2, { steps: 4 });
  await page.mouse.move(hb.x + hb.width / 2 + 90, hb.y + hb.height / 2, { steps: 4 });
  await shot(page, 'resize-dragging');
  await page.mouse.up();

  // Un solo guardado, al soltar: la primera columna creció 90px y las otras quedaron como estaban.
  await expect.poll(async () => (await savedTable(request, doc.id))?.col_widths?.length, { timeout: 10_000 }).toBe(3);
  const saved = (await savedTable(request, doc.id))!.col_widths!;
  expect(Math.abs(saved[0] - (before + 90))).toBeLessThanOrEqual(3);
  expect(Math.abs(saved[1] - before)).toBeLessThanOrEqual(3);
  await expect.poll(async () => Math.round((await cell(page, 0, 0).boundingBox())!.width)).toBeGreaterThan(before + 80);

  // Con el teclado: flecha derecha suma 16px.
  await handle.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await savedTable(request, doc.id))?.col_widths?.[0], { timeout: 10_000 }).toBe(saved[0] + 16);

  // Se mantiene al recargar, y una columna nueva entra sin romper los anchos.
  await page.reload({ waitUntil: 'networkidle' });
  await expect.poll(async () => Math.round((await cell(page, 0, 0).boundingBox())!.width)).toBeGreaterThan(before + 90);
  await cell(page, 0, 0).click();
  await tableAction(page, 'docs-table-col-right');
  await expect.poll(async () => (await savedTable(request, doc.id))?.col_widths, { timeout: 10_000 }).toEqual([saved[0] + 16, 0, saved[1], saved[2]]);
  await shot(page, 'resized');

  // En el teléfono la tabla ancha se desplaza dentro de su bloque, no la página.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(cell(page, 0, 0)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await page.locator('.docs-table-scroll').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await shot(page, 'resized-390');
  await page.setViewportSize({ width: 1280, height: 800 });

  // Doble clic en el borde: vuelve a repartir el ancho de la página.
  await page.getByTestId('docs-table-resize-0').dblclick();
  await expect.poll(async () => (await savedTable(request, doc.id))?.col_widths ?? null, { timeout: 10_000 }).toBeNull();
});

test('Docs table: pegar celdas de una planilla o una tabla copiada llena la grilla', async ({ request, page }) => {
  const doc = await tablePage(request, [['a', 'b'], ['c', 'd']]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

  // Desde la celda 1:1, tres columnas por dos filas: la tabla crece a 3 × 4.
  await cell(page, 1, 1).click();
  await paste(page, { 'text/plain': 'x\ty\tz\n1\t"dos\nrenglones"\t3\n' });
  await expect(page.locator('textarea[data-cell]')).toHaveCount(12);
  await expect(cell(page, 2, 2)).toHaveValue('dos\nrenglones');
  await expect
    .poll(async () => (await savedTable(request, doc.id))?.rows, { timeout: 10_000 })
    .toEqual([['a', 'b', '', ''], ['c', 'x', 'y', 'z'], ['', '1', 'dos\nrenglones', '3']]);

  // Una tabla copiada de un documento (HTML, sin tabs en el texto plano).
  await cell(page, 0, 2).click();
  await paste(page, {
    'text/html': '<meta charset="utf-8"><table><tbody><tr><td><p><span>Uno</span></p></td><td><p><span>Dos</span></p><p><span>y medio</span></p></td></tr></tbody></table>',
    'text/plain': 'Uno\nDos\ny medio',
  });
  await expect(cell(page, 0, 2)).toHaveValue('Uno');
  await expect(cell(page, 0, 3)).toHaveValue('Dos\ny medio');

  // Un texto común se pega dentro de la celda, sin tocar las demás.
  await cell(page, 0, 0).click();
  await page.keyboard.press('End');
  await paste(page, { 'text/plain': ' y algo más' });
  await expect(page.locator('textarea[data-cell]')).toHaveCount(12);
  await expect(cell(page, 0, 1)).toHaveValue('b');
  await shot(page, 'pasted');
});

test('Docs table: mover y duplicar filas y columnas desde el menú, con el ancho de la columna', async ({ request, page }) => {
  const doc = await tablePage(request, [['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']], { col_widths: [120, 200, 160] });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const menu = page.getByRole('menu', { name: 'Table actions' });
  const rowOf = async (r: number) => Promise.all([0, 1, 2].map((c) => cell(page, r, c).inputValue()));

  // Mover deja el menú abierto: se puede seguir moviendo sin volver a abrirlo.
  await cell(page, 0, 0).click();
  await page.getByTestId('docs-table-menu').click();
  await expect(page.getByTestId('docs-table-move-row-up')).toBeDisabled();
  await expect(page.getByTestId('docs-table-move-col-left')).toBeDisabled();
  await page.getByTestId('docs-table-move-row-down').click();
  await expect(menu).toBeVisible();
  await expect(menu).toContainText('Row 2, column 1');
  expect(await rowOf(0)).toEqual(['d', 'e', 'f']);
  expect(await rowOf(1)).toEqual(['a', 'b', 'c']);
  // Con el teclado, hasta la última fila: el botón se deshabilita y el foco sigue dentro del menú.
  await page.keyboard.press('Enter');
  expect(await rowOf(2)).toEqual(['a', 'b', 'c']);
  await expect(page.getByTestId('docs-table-move-row-down')).toBeDisabled();
  await expect(page.getByTestId('docs-table-move-row-up')).toBeFocused();
  await shot(page, 'move-menu');
  const menuBox = (await menu.boundingBox())!;
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(page.viewportSize()!.height);

  // La columna se mueve con su ancho.
  await page.getByTestId('docs-table-move-col-right').click();
  await expect(menu).toContainText('Row 3, column 2');
  expect(await rowOf(2)).toEqual(['b', 'a', 'c']);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect
    .poll(async () => JSON.stringify(await savedTable(request, doc.id).then((t) => [t?.rows, t?.col_widths])), { timeout: 10_000 })
    .toBe(JSON.stringify([[['e', 'd', 'f'], ['h', 'g', 'i'], ['b', 'a', 'c']], [200, 120, 160]]));

  // Duplicar cierra el menú y deja el foco en la copia.
  await cell(page, 0, 0).click();
  await tableAction(page, 'docs-table-dup-row');
  await expect(menu).toHaveCount(0);
  await expect(cell(page, 1, 0)).toBeFocused();
  await expect(cell(page, 1, 0)).toHaveValue('e');
  await tableAction(page, 'docs-table-dup-col');
  await expect(cell(page, 1, 1)).toBeFocused();
  await expect(page.locator('textarea[data-cell]')).toHaveCount(16);
  await expect
    .poll(async () => JSON.stringify(await savedTable(request, doc.id).then((t) => [t?.rows, t?.col_widths])), { timeout: 10_000 })
    .toBe(JSON.stringify([[['e', 'e', 'd', 'f'], ['e', 'e', 'd', 'f'], ['h', 'h', 'g', 'i'], ['b', 'b', 'a', 'c']], [200, 200, 120, 160]]));
  await shot(page, 'moved');
});

test('Docs table: el menú de la tabla entra en el teléfono y se desplaza por dentro', async ({ request, page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const doc = await tablePage(request, [['a', 'b'], ['c', 'd']]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await cell(page, 1, 1).click();
  await page.getByTestId('docs-table-menu').click();
  const menu = page.getByRole('menu', { name: 'Table actions' });
  await expect(menu).toBeVisible();
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  // Entero dentro de la pantalla: no más alto que el lugar que tiene.
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(700);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'menu-mobile');
  // La última opción se alcanza desplazando el menú.
  await page.getByTestId('docs-table-header-col').scrollIntoViewIfNeeded();
  await page.getByTestId('docs-table-move-col-left').click();
  await expect(cell(page, 0, 0)).toHaveValue('b');
  // El botón usado quedó deshabilitado (primera columna): el foco pasa a otro del menú y Esc cierra.
  await expect(page.getByTestId('docs-table-move-col-left')).toBeDisabled();
  await expect(page.getByTestId('docs-table-move-row-up')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
});
