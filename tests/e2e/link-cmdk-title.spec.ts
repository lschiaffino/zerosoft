import { expect, test } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

// En ⌘K un link muestra su título y al lado "link corto → destino". Con un destino largo el meta se comía
// el ancho y el título quedaba en "Newsl…". El título va primero: el meta es lo que se corta.
for (const width of [1280, 390]) {
  test(`Link: en ⌘K el título del link se lee entero con un destino largo a ${width}px`, async ({ request, page }) => {
    const slug = `cmdk-title-${uid()}`;
    const title = `Newsletter ${slug}`;
    const res = await request.post('/api/links', {
      data: {
        url: `https://example.com/a/very/long/destination/path/that/keeps/going?utm_source=newsletter&utm_medium=email&utm_campaign=${slug}`,
        slug,
        title,
      },
    });
    expect(res.status(), await res.text()).toBe(201);

    await page.setViewportSize({ width, height: 800 });
    await page.goto('/en/app/links', { waitUntil: 'networkidle' });
    await page.keyboard.press('ControlOrMeta+k');
    const dialog = page.getByRole('dialog', { name: 'Search' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox').pressSequentially(slug);

    const option = dialog.getByRole('option', { name: new RegExp(slug) }).first();
    await expect(option).toBeVisible();
    const label = option.locator('.cmdk-item-text');
    const meta = option.locator('.cmdk-meta');
    await expect(label).toHaveText(title);
    // El meta sigue ahí (cortado con …) y el título no se corta.
    await expect(meta).toBeVisible();
    const cut = await label.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(cut).toBe(false);
    const metaCut = await meta.evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(metaCut).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
}
