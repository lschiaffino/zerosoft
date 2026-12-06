import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Aspecto Retro: el contador del ítem elegido del sidebar (CRM › Tareas con tareas vencidas) se lee en claro y en
 * oscuro. Antes heredaba el texto blanco de la barra de selección sobre su fondo de tinta: en oscuro quedaba un
 * cuadrado blanco sin número. Cuenta propia; datos inventados.
 */

ownWorkspace('crm-retro-side-badge');

/** Contraste WCAG entre el texto y el fondo del contador. */
const badgeContrast = (page: Page) =>
  page.locator('.side-stop.active .side-badge, .side-link.active .side-badge').first().evaluate((el) => {
    const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const cs = getComputedStyle(el);
    const a = lum(rgb(cs.color));
    const b = lum(rgb(cs.backgroundColor));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });

test('Retro: el contador del ítem elegido del sidebar se lee en claro y en oscuro', async ({ page, request, context, baseURL }) => {
  test.setTimeout(180_000);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const task = await request.post('/api/crm/activities', { data: { type: 'task', subject: 'Badge check', dueAt: `${yesterday} 15:00` } });
  expect(task.ok(), await task.text()).toBe(true);
  const look = await request.put('/api/profile/look', { data: { look: 'retro' } });
  expect(look.ok(), await look.text()).toBe(true);
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const theme of ['light', 'dark'] as const) {
      await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await page.goto('/en/app/crm/tasks', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', 'retro');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('.side-stop.active .side-badge, .side-link.active .side-badge').first()).toBeVisible({ timeout: 45_000 });
      expect(await badgeContrast(page), theme).toBeGreaterThanOrEqual(4.5);
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
