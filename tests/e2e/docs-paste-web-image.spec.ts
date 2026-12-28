import { expect, test, type Page } from '@playwright/test';

/**
 * "Copiar imagen" en el navegador deja en el portapapeles un HTML con solo `<img>` y la imagen.
 * Pegarlo en Docs no hacía nada (con HTML ganaba el texto, y no había texto): ahora sube la
 * imagen como bloque, como Notion. Lo copiado de Word o Excel (texto + una imagen de lo
 * copiado) sigue entrando como texto.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64').toString('base64');

async function paste(page: Page, data: { html: string; plain: string | null }) {
  await page.evaluate(
    ({ b64, html, plain }) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.setData('text/html', html);
      if (plain !== null) dt.setData('text/plain', plain);
      dt.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
      document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    },
    { b64: PNG, ...data },
  );
}

for (const [width, scheme] of [
  [1280, 'light'],
  [390, 'dark'],
] as const) {
  test(`a web "Copy image" pastes as an image block; Word text stays text (${width} ${scheme})`, async ({ request, page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await page.emulateMedia({ colorScheme: scheme });
    const doc = (await (await request.post('/api/docs/pages', { data: { title: `Paste image ${uid()}` } })).json()) as { id: string };
    const content = [
      { id: 'a', type: 'paragraph', content: 'Top' },
      { id: 'b', type: 'paragraph', content: '' },
    ];
    expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
    await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

    // Lo que deja Chrome al copiar una imagen de una página: HTML con solo el <img>, sin texto plano.
    await page.locator('.docs-block-outer[data-bi="1"] .docs-editable').click();
    await paste(page, { html: `<meta charset="utf-8"><img src="https://example.com/photo.png" alt="">`, plain: null });
    await expect(page.getByTestId('docs-image-block')).toHaveCount(1, { timeout: 30_000 });
    await expect
      .poll(async () => ((await (await request.get(`/api/docs/pages/${doc.id}`)).json()) as { content: Array<{ type: string }> }).content.some((b) => b.type === 'image'), {
        timeout: 15_000,
      })
      .toBe(true);

    // Word/Excel: texto + una imagen de lo copiado. Entra el texto y no se sube otra imagen.
    await page.locator('.docs-block-outer[data-bi="0"] .docs-editable').click();
    await page.keyboard.press('End');
    await paste(page, { html: '<p class="MsoNormal">From Word</p>', plain: 'From Word' });
    await expect(page.locator('.docs-block-outer[data-bi="0"] .docs-editable')).toContainText('From Word');
    await expect(page.getByTestId('docs-image-block')).toHaveCount(1);

    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    const dir = process.env.SHOTS_DIR;
    if (dir) await page.screenshot({ path: `${dir}/paste-web-image-${scheme}-${width}.png` });
  });
}
