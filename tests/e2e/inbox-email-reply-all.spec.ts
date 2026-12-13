import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, responder a todos, Cc y Bcc (cuenta de Gmail de prueba, lib/inbox/reply-recipients.ts). Sobre el campo de
 * respuesta se ve a quién va: a todos por defecto (Para y Cc del último correo, sin la propia dirección); el botón
 * de responder a todos (aria-pressed) pasa a responder solo a quien escribió y vuelve a todos después de mandar.
 * Mensaje nuevo abre Cc y Bcc. La línea se ve en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de
 * costado. Todo por rol, id y testid; direcciones inventadas.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('mail-reply-all');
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

/** Conecta el Gmail de prueba y deja un hilo cuyo último correo llegó a mí y a Bruno, con copia a Carla. */
async function groupThread(request: APIRequestContext): Promise<string> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string; address: string }>("SELECT a.id, a.address FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? ORDER BY id LIMIT 1', [String(account.id)]);
  expect(thread, 'un hilo de correo').toBeTruthy();
  await query('UPDATE inbox_messages SET email_to = ?, email_cc = ? WHERE id = (SELECT id FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1)', [
    `${String(account.address)}, Bruno Demo <bruno.demo@example.test>`,
    'carla.demo@example.test',
    String(thread.id),
  ]);
  return String(thread.id);
}

test('reply all by default, reply only to the sender with the toggle, Cc and Bcc in New message', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: 'off' } } })).ok()).toBe(true);
  const threadId = await groupThread(request);
  const line = page.getByTestId('ib-reply-recipients');
  const toggle = page.getByTestId('ib-reply-all-toggle');
  const field = page.getByTestId('ib-composer-input');

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(line).toBeVisible({ timeout: 90_000 });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(line.getByTestId('ib-reply-to')).toHaveAttribute('title', /bruno\.demo@example\.test/);
  await expect(line.getByTestId('ib-reply-cc')).toHaveAttribute('title', 'carla.demo@example.test');

  // Responder solo a quien escribió: sin copia en la línea y el pedido lleva replyAll: false.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(line.getByTestId('ib-reply-cc')).toHaveCount(0);
  await expect(line.getByTestId('ib-reply-to')).not.toHaveAttribute('title', /bruno\.demo/);

  // Programarla con "solo a quien escribió": el pedido lo lleva y la lista de programados lo marca.
  await field.fill(`Later only you ${uid()}`);
  const scheduled = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/scheduled');
  await field.press('ControlOrMeta+Shift+Enter');
  const later = page.getByRole('dialog');
  await expect(later).toBeVisible();
  await later.locator('[data-when-n="1"]').click();
  const sres = await scheduled;
  expect(sres.status(), await sres.text()).toBe(201);
  expect(JSON.parse(sres.request().postData() ?? '{}')).toMatchObject({ replyAll: false });
  await expect(later).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('scheduled-only-sender')).toBeVisible({ timeout: 30_000 });
  const [plan] = ((await sres.json()) as { scheduled: Array<{ id: string; replyAll: boolean }> }).scheduled;
  expect(plan.replyAll).toBe(false);
  expect((await request.delete(`/api/inbox/scheduled/${plan.id}?all=1`)).ok()).toBe(true);
  // La elección sigue en el campo después de programar.
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  await field.fill(`Only you ${uid()}`);
  let sent = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inbox/threads/${threadId}/messages`);
  await field.press('ControlOrMeta+Enter');
  let res = await sent;
  expect(res.ok()).toBe(true);
  expect(JSON.parse(res.request().postData() ?? '{}')).toMatchObject({ replyAll: false });
  await expect(field).toHaveValue('');
  // Ahora el último correo es mío y fue a una sola persona: no hay a quién más responder, el botón no está.
  await expect(toggle).toHaveCount(0);
  await expect(line.getByTestId('ib-reply-cc')).toHaveCount(0);

  // Mensaje nuevo: Cc y Bcc detrás de su botón.
  await field.blur();
  await page.keyboard.press('c');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const copies = dialog.getByTestId('inbox-compose-copies');
  await expect(copies).toHaveAttribute('aria-expanded', 'false');
  await expect(dialog.getByTestId('inbox-compose-cc')).toHaveCount(0);
  await copies.click();
  await expect(copies).toHaveAttribute('aria-expanded', 'true');
  await dialog.locator('#ib-to').fill('dana.demo@example.test');
  await dialog.getByTestId('inbox-compose-cc').fill('eli.demo@example.test');
  await dialog.getByTestId('inbox-compose-bcc').fill('fede.demo@example.test');
  await dialog.locator('#ib-subject').fill(`Copies ${uid()}`);
  await dialog.locator('#ib-body').fill('Hello');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/compose');
  await dialog.locator('button[type="submit"]').click();
  res = await created;
  expect(res.ok(), await res.text()).toBe(true);
  expect(JSON.parse(res.request().postData() ?? '{}')).toMatchObject({ cc: 'eli.demo@example.test', bcc: 'fede.demo@example.test' });
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const newId = ((await res.json()) as { thread: { id: string } }).thread.id;
  const [saved] = await query<{ id: string; email_cc: string }>('SELECT id, email_cc FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [newId]);
  expect(saved.email_cc).toBe('eli.demo@example.test');
  // En el hilo, el correo enviado muestra a quién fue en Cco (solo lo ve quien lo mandó).
  await page.goto(`/en/app/inbox?t=${newId}`, { waitUntil: 'networkidle' });
  const sentMail = page.locator(`[data-msg="${saved.id}"]`);
  await expect(sentMail.getByTestId('mail-bcc')).toBeVisible({ timeout: 60_000 });
  await expect(sentMail.getByTestId('mail-bcc')).toHaveAttribute('title', 'fede.demo@example.test');
  await expect(sentMail.getByTestId('mail-cc')).toHaveAttribute('title', 'eli.demo@example.test');

  // A todos de nuevo por defecto: el correo sale con la copia guardada.
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await query('UPDATE inbox_messages SET email_to = ?, email_cc = ? WHERE id = (SELECT id FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC, rowid DESC LIMIT 1)', [
    'Bruno Demo <bruno.demo@example.test>',
    'carla.demo@example.test',
    threadId,
  ]);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 });
  await field.fill(`Everyone ${uid()}`);
  sent = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inbox/threads/${threadId}/messages`);
  await field.press('ControlOrMeta+Enter');
  expect((await sent).ok()).toBe(true);
  const [mine] = await query<{ email_cc: string }>('SELECT email_cc FROM inbox_messages WHERE thread_id = ? AND from_me = 1 ORDER BY sent_at DESC, rowid DESC LIMIT 1', [threadId]);
  expect(mine.email_cc).toBe('carla.demo@example.test');

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390: la línea y el botón se ven, dentro del campo, sin scroll de costado.
  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(line).toBeVisible({ timeout: 60_000 });
        await expect(toggle).toBeVisible();
        const composer = (await page.locator('.ib-composer').boundingBox())!;
        for (const el of [line, toggle]) {
          const box = (await el.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(composer.x - 1);
          expect(box.x + box.width).toBeLessThanOrEqual(composer.x + composer.width + 1);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
