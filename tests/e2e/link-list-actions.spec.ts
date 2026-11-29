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
