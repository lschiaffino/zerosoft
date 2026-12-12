import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, respuesta programada que recuerda "solo a quien escribió" (cuenta de Gmail de prueba, lib/inbox/schedule.ts):
 * con el botón de responder a todos apagado, "Later" abre el diálogo de programar con el aviso de que va solo a quien
 * escribió, el programado se guarda así y, al mandarlo, sale sin los demás. El aviso se ve en los cinco aspectos, claro
 * y oscuro, a 1280 y a 390, sin scroll de costado. Todo por rol, id y testid; direcciones inventadas.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('mail-sched-reply-all');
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
async function groupThread(request: APIRequestContext): Promise<{ threadId: string; address: string }> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string; address: string }>("SELECT a.id, a.address FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [thread] = await query<{ id: string }>("SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = 'fake-t1'", [String(account.id)]);
  expect(thread, 'un hilo de correo').toBeTruthy();
  return { threadId: String(thread.id), address: String(account.address) };
}

/** El último correo del hilo vuelve a ser uno que llegó a mí y a Bruno, con copia a Carla. */
async function resetLast(threadId: string, address: string): Promise<void> {
  await query('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [threadId]);
  await query('UPDATE inbox_messages SET email_to = ?, email_cc = ? WHERE id = (SELECT id FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1)', [
    `${address}, Bruno Demo <bruno.demo@example.test>`,
    'carla.demo@example.test',
    threadId,
  ]);
}

test('a scheduled reply remembers "only to the sender" and goes out that way', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const { threadId, address } = await groupThread(request);
  await resetLast(threadId, address);
  const toggle = page.getByTestId('ib-reply-all-toggle');
  const field = page.getByTestId('ib-composer-input');
  const dialog = page.getByRole('dialog');
  const note = dialog.getByTestId('schedule-only-sender');
  const later = page.getByTestId('ib-send-later');

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 });
  // A todos (lo de siempre): el diálogo no muestra el aviso.
  await field.fill(`Later for everyone ${uid()}`);
  await later.click();
  await expect(dialog).toBeVisible();
  await expect(note).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Solo a quien escribió: el aviso, y el programado se guarda así.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  const body = `Later only for you ${uid()}`;
  await field.fill(body);
  await later.click();
  await expect(note).toBeVisible();
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/scheduled');
  await dialog.locator('[data-preset="tomorrow"]').click();
  const res = await created;
  expect(res.status(), await res.text()).toBe(201);
  expect(JSON.parse(res.request().postData() ?? '{}')).toMatchObject({ replyAll: false });
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const [row] = await query<{ id: string; reply_all: number }>('SELECT id, reply_all FROM inbox_scheduled WHERE thread_id = ? AND body = ?', [threadId, body]);
  expect(Number(row.reply_all)).toBe(0);
  // Después de programarla, el campo vuelve a responder a todos.
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  // Enviar ya: sale solo a quien escribió, sin copia.
  const now = await request.post(`/api/inbox/scheduled/${String(row.id)}`);
  expect(now.ok(), await now.text()).toBe(true);
  await expect
    .poll(async () => (await query<{ status: string }>('SELECT status FROM inbox_scheduled WHERE id = ?', [String(row.id)]))[0]?.status, { timeout: 30_000 })
    .toBe('sent');
  const [mine] = await query<{ email_to: string; email_cc: string }>('SELECT email_to, email_cc FROM inbox_messages WHERE thread_id = ? AND from_me = 1 ORDER BY sent_at DESC, rowid DESC LIMIT 1', [threadId]);
  expect(String(mine.email_to)).not.toContain('bruno.demo@example.test');
  expect(String(mine.email_cc ?? '')).toBe('');

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390: el aviso dentro del diálogo, sin scroll de costado.
  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        await resetLast(threadId, address);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(toggle).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 });
        await toggle.click();
        await field.fill(`Look ${uid()}`);
        await later.click();
        await expect(note).toBeVisible();
        const box = (await note.boundingBox())!;
        const frame = (await dialog.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(frame.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await field.fill('');
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
