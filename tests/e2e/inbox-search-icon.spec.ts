import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * El buscador de la lista de Inbox lleva la lupa a la izquierda, como WhatsApp Web y el de Lines: antes era un campo
 * gris sin ícono. La lupa queda adentro del campo, el texto empieza después de ella y no tapa nada (no recibe clics).
 * 1280 y 390, claro y oscuro, en Actual y Retro (que le cambia la cara al campo). Cuenta propia, sin datos.
 */

ownWorkspace('inbox-search-icon');

/** Caja del campo, de la lupa y dónde empieza el texto. */
async function geometry(page: Page) {
  const field = page.getByRole('searchbox', { name: 'Search chats and messages' });
  await expect(field).toBeVisible({ timeout: 60_000 });
  const icon = field.locator('xpath=..').locator('svg').first();
  await expect(icon).toBeVisible();
  const f = (await field.boundingBox())!;
  const i = (await icon.boundingBox())!;
  const padLeft = await field.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
  const events = await icon.evaluate((el) => getComputedStyle(el).pointerEvents);
  return { f, i, padLeft, events };
}

test('la lupa del buscador de Inbox está adentro del campo, antes del texto', async ({ page, request, context, baseURL }) => {
  test.setTimeout(240_000);
  try {
    for (const look of ['current', 'retro'] as const) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        for (const width of [1280, 390]) {
          await test.step(`${look} ${theme} ${width}`, async () => {
            await page.setViewportSize({ width, height: 800 });
            await page.goto('/en/app/inbox');
            const { f, i, padLeft, events } = await geometry(page);
            // Adentro del campo, centrada en alto.
            expect(i.x).toBeGreaterThanOrEqual(f.x);
            expect(i.x + i.width).toBeLessThanOrEqual(f.x + padLeft);
            expect(Math.abs(i.y + i.height / 2 - (f.y + f.height / 2))).toBeLessThanOrEqual(2);
            // Un clic sobre la lupa enfoca el campo.
            expect(events).toBe('none');
            await page.mouse.click(i.x + i.width / 2, i.y + i.height / 2);
            await expect(page.getByRole('searchbox', { name: 'Search chats and messages' })).toBeFocused();
            // Sin scroll lateral en el teléfono.
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
          });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
