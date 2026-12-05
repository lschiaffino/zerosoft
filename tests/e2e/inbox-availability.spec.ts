import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox, "Insertar mi disponibilidad" al responder un correo (components/inbox/availability.ts): con el Google Calendar
 * falso conectado en Cal, el botón del campo pega los huecos libres de los próximos días hábiles donde está el
 * cursor; sin calendario no inventa nada y avisa. También por "/" en el campo. 1280 y 390, sin scroll lateral. Con
 * INBOX_AVAILABILITY_SHOTS=<carpeta> guarda capturas. Datos inventados; el navegador en UTC.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page }> {
  const email = `avail-${uid()}@${uid()}.mail-e2e.test`;
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, timezoneId: 'UTC', viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Avail', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page: await ctx.newPage() };
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function shot(target: Page | Locator, name: string) {
  const body = await target.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.INBOX_AVAILABILITY_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

async function connectGmail(page: Page) {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-gmail-card').getByRole('link', { name: /Connect (another )?Gmail/ }).click();
  await expect(page.getByText('Gmail is connected.', { exact: false })).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('inbox-gmail-card').getByRole('button', { name: 'Sync now' }).first().click();
  await expect(page.getByTestId('inbox-gmail-card').getByText(/Synced/).first()).toBeVisible({ timeout: 30_000 });
}

async function connectGoogleCalendar(page: Page) {
  await page.goto('/api/integrations/google-calendar/start?return=/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(page).toHaveURL(/\/en\/app\/inbox\?.*result=connected/);
}

/** Abre un correo común de la cuenta de prueba y devuelve su campo de respuesta. */
async function openEmail(page: Page): Promise<Locator> {
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: 'Martín' }).first().locator('.ib-row-btn').click();
  const field = page.locator('.ib-composer').getByRole('textbox').first();
  await expect(field).toBeVisible({ timeout: 30_000 });
  return field;
}

test('sin calendario: no pega nada y avisa', async ({ browser }) => {
  test.setTimeout(120_000);
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  await connectGmail(page);
  const field = await openEmail(page);
  await page.getByTestId('ib-insert-availability').click();
  await expect(page.locator('.ib-toast.ui-toast-bad')).toBeVisible({ timeout: 30_000 });
  await expect(field).toHaveValue('');
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

for (const width of [1280, 390]) {
  test(`con Google Calendar: pega los huecos libres donde está el cursor (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    await connectGmail(page);
    await connectGoogleCalendar(page);
    const field = await openEmail(page);
    await field.fill('Hola Martín,');
    await field.press('End');
    await page.getByTestId('ib-insert-availability').click();
    // Lo escrito queda primero; después una línea de encabezado y una línea por día ("- …: …").
    await expect(field).toHaveValue(/^Hola Martín,\n.+\n- .+: .+/, { timeout: 30_000 });
    const value = await field.inputValue();
    const days = value.split('\n').filter((l) => l.startsWith('- '));
    expect(days.length).toBeGreaterThanOrEqual(1);
    expect(days.length).toBeLessThanOrEqual(3);
    await expect(field).toBeFocused();
    await noSideScroll(page);
    await shot(page, `availability-${width}`);

    // También con "/" en el campo.
    await field.fill('');
    await field.pressSequentially('/availab');
    const option = page.getByRole('option', { name: /^\/availability,/ });
    await expect(option).toBeVisible();
    await option.click();
    await expect(field).toHaveValue(/\n- .+: .+/, { timeout: 30_000 });
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}
