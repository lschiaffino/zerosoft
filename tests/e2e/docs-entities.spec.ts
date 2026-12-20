import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Docs: un "<", un ">" o un "&" en un párrafo sin formato o en un bloque de código se ven igual después
 * de recargar. Antes volvían como "&lt;", "&gt;" y "&amp;" (el editor escapaba otra vez lo ya guardado)
 * y, al editar cualquier cosa de la página, quedaban guardados así.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; language?: string };

const saved = async (request: APIRequestContext, id: string) => ((await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] }).content;

/** Capturas para revisar a ojo: en CI van al artifact e2e-results. */
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-entities-${name}.png` });
}

const PARA = 'Precio &lt; 100 &amp; envío &gt; 0';
const CODE = 'const f = (x) =&gt; x &amp;&amp; x &lt; 10;';

test('Docs: antes de que cargue el JavaScript la página ya muestra su título y su texto', async ({ browser, request }, testInfo) => {
  const title = `Guía <rápida> & más ${uid()}`;
  const doc = (await (await request.post('/api/docs/pages', { data: { title } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: { content: [{ id: 'p', type: 'paragraph', content: PARA }, { id: 'c', type: 'code', content: CODE, language: 'JavaScript' }] },
  });
  expect(res.ok(), await res.text()).toBeTruthy();

  // Sin JavaScript se ve lo que manda el servidor: lo mismo que ve una persona mientras la página termina de cargar.
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: testInfo.project.use.baseURL });
  const page = await context.newPage();
  await page.goto(`/en/app/docs/${doc.id}`);
  // El título está (antes decía "Untitled page" en gris hasta que cargaba el JavaScript)...
  await expect(page.locator('.docs-title')).toHaveText(title);
  // ...y el texto, con sus signos.
  await expect(page.locator('.docs-blocks .docs-editable').nth(0)).toHaveText('Precio < 100 & envío > 0');
  await expect(page.locator('.docs-blocks .docs-editable').nth(1)).toHaveText('const f = (x) => x && x < 10;');
  await shot(page, 'no-js');
  await context.close();

  // Con JavaScript queda igual, y el título se puede seguir editando.
  const live = await browser.newContext({ baseURL: testInfo.project.use.baseURL });
  const page2 = await live.newPage();
  await page2.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await expect(page2.locator('.docs-title')).toHaveText(title);
  await page2.locator('.docs-title').click();
  await page2.keyboard.press('End');
  await page2.keyboard.type(' ok');
  await expect(page2.locator('.docs-title')).toHaveText(`${title} ok`);
  await expect.poll(async () => ((await (await request.get(`/api/docs/pages/${doc.id}`)).json()) as { title: string }).title, { timeout: 10_000 }).toBe(`${title} ok`);
  await live.close();
});

test('Docs: <, > y & se ven igual después de recargar y de editar la página', async ({ request, page }) => {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Signos ${uid()}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: {
      content: [
        { id: 'p', type: 'paragraph', content: PARA },
        { id: 'c', type: 'code', content: CODE, language: 'JavaScript' },
        { id: 'h', type: 'heading', level: 2, content: 'Q&amp;A' },
        { id: 'o', type: 'paragraph', content: 'Otro' },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();

  const blocks = page.locator('.docs-blocks .docs-editable');
  const check = async () => {
    await expect(blocks.nth(0)).toHaveText('Precio < 100 & envío > 0');
    await expect(blocks.nth(1)).toHaveText('const f = (x) => x && x < 10;');
    await expect(blocks.nth(2)).toHaveText('Q&A');
  };

  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await check();
  await shot(page, 'loaded');

  // Editar otro bloque guarda la página entera: los que no se tocaron quedan como estaban.
  await blocks.nth(3).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' más');
  await expect.poll(async () => (await saved(request, doc.id))[3].content, { timeout: 10_000 }).toBe('Otro más');
  let now = await saved(request, doc.id);
  expect(now[0].content).toBe(PARA);
  expect(now[1].content).toBe(CODE);
  expect(now[2].content).toBe('Q&amp;A');

  // Lo que se escribe con esos signos se guarda escapado una sola vez...
  await page.keyboard.press('Enter');
  await page.keyboard.type('si a < b && c > d, R&D');
  await expect.poll(async () => (await saved(request, doc.id))[4]?.content, { timeout: 10_000 }).toBe('si a &lt; b &amp;&amp; c &gt; d, R&amp;D');

  // ...y vuelve igual al recargar, las veces que sea.
  for (let round = 0; round < 2; round++) {
    await page.reload({ waitUntil: 'networkidle' });
    await check();
    await expect(blocks.nth(4)).toHaveText('si a < b && c > d, R&D');
    await blocks.nth(3).click();
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    await expect.poll(async () => (await saved(request, doc.id))[3].content, { timeout: 10_000 }).toBe(`Otro más${'!'.repeat(round + 1)}`);
    now = await saved(request, doc.id);
    expect(now[0].content).toBe(PARA);
    expect(now[1].content).toBe(CODE);
    expect(now[4].content).toBe('si a &lt; b &amp;&amp; c &gt; d, R&amp;D');
  }
  await shot(page, 'after-edits');
});
