import { expect, test } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

// En Link › Resumen, "Recientes" mostraba "http://dominio/slug" y "https://destino" mientras la lista y el
// detalle los muestran sin protocolo, "Ver todos" quedaba 10px más abajo que el título del panel, y a 390 los
// clics quedaban en el medio de la fila en vez de contra el borde derecho.
for (const width of [1280, 390]) {
  test(`Link: Recientes del resumen sin protocolo y con el encabezado alineado a ${width}px`, async ({ request, page }) => {
    const slug = `recent-${uid()}`;
    const res = await request.post('/api/links', { data: { url: `https://example.com/${slug}`, slug } });
    expect(res.status(), await res.text()).toBe(201);
    const { id } = (await res.json()) as { id: string };

    await page.setViewportSize({ width, height: 900 });
    await page.goto('/en/app/links/overview', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('link-overview-recent');
    const row = panel.locator(`a.recent-row[href$="/app/links/${id}"]`);
    await expect(row).toBeVisible();
    await expect(row.locator('.recent-slug')).toHaveText(new RegExp(`^[^/:]+(:\\d+)?/${slug}$`));
    await expect(row.locator('.recent-url')).toHaveText(`example.com/${slug}`);

    const [label, more] = await Promise.all([
      panel.locator('.section-label').first().boundingBox(),
      panel.locator('.panel-more').boundingBox(),
    ]);
    expect(label && more).toBeTruthy();
    const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
    expect(Math.abs(mid(label!) - mid(more!))).toBeLessThanOrEqual(2);

    const [rowBox, clicks] = await Promise.all([row.boundingBox(), row.locator('.recent-clicks').boundingBox()]);
    expect(rowBox && clicks).toBeTruthy();
    expect(Math.abs(rowBox!.x + rowBox!.width - (clicks!.x + clicks!.width))).toBeLessThanOrEqual(2);
  });
}
