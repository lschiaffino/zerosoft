import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; indent?: number; collapsed?: boolean };

async function pageWith(request: APIRequestContext, content: Block[]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Buscar ${uid()}` } })).json()) as { id: string };
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
  return doc;
}

async function content(request: APIRequestContext, id: string): Promise<Block[]> {
  return ((await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] }).content;
}

const editable = (page: Page, text: string) => page.locator('.docs-blocks .docs-editable', { hasText: text });
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

// Relleno para que la última coincidencia quede fuera de la pantalla; una adentro de un toggle cerrado.
const blocks = (): Block[] => [
  { id: 'a', type: 'paragraph', content: 'Primera canción del disco' },
  ...Array.from({ length: 30 }, (_, i) => ({ id: `f${i}`, type: 'paragraph', content: `Relleno ${i}` })),
  { id: 'b', type: 'paragraph', content: 'Otra CANCION, en <b>can</b>ción partida' },
  { id: 't', type: 'toggle', content: 'Notas', collapsed: true },
  { id: 'h', type: 'paragraph', content: 'Escondida: cancion final', indent: 1 },
];

test('Docs: Cmd+F busca sin tildes, recorre con Enter y abre el toggle que esconde la coincidencia', async ({ request, page }) => {
  const doc = await pageWith(request, blocks());
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await expect(editable(page, 'Escondida')).toBeHidden();

  await editable(page, 'Primera').click();
  await page.keyboard.press(`${mod}+f`);
  const bar = page.getByTestId('docs-find');
  const input = bar.getByRole('textbox', { name: 'Find in page' });
  await expect(input).toBeFocused();

  await input.fill('cancion');
  // "canción", "CANCION", "canción" partida por la negrita y la del toggle cerrado.
  await expect(page.getByTestId('docs-find-count')).toHaveText('1/4');

  await input.press('Enter');
  await expect(page.getByTestId('docs-find-count')).toHaveText('2/4');
  await expect(editable(page, 'Otra CANCION')).toBeInViewport();

  await input.press('Shift+Enter');
  await expect(page.getByTestId('docs-find-count')).toHaveText('1/4');
  await input.press('Shift+Enter');
  await expect(page.getByTestId('docs-find-count')).toHaveText('4/4');
  await expect(editable(page, 'Escondida')).toBeVisible();
  await expect(editable(page, 'Escondida')).toBeInViewport();
  await expect
    .poll(async () => (await content(request, doc.id)).filter((b) => b.collapsed).map((b) => b.id), { timeout: 30_000 })
    .toEqual([]);

  await input.fill('zzz');
  await expect(page.getByTestId('docs-find-count')).toHaveText('No results');
  await expect(bar.getByRole('button', { name: 'Next match' })).toBeDisabled();

  await input.press('Escape');
  await expect(bar).toBeHidden();
  await expect(editable(page, 'Primera')).toBeFocused();
});

test('Docs: la barra de buscar entra a 390 px en oscuro sin scroll lateral', async ({ request, page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const doc = await pageWith(request, blocks());
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await editable(page, 'Primera').click();
  await page.keyboard.press(`${mod}+f`);
  const bar = page.getByTestId('docs-find');
  await bar.getByRole('textbox').fill('relleno 29');
  await expect(page.getByTestId('docs-find-count')).toHaveText('1/1');
  const box = await bar.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 390 && box.height >= 40).toBeTruthy();
  for (const name of ['Previous match', 'Next match', 'Close']) {
    const b = await bar.getByRole('button', { name }).boundingBox();
    expect(b && b.height >= 40 && b.width >= 40).toBeTruthy();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await bar.getByRole('button', { name: 'Close' }).click();
  await expect(bar).toBeHidden();
});

test('Docs: Cmd+F también encuentra texto dentro de las celdas de una tabla', async ({ request, page }) => {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Tabla ${uid()}` } })).json()) as { id: string };
  const body = [
    { id: 'a', type: 'paragraph', content: 'Intro con cancion' },
    { id: 'tb', type: 'table', content: '', rows: [['Tema', 'Estado'], ['Canción nueva', 'Listo']] },
  ];
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content: body } })).ok()).toBeTruthy();
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await editable(page, 'Intro').click();
  await page.keyboard.press(`${mod}+f`);
  const input = page.getByTestId('docs-find').getByRole('textbox', { name: 'Find in page' });
  await input.fill('cancion');
  await expect(page.getByTestId('docs-find-count')).toHaveText('1/2');
  await input.press('Enter');
  await expect(page.getByTestId('docs-find-count')).toHaveText('2/2');
  await input.fill('listo');
  await expect(page.getByTestId('docs-find-count')).toHaveText('1/1');
});
