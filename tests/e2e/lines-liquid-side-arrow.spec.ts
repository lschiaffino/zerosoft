import { expect, test } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Sidebar en Líquido: cuando la lista no entra, la flecha de "hay más abajo" (styles/app.css) tapa el ítem recortado.
 * Su fondo era el vidrio translúcido del sidebar y el ítem se veía a través, gris como deshabilitado (en Lines,
 * Ajustes), en claro y en oscuro. Ahora es opaco: el fondo de la página con el vidrio del sidebar encima.
 * Cuenta propia: el aspecto se cambia en la cuenta y no toca al resto.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('lines-liquid-side-arrow');

test('Líquido: la flecha de "hay más abajo" del sidebar tapa el ítem de abajo (fondo opaco), claro y oscuro', async ({ page }) => {
  const baseURL = test.info().project.use.baseURL as string;
  // Bajo: la lista del sidebar de Lines no entra y aparece la flecha.
  await page.setViewportSize({ width: 1280, height: 420 });
  try {
    expect((await page.request.put('/api/profile/look', { data: { look: 'liquid' } })).ok()).toBe(true);
    for (const theme of ['dark', 'light'] as const) {
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
      await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', 'liquid');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const line = page.locator('.side-line');
      await expect(line).toHaveAttribute('data-more-below', '', { timeout: 45_000 });
      const alpha = await line.evaluate((el) => {
        const bg = getComputedStyle(el, '::after').backgroundColor;
        const a = bg.match(/[\d.]+/g)?.[3];
        return a === undefined ? 1 : Number(a);
      });
      expect(alpha, theme).toBe(1);
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
