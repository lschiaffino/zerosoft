import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; indent?: number; collapsed?: boolean; toggle?: boolean; level?: number };

async function pageWith(request: APIRequestContext, content: Block[]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Índice ${uid()}` } })).json()) as { id: string };
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
  return doc;
}

async function content(request: APIRequestContext, id: string): Promise<Block[]> {
  return ((await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] }).content;
}

const editable = (page: Page, text: string) => page.locator('.docs-blocks .docs-editable', { hasText: text });

// Un título adentro de un toggle cerrado (y de un toggle heading cerrado adentro de ese).
const blocks = (): Block[] => [
  { id: 'toc', type: 'toc', content: '' },
  { id: 'faq', type: 'toggle', content: 'Preguntas', collapsed: true },
  { id: 'sec', type: 'heading', content: 'Sección', level: 2, toggle: true, collapsed: true, indent: 1 },
  { id: 'hid', type: 'heading', content: 'Escondido', level: 3, indent: 2 },
  { id: 'end', type: 'paragraph', content: 'Final' },
];

test('Docs: el índice abre los toggles cerrados y va al título que esconden', async ({ request, page }) => {
  const doc = await pageWith(request, blocks());
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await expect(editable(page, 'Escondido')).toBeHidden();

  await page.getByTestId('docs-toc-block').getByRole('link', { name: 'Escondido' }).click();
  await expect(editable(page, 'Escondido')).toBeVisible();
  await expect(editable(page, 'Escondido')).toBeFocused();
  await expect
    .poll(async () => (await content(request, doc.id)).filter((b) => b.collapsed).map((b) => b.id), { timeout: 10_000 })
    .toEqual([]);
});

test('Docs: un link a un bloque adentro de un toggle cerrado lo abre y baja hasta él', async ({ request, page }) => {
  // Relleno antes del toggle: el bloque queda fuera de la pantalla si no se baja hasta él.
  const filler: Block[] = Array.from({ length: 40 }, (_, i) => ({ id: `f${i}`, type: 'paragraph', content: `Relleno ${i}` }));
  const doc = await pageWith(request, [...filler, ...blocks().slice(1)]);
  await page.goto(`/en/app/docs/${doc.id}#hid`, { waitUntil: 'networkidle' });
  await expect(editable(page, 'Escondido')).toBeVisible();
  await expect(page.locator('[data-block-anchor="hid"]')).toBeInViewport();
  await expect(editable(page, 'Relleno 0')).not.toBeInViewport();
});
