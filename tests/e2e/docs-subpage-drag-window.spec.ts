import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Docs: arrastrar la fila de una subpágina a otra página abierta (en otra ventana) o a una entrada del
 * árbol del costado: la subpágina se muda ahí, con su fila donde se soltó. Entre ventanas el navegador
 * solo lleva el dataTransfer: acá se arma igual que lo arma la fila al empezar a arrastrarla.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const TYPE = 'application/x-zerosoft-docs-page';

type Block = { id: string; type: string; content: string };
type PageJson = { id: string; parent_id: string | null; content: Block[] };

async function create(request: APIRequestContext, title: string, parent?: string) {
  const res = await request.post('/api/docs/pages', { data: parent ? { title, parent_id: parent } : { title } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}
async function setContent(request: APIRequestContext, id: string, content: Block[]) {
  const res = await request.patch(`/api/docs/pages/${id}`, { data: { content } });
  expect(res.ok(), await res.text()).toBeTruthy();
}
const get = async (request: APIRequestContext, id: string) => (await (await request.get(`/api/docs/pages/${id}`)).json()) as PageJson;
const row = (id: string, title: string): Block => ({ id: `row-${id.slice(0, 8)}`, type: 'subpage', content: `<a href="/app/docs/${id}" data-page="${id}">${title}</a>` });

const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-subpage-drag-${name}.png` });
}

/** Arrastre que llega de afuera (otra ventana): dragover y drop sobre `selector`, cerca de su borde de abajo (o en el medio). */
async function dropFromOutside(page: Page, selector: string, payload: string, opts: { keepOver?: boolean; middle?: boolean } = {}) {
  await page.evaluate(
    ([sel, type, data, keep, middle]) => {
      const el = document.querySelector<HTMLElement>(sel as string)!;
      const r = el.getBoundingClientRect();
      const dt = new DataTransfer();
      dt.setData(type as string, data as string);
      const y = middle ? r.top + r.height / 2 : r.bottom - 4;
      const init = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 24, clientY: y };
      el.dispatchEvent(new DragEvent('dragenter', init));
      el.dispatchEvent(new DragEvent('dragover', init));
      if (!keep) el.dispatchEvent(new DragEvent('drop', init));
    },
    [selector, TYPE, payload, Boolean(opts.keepOver), Boolean(opts.middle)],
  );
}

test('Docs: a subpage row dragged into another open page moves there, where it was dropped', async ({ request, browser, baseURL }) => {
  test.setTimeout(180_000);
  const target = await create(request, `Destino ${uid()}`);
  const source = await create(request, `Origen ${uid()}`, target);
  const child = await create(request, `Hija ${uid()}`, source);
  const other = await create(request, `Otra ${uid()}`, source);
  await setContent(request, source, [{ id: 'arriba', type: 'paragraph', content: 'Arriba' }, row(child, 'Hija'), row(other, 'Otra')]);
  await setContent(request, target, [
    { id: 'uno', type: 'paragraph', content: 'Uno' },
    { id: 'dos', type: 'paragraph', content: 'Dos' },
  ]);

  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  const a = await ctx.newPage();
  const b = await ctx.newPage();
  try {
    // Ventana A: la fila, al empezar a arrastrarla, lleva la página, de dónde sale y su título.
    await a.goto(`/en/app/docs/${source}`, { waitUntil: 'networkidle' });
    const rowLink = a.locator(`[data-testid="docs-subpage-block"] a[data-page="${child}"]`);
    await expect(rowLink).toBeVisible();
    const payload = await rowLink.evaluate((el, type) => {
      const dt = new DataTransfer();
      el.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      return dt.getData(type);
    }, TYPE);
    expect(JSON.parse(payload)).toMatchObject({ id: child, from: source });

    // Ventana B: mientras pasa por encima se ve dónde cae; al soltarla debajo de "Uno", se muda ahí.
    await b.goto(`/en/app/docs/${target}`, { waitUntil: 'networkidle' });
    const uno = '.docs-blocks .docs-block-outer[data-bi="0"]';
    await dropFromOutside(b, uno, payload, { keepOver: true });
    await expect(b.locator('.docs-drop-line')).toHaveCount(1);
    await shot(b, 'over');
    await dropFromOutside(b, uno, payload);
    await expect(b.locator('.docs-drop-line')).toHaveCount(0);
    await expect.poll(async () => (await get(request, child)).parent_id, { timeout: 30_000 }).toBe(target);
    await expect.poll(async () => (await get(request, target)).content.map((x) => (x.type === 'subpage' ? 'fila' : x.id)), { timeout: 30_000 }).toEqual(['uno', 'fila', 'dos']);
    // El texto no recibió el link pegado: los bloques de texto siguen como estaban.
    await expect(b.locator('.docs-blocks .docs-editable').first()).toHaveText('Uno');
    // B muestra la fila sin recargar; A la pierde.
    await expect(b.locator(`[data-testid="docs-subpage-block"] a[data-page="${child}"]`)).toBeVisible({ timeout: 30_000 });
    await expect(a.locator(`[data-testid="docs-subpage-block"] a[data-page="${child}"]`)).toHaveCount(0, { timeout: 30_000 });
    expect((await get(request, source)).content.some((x) => x.content.includes(child))).toBe(false);
    await shot(b, 'moved');

    // Soltada otra vez en la misma página: solo cambia de lugar (arriba de todo, sobre "Uno").
    const movedPayload = JSON.stringify({ id: child, from: target, title: 'Hija' });
    await b.evaluate(
      ([type, data]) => {
        const el = document.querySelector<HTMLElement>('.docs-blocks .docs-block-outer[data-bi="0"]')!;
        const r = el.getBoundingClientRect();
        const dt = new DataTransfer();
        dt.setData(type, data);
        const init = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 24, clientY: r.top + 2 };
        el.dispatchEvent(new DragEvent('dragover', init));
        el.dispatchEvent(new DragEvent('drop', init));
      },
      [TYPE, movedPayload],
    );
    await expect.poll(async () => (await get(request, target)).content.map((x) => (x.type === 'subpage' ? 'fila' : x.id)), { timeout: 30_000 }).toEqual(['fila', 'uno', 'dos']);

    // Una página no se suelta adentro de sí misma.
    await dropFromOutside(b, uno, JSON.stringify({ id: target, from: null, title: 'x' }));
    expect((await get(request, target)).parent_id).toBeNull();

    // A una entrada del árbol del costado (en la ventana A): la otra subpágina se muda a "Destino".
    const otherPayload = JSON.stringify({ id: other, from: source, title: 'Otra' });
    const treeRow = `[data-tree-page="${target}"]`;
    await expect(a.locator(treeRow)).toBeVisible();
    await dropFromOutside(a, treeRow, otherPayload, { middle: true });
    await expect.poll(async () => (await get(request, other)).parent_id, { timeout: 30_000 }).toBe(target);
  } finally {
    await ctx.close();
  }
});
