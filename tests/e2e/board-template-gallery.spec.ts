import { expect, test } from '@playwright/test';

/**
 * Board: la galería de plantillas tiene todas las vistas previas del mismo
 * alto. Antes una plantilla alta (SWOT, Priority matrix) estiraba su tarjeta
 * y los títulos de una fila quedaban desparejos.
 */

test('Board: las vistas previas de la galería de plantillas tienen el mismo alto', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/en/app/board');
    const grid = page.locator('.board-templates-grid');
    if (!(await grid.isVisible())) await page.locator('.board-templates-title').click();
    await expect(grid).toBeVisible();
    const heights = await page
      .locator('.board-template-preview')
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
    expect(heights.length).toBeGreaterThan(1);
    expect(Math.max(...heights) - Math.min(...heights), heights.join(',')).toBeLessThanOrEqual(1);
  }
});
