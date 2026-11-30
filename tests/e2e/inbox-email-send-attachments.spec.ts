import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox, mandar correos con adjuntos (cuenta de Gmail de prueba): el clip del campo de respuesta sube los archivos,
 * se ven con su nombre y tamaño, se sacan, y salen con el correo (el correo mandado los muestra). "Correo nuevo"
 * también adjunta. 1280 y 390, sin scroll lateral y con lugar para el dedo. Con MAIL_SEND_SHOTS=<carpeta> guarda
 * capturas. Archivos y datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4 ejemplo ${name}`) });

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `send-${uid()}@${uid()}.mail-e2e.test`, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Send', locale: 'en' } });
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
  const dir = process.env.MAIL_SEND_SHOTS;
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

for (const width of [1280, 390]) {
  test(`responder un correo con adjuntos (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    await connectGmail(page);
    await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
    await page.locator('.ib-item', { hasText: 'Martín' }).first().locator('.ib-row-btn').click();
    const field = page.getByRole('textbox', { name: 'Reply' });
    await expect(field).toBeVisible({ timeout: 30_000 });

    // Dos archivos: se ven con nombre y tamaño; uno se saca.
    await page.getByTestId('compose-attach-input').setInputFiles([pdf('lista-de-compras.pdf'), pdf('mapa-del-lugar.pdf')]);
    const list = page.getByTestId('compose-attachments');
    await expect(list.getByText('lista-de-compras.pdf')).toBeVisible();
    await expect(list.locator('.ib-compose-file.is-ready')).toHaveCount(2, { timeout: 30_000 });
    for (const b of await list.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await noSideScroll(page);
    await shot(page.locator('.ib-composer'), `compose-files-${width}`);
    await list.getByRole('button', { name: 'Remove mapa-del-lugar.pdf' }).click();
    await expect(list.locator('.ib-compose-file')).toHaveCount(1);

    // Sale con el texto y el archivo; el correo mandado lo muestra y el campo queda vacío.
    await field.fill('Te paso la lista');
    const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/inbox\/threads\/[^/]+\/messages$/.test(r.url()));
    await field.press('ControlOrMeta+Enter');
    const payload = (await sent).postDataJSON() as { body: string; attachments?: Array<{ name: string }> };
    expect(payload.attachments?.map((a) => a.name)).toEqual(['lista-de-compras.pdf']);
    const mine = page.locator('.ib-mail.is-me', { hasText: 'Te paso la lista' }).last();
    await expect(mine.getByTestId('mail-attachments')).toContainText('lista-de-compras.pdf', { timeout: 30_000 });
    await expect(page.getByTestId('compose-attachments')).toHaveCount(0);
    await shot(mine, `sent-with-file-${width}`);
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('correo nuevo con un adjunto, sin texto (1280)', async ({ browser }) => {
  test.setTimeout(180_000);
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  await connectGmail(page);
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.keyboard.press('c');
  const dialog = page.getByRole('dialog', { name: 'New message' });
  await expect(dialog).toBeVisible();
  // Esc lo cierra sin mandar; se vuelve a abrir.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.keyboard.press('c');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('To').fill('bea@example.test');
  await dialog.getByTestId('compose-attach-input').setInputFiles([pdf('factura.pdf')]);
  await expect(dialog.locator('.ib-compose-file.is-ready')).toHaveCount(1, { timeout: 30_000 });
  await shot(dialog, 'new-email-file-1280');
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.locator('.ib-mail.is-me').last().getByTestId('mail-attachments')).toContainText('factura.pdf', { timeout: 30_000 });
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('lo subido y no mandado se borra: al sacarlo, al cambiar de chat; lo que está saliendo no (1280)', async ({ browser }) => {
  test.setTimeout(180_000);
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  await connectGmail(page);
  const discards: string[][] = [];
  page.on('request', (r) => {
    if (r.method() === 'DELETE' && r.url().endsWith('/api/inbox/upload')) discards.push((JSON.parse(r.postData() ?? '{}') as { urls?: string[] }).urls ?? []);
  });
  const open = async (who: string) => {
    await page.locator('.ib-item', { hasText: who }).first().locator('.ib-row-btn').click();
    await expect(page.getByRole('textbox', { name: 'Reply' })).toBeVisible({ timeout: 30_000 });
  };
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await open('Martín');
  const input = page.getByTestId('compose-attach-input');
  const list = page.getByTestId('compose-attachments');

  // Sacar uno de la lista lo borra en el servidor.
  await input.setInputFiles([pdf('borrador.pdf')]);
  await expect(list.locator('.ib-compose-file.is-ready')).toHaveCount(1, { timeout: 30_000 });
  await list.getByRole('button', { name: 'Remove borrador.pdf' }).click();
  await expect.poll(() => discards.length).toBe(1);

  // Cambiar de chat con un archivo subido y sin mandar también.
  await input.setInputFiles([pdf('olvidado.pdf')]);
  await expect(list.locator('.ib-compose-file.is-ready')).toHaveCount(1, { timeout: 30_000 });
  await open('Banco');
  await expect.poll(() => discards.length).toBe(2);

  // Mandar y cambiar de chat enseguida: el correo sale con su archivo (no se borra mientras sale).
  await open('Martín');
  await input.setInputFiles([pdf('sale.pdf')]);
  await expect(list.locator('.ib-compose-file.is-ready')).toHaveCount(1, { timeout: 30_000 });
  await page.getByRole('textbox', { name: 'Reply' }).fill('Va el archivo');
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/inbox\/threads\/[^/]+\/messages$/.test(r.url()), { timeout: 60_000 });
  await page.getByRole('textbox', { name: 'Reply' }).press('ControlOrMeta+Enter');
  await open('Banco');
  expect((await sent).status()).toBe(201);
  expect(discards.flat().some((u) => u.includes('sale'))).toBe(false);
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});
