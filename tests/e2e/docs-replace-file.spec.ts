import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * "Reemplazar" en una imagen (como en Notion): desde la barra de la imagen o el
 * menú del asa se elige otro archivo; mientras sube, el esqueleto ocupa su lugar
 * y al terminar el mismo bloque (mismo id) muestra el archivo nuevo con su
 * leyenda, ancho y alineación. Cancelar deja el archivo anterior.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
type Block = { id: string; type: string; name?: string; url?: string; caption?: string; width?: number; align?: string };

async function holdUploads(page: Page) {
  const held: Route[] = [];
  let open = false;
  await page.route('**/api/docs/pages/*/files', async (route) => {
    if (route.request().method() !== 'POST' || open) return route.continue();
    held.push(route);
  });
  return {
    count: () => held.length,
    release: async () => {
      open = true;
      for (const r of held.splice(0)) await r.continue().catch(() => {});
    },
  };
}

for (const scheme of ['light', 'dark'] as const) {
  test(`replace an image keeps the block, its caption, width and alignment (${scheme})`, async ({ request, page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 900 });
    const doc = (await (await request.post('/api/docs/pages', { data: { title: `Replace ${uid()}` } })).json()) as { id: string };
    const up = await request.post(`/api/docs/pages/${doc.id}/files`, { multipart: { file: { name: 'old.png', mimeType: 'image/png', buffer: PNG } } });
    expect(up.ok()).toBeTruthy();
    const file = (await up.json()) as { url: string; name: string; size: number; mime: string };
    const content = [
      { id: 'p', type: 'paragraph', content: 'Above' },
      { id: 'img', type: 'image', content: '', ...file, caption: 'Floor plan', width: 60, align: 'left' },
      { id: 'z', type: 'paragraph', content: 'Below' },
    ];
    expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
    await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
    const block = page.getByTestId('docs-image-block');
    await expect(block.locator('img')).toBeVisible();
    const oldSrc = await block.locator('img').getAttribute('src');

    // 1. Desde la barra de la imagen: el esqueleto va en su lugar mientras sube.
    const hold = await holdUploads(page);
    await block.hover();
    const chooser = page.waitForEvent('filechooser');
    await block.getByTestId('docs-media-replace').click();
    const fc = await chooser;
    expect(fc.isMultiple()).toBe(false);
    await fc.setFiles({ name: 'new.png', mimeType: 'image/png', buffer: PNG });
    const ph = page.getByTestId('docs-upload-placeholder');
    await expect(ph).toHaveCount(1);
    await expect(block).toHaveCount(0);
    const above = (await page.locator('.docs-blocks .docs-editable', { hasText: 'Above' }).boundingBox())!;
    const below = (await page.locator('.docs-blocks .docs-editable', { hasText: 'Below' }).boundingBox())!;
    const phBox = (await ph.boundingBox())!;
    expect(phBox.y).toBeGreaterThan(above.y);
    expect(phBox.y).toBeLessThan(below.y);
    await expect.poll(() => hold.count(), { timeout: 30_000 }).toBe(1);
    await hold.release();
    await expect(ph).toHaveCount(0);
    await expect(block.locator('img')).toBeVisible();
    await expect(block).toHaveAttribute('aria-label', /new\.png/);
    await expect(block.locator('.docs-media-caption')).toHaveText('Floor plan');
    await expect
      .poll(async () => ((await (await request.get(`/api/docs/pages/${doc.id}`)).json()) as { content: Block[] }).content.find((b) => b.type === 'image')?.name)
      .toBe('new.png');
    const saved = ((await (await request.get(`/api/docs/pages/${doc.id}`)).json()) as { content: Block[] }).content;
    expect(saved.map((b) => b.id)).toEqual(['p', 'img', 'z']);
    expect(saved[1]).toMatchObject({ id: 'img', type: 'image', name: 'new.png', caption: 'Floor plan', width: 60, align: 'left' });
    expect(saved[1].url).not.toBe(file.url);
    await page.unroute('**/api/docs/pages/*/files');
    // Al recargar se ve el archivo nuevo, no el que el navegador tenía guardado.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(block.locator('img')).toBeVisible();
    expect(await block.locator('img').getAttribute('src')).not.toBe(oldSrc);

    // 2. Desde el menú del asa, y Cancelar: queda el archivo que estaba.
    const hold2 = await holdUploads(page);
    const outer = page.locator('.docs-block-outer[data-bi="1"]');
    await outer.hover();
    await outer.locator('.docs-block-grip').click();
    const menu = page.locator('.docs-block-menu');
    await expect(menu.getByTestId('docs-bmenu-replace')).toBeVisible();
    const dir = process.env.SHOTS_DIR;
    if (dir) await page.screenshot({ path: `${dir}/replace-menu-${scheme}-1280.png` });
    const chooser2 = page.waitForEvent('filechooser');
    // Por teclado, como el resto del menú.
    await menu.getByRole('textbox').fill('replace');
    await page.keyboard.press('Enter');
    await (await chooser2).setFiles({ name: 'other.png', mimeType: 'image/png', buffer: PNG });
    await expect(menu).toHaveCount(0);
    await expect(ph).toHaveCount(1);
    if (dir) await page.screenshot({ path: `${dir}/replace-uploading-${scheme}-1280.png` });
    await expect.poll(() => hold2.count(), { timeout: 30_000 }).toBe(1);
    await ph.getByRole('button', { name: 'Cancel upload of other.png' }).click();
    await expect(ph).toHaveCount(0);
    await expect(block).toHaveAttribute('aria-label', /new\.png/);
    await hold2.release();
    await page.unroute('**/api/docs/pages/*/files');

    // 3. A 390: sin scroll lateral, la barra entra.
    await page.setViewportSize({ width: 390, height: 844 });
    await block.focus();
    await expect(block.getByTestId('docs-media-replace')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    if (dir) await page.screenshot({ path: `${dir}/replace-toolbar-${scheme}-390.png` });
  });
}

test('a paragraph offers no Replace', async ({ request, page }) => {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Replace p ${uid()}` } })).json()) as { id: string };
  await request.patch(`/api/docs/pages/${doc.id}`, { data: { content: [{ id: 'p', type: 'paragraph', content: 'Text' }] } });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const outer = page.locator('.docs-block-outer[data-bi="0"]');
  await outer.hover();
  await outer.locator('.docs-block-grip').click();
  await expect(page.locator('.docs-block-menu').getByTestId('docs-bmenu-duplicate')).toBeVisible();
  await expect(page.getByTestId('docs-bmenu-replace')).toHaveCount(0);
});
