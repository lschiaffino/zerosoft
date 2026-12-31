import { expect as baseExpect, test } from '@playwright/test';

/**
 * CRM › Resumen: en cada fila de tarjetas (Contactos, Deals abiertos, Pipeline abierto…) las etiquetas empiezan a la
 * misma altura. Los montos usan un número más chico que los conteos, y su etiqueta quedaba unos píxeles más arriba.
 */
const expect = baseExpect.configure({ timeout: 20_000 });

test('overview stat cards: labels in a row line up on desktop and phone', async ({ page }) => {
  // next dev (E2E_DEV) compila el Resumen la primera vez: más margen que el de CI.
  test.slow(process.env.E2E_DEV === '1');
  // Tres tarjetas por fila a 1280, dos en el teléfono.
  for (const [width, perRow] of [[1280, 3], [390, 2]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/en/app/crm', { waitUntil: 'domcontentloaded' });
    const labels = page.locator('.stat-cards-6 .stat-card .stat-label');
    await expect(labels).toHaveCount(6);
    const tops = await labels.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    for (let i = 0; i < tops.length; i += perRow) {
      const row = tops.slice(i, i + perRow);
      expect(Math.max(...row) - Math.min(...row), `label tops at ${width}px: ${row.join(', ')}`).toBeLessThanOrEqual(1);
    }
  }
});
