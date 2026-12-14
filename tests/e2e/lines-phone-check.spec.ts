import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Lines, envío masivo › "Agregar por número" contra el proveedor falso
 * (GROUPS_FAKE=1: un teléfono que termina en 0000000 no tiene WhatsApp):
 * pegar una lista, ver cuáles tienen WhatsApp, sumar esos como destinatarios
 * y mandar; Esc y el clic afuera cierran; a 390 px sin scroll lateral.
 * Números inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function fakeNumber(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Check ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  return id;
}

/** Un teléfono inventado de 13 dígitos que no termina en ceros. */
const phone = () => `549${Date.now().toString().slice(-8)}${1 + Math.floor(Math.random() * 9)}${1 + Math.floor(Math.random() * 9)}`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function openComposer(page: Page, numberId: string) {
  await page.goto('/en/app/lines/broadcasts/new', { waitUntil: 'networkidle' });
  const from = page.locator('form.gr-composer-page select').first();
  await from.selectOption(numberId);
}

test('agregar por número: comprueba la lista, suma los que tienen WhatsApp y el envío sale', async ({ page, request }) => {
  const errors = watchErrors(page);
  const numberId = await fakeNumber(request);
  const yes = phone();
  const no = `54911${Date.now().toString().slice(-1)}0000000`;
  await openComposer(page, numberId);

  await page.getByTestId('phone-check-open').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox')).toBeFocused();
  await dialog.getByRole('textbox').fill(`+${yes}\n${no}, not-a-number\n${yes}`);
  await page.getByTestId('phone-check-submit').click();

  const results = page.getByTestId('phone-check-results');
  await expect(results).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('phone-check-row')).toHaveCount(2);
  await expect(page.locator('[data-testid="phone-check-row"][data-status="on"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="phone-check-row"][data-status="off"]')).toHaveCount(1);
  await expect(page.getByTestId('phone-check-copy-off')).toBeVisible();

  await page.getByTestId('phone-check-add').click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  const picked = page.locator('.gr-recipients .gr-pick-list input[type="checkbox"]:checked');
  await expect(picked).toHaveCount(1);

  await page.locator('form.gr-composer-page textarea').first().fill('Hello from the e2e');
  await page.locator('form.gr-composer-page button[type="submit"]').click();
  await expect(page).toHaveURL(/\/lines\/broadcasts\/[\w-]+$/, { timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('agregar por número: Esc y el clic afuera cierran, y a 390 px no hay scroll lateral', async ({ page, request }) => {
  const errors = watchErrors(page);
  const numberId = await fakeNumber(request);
  await page.setViewportSize({ width: 390, height: 844 });
  await openComposer(page, numberId);

  await page.getByTestId('phone-check-open').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.getByTestId('phone-check-open').click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();

  // Con resultados (un número largo con nombre de otro país) tampoco se desborda.
  await page.getByTestId('phone-check-open').click();
  await dialog.getByRole('textbox').fill(`+${phone()}\n+${phone()}`);
  await page.getByTestId('phone-check-submit').click();
  await expect(page.getByTestId('phone-check-row')).toHaveCount(2, { timeout: 45_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});
