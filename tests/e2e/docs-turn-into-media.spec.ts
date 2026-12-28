import { expect, test } from '@playwright/test';

/**
 * El menú del asa de una imagen (o un archivo, un embed, columnas…) no ofrece "Convertir en":
 * convertirla en texto o en un título la borraba de la página (como Notion, que ahí ofrece
 * Reemplazar y no Convertir en). Un párrafo sigue ofreciéndolo.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

for (const scheme of ['light', 'dark'] as const) {
  test(`an image offers no Turn into; a paragraph still does (${scheme})`, async ({ request, page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const doc = (await (await request.post('/api/docs/pages', { data: { title: `Turn into media ${uid()}` } })).json()) as { id: string };
    const up = await request.post(`/api/docs/pages/${doc.id}/files`, { multipart: { file: { name: 'dot.png', mimeType: 'image/png', buffer: PNG } } });
    expect(up.ok()).toBeTruthy();
    const file = (await up.json()) as { url: string; name: string; size: number; mime: string };
    const content = [
      { id: 'p', type: 'paragraph', content: 'Above' },
      { id: 'img', type: 'image', content: '', ...file },
    ];
    expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
    await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('docs-image-block')).toBeVisible();

    const image = page.locator('.docs-block-outer[data-bi="1"]');
    await image.hover();
    await image.locator('.docs-block-grip').click();
    const menu = page.locator('.docs-block-menu');
    await expect(menu.getByTestId('docs-bmenu-duplicate')).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Turn into' })).toHaveCount(0);
    // Tampoco por el buscador del menú.
    await menu.getByRole('textbox').fill('heading');
    await expect(menu.getByRole('menuitem')).toHaveCount(0);

    const dir = process.env.SHOTS_DIR;
    if (dir) await page.screenshot({ path: `${dir}/turn-into-image-${scheme}-1280.png` });
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    // El párrafo de arriba sigue teniendo "Convertir en".
    const para = page.locator('.docs-block-outer[data-bi="0"]');
    await para.hover();
    await para.locator('.docs-block-grip').click();
    await expect(menu.getByRole('menuitem', { name: 'Turn into' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    // La imagen sigue ahí y guardada como imagen.
    const saved = (await (await request.get(`/api/docs/pages/${doc.id}`)).json()) as { content: Array<{ id: string; type: string }> };
    expect(saved.content.map((b) => b.type)).toEqual(['paragraph', 'image']);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('docs-image-block')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    if (dir) await page.screenshot({ path: `${dir}/turn-into-image-${scheme}-390.png` });
  });
}
