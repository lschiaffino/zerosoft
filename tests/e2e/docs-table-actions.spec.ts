import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; rows?: string[][]; header_col?: boolean; col_widths?: number[]; cells?: string; cell_bg?: string[][] };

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

const cell = (page: Page, r: number, c: number) => page.locator(`.docs-table [data-cell="${r}:${c}"]`);
/** El texto de una celda (con sus saltos de línea), sin el formato. */
const cellValue = async (page: Page, r: number, c: number) => (await cell(page, r, c).textContent()) ?? '';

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

  const cells = page.locator('.docs-table [data-cell]');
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
  await expect.poll(() => cellValue(page, 1, 0)).toBe('');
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
  expect(await longCell.evaluate((el: HTMLElement) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  expect((await cell(page, 0, 0).boundingBox())!.height).toBeGreaterThan(60);
  await shot(page, 'wrap');

  // Shift+Enter: salto dentro de la celda. Enter: a la fila de abajo. "<" es texto.
  await cell(page, 1, 0).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('a < b');
  await expect.poll(() => cellValue(page, 1, 0)).toBe('c\na < b');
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

  await expect.poll(async () => (await savedTable(request, doc.id))?.rows, { timeout: 10_000 }).toEqual([['Corto', long], ['c\na &lt; b', 'd']]);
  await page.reload({ waitUntil: 'networkidle' });
  await expect.poll(() => cellValue(page, 1, 0)).toBe('c\na < b');

  // 390px: la página no se desplaza de costado y la celda sigue mostrando todo.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle' });
  await expect(cell(page, 0, 1)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await cell(page, 0, 1).evaluate((el: HTMLElement) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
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
  await expect(page.locator('.docs-table [data-cell]')).toHaveCount(12);
  await expect.poll(() => cellValue(page, 2, 2)).toBe('dos\nrenglones');
  await expect
    .poll(async () => (await savedTable(request, doc.id))?.rows, { timeout: 10_000 })
    .toEqual([['a', 'b', '', ''], ['c', 'x', 'y', 'z'], ['', '1', 'dos\nrenglones', '3']]);

  // Una tabla copiada de un documento (HTML, sin tabs en el texto plano).
  await cell(page, 0, 2).click();
  await paste(page, {
    'text/html': '<meta charset="utf-8"><table><tbody><tr><td><p><span>Uno</span></p></td><td><p><span>Dos</span></p><p><span>y medio</span></p></td></tr></tbody></table>',
    'text/plain': 'Uno\nDos\ny medio',
  });
  await expect.poll(() => cellValue(page, 0, 2)).toBe('Uno');
  await expect.poll(() => cellValue(page, 0, 3)).toBe('Dos\ny medio');

  // Un texto común se pega dentro de la celda, sin tocar las demás.
  await cell(page, 0, 0).click();
  await page.keyboard.press('End');
  await paste(page, { 'text/plain': ' y algo más' });
  await expect(page.locator('.docs-table [data-cell]')).toHaveCount(12);
  await expect.poll(() => cellValue(page, 0, 1)).toBe('b');
  await shot(page, 'pasted');
});

test('Docs table: mover y duplicar filas y columnas desde el menú, con el ancho de la columna', async ({ request, page }) => {
  const doc = await tablePage(request, [['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']], { col_widths: [120, 200, 160] });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const menu = page.getByRole('menu', { name: 'Table actions' });
  const rowOf = async (r: number) => Promise.all([0, 1, 2].map((c) => cellValue(page, r, c)));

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
  await expect.poll(() => cellValue(page, 1, 0)).toBe('e');
  await tableAction(page, 'docs-table-dup-col');
  await expect(cell(page, 1, 1)).toBeFocused();
  await expect(page.locator('.docs-table [data-cell]')).toHaveCount(16);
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
  await expect.poll(() => cellValue(page, 0, 0)).toBe('b');
  // El botón usado quedó deshabilitado (primera columna): el foco pasa a otro del menú y Esc cierra.
  await expect(page.getByTestId('docs-table-move-col-left')).toBeDisabled();
  await expect(page.getByTestId('docs-table-move-row-up')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
});

/** Selecciona un tramo del texto de una celda (por posición de caracteres), como con el mouse. */
async function selectInCell(page: Page, r: number, c: number, start: number, end: number) {
  await cell(page, r, c).evaluate(
    (el, [from, to]) => {
      (el as HTMLElement).focus();
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      let pos = 0;
      let node = walker.nextNode();
      let started = false;
      while (node) {
        const len = node.textContent?.length ?? 0;
        if (!started && from <= pos + len) {
          range.setStart(node, from - pos);
          started = true;
        }
        if (started && to <= pos + len) {
          range.setEnd(node, to - pos);
          break;
        }
        pos += len;
        node = walker.nextNode();
      }
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
    },
    [start, end],
  );
}

test('Docs table: negrita, cursiva y links dentro de una celda, en el editor y en la página publicada', async ({ request, page }) => {
  // Una tabla vieja, de texto plano: "&" y "<" son texto.
  const doc = await tablePage(request, [['R&D a < b', 'hola mundo'], ['c', 'd']]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await expect.poll(() => cellValue(page, 0, 0)).toBe('R&D a < b');
  const bar = page.getByRole('toolbar', { name: 'Text format' });
  await expect(bar).toHaveCount(0);

  // Con texto seleccionado aparece la barra de formato.
  await selectInCell(page, 0, 1, 5, 10);
  await expect(bar).toBeVisible();
  const bold = page.getByTestId('docs-table-format-bold');
  await expect(bold).toHaveAttribute('aria-pressed', 'false');
  await bold.click();
  await expect(cell(page, 0, 1).locator('strong')).toHaveText('mundo');
  // La selección sigue en su lugar: la barra queda y marca la negrita.
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  // Con el teclado: cursiva.
  await page.keyboard.press('ControlOrMeta+i');
  await expect(cell(page, 0, 1).locator('em')).toHaveText('mundo');
  await shot(page, 'format-bar');

  // Link: el cuadro toma el foco; Esc lo cierra y vuelve a la celda con la selección.
  await page.getByTestId('docs-table-format-link').click();
  const linkBox = page.getByRole('dialog', { name: 'Link' });
  const linkInput = page.getByTestId('docs-table-link-input');
  await expect(linkInput).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(linkBox).toHaveCount(0);
  await expect(cell(page, 0, 1)).toBeFocused();
  await expect(bar).toBeVisible();
  // Un clic afuera también lo cierra.
  await page.keyboard.press('ControlOrMeta+k');
  await expect(linkInput).toBeFocused();
  await page.locator('.docs-title').click();
  await expect(linkBox).toHaveCount(0);
  // Con Enter queda el link (sin esquema se asume https).
  await selectInCell(page, 0, 1, 5, 10);
  await page.keyboard.press('ControlOrMeta+k');
  await linkInput.fill('example.com/precios');
  await page.keyboard.press('Enter');
  await expect(linkBox).toHaveCount(0);
  await expect(cell(page, 0, 1).locator('a')).toHaveAttribute('href', 'https://example.com/precios');
  await expect.poll(() => cellValue(page, 0, 1)).toBe('hola mundo');
  // Escribir después no arrastra el formato de la tabla ni rompe el texto de al lado.
  await cell(page, 0, 0).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' & c');
  await expect.poll(() => cellValue(page, 0, 0)).toBe('R&D a < b & c');
  // Un link javascript: no se guarda como link.
  await selectInCell(page, 1, 0, 0, 1);
  await page.keyboard.press('ControlOrMeta+k');
  await linkInput.fill('javascript:alert(1)');
  await page.keyboard.press('Enter');
  await expect(cell(page, 1, 0).locator('a')).toHaveCount(0);
  await shot(page, 'format-done');

  // Guardado: la tabla pasa a celdas con formato y lo que era texto queda escapado.
  await expect
    .poll(
      async () => {
        const t = await savedTable(request, doc.id);
        const rich = t?.rows?.[0]?.[1] ?? '';
        return [t?.cells, t?.rows?.[0]?.[0], /<strong>/.test(rich), /<em>/.test(rich), /href="https:\/\/example\.com\/precios"/.test(rich), t?.rows?.[1]?.[0]];
      },
      { timeout: 10_000 },
    )
    .toEqual(['html', 'R&amp;D a &lt; b &amp; c', true, true, true, 'c']);

  // Al recargar sigue igual.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(cell(page, 0, 1).locator('a strong')).toHaveCount(1);
  await expect.poll(() => cellValue(page, 0, 0)).toBe('R&D a < b & c');
  // Escribir en una celda con link no mueve el cursor (lo guardado y lo que hay en pantalla coinciden).
  await cell(page, 1, 1).click();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(cell(page, 0, 1)).toBeFocused();
  await page.keyboard.type(' y más');
  await expect.poll(() => cellValue(page, 0, 1)).toBe('hola mundo y más');
  // Guardado antes de publicar por la API: si no, el PATCH de publicar adelanta la base y el guardado pendiente
  // (que sale recién al recargar) choca con ella y no llega a la página publicada (falló así en CI).
  await expect.poll(async () => (await savedTable(request, doc.id))?.rows?.[0]?.[1] ?? '', { timeout: 10_000 }).toContain(' y m');

  // 390 px: la barra entra en la pantalla y la página no se desplaza de costado.
  await page.setViewportSize({ width: 390, height: 800 });
  await selectInCell(page, 0, 1, 0, 4);
  await expect(bar).toBeVisible();
  const box = (await bar.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'format-390');
  await page.setViewportSize({ width: 1280, height: 720 });

  // Página publicada: el mismo formato, con el link que abre.
  const pub = await request.patch(`/api/docs/pages/${doc.id}`, { data: { published: true } });
  expect(pub.ok(), await pub.text()).toBeTruthy();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Share/ }).click();
  const publicHref = await page.locator('.docs-public-meta a').first().getAttribute('href');
  await page.goto(publicHref!, { waitUntil: 'networkidle' });
  const first = page.locator('table tr').first();
  await expect(first.locator('td, th').first()).toHaveText('R&D a < b & c');
  await expect(first.locator('a')).toHaveAttribute('href', 'https://example.com/precios');
  await expect(first.locator('a strong')).toHaveText('mundo');
  await expect(first.locator('td, th').nth(1)).toHaveText('hola mundo y más');
  await shot(page, 'format-published');
});

/** Arrastra un asa (de fila o de columna) hasta el centro de otra celda, con el mouse. */
async function dragGrip(page: Page, testId: string, to: [number, number], drop = true) {
  const grip = page.getByTestId(testId);
  const from = (await grip.boundingBox())!;
  const target = (await cell(page, to[0], to[1]).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 6, from.y + from.height / 2 + 6);
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 6 });
  if (drop) await page.mouse.up();
}

test('Docs table: arrastrar una fila o una columna de su asa la cambia de lugar', async ({ request, page }) => {
  const doc = await tablePage(request, [['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']], { col_widths: [120, 200, 160] });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const rowOf = async (r: number) => Promise.all([0, 1, 2].map((c) => cellValue(page, r, c)));
  // Las asas no suman botones debajo ni en el orden del teclado.
  await expect(page.locator('.docs-table-wrap').getByRole('button')).toHaveCount(3);

  // El asa de una fila aparece al pasar por ella.
  const rowGrip = page.getByTestId('docs-table-grip-row-0');
  await expect(rowGrip).toHaveCSS('opacity', '0');
  await cell(page, 0, 1).hover();
  await expect(rowGrip).not.toHaveCSS('opacity', '0');

  // Mientras se arrastra, una línea marca dónde cae; Esc suelta sin mover.
  await dragGrip(page, 'docs-table-grip-row-0', [2, 1], false);
  await expect(page.locator('.docs-table td.drop-below')).toHaveCount(3);
  await expect(page.locator('.docs-table td.is-moving')).toHaveCount(3);
  await shot(page, 'drag-row');
  await page.keyboard.press('Escape');
  await expect(page.locator('.docs-table td.drop-below')).toHaveCount(0);
  await page.mouse.up();
  expect(await rowOf(0)).toEqual(['a', 'b', 'c']);

  // Soltar: la primera fila pasa a ser la última.
  await cell(page, 0, 1).hover();
  await dragGrip(page, 'docs-table-grip-row-0', [2, 1]);
  await expect.poll(() => rowOf(2)).toEqual(['a', 'b', 'c']);
  expect(await rowOf(0)).toEqual(['d', 'e', 'f']);
  // Hacia arriba: la última vuelve al medio.
  await cell(page, 2, 1).hover();
  await dragGrip(page, 'docs-table-grip-row-2', [1, 1]);
  await expect.poll(() => rowOf(1)).toEqual(['a', 'b', 'c']);

  // Columnas: la tercera va adelante, con su ancho.
  await cell(page, 1, 2).hover();
  await dragGrip(page, 'docs-table-grip-col-2', [1, 0], false);
  await expect(page.locator('.docs-table td.drop-left')).toHaveCount(3);
  await shot(page, 'drag-col');
  await page.mouse.up();
  await expect.poll(() => rowOf(0)).toEqual(['f', 'd', 'e']);
  await expect
    .poll(async () => JSON.stringify(await savedTable(request, doc.id).then((t) => [t?.rows, t?.col_widths])), { timeout: 10_000 })
    .toBe(JSON.stringify([[['f', 'd', 'e'], ['c', 'a', 'b'], ['i', 'g', 'h']], [160, 120, 200]]));

  // Un clic en el asa (sin arrastrar) no mueve nada y deja activa esa fila.
  await cell(page, 0, 0).click();
  await cell(page, 2, 1).hover();
  await page.getByTestId('docs-table-grip-row-2').click();
  await expect(cell(page, 2, 0)).toBeFocused();
  expect(await rowOf(2)).toEqual(['i', 'g', 'h']);

  // 390 px: con la celda activa las asas están, y la página no se desplaza de costado.
  await page.setViewportSize({ width: 390, height: 800 });
  await cell(page, 1, 0).click();
  await expect(page.getByTestId('docs-table-grip-row-1')).not.toHaveCSS('opacity', '0');
  await expect(page.getByTestId('docs-table-grip-col-0')).not.toHaveCSS('opacity', '0');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'drag-390');
});

const bgOf = (page: Page, selector: string) => page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);

test('Docs table: fondo de color para una celda, una fila o una columna, y lo nuevo hereda', async ({ request, page }) => {
  const { id } = await tablePage(request, [
    ['Plan', 'Precio', 'Notas'],
    ['Básico', '10', 'Mensual'],
    ['Equipo', '25', 'Anual'],
  ]);
  await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
  const td = (r: number, c: number) => `.docs-table tr:nth-child(${r + 1}) > :nth-child(${c + 1})`;
  const plain = await bgOf(page, td(1, 1));

  // Una celda.
  await cell(page, 1, 1).click();
  await page.getByTestId('docs-table-menu').click();
  const menu = page.getByRole('menu', { name: 'Table actions' });
  await expect(page.getByTestId('docs-table-bg-scope-cell')).toHaveAttribute('aria-checked', 'true');
  await shot(page, 'bg-menu');
  await page.getByTestId('docs-table-bg-yellow').click();
  await expect(menu).toHaveCount(0);
  await expect(page.locator(td(1, 1))).toHaveAttribute('data-color', 'yellow_bg');
  expect(await bgOf(page, td(1, 1))).not.toBe(plain);
  await expect(cell(page, 1, 1)).toBeFocused();

  // Una columna entera: el menú recuerda a qué se aplica y marca el color que ya tiene.
  await cell(page, 2, 2).click();
  await page.getByTestId('docs-table-menu').click();
  await page.getByTestId('docs-table-bg-scope-col').click();
  await page.getByTestId('docs-table-bg-blue').click();
  for (const r of [0, 1, 2]) await expect(page.locator(td(r, 2))).toHaveAttribute('data-color', 'blue_bg');
  await page.getByTestId('docs-table-menu').click();
  await expect(page.getByTestId('docs-table-bg-scope-col')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('docs-table-bg-blue')).toHaveAttribute('aria-checked', 'true');
  // Una fila entera.
  await page.getByTestId('docs-table-bg-scope-row').click();
  await page.getByTestId('docs-table-bg-green').click();
  for (const c of [0, 1, 2]) await expect(page.locator(td(2, c))).toHaveAttribute('data-color', 'green_bg');
  await shot(page, 'bg-painted');
  await expect
    .poll(async () => (await savedTable(request, id))?.cell_bg, { timeout: 10_000 })
    .toEqual([
      ['', '', 'blue'],
      ['', 'yellow', 'blue'],
      ['green', 'green', 'green'],
    ]);

  // Una columna nueva hereda el fondo de la fila pintada entera; en las demás filas entra sin fondo.
  await cell(page, 2, 0).click();
  await tableAction(page, 'docs-table-col-right');
  await expect(page.locator(td(2, 1))).toHaveAttribute('data-color', 'green_bg');
  await expect(page.locator(td(1, 1))).not.toHaveAttribute('data-color', /./);
  // Mover la fila verde arriba: el fondo viaja con ella.
  await cell(page, 2, 0).click();
  await page.getByTestId('docs-table-menu').click();
  await page.getByTestId('docs-table-move-row-up').click();
  await page.keyboard.press('Escape');
  await expect(page.locator(td(1, 0))).toHaveAttribute('data-color', 'green_bg');
  await expect(page.locator(td(2, 2))).toHaveAttribute('data-color', 'yellow_bg');
  await expect
    .poll(async () => (await savedTable(request, id))?.cell_bg, { timeout: 10_000 })
    .toEqual([
      ['', '', '', 'blue'],
      ['green', 'green', 'green', 'green'],
      ['', '', 'yellow', 'blue'],
    ]);

  // Sacar el fondo de la fila, y con el teclado: el menú se recorre con las flechas y Esc lo cierra.
  await cell(page, 1, 0).click();
  await page.getByTestId('docs-table-menu').click();
  await page.getByTestId('docs-table-bg-none').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(td(1, 0))).not.toHaveAttribute('data-color', /./);
  await page.getByTestId('docs-table-menu').click();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  // 390 px: el menú entra, sin scroll lateral.
  await page.setViewportSize({ width: 390, height: 844 });
  await cell(page, 2, 0).click();
  await page.getByTestId('docs-table-menu').click();
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await expect(page.getByTestId('docs-table-bg-red')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'bg-390');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 720 });

  // Página publicada: los mismos fondos.
  const pub = await request.patch(`/api/docs/pages/${id}`, { data: { published: true } });
  expect(pub.ok(), await pub.text()).toBeTruthy();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Share/ }).click();
  const publicHref = await page.locator('.docs-public-meta a').first().getAttribute('href');
  await page.goto(publicHref!, { waitUntil: 'networkidle' });
  const pubCell = page.locator('table tr').nth(2).locator('td, th').nth(2);
  await expect(pubCell).toHaveAttribute('data-color', 'yellow_bg');
  const pubPlain = await page.locator('table tr').nth(1).locator('td, th').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await pubCell.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(pubPlain);
  await shot(page, 'bg-published');
});

test('Docs table: los fondos de celda se distinguen y se leen en los cinco aspectos, en claro y en oscuro', async ({ browser }) => {
  // Con next dev cada aspecto compila lo suyo: mucho más margen fuera de CI.
  test.setTimeout(process.env.CI ? 240_000 : 900_000);
  const baseURL = test.info().project.use.baseURL as string;
  for (const look of ['current', 'lines', 'classic', 'liquid', 'retro']) {
    const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } });
    const email = `tablebg-${uid()}@${uid()}.docs-table-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'personal', name: 'Tabla', locale: 'en', apps: ['docs'] } });
    expect(onb.ok(), await onb.text()).toBe(true);
    const db = e2eDb();
    try {
      await db.execute({ sql: 'UPDATE users SET ui_look = ? WHERE email = ?', args: [look, email] });
    } finally {
      db.close();
    }
    await ctx.addCookies([{ name: 'zs_look', value: look, url: baseURL }]);
    const { id } = await tablePage(ctx.request, [['Plan', 'Precio'], ['Básico', '10']], {
      header_row: true,
      cell_bg: [['red', ''], ['', 'yellow']],
    });
    const p = await ctx.newPage();
    try {
      for (const scheme of ['light', 'dark'] as const) {
        await p.emulateMedia({ colorScheme: scheme });
        await p.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
        await expect(p.locator('html'), look).toHaveAttribute('data-look', look);
        const colors = await p.evaluate(() => {
          const at = (r: number, c: number) => document.querySelector(`.docs-table tr:nth-child(${r}) > :nth-child(${c})`)!;
          const bg = (el: Element) => getComputedStyle(el).backgroundColor;
          const lum = (css: string) => {
            // color-mix deja el color en oklab o en rgb según el navegador: se pinta en un canvas para leerlo.
            const cv = document.createElement('canvas');
            cv.width = cv.height = 1;
            const g = cv.getContext('2d')!;
            g.fillStyle = css;
            g.fillRect(0, 0, 1, 1);
            const [r, gg, b] = [...g.getImageData(0, 0, 1, 1).data].map((v) => {
              const x = v / 255;
              return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r + 0.7152 * gg + 0.0722 * b;
          };
          const painted = at(2, 2);
          const text = getComputedStyle(painted.querySelector('.docs-table-cell')!).color;
          const [hi, lo] = [lum(text), lum(bg(painted))].sort((a, b) => b - a);
          return { head: bg(at(1, 1)), plainHead: bg(at(1, 2)), cell: bg(painted), plain: bg(at(2, 1)), contrast: (hi + 0.05) / (lo + 0.05) };
        });
        // El fondo se ve (distinto de una celda sin pintar, también sobre el encabezado) y el texto se lee.
        expect(colors.cell, `${look} ${scheme}`).not.toBe(colors.plain);
        expect(colors.head, `${look} ${scheme}`).not.toBe(colors.plainHead);
        expect(colors.contrast, `${look} ${scheme}`).toBeGreaterThan(4.5);
        await shot(p, `bg-${look}-${scheme}`);
      }
    } finally {
      await ctx.close();
    }
  }
});


test('Docs table: color de texto y de fondo en parte del texto de una celda', async ({ request, page }) => {
  const doc = await tablePage(request, [['Plan', 'hola mundo'], ['c', 'd']], { cells: 'html' });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await selectInCell(page, 0, 1, 5, 10);
  const bar = page.getByRole('toolbar', { name: 'Text format' });
  await expect(bar).toBeVisible();
  const colorBtn = page.getByTestId('docs-table-format-color');
  const menu = page.getByTestId('docs-table-format-colors');
  await colorBtn.click();
  await expect(menu).toBeVisible();
  // Esc cierra el menú y deja la barra y la selección.
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(bar).toBeVisible();

  await colorBtn.click();
  // La barra flota fuera del editor: las muestras igual llevan su color.
  const swatch = (id: string) => menu.getByTestId(id).locator('.docs-color-swatch').evaluate((el) => getComputedStyle(el).color);
  expect(await swatch('docs-table-color-red')).not.toBe(await swatch('docs-table-color-default'));
  await menu.getByRole('menuitem', { name: 'Red', exact: true }).click();
  await expect(menu).toHaveCount(0);
  const painted = cell(page, 0, 1).locator('span[data-color="red"]');
  await expect(painted).toHaveText('mundo');
  const ink = await cell(page, 0, 0).evaluate((el) => getComputedStyle(el).color);
  expect(await painted.evaluate((el) => getComputedStyle(el).color)).not.toBe(ink);
  // La selección sigue: otro color lo reemplaza (no se anidan).
  await colorBtn.click();
  await menu.getByRole('menuitem', { name: 'Yellow background' }).click();
  const bg = cell(page, 0, 1).locator('span[data-color="yellow_bg"]');
  await expect(bg).toHaveText('mundo');
  await expect(cell(page, 0, 1).locator('span[data-color]')).toHaveCount(1);
  expect(await bg.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await shot(page, 'cell-text-color');
  await expect
    .poll(async () => (await savedTable(request, doc.id))?.rows?.[0]?.[1], { timeout: 10_000 })
    .toBe('hola <span data-color="yellow_bg">mundo</span>');

  // Un clic afuera cierra el menú.
  await colorBtn.click();
  await expect(menu).toBeVisible();
  await cell(page, 0, 0).click();
  await expect(menu).toHaveCount(0);

  // Default lo quita.
  await selectInCell(page, 0, 1, 5, 10);
  await colorBtn.click();
  await menu.getByRole('menuitem', { name: 'Default' }).click();
  await expect(cell(page, 0, 1).locator('span[data-color]')).toHaveCount(0);
  await expect.poll(async () => (await savedTable(request, doc.id))?.rows?.[0]?.[1], { timeout: 10_000 }).toBe('hola mundo');

  // 390 px: el menú de colores entra en la pantalla.
  await page.setViewportSize({ width: 390, height: 844 });
  await selectInCell(page, 0, 1, 5, 10);
  await colorBtn.click();
  const box = await menu.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, 'cell-text-color-390');
});

test('Docs table: [[ en una celda busca una página y deja el link, que abre la página', async ({ request, page }) => {
  const tag = uid();
  const target = (await (await request.post('/api/docs/pages', { data: { title: `Destino ${tag}` } })).json()) as { id: string };
  const doc = await tablePage(request, [['Plan', ''], ['c', 'd']], { cells: 'html' });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await cell(page, 0, 1).click();
  await page.keyboard.type(`Ver [[Destino ${tag}`);
  const popover = page.locator('.docs-mention-popover');
  const option = popover.getByRole('button', { name: `Destino ${tag}` });
  await expect(option).toBeVisible({ timeout: process.env.CI ? 15_000 : 120_000 });
  // El buscador entra en la pantalla.
  const box = (await popover.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await shot(page, 'cell-page-link-popover');
  // Enter elige el resultado (no baja de fila) y el cursor queda después del link.
  await page.keyboard.press('Enter');
  await expect(popover).toHaveCount(0);
  const link = cell(page, 0, 1).locator(`a[data-page="${target.id}"]`);
  await expect(link).toHaveText(`Destino ${tag}`);
  await expect(cell(page, 0, 1)).toBeFocused();
  await page.keyboard.type('ya');
  await expect.poll(() => cellValue(page, 0, 1)).toBe(`Ver Destino ${tag} ya`);
  await expect
    .poll(async () => (await savedTable(request, doc.id))?.rows?.[0]?.[1], { timeout: 10_000 })
    .toBe(`Ver <a href="/app/docs/${target.id}" data-page="${target.id}">Destino ${tag}</a> ya`);
  await shot(page, 'cell-page-link');

  // Esc cierra el buscador y deja lo tipeado.
  await cell(page, 1, 1).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' [[Dest');
  await expect(popover).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await expect.poll(() => cellValue(page, 1, 1)).toBe('d [[Dest');
  // Un clic afuera también.
  await page.keyboard.type('i');
  await expect(popover).toBeVisible();
  await cell(page, 0, 0).click();
  await expect(popover).toHaveCount(0);

  // Si la página cambia de nombre, la celda muestra el nombre nuevo al volver a abrir.
  expect((await request.patch(`/api/docs/pages/${target.id}`, { data: { title: `Renombrada ${tag}` } })).ok()).toBeTruthy();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(link).toHaveText(`Renombrada ${tag}`);
  // El link abre la página.
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/app/docs/${target.id}`));
});
