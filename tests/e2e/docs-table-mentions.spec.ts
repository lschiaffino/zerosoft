import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; rows?: string[][]; cells?: string };

async function tablePage(request: APIRequestContext, rows: string[][]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Tabla ${uid()}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: { content: [{ id: 'tb', type: 'table', content: '', rows }, { id: 'p', type: 'paragraph', content: 'Debajo' }] },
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
  await page.screenshot({ path: `${SHOTS}/docs-table-mentions-${name}.png` });
}

test('Docs table: @ en una celda pone una fecha, un recordatorio o menciona a una persona', async ({ request, page }) => {
  const doc = await tablePage(request, [['Tarea', 'Cuándo'], ['Enviar el informe', '']]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const popover = page.locator('.docs-mention-popover');

  // Fecha: @tomorrow ofrece "Tomorrow"; Enter la pone y el cursor sigue en la celda.
  await cell(page, 1, 1).click();
  await page.keyboard.type('@tomorrow');
  await expect(page.getByTestId('docs-date-option').first()).toContainText('Tomorrow');
  await shot(page, 'dates');
  await page.keyboard.press('Enter');
  await expect(popover).toHaveCount(0);
  await expect(cell(page, 1, 1).locator('.docs-date-mention')).toHaveCount(1);
  await expect(cell(page, 1, 1)).toBeFocused();
  // Enter eligió la fecha: no bajó de fila ni agregó una.
  await expect(page.locator('.docs-table [data-cell]')).toHaveCount(4);

  // Recordatorio: la búsqueda con espacios vale porque es una fecha.
  await page.keyboard.type('y @remind tomorrow 9am');
  await expect(page.getByTestId('docs-date-option')).toHaveCount(1);
  await expect(page.getByTestId('docs-date-option')).toContainText('Remind me');
  await page.keyboard.press('Enter');
  await expect(cell(page, 1, 1).locator('.docs-date-mention.has-reminder')).toHaveCount(1);
  await shot(page, 'cell');

  // Persona: @ lista a la gente del workspace; un clic la menciona.
  await cell(page, 1, 0).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' @');
  await expect(popover).toBeVisible();
  const person = popover.locator('.docs-mention-item', { has: page.locator('.docs-mention-avatar') }).first();
  // En desarrollo la ruta de personas se compila con el primer pedido: se le da tiempo.
  await expect(person).toBeVisible({ timeout: 60_000 });
  const name = ((await person.locator('.docs-mention-title').textContent()) ?? '').trim();
  expect(name.length).toBeGreaterThan(0);
  await person.click();
  await expect(popover).toHaveCount(0);
  await expect(cell(page, 1, 0)).toContainText(`Enviar el informe @${name}`);
  await expect(cell(page, 1, 0)).toBeFocused();

  // Esc cierra el buscador sin elegir y un clic afuera también.
  await page.keyboard.type('@');
  await expect(popover).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popover).toHaveCount(0);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('@');
  await expect(popover).toBeVisible();
  await page.locator('.docs-title').click();
  await expect(popover).toHaveCount(0);

  // Se guarda como HTML de celda, con la fecha, el recordatorio y la persona.
  await expect
    .poll(
      async () => {
        const saved = await savedTable(request, doc.id);
        return `${saved?.cells} | ${saved?.rows?.[1]?.[0]} | ${saved?.rows?.[1]?.[1]}`;
      },
      { timeout: 30_000 },
    )
    .toMatch(new RegExp(`^html \\| Enviar el informe @${name} .*data-date="\\d{4}-\\d{2}-\\d{2}".*data-remind=`));

  // Al volver a abrir, las fechas siguen siendo una pieza: Backspace borra la fecha entera.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(cell(page, 1, 1).locator('.docs-date-mention')).toHaveCount(2);
  await cell(page, 1, 1).evaluate((el) => {
    (el as HTMLElement).focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect(cell(page, 1, 1).locator('.docs-date-mention')).toHaveCount(1);
});

test('Docs table: el buscador de @ entra en un teléfono y un mail no lo abre', async ({ request, browser, baseURL }) => {
  const doc = await tablePage(request, [['a', 'b'], ['c', 'd']]);
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const page = await phone.newPage();
  try {
    await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
    const popover = page.locator('.docs-mention-popover');
    await cell(page, 1, 1).click();
    await page.keyboard.press('End');
    // Un @ pegado a una palabra (un mail) no abre nada.
    await page.keyboard.type('ana@');
    await expect(cell(page, 1, 1)).toContainText('ana@');
    await expect(popover).toHaveCount(0);
    await page.keyboard.type(' @');
    await expect(popover).toBeVisible();
    const box = (await popover.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    // Cada opción se puede tocar: 40 px de alto o más.
    for (const item of await popover.locator('.docs-mention-item').all()) {
      expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, '390');
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);
  } finally {
    await phone.close();
  }
});
