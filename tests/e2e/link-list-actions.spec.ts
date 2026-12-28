import { expect, test, type Locator } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

/** Lo que el contenedor de la tabla muestra sin scrollear de costado. */
async function insideWrap(target: Locator, wrap: Locator) {
  const [box, frame] = await Promise.all([target.boundingBox(), wrap.boundingBox()]);
  expect(box && frame).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(frame!.x - 1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(frame!.x + frame!.width + 1);
}

// Con 1280 y el sidebar abierto la columna de acciones quedaba pasada del borde de la tabla:
// borrar un link pedía scrollear de costado.
for (const width of [1280, 1024]) {
  test(`Link: las acciones de la fila se alcanzan sin scroll lateral a ${width}px`, async ({ request, page }) => {
    const slug = `wide-actions-${uid()}`;
    const res = await request.post('/api/links', {
      data: {
        url: `https://example.com/a/very/long/destination/path/that/keeps/going?utm_source=newsletter&utm_campaign=${slug}`,
        slug,
        title: 'A fairly long title for a link in the list so the column fills up',
        tags: ['newsletter', 'launch', 'partners'],
      },
    });
    expect(res.status(), await res.text()).toBe(201);

    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/en/app/links?q=${slug}`, { waitUntil: 'networkidle' });
    const wrap = page.locator('.links-page .table-wrap');
    const row = page.locator('tr.lk-row', { has: page.getByRole('link', { name: new RegExp(slug) }) });
    await expect(row).toHaveCount(1);

    await row.hover();
    const del = row.getByTestId('link-row-delete');
    await expect(del).toBeVisible();
    await insideWrap(del, wrap);

    await del.click();
    const confirm = row.locator('[data-confirm-delete]');
    await expect(confirm).toBeVisible();
    await insideWrap(confirm, wrap);
    await confirm.click();
    await expect(row).toHaveCount(0);
  });
}

// Con la columna angosta (1280 con el sidebar abierto) el link corto se cortaba al final: "localhost:3000/ze…"
// escondía el slug, que es lo que distingue una fila de otra. Ahora se corta el dominio y el slug queda entero.
for (const width of [1280, 1024]) {
  test(`Link: el slug se ve entero en la lista a ${width}px`, async ({ request, page }) => {
    // Largo típico de un slug (los generados tienen 6 o 7 caracteres).
    const slug = `sv${uid()}`;
    const res = await request.post('/api/links', { data: { url: 'https://example.com/slug-visible', slug } });
    expect(res.status(), await res.text()).toBe(201);

    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/en/app/links?q=${slug}`, { waitUntil: 'networkidle' });
    const short = page.getByTestId('link-row-short');
    await expect(short).toHaveCount(1);
    await expect(short).toHaveAccessibleName(new RegExp(`/${slug}$`));
    const slugPart = short.locator('.lk-short-slug');
    await expect(slugPart).toHaveText(`/${slug}`);
    // Sin recorte: el ancho visible alcanza para todo el texto.
    const clipped = await slugPart.evaluate((el) => el.scrollWidth > el.clientWidth + 1);
    expect(clipped).toBe(false);
  });
}
