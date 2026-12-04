import { expect, test } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * El botón de dictar (DictationHost, data-testid="dictation-bar") dentro de un diálogo a 390: el campo
 * de "Descalificar lead" va pegado al pie de botones y antes el botón caía sobre el borde entre el campo
 * y el pie. Ahora queda dentro del diálogo, sin tocar el pie, y si no entra afuera va dentro del campo.
 * Cuenta propia: el ajuste "mostrar el botón de dictar" es de la persona.
 */

ownWorkspace('voice-dictation-dialog');
const uid = () => Math.random().toString(36).slice(2, 8);

test.use({ viewport: { width: 390, height: 844 } });

test('a 390 en un diálogo el botón de dictar no pisa el pie de botones', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.patch('/api/voice/settings', { data: { showBar: true } })).ok()).toBe(true);
  const res = await request.post('/api/crm/leads', { data: { name: `Lead ${uid()}` } });
  expect(res.status()).toBe(201);
  const lead = (await res.json()) as { id: string };

  await page.goto(`/en/app/crm/leads/${lead.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('lead-disqualify').first().click();
  const dialog = page.getByRole('dialog');
  const field = dialog.getByRole('textbox');
  await field.click();
  await expect(field).toBeFocused();

  const bar = page.getByTestId('dictation-bar');
  await expect(bar).toBeVisible();
  // El pie es el que tiene el botón de enviar del diálogo.
  const foot = dialog.locator('button[type="submit"]').locator('..');
  const [b, f, d] = await Promise.all([bar.boundingBox(), foot.boundingBox(), dialog.boundingBox()]);
  expect(b && f && d).toBeTruthy();
  // Arriba del borde del pie, con aire, y dentro del diálogo.
  expect(b!.y + b!.height).toBeLessThanOrEqual(f!.y - 2);
  expect(b!.y).toBeGreaterThanOrEqual(d!.y);
  expect(b!.x).toBeGreaterThanOrEqual(d!.x);
  expect(b!.x + b!.width).toBeLessThanOrEqual(d!.x + d!.width);

  // Si quedó dentro del campo, el campo le deja su esquina: el texto no pasa por debajo.
  const fb = (await field.boundingBox())!;
  const inside = b!.y >= fb.y && b!.y + b!.height <= fb.y + fb.height && b!.x >= fb.x && b!.x + b!.width <= fb.x + fb.width;
  if (inside) expect(await field.evaluate((el) => parseFloat(getComputedStyle(el).paddingRight))).toBeGreaterThanOrEqual(30);

  // Sin foco en el campo el botón se va y el campo vuelve a su relleno.
  await field.evaluate((el) => (el as HTMLInputElement).blur());
  await expect(bar).toHaveCount(0);
  expect(await field.getAttribute('data-vc-bar')).toBeNull();
  expect(errors).toEqual([]);
});
