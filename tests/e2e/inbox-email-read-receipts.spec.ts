import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, confirmación de lectura en los correos (cuenta de Gmail de prueba, lib/inbox/read-receipts.ts): apagada por
 * defecto; se prende en Ajustes, al lado de la firma, y queda prendida al volver. Un correo mandado desde el hilo
 * muestra "sin abrir"; cuando alguien carga el pixel (otro navegador, sin sesión), muestra "abierto" con una apertura.
 * El pixel responde un GIF sin cache y sin cookies. El indicador se ve en los cinco aspectos, claro y oscuro, a 1280 y
 * a 390, sin correr la página de costado ni salirse del correo. Todo por rol y testid; textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('mail-read-receipts');
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Conecta el Gmail de prueba, lo sincroniza y devuelve un hilo de correo. */
async function mailThread(request: APIRequestContext): Promise<string> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? ORDER BY id LIMIT 1', [String(account.id)]);
  expect(thread, 'un hilo de correo').toBeTruthy();
  return String(thread.id);
}

/** Manda un correo desde el campo del hilo y devuelve el id del mensaje guardado y el token de su pixel. */
async function sendFromThread(page: Page, threadId: string): Promise<{ id: string; token: string }> {
  const field = page.getByTestId('ib-composer-input');
  await expect(field).toBeVisible({ timeout: 90_000 });
  await field.fill(`Read receipt check ${uid()}`);
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inbox/threads/${threadId}/messages`);
  await field.press('ControlOrMeta+Enter');
  expect((await sent).ok()).toBe(true);
  await expect(field).toHaveValue('');
  const [row] = await query<{ id: string; token: string }>(
    'SELECT m.id, o.token FROM inbox_messages m JOIN inbox_email_opens o ON o.message_id = m.id WHERE m.thread_id = ? ORDER BY m.sent_at DESC, m.rowid DESC LIMIT 1',
    [threadId],
  );
  expect(row, 'el correo salió con pixel').toBeTruthy();
  return { id: String(row.id), token: String(row.token) };
}

test('read receipts: off by default, turned on in settings, an open shows in the thread', async ({ page, request, playwright, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: 'off' } } })).ok()).toBe(true);
  const threadId = await mailThread(request);

  // Ajustes: apagada por defecto, se prende y queda prendida al volver.
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const toggle = page.getByTestId('inbox-gmail-card').getByTestId('gmail-read-receipts');
  await expect(toggle).toBeVisible({ timeout: 90_000 });
  await expect(toggle).not.toBeChecked();
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/inbox/accounts');
  await toggle.check();
  expect((await saved).ok()).toBe(true);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('inbox-gmail-card').getByTestId('gmail-read-receipts')).toBeChecked({ timeout: 60_000 });

  // Dos correos desde el hilo: los dos "sin abrir".
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  const opened = await sendFromThread(page, threadId);
  const unopened = await sendFromThread(page, threadId);
  await page.reload({ waitUntil: 'networkidle' });
  const receiptOf = (id: string) => page.locator(`[data-msg="${id}"]`).getByTestId('mail-receipt');
  await expect(receiptOf(opened.id)).toHaveAttribute('data-state', 'unopened', { timeout: 60_000 });
  await expect(receiptOf(unopened.id)).toHaveAttribute('data-state', 'unopened');

  // Pasaron unos minutos (fuera de la ventana de precarga) y alguien lo abre desde otro lado, sin sesión.
  const past = new Date(Date.now() - 10 * 60_000).toISOString();
  await query('UPDATE inbox_email_opens SET sent_at = ? WHERE token IN (?, ?)', [past, opened.token, unopened.token]);
  const reader = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'user-agent': BROWSER_UA, 'x-forwarded-for': '203.0.113.7' } });
  try {
    const px = await reader.get(`/api/inbox/o/${opened.token}.gif`);
    expect(px.status()).toBe(200);
    expect(px.headers()['content-type']).toBe('image/gif');
    expect(px.headers()['cache-control']).toContain('no-store');
    expect(px.headers()['set-cookie']).toBeUndefined();
    expect((await px.body()).subarray(0, 6).toString('latin1')).toBe('GIF89a');
    // Un token que no existe: el mismo GIF.
    const nope = await reader.get(`/api/inbox/o/${'a'.repeat(32)}.gif`);
    expect(nope.status()).toBe(200);
    expect(await nope.body()).toEqual(await px.body());
  } finally {
    await reader.dispose();
  }
  await page.reload({ waitUntil: 'networkidle' });
  await expect(receiptOf(opened.id)).toHaveAttribute('data-state', 'opened', { timeout: 60_000 });
  await expect(receiptOf(opened.id)).toHaveAttribute('data-opens', '1');
  await expect(receiptOf(unopened.id)).toHaveAttribute('data-state', 'unopened');

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390: se ve, dentro del correo y sin scroll de costado.
  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        for (const id of [opened.id, unopened.id]) {
          const r = receiptOf(id);
          await r.scrollIntoViewIfNeeded();
          await expect(r).toBeVisible({ timeout: 60_000 });
          const box = (await r.boundingBox())!;
          const mail = (await page.locator(`[data-msg="${id}"] article`).boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(mail.x - 1);
          expect(box.x + box.width).toBeLessThanOrEqual(mail.x + mail.width + 1);
          expect(box.height).toBeGreaterThan(4);
        }
        // El abierto y el sin abrir no se ven iguales.
        const color = (id: string) => receiptOf(id).evaluate((el) => getComputedStyle(el).color);
        expect(await color(opened.id)).not.toBe(await color(unopened.id));
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});

/** ¿El último correo mandado en el hilo salió con pixel? */
async function lastHasPixel(threadId: string): Promise<boolean> {
  const rows = await query<{ token: string | null }>(
    'SELECT o.token FROM inbox_messages m LEFT JOIN inbox_email_opens o ON o.message_id = m.id WHERE m.thread_id = ? AND m.from_me = 1 ORDER BY m.sent_at DESC, m.rowid DESC LIMIT 1',
    [threadId],
  );
  expect(rows.length, 'hay un correo mandado').toBe(1);
  return !!rows[0].token;
}

test('read receipt per email: the eye in the reply field and in New message overrides the account setting for one email', async ({ page, request }) => {
  test.slow(process.env.E2E_DEV === '1');
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: 'off' } } })).ok()).toBe(true);
  const threadId = await mailThread(request);
  const [account] = await query<{ id: string }>('SELECT account_id AS id FROM inbox_threads WHERE id = ?', [threadId]);
  const setAccount = async (on: boolean) => expect((await request.patch('/api/inbox/accounts', { data: { id: String(account.id), readReceipts: on } })).ok()).toBe(true);
  const composer = page.locator('.ib-composer');
  const eye = composer.getByTestId('ib-receipt-toggle');
  const send = async (text: string) => {
    const field = page.getByTestId('ib-composer-input');
    await field.fill(text);
    const sent = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inbox/threads/${threadId}/messages`);
    await field.press('ControlOrMeta+Enter');
    expect((await sent).ok()).toBe(true);
    await expect(field).toHaveValue('');
  };

  // La cuenta con la confirmación apagada: el ojo arranca apagado; prendido, ese correo sale con pixel.
  await setAccount(false);
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(eye).toHaveAttribute('aria-pressed', 'false', { timeout: 90_000 });
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  await send(`Per email on ${uid()}`);
  expect(await lastHasPixel(threadId)).toBe(true);
  // El siguiente vuelve a la opción de la cuenta: sale sin pixel.
  await expect(eye).toHaveAttribute('aria-pressed', 'false');
  await send(`Account default ${uid()}`);
  expect(await lastHasPixel(threadId)).toBe(false);

  // La cuenta con la confirmación prendida: el ojo arranca prendido; apagado, ese correo sale sin pixel.
  await setAccount(true);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(eye).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 });
  await eye.click();
  await expect(eye).toHaveAttribute('aria-pressed', 'false');
  await send(`Per email off ${uid()}`);
  expect(await lastHasPixel(threadId)).toBe(false);

  // Mensaje nuevo: el mismo ojo, desde la opción de la cuenta; apagado, el correo nuevo sale sin pixel.
  await page.getByTestId('ib-composer-input').blur();
  await page.keyboard.press('c');
  const dialog = page.getByRole('dialog', { name: 'New message' });
  await expect(dialog).toBeVisible();
  const dialogEye = dialog.getByTestId('ib-receipt-toggle');
  await expect(dialogEye).toHaveAttribute('aria-pressed', 'true');
  await dialogEye.click();
  await expect(dialogEye).toHaveAttribute('aria-pressed', 'false');
  await dialog.getByLabel('To').fill('bea@example.test');
  await dialog.getByLabel('Subject').fill(`No receipt ${uid()}`);
  await dialog.locator('#ib-body').fill('Hello');
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/compose');
  await dialog.getByRole('button', { name: 'Send' }).click();
  const res = await created;
  expect(res.ok()).toBe(true);
  expect(JSON.parse(res.request().postData() ?? '{}')).toMatchObject({ receipts: false });
  const newId = ((await res.json()) as { thread: { id: string } }).thread.id;
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  expect(await lastHasPixel(newId)).toBe(false);
  await setAccount(false);
  expect(errors).toEqual([]);
});
