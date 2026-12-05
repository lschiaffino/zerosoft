import fs from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox, etiquetas por IA y archivado automático (lib/inbox/ai-labels.ts) con la cuenta de Gmail de prueba y el
 * clasificador determinístico de INBOX_FAKE (una etiqueta encaja si una palabra de su descripción está en el correo).
 * Se crea una etiqueta desde Ajustes (con "saltear la bandeja") y otra por la API, se conecta Gmail (sus correos
 * entran a la cola) y el cron los ordena: el que saltea la bandeja sale de la lista y queda en su carpeta; los otros
 * muestran la etiqueta en la fila y en el hilo; sacarla a mano la quita. 1280 y 390, y la lista en los cinco
 * aspectos, claro y oscuro, sin scroll lateral. Con AI_LABELS_SHOTS=<carpeta> guarda capturas. Datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** Remitentes de la cuenta de prueba (lib/inbox/gmail.ts): el resumen del banco y el contrato. */
const BANK_FROM = 'Banco';
const CONTRACT_FROM = 'Ana Pérez';

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const email = `ail-${uid()}@${uid()}.mail-e2e.test`;
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Labels', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page: await ctx.newPage(), email };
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
  const dir = process.env.AI_LABELS_SHOTS;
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

async function folderThreads(request: APIRequestContext, folderId: string): Promise<number> {
  const r = await request.get(`/api/inbox/threads?folder=${folderId}`);
  expect(r.ok(), await r.text()).toBe(true);
  return ((await r.json()) as { threads: unknown[] }).threads.length;
}

/** Corre el cron de cada minuto hasta que la cola de etiquetas pasó por los correos de la cuenta. */
async function sortMail(request: APIRequestContext, folderId: string, expected: number) {
  await expect
    .poll(
      async () => {
        expect((await request.get('/api/cron/minute', { headers: { authorization: 'Bearer e2e-cron' } })).ok()).toBe(true);
        return folderThreads(request, folderId);
      },
      { timeout: 150_000, intervals: [1_000, 3_000, 5_000] },
    )
    .toBe(expected);
}

const rows = (page: Page) => page.locator('.ib-item');

/** La etiqueta que saltea la bandeja, creada desde Ajustes (el diálogo de carpeta). Devuelve su id. */
async function createSkipLabel(page: Page, width: number): Promise<string> {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-folder-new').click();
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toBeVisible();
  await dialog.locator('#ib-folder-name').fill('Statements');
  const box = dialog.getByTestId('ib-folder-ai');
  // Las opciones aparecen recién con una descripción.
  await expect(box.getByTestId('ib-folder-ai-skip')).toHaveCount(0);
  await box.getByTestId('ib-folder-ai-prompt').fill('resumen de cuenta del banco');
  await box.getByTestId('ib-folder-ai-skip').check();
  await expect(box.getByTestId('ib-folder-ai-read')).not.toBeChecked();
  await noSideScroll(page);
  await shot(dialog, `ai-label-dialog-${width}`);
  const created = page.waitForResponse((r) => r.url().endsWith('/api/inbox/folders') && r.request().method() === 'POST');
  await dialog.locator('button[type="submit"]').click();
  const res = await created;
  expect(res.status()).toBe(201);
  const { folder } = (await res.json()) as { folder: { id: string; ai: { skipInbox: boolean } | null } };
  expect(folder.ai?.skipInbox).toBe(true);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.getByTestId('inbox-folder-ai-mark')).toHaveCount(1);
  return folder.id;
}

for (const width of [1280, 390]) {
  test(`etiquetas por IA: ordena el correo, saltea la bandeja y respeta la corrección (${width})`, async ({ browser }) => {
    test.setTimeout(300_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    const skipId = await createSkipLabel(page, width);
    const r = await ctx.request.post('/api/inbox/folders', { data: { name: 'Contracts', ai: { prompt: 'contrato de alquiler', skipInbox: false, markRead: false } } });
    expect(r.status(), await r.text()).toBe(201);
    const contractsId = ((await r.json()) as { folder: { id: string } }).folder.id;

    // Gmail conectado después de crear las etiquetas: lo que trae la primera sincronización pasa por la cola.
    await connectGmail(page);
    await sortMail(ctx.request, skipId, 1);
    expect(await folderThreads(ctx.request, contractsId)).toBe(2);

    // Bandeja: el resumen del banco salteó la bandeja; el contrato lleva su etiqueta en la fila.
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await expect(rows(page)).toHaveCount(4, { timeout: 30_000 });
    await expect(rows(page).filter({ hasText: BANK_FROM })).toHaveCount(0);
    await expect(page.getByTestId('inbox-row-label')).toHaveCount(2);
    const contractRow = rows(page).filter({ hasText: CONTRACT_FROM });
    await expect(contractRow.getByTestId('inbox-row-label')).toHaveCount(1);
    await noSideScroll(page);
    await shot(page, `ai-label-inbox-${width}`);

    // El hilo muestra la carpeta en su cabecera.
    await contractRow.locator('.ib-row-btn').click();
    await expect(page.getByTestId('inbox-thread-folder')).toHaveCount(1, { timeout: 30_000 });
    await noSideScroll(page);
    await shot(page, `ai-label-thread-${width}`);

    // La carpeta que saltea la bandeja muestra lo que archivó.
    await page.goto(`/en/app/inbox/f/${skipId}`, { waitUntil: 'networkidle' });
    await expect(rows(page)).toHaveCount(1, { timeout: 30_000 });
    await expect(rows(page).filter({ hasText: BANK_FROM })).toHaveCount(1);
    await noSideScroll(page);
    await shot(page, `ai-label-folder-${width}`);

    // Corrección a mano: sacar la etiqueta desde "Mover a carpeta" la quita de la fila.
    if (width > 500) {
      await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
      const row = rows(page).filter({ hasText: CONTRACT_FROM });
      await row.click({ button: 'right' });
      const menu = page.getByTestId('context-menu');
      await expect(menu).toBeVisible();
      await menu.locator('[data-key="move"]').click();
      const dialog = page.getByTestId('ib-move-dialog');
      await expect(dialog).toBeVisible();
      await dialog.getByTestId('ib-move-list').locator('button[aria-pressed="true"]').click();
      await expect(rows(page).filter({ hasText: CONTRACT_FROM }).getByTestId('inbox-row-label')).toHaveCount(0, { timeout: 30_000 });
      expect(await folderThreads(ctx.request, contractsId)).toBe(1);
    }
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('etiquetas por IA en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ browser }) => {
  test.setTimeout(480_000);
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser, 1280);
  const r = await owner.ctx.request.post('/api/inbox/folders', { data: { name: 'Contracts', ai: { prompt: 'contrato de alquiler', skipInbox: false, markRead: false } } });
  expect(r.status(), await r.text()).toBe(201);
  const contractsId = ((await r.json()) as { folder: { id: string } }).folder.id;
  await connectGmail(owner.page);
  await sortMail(owner.ctx.request, contractsId, 2);
  try {
    for (const look of LOOKS) {
      const set = await owner.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          const baseURL = test.info().project.use.baseURL as string;
          const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
          await ctx.addCookies([
            { name: 'zs_e2e_as', value: owner.email, url: baseURL },
            { name: 'zs_theme', value: theme, url: baseURL },
          ]);
          const page = await ctx.newPage();
          const errors = watchErrors(page);
          await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.getByTestId('inbox-row-label')).toHaveCount(2, { timeout: 30_000 });
          await noSideScroll(page);
          await shot(page, `ai-label-${look}-${theme}-${width}`);
          expect(errors, errors.join('\n')).toEqual([]);
          await ctx.close();
        }
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
