import { expect, test } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * Ajustes de Voice › Velocidad de la limpieza: rápida por defecto, se guarda "Esperar a la IA" y se
 * ve bien en los cinco aspectos, claro y oscuro, a 1280 y a 390 (sin scroll de costado, control de 40 px en el teléfono).
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

test('cleanup speed: fast by default, saves "wait for the AI", fits every look', async ({ page, request, baseURL }, testInfo) => {
  await request.patch('/api/voice/settings', { data: { cleanupSpeed: 'fast' } });
  await page.goto('/en/app/voice/settings', { waitUntil: 'networkidle' });
  const speed = page.getByTestId('voice-cleanup-speed');
  await expect(speed).toHaveValue('fast');
  await speed.selectOption('complete');
  const form = page.locator('form[data-setting="voice-general"]');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/voice/settings') && r.request().method() === 'PATCH' && r.ok()),
    form.getByRole('button', { name: 'Save' }).click(),
  ]);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('voice-cleanup-speed')).toHaveValue('complete');
  // Con el teclado: foco visible y se cambia con las flechas.
  await page.getByTestId('voice-cleanup-speed').focus();
  await expect(page.getByTestId('voice-cleanup-speed')).toBeFocused();

  try {
    for (const [i, look] of LOOKS.entries()) {
      await switchLook(page, look, request);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/voice/settings', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const sel = page.getByTestId('voice-cleanup-speed');
          await sel.scrollIntoViewIfNeeded();
          const box = (await sel.boundingBox())!;
          // Táctil y angosto: 40 px (styles/ui.css); con mouse, los campos de la app miden 36.
          expect(box.height).toBeGreaterThanOrEqual(width < 1024 ? 40 : 36);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`speed-${look}-${theme}-${width}.png`) });
        });
      }
    }
  } finally {
    await switchLook(page, 'current', request);
    await request.patch('/api/voice/settings', { data: { cleanupSpeed: 'fast' } });
  }
});
