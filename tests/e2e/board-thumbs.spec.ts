import { expect, test } from '@playwright/test';

/**
 * Board: miniaturas de la lista. Una pizarra creada desde una plantilla que
 * nadie abrió (API, MCP, volver atrás antes de que cargue el editor) ya sale
 * con dibujo en vez de la placa vacía.
 */

test('Board: una pizarra de plantilla sin abrir tiene miniatura en la lista', async ({ page }) => {
  const name = `Thumb ${Date.now()}`;
  const res = await page.request.post('/api/boards', { data: { name, template: 'swot', locale: 'en' } });
  expect(res.ok()).toBe(true);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/en/app/board');
    const card = page.locator('.board-card').filter({ hasText: name });
    const img = card.locator('.board-thumb img');
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
});
