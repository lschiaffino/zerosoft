import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * Docs en el teléfono: la barra de una imagen (alinear, leyenda, Reemplazar, Bajar) está
 * invisible hasta tocar la imagen. Antes, esos botones invisibles igual tomaban el toque:
 * tocar la esquina de la imagen abría Reemplazar o bajaba el archivo sin que se viera nada.
 * Ahora el primer toque enfoca la imagen y muestra la barra; el segundo usa el botón, que
 * mide 40 px. En escritorio la barra sigue apareciendo con el mouse encima.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-media-touch-${name}.png` });
}

async function pageWithMedia(request: APIRequestContext) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Touch ${uid()}` } })).json()) as { id: string };
  const up = async (name: string, mimeType: string) => {
    const res = await request.post(`/api/docs/pages/${doc.id}/files`, { multipart: { file: { name, mimeType, buffer: PNG } } });
    expect(res.ok(), await res.text()).toBeTruthy();
    return (await res.json()) as { url: string; name: string; size: number; mime: string };
  };
  const img = await up('plan.png', 'image/png');
  // The file block shows a card; what's inside doesn't matter here.
  const file = await up('notes.png', 'image/png');
  const content = [
    { id: 'p', type: 'paragraph', content: 'Above' },
    { id: 'img', type: 'image', content: '', ...img, width: 100 },
    { id: 'f', type: 'file', content: '', ...file },
    { id: 'z', type: 'paragraph', content: 'Below' },
  ];
  const res = await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return doc.id;
}

/** Centro de un botón de la barra, y si un toque ahí le llega a la barra. */
async function hitsToolbar(page: Page, selector: string) {
  const box = (await page.locator(selector).first().boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const hit = await page.evaluate(([px, py]) => Boolean(document.elementFromPoint(px, py)?.closest('.docs-media-toolbar')), [x, y]);
  return { x, y, hit };
}

test('Docs on a phone: the image toolbar takes no taps until the image is selected, then has 40px buttons', async ({ browser }) => {
  test.setTimeout(process.env.CI ? 120_000 : 480_000);
  const baseURL = test.info().project.use.baseURL as string;
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const id = await pageWithMedia(phone.request);
    const page = await phone.newPage();
    await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
    const block = page.getByTestId('docs-image-block');
    await expect(block.locator('img')).toBeVisible();
    await block.scrollIntoViewIfNeeded();
    const replaceSel = '[data-testid="docs-image-block"] [data-testid="docs-media-replace"]';

    // 1. Unselected: the invisible Replace button doesn't get the tap; the image does.
    const first = await hitsToolbar(page, replaceSel);
    expect(first.hit).toBe(false);
    let chooserOpened = false;
    const onChooser = () => (chooserOpened = true);
    page.on('filechooser', onChooser);
    page.on('download', onChooser);
    await page.touchscreen.tap(first.x, first.y);
    await expect(block).toBeFocused();
    await expect(block.locator('.docs-media-toolbar')).toHaveCSS('opacity', '1');
    await page.waitForTimeout(300);
    expect(chooserOpened).toBe(false);
    page.off('filechooser', onChooser);
    page.off('download', onChooser);
    await shot(page, 'selected-light-390');

    // 2. Selected: 40px buttons, inside the screen, and the same tap now opens Replace.
    for (const b of await block.locator('.docs-media-tool').all()) {
      const box = (await b.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(40);
      expect(box.height).toBeGreaterThanOrEqual(40);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    const second = await hitsToolbar(page, replaceSel);
    expect(second.hit).toBe(true);
    const chooser = page.waitForEvent('filechooser');
    await page.touchscreen.tap(second.x, second.y);
    await chooser;

    // 3. The file block: its toolbar also waits for the first tap, and fits the card.
    const fileBlock = page.getByTestId('docs-file-block');
    await fileBlock.scrollIntoViewIfNeeded();
    const fileReplace = '[data-testid="docs-file-block"] [data-testid="docs-media-replace"]';
    expect((await hitsToolbar(page, fileReplace)).hit).toBe(false);
    // The card itself is the download link, so the block is selected with focus here.
    await fileBlock.focus();
    await expect(fileBlock.locator('.docs-media-toolbar')).toHaveCSS('opacity', '1');
    expect((await hitsToolbar(page, fileReplace)).hit).toBe(true);
    const card = (await fileBlock.locator('.docs-file-card').boundingBox())!;
    const bar = (await fileBlock.locator('.docs-media-toolbar').boundingBox())!;
    expect(bar.y).toBeGreaterThanOrEqual(card.y - 1);
    expect(bar.y + bar.height).toBeLessThanOrEqual(card.y + card.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    // 4. The five looks, light and dark, at 390: the selected toolbar fits and there's no sideways scroll.
    for (const [i, look] of LOOKS.entries()) {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await switchLook(page, look, phone.request);
        await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(block.locator('img')).toBeVisible();
        await block.scrollIntoViewIfNeeded();
        const img = (await block.locator('img').boundingBox())!;
        await page.touchscreen.tap(img.x + img.width / 2, img.y + img.height / 2);
        await expect(block).toBeFocused();
        const tb = (await block.locator('.docs-media-toolbar').boundingBox())!;
        expect(tb.x).toBeGreaterThanOrEqual(0);
        expect(tb.x + tb.width).toBeLessThanOrEqual(390);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        if (i === 0 || scheme === 'dark') await shot(page, `${look}-${scheme}-390`);
      }
    }
    await switchLook(page, 'current', phone.request);
  } finally {
    await phone.close();
  }
});

test('Docs on desktop: the image toolbar still shows on hover and its buttons work with the mouse', async ({ request, page }) => {
  const id = await pageWithMedia(request);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/en/app/docs/${id}`, { waitUntil: 'networkidle' });
    const block = page.getByTestId('docs-image-block');
    await expect(block.locator('img')).toBeVisible();
    await block.hover();
    await expect(block.locator('.docs-media-toolbar')).toHaveCSS('opacity', '1');
    await shot(page, `hover-${scheme}-1280`);
    const chooser = page.waitForEvent('filechooser');
    await block.getByTestId('docs-media-replace').click();
    await chooser;
  }
});
