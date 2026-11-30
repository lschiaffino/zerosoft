import { expect, test, type Page } from '@playwright/test';

/**
 * Board: pegar elementos de Excalidraw (el JSON que deja otra pizarra en el portapapeles) los inserta sin iframes ni
 * embebidos, y sin links que no sean http(s). Nada de lo pegado carga otra página.
 */

type El = { id: string; type: string; isDeleted?: boolean; link?: string | null; text?: string };

const base = { x: 0, y: 0, width: 160, height: 80, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, roughness: 1, opacity: 100, groupIds: [], frameId: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, locked: false };
const CLIPBOARD = JSON.stringify({
  type: 'excalidraw/clipboard',
  elements: [
    { ...base, id: 'paste-rect', type: 'rectangle', link: 'https://example.com/spec' },
    { ...base, id: 'paste-embed', type: 'embeddable', x: 200, link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    { ...base, id: 'paste-frame', type: 'iframe', x: 400, customData: { generationData: { status: 'done', html: '<script>fetch("https://paste-probe.invalid/x")</script>' } } },
    { ...base, id: 'paste-diamond', type: 'diamond', x: 600, link: 'javascript:alert(1)' },
  ],
  files: {},
});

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

test('pegar elementos de otra pizarra: sin iframes ni embebidos, y links solo http(s)', async ({ page }) => {
  const outside: string[] = [];
  await page.context().route(/\.invalid\/|youtube\.com|ytimg\.com/, (route) => {
    outside.push(new URL(route.request().url()).host);
    return route.abort();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  const res = await page.request.post('/api/boards', { data: { name: `Paste ${Date.now()}`, locale: 'en' } });
  expect(res.ok()).toBe(true);
  const { id } = (await res.json()) as { id: string };
  await page.goto(`/en/app/board/${id}`);
  await expect(page.locator('.excalidraw')).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { __boardApi?: unknown }).__boardApi));
  const before = (await elements(page)).filter((e) => !e.isDeleted).length;

  await paste(page, CLIPBOARD);
  await expect.poll(async () => (await elements(page)).filter((e) => !e.isDeleted).length, { timeout: 15_000 }).toBe(before + 2);
  const live = (await elements(page)).filter((e) => !e.isDeleted);
  const types = live.map((e) => e.type);
  expect(types).not.toContain('embeddable');
  expect(types).not.toContain('iframe');
  expect(live.find((e) => e.type === 'rectangle')?.link).toBe('https://example.com/spec');
  expect(live.find((e) => e.type === 'diamond')?.link ?? null).toBeNull();
  await expect(page.locator('.excalidraw iframe')).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(outside).toEqual([]);
});
