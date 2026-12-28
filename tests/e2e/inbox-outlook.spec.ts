import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox con una cuenta de Outlook / Microsoft 365 contra el Graph simulado (MS_GRAPH_FAKE=1, lib/microsoft-fake.ts):
 * conectar (ida y vuelta de OAuth simulada), sincronizar, la lista con el punto de Outlook, abrir un hilo, responder
 * con un adjunto, archivar y volver a la bandeja, varias cuentas en Mensaje nuevo, y quitar la cuenta. En 1280 y 390,
 * y una pasada por los cinco aspectos (claro y oscuro) sin scroll lateral. Con OUTLOOK_SHOTS=<carpeta> guarda las
 * capturas. Cada prueba es una persona nueva; el buzón simulado es uno solo, así que lo que se archiva vuelve a la
 * bandeja al final. Datos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4 ejemplo ${name}`) });

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `ol-${uid()}@${uid()}.outlook-e2e.test`, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Outlook', locale: 'en' } });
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
  const dir = process.env.OUTLOOK_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

/** Conecta el Outlook simulado desde Ajustes y lo sincroniza. */
async function connectOutlook(page: Page) {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const card = page.getByTestId('inbox-outlook-card');
  await card.getByTestId('inbox-outlook-connect').click();
  // Ida a "Microsoft" (simulado) y vuelta por el callback: la página de ajustes vuelve con el resultado.
  await page.waitForURL(/[?&]outlook=connected/, { timeout: 60_000 });
  await expect(page.getByTestId('inbox-outlook-result')).toHaveAttribute('data-result', 'connected', { timeout: 30_000 });
  await expect(card.getByTestId('inbox-email-account')).toHaveCount(1);
  const synced = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/inbox/gmail'));
  await card.getByTestId('inbox-email-sync').click();
  expect((await synced).status()).toBe(200);
}

/** La fila de un hilo de Outlook (punto de Outlook) con ese nombre de contacto (dato del buzón simulado). */
const outlookRow = (page: Page, name: string) => page.locator('.ib-item', { has: page.locator('[data-ch="outlook"]') }).filter({ hasText: name }).first();

test('Outlook: conectar, ver la lista, abrir un hilo, responder con adjunto, archivar y desconectar (1280)', async ({ browser }) => {
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  await connectOutlook(page);
  await shot(page.getByTestId('inbox-outlook-card'), 'settings-card-1280');

  // La lista de correo: los hilos de Outlook con su punto azul y el nombre de quien escribió.
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  const row = outlookRow(page, 'Bruno Demo');
  await expect(row).toBeVisible({ timeout: 30_000 });
  await shot(page, 'list-1280');

  // El hilo: los tres correos de la conversación, y el canal dice Outlook.
  await row.locator('.ib-row-btn').click();
  // La primera vez que se abre un hilo, next dev compila la ruta: más margen.
  await expect(page.getByTestId('inbox-thread-channel')).toHaveText('Outlook', { timeout: 60_000 });
  await expect(page.locator('.ib-mail')).toHaveCount(3, { timeout: 30_000 });
  const field = page.getByRole('textbox', { name: 'Reply' });
  await expect(field).toBeVisible();

  // Responder con un adjunto: sale por Graph y el correo mandado muestra el archivo.
  await page.getByTestId('compose-attach-input').setInputFiles([pdf('lista-mudanza.pdf')]);
  await expect(page.getByTestId('compose-attachments').locator('.ib-compose-file.is-ready')).toHaveCount(1, { timeout: 30_000 });
  const tag = uid();
  await field.fill(`Llevo cinta ${tag}`);
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && /\/api\/inbox\/threads\/[^/]+\/messages$/.test(r.url()));
  await field.press('ControlOrMeta+Enter');
  expect((await sent).status()).toBe(201);
  const mine = page.locator('.ib-mail.is-me', { hasText: tag }).last();
  await expect(mine.getByTestId('mail-attachments')).toContainText('lista-mudanza.pdf', { timeout: 30_000 });
  await shot(page, 'thread-replied-1280');

  // El adjunto mandado se baja de Graph.
  const download = await ctx.request.get(await mine.getByTestId('mail-attachments').locator('a').first().getAttribute('href') as string);
  expect(download.status()).toBe(200);
  expect((await download.body()).toString()).toContain('lista-mudanza.pdf');

  // Archivar: sale de la bandeja (y en Outlook pasa a Archivo); desde Archivados vuelve.
  const archived = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/inbox/threads') && r.ok());
  await page.getByTestId('inbox-convo-done').click();
  await archived;
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await expect(outlookRow(page, 'Bruno Demo')).toHaveCount(0);
  await page.goto('/en/app/inbox/v/done', { waitUntil: 'networkidle' });
  await outlookRow(page, 'Bruno Demo').locator('.ib-row-btn').click();
  await expect(page.getByTestId('inbox-convo-done')).toHaveAttribute('data-done', '1');
  // Volver a la bandeja (en Outlook, sale de Archivo); el hilo deja la vista de Archivados.
  const restored = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/inbox/threads') && r.ok());
  await page.getByTestId('inbox-convo-done').click();
  await restored;
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await expect(outlookRow(page, 'Bruno Demo')).toBeVisible();

  // Desconectar: el modal se cierra con Esc sin quitar nada; después se quita y los hilos se van.
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const card = page.getByTestId('inbox-outlook-card');
  await card.getByTestId('inbox-email-remove').click();
  const modal = page.getByRole('dialog');
  await expect(modal).toBeVisible();
  await shot(page, 'remove-dialog-1280');
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(card.getByTestId('inbox-email-account')).toHaveCount(1);
  await card.getByTestId('inbox-email-remove').click();
  await page.getByTestId('inbox-email-remove-confirm').click();
  await expect(card.getByTestId('inbox-email-account')).toHaveCount(0);
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await expect(page.locator('[data-ch="outlook"]')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('Outlook junto a Gmail: Mensaje nuevo pregunta desde qué cuenta y sale por Outlook (390)', async ({ browser }) => {
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page } = await person(browser, 390);
  const errors = watchErrors(page);
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-gmail-card').getByTestId('inbox-gmail-connect').click();
  await expect(page.getByTestId('inbox-gmail-card').getByTestId('inbox-email-account')).toHaveCount(1, { timeout: 30_000 });
  await connectOutlook(page);
  await noSideScroll(page);
  await shot(page.getByTestId('inbox-outlook-card'), 'settings-card-390');

  // Un hilo de Outlook en mobile: sin scroll lateral.
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await expect(outlookRow(page, 'Proveedor Demo')).toBeVisible({ timeout: 30_000 });
  await noSideScroll(page);
  await shot(page, 'list-390');
  await outlookRow(page, 'Proveedor Demo').locator('.ib-row-btn').click();
  await expect(page.getByTestId('inbox-thread-channel')).toHaveText('Outlook');
  const atts = page.getByTestId('mail-attachments').first();
  await expect(atts.locator('a')).toHaveCount(2, { timeout: 30_000 });
  // El grande (más de 4 MB) se abre en Outlook en la web, en otra pestaña.
  await expect(atts.locator('a').nth(1)).toHaveAttribute('target', '_blank');
  await noSideScroll(page);
  await shot(page, 'thread-attachments-390');

  // Mensaje nuevo: con Gmail y Outlook se elige la cuenta; Esc cierra el diálogo.
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.keyboard.press('c');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const from = dialog.getByTestId('inbox-compose-mail-account');
  await expect(from.locator('option')).toHaveCount(2);
  await noSideScroll(page);
  await shot(page, 'compose-from-390');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.keyboard.press('c');
  await expect(dialog).toBeVisible();
  const outlookOption = await from.locator('option', { hasText: 'Outlook' }).getAttribute('value');
  await from.selectOption(outlookOption!);
  await dialog.getByRole('textbox', { name: 'To' }).fill(`dana-${uid()}@fake-outlook.test`);
  await dialog.getByRole('textbox', { name: 'Message' }).fill('Hola desde Outlook');
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/inbox/compose'));
  await dialog.getByRole('button', { name: 'Send' }).click();
  const res = await sent;
  expect(res.status()).toBe(201);
  const thread = ((await res.json()) as { thread: { accountId: string } }).thread;
  expect(thread.accountId).toBe(outlookOption);
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('Outlook en los cinco aspectos, claro y oscuro, en 1280 y 390: ajustes, lista y hilo sin scroll lateral', async ({ browser }) => {
  test.slow();
  const baseURL = test.info().project.use.baseURL as string;
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  await connectOutlook(page);
  for (const [i, look] of LOOKS.entries()) {
    for (const theme of ['light', 'dark'] as const) {
      // Una sola medida por combinación para no alargar la suite: claro en 1280 y oscuro en 390, alternando.
      const width = (i + (theme === 'dark' ? 1 : 0)) % 2 === 0 ? 1280 : 390;
      await test.step(`${look}/${theme}/${width}`, async () => {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto('/en/app/inbox/settings#accounts', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.getByTestId('inbox-outlook-card').scrollIntoViewIfNeeded();
        await noSideScroll(page);
        await shot(page.getByTestId('inbox-outlook-card'), `card-${look}-${theme}-${width}`);
        await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
        const row = outlookRow(page, 'Club Demo');
        await expect(row).toBeVisible({ timeout: 30_000 });
        await noSideScroll(page);
        await shot(page, `list-${look}-${theme}-${width}`);
        await row.locator('.ib-row-btn').click();
        await expect(page.getByTestId('inbox-thread-channel')).toHaveText('Outlook');
        // El HTML del correo, con la imagen inline (cid) ya resuelta adentro del documento aislado.
        await expect(page.frameLocator('[data-testid="mail-html"]').locator('img[src^="data:image/png"]')).toHaveCount(1, { timeout: 30_000 });
        await noSideScroll(page);
        await shot(page, `thread-${look}-${theme}-${width}`);
      });
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});
