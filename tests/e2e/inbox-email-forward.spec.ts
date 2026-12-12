import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, reenviar un correo (cuenta de Gmail de prueba, lib/inbox/forward.ts). El botón de reenviar de un correo abre
 * el diálogo de Mensaje nuevo en modo reenviar: asunto "Fwd: ...", los adjuntos del original incluidos (se pueden
 * sacar), Cc y Bcc. Al mandar se abre el hilo nuevo, que guarda los adjuntos. El botón y el diálogo se ven en los
 * cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado. Todo por rol, id y testid; datos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('mail-forward');
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Conecta el Gmail de prueba y devuelve el hilo del contrato (un correo con dos adjuntos) y ese correo. */
async function contractThread(request: APIRequestContext): Promise<{ threadId: string; messageId: string }> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [row] = await query<{ thread_id: string; id: string }>(
    "SELECT m.thread_id, m.id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.account_id = ? AND t.external_id = 'fake-t1' ORDER BY m.sent_at LIMIT 1",
    [String(account.id)],
  );
  expect(row, 'el correo del contrato').toBeTruthy();
  return { threadId: String(row.thread_id), messageId: String(row.id) };
}

test('forward an email with its attachments, or without them', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const { threadId, messageId } = await contractThread(request);
  const forwardBtn = page.locator(`[data-msg="${messageId}"]`).getByTestId('mail-forward');
  const dialog = page.getByRole('dialog');
  const atts = dialog.getByTestId('inbox-forward-attachments');

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(forwardBtn).toBeVisible({ timeout: 90_000 });
  await forwardBtn.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('#ib-subject')).toHaveValue(/^Fwd: /);
  await expect(atts).toBeChecked();
  // Modo reenviar: sin pestañas de canal ni elegir cuenta.
  await expect(dialog.getByRole('tablist')).toHaveCount(0);
  await dialog.locator('#ib-to').fill('dana.demo@example.test');
  await dialog.getByTestId('inbox-compose-copies').click();
  await dialog.getByTestId('inbox-compose-cc').fill('eli.demo@example.test');
  await dialog.locator('#ib-body').fill(`See below ${uid()}`);
  let done = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/inbox/messages/${messageId}`);
  await dialog.locator('button[type="submit"]').click();
  let res = await done;
  expect(res.status(), await res.text()).toBe(201);
  const body = JSON.parse(res.request().postData() ?? '{}') as Record<string, unknown>;
  expect(body).toMatchObject({ action: 'forwardEmail', to: 'dana.demo@example.test', cc: 'eli.demo@example.test' });
  expect(body.includeAttachments).toBeUndefined();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const newId = ((await res.json()) as { thread: { id: string } }).thread.id;
  await expect(page).toHaveURL(new RegExp(`t=${newId}`), { timeout: 30_000 });
  const [saved] = await query<{ meta: string }>('SELECT meta FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [newId]);
  expect((JSON.parse(String(saved.meta)) as { attachments: unknown[] }).attachments).toHaveLength(2);

  // Sin los adjuntos.
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await forwardBtn.click();
  await expect(atts).toBeChecked();
  await atts.uncheck();
  await dialog.locator('#ib-to').fill('gina.demo@example.test');
  done = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/inbox/messages/${messageId}`);
  await dialog.locator('button[type="submit"]').click();
  res = await done;
  expect(res.status()).toBe(201);
  expect(JSON.parse(res.request().postData() ?? '{}')).toMatchObject({ includeAttachments: false });
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  // Esc cierra el diálogo sin mandar.
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await forwardBtn.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390: el botón dentro del correo y el diálogo sin scroll de costado.
  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await forwardBtn.scrollIntoViewIfNeeded();
        await expect(forwardBtn).toBeVisible({ timeout: 60_000 });
        const box = (await forwardBtn.boundingBox())!;
        const mail = (await page.locator(`[data-msg="${messageId}"] article`).boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(mail.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(mail.x + mail.width + 1);
        await forwardBtn.click();
        await expect(atts).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});

test('forward an email with formatting: its HTML and its own image go along', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await contractThread(request);
  // fake-t2: el resumen del banco, con HTML y la firma como imagen propia (cid:).
  const [bank] = await query<{ thread_id: string; id: string }>(
    "SELECT m.thread_id, m.id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id JOIN users u ON u.id = t.owner_id WHERE u.email = ? AND t.external_id = 'fake-t2' ORDER BY m.sent_at LIMIT 1",
    [email],
  );
  expect(bank, 'el correo del banco').toBeTruthy();
  const dialog = page.getByRole('dialog');
  await page.goto(`/en/app/inbox?t=${bank.thread_id}`, { waitUntil: 'networkidle' });
  const forwardBtn = page.locator(`[data-msg="${bank.id}"]`).getByTestId('mail-forward');
  await expect(forwardBtn).toBeVisible({ timeout: 90_000 });
  await forwardBtn.click();
  await expect(dialog).toBeVisible();
  // La firma va dentro del HTML, no como adjunto: no hay interruptor de adjuntos.
  await expect(dialog.getByTestId('inbox-forward-attachments')).toHaveCount(0);
  await dialog.locator('#ib-to').fill('hana.demo@example.test');
  await dialog.locator('#ib-body').fill(`FYI ${uid()}`);
  const done = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/inbox/messages/${bank.id}`);
  await dialog.locator('button[type="submit"]').click();
  const res = await done;
  expect(res.status(), await res.text()).toBe(201);
  const newId = ((await res.json()) as { thread: { id: string } }).thread.id;
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const [own] = await query<{ id: string; html: string }>(
    'SELECT m.id, h.html FROM inbox_messages m JOIN inbox_email_html h ON h.message_id = m.id WHERE m.thread_id = ? AND m.from_me = 1',
    [newId],
  );
  expect(own, 'el reenvío con su HTML').toBeTruthy();
  expect(String(own.html)).toContain('Forwarded message');
  expect(String(own.html)).toContain('src="cid:fwd1.zs@zerosoft"');
  expect(String(own.html)).not.toContain('<script');
  // En el hilo nuevo se ve con su formato y la firma.
  await page.goto(`/en/app/inbox?t=${newId}`, { waitUntil: 'networkidle' });
  const frame = page.frameLocator(`[data-msg="${own.id}"] iframe`);
  await expect(frame.locator('h1')).toHaveCount(1, { timeout: 60_000 });
  await expect(frame.locator('img[src^="data:image/png"]')).toHaveCount(1, { timeout: 30_000 });
  expect(errors).toEqual([]);
});
