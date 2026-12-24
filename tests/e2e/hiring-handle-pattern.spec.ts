import { expect, test } from '@playwright/test';

/**
 * El handle de la página de empleos se valida en el navegador: antes el pattern tenía un "-" sin escapar,
 * Chrome lo compila con la bandera `v`, lo daba por inválido y lo ignoraba (error en la consola), así que
 * el campo aceptaba cualquier cosa.
 */
test('Hiring: el handle rechaza uno inválido en el navegador, sin error de pattern en la consola', async ({ page }) => {
  const patternErrors: string[] = [];
  page.on('console', (m) => {
    if (/not a valid regular expression/i.test(m.text())) patternErrors.push(m.text());
  });
  await page.goto('/en/app/hiring/settings', { waitUntil: 'networkidle' });
  const handle = page.getByTestId('hiring-handle');
  await expect(handle).toBeVisible();

  await handle.fill('-acme');
  expect(await handle.evaluate((el: HTMLInputElement) => el.validity.patternMismatch)).toBe(true);
  await handle.fill('acme-labs');
  expect(await handle.evaluate((el: HTMLInputElement) => el.validity.patternMismatch)).toBe(false);
  expect(patternErrors).toEqual([]);
});
