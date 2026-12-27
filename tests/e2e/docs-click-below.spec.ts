import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; indent?: number; collapsed?: boolean };

async function pageWith(request: APIRequestContext, content: Block[]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Abajo ${uid()}` } })).json()) as { id: string };
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
  return doc;
}

async function content(request: APIRequestContext, id: string): Promise<Block[]> {
  return ((await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] }).content;
}

/** Click en el espacio vacío justo debajo del último bloque, como lo haría una persona. */
async function clickBelow(page: Page) {
  const box = await page.locator('.docs-blocks').boundingBox();
  if (!box) throw new Error('no blocks');
  await page.mouse.click(box.x + Math.min(120, box.width / 2), box.y + box.height + 24);
}

const lastEditable = (page: Page) => page.locator('.docs-blocks > .docs-block-outer').last().locator('.docs-editable');

test('Docs: un click debajo de un toggle al final agrega una línea y se escribe ahí', async ({ request, page }) => {
  const doc = await pageWith(request, [
    { id: 'p', type: 'paragraph', content: 'Arriba' },
    { id: 't', type: 'toggle', content: 'Preguntas', collapsed: true },
    { id: 'c', type: 'paragraph', content: 'Adentro', indent: 1 },
  ]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await clickBelow(page);
  await expect(lastEditable(page)).toBeFocused();
  await page.keyboard.type('Después del toggle');
  await expect
    .poll(async () => (await content(request, doc.id)).map((b) => [b.content, b.indent ?? 0]), { timeout: 30_000 })
    .toEqual([['Arriba', 0], ['Preguntas', 0], ['Adentro', 1], ['Después del toggle', 0]]);

  // Con una línea vacía ya al final, otro click la reusa (no apila líneas vacías).
  await page.keyboard.press('Enter');
  await clickBelow(page);
  await page.keyboard.type('Otra');
  await expect
    .poll(async () => (await content(request, doc.id)).map((b) => b.content), { timeout: 30_000 })
    .toEqual(['Arriba', 'Preguntas', 'Adentro', 'Después del toggle', 'Otra']);
});

test('Docs: debajo de una imagen o un divisor al final también se puede seguir escribiendo, a 390 px', async ({ request, page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const doc = await pageWith(request, [
    { id: 'p', type: 'paragraph', content: 'Arriba' },
    { id: 'd', type: 'divider', content: '' },
  ]);
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await clickBelow(page);
  await page.keyboard.type('Final');
  await expect
    .poll(async () => (await content(request, doc.id)).map((b) => b.type), { timeout: 30_000 })
    .toEqual(['paragraph', 'divider', 'paragraph']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
});
