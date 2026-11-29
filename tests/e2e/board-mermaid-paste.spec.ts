import { expect, test, type Page } from '@playwright/test';

/**
 * Board: pegar un texto Mermaid en la pizarra lo pasa a formas. El conversor (el mismo del diálogo de texto a
 * diagrama) corre en un iframe con sandbox y sin red, no en la página: un texto que intenta pedir algo afuera
 * mientras se dibuja (CSS del tema, una imagen en una etiqueta, el ícono de un participante) no pide nada.
 */

type El = { id: string; type: string; isDeleted?: boolean };

const PROBE = [
  '%%{init: {"themeCSS": "@import url(https://board-theme.invalid/x.css); .node{background:url(https://board-theme2.invalid/y.png)}"}}%%',
  'flowchart TD',
  '  A["<img src=https://board-html.invalid/p.png> Start"] --> B{Ready?}',
  '  B -->|yes| C[Ship]',
].join('\n');

const elements = (page: Page) =>
  page.evaluate(() => (window as unknown as { __boardApi: { getSceneElements: () => unknown[] } }).__boardApi.getSceneElements() as never) as Promise<El[]>;

/** Pega `text` como lo haría el portapapeles, con el puntero y el foco en la pizarra. */
async function paste(page: Page, text: string) {
  const canvas = page.locator('.excalidraw canvas.interactive');
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

test('pegar Mermaid arma las formas en el iframe con sandbox, sin pedir nada afuera ni correr Mermaid en la página', async ({ page }) => {
  const reached: string[] = [];
  await page.context().route(/\.invalid\//, (route) => {
    reached.push(new URL(route.request().url()).host);
    return route.abort();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  const res = await page.request.post('/api/boards', { data: { name: `Mermaid paste ${Date.now()}`, locale: 'en' } });
  expect(res.ok()).toBe(true);
  const { id } = (await res.json()) as { id: string };
  await page.goto(`/en/app/board/${id}`);
  await expect(page.locator('.excalidraw')).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { __boardApi?: unknown }).__boardApi));
  const before = (await elements(page)).filter((e) => !e.isDeleted).length;

  await paste(page, PROBE);
  await expect.poll(async () => (await elements(page)).filter((e) => !e.isDeleted).length, { timeout: 30_000 }).toBeGreaterThan(before);
  const types = new Set((await elements(page)).filter((e) => !e.isDeleted).map((e) => e.type));
  expect(types.has('rectangle') || types.has('diamond')).toBe(true);
  expect(types.has('arrow')).toBe(true);

  // Se dibujó en el iframe de Board (con su número en el fragmento), no en la página.
  await expect(page.locator('iframe[src^="/sandbox/mermaid-excalidraw.html#"]')).toHaveCount(1);
  expect(await page.evaluate(() => typeof (window as unknown as { mermaid?: unknown }).mermaid)).toBe('undefined');
  expect(await page.locator('[id^="mermaid-to-excalidraw-"]').count()).toBe(0);
  await page.waitForTimeout(1000);
  expect(reached).toEqual([]);
});
