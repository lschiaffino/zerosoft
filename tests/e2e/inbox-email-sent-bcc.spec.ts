import { expect, test } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, la copia oculta del correo enviado (cuenta de Gmail de prueba): un correo nuevo con Bcc la guarda en el
 * mensaje propio y el hilo la muestra en la línea de destinatarios (solo en lo mío). La línea se ve en los cinco
 * aspectos, claro y oscuro, a 1280 y a 390, dentro del correo y sin scroll de costado. Todo por rol, id y testid;
 * direcciones inventadas.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('mail-sent-bcc');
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

test('the Bcc of a sent email shows in your own thread', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();

  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.keyboard.press('c');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 90_000 });
  await dialog.locator('#ib-to').fill('dana.demo@example.test');
  await dialog.getByTestId('inbox-compose-copies').click();
  await dialog.getByTestId('inbox-compose-bcc').fill('fede.demo@example.test');
  await dialog.locator('#ib-subject').fill(`Hidden copy ${uid()}`);
  await dialog.locator('#ib-body').fill('Hello');
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/compose');
  await dialog.locator('button[type="submit"]').click();
  const res = await created;
  expect(res.ok(), await res.text()).toBe(true);
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const threadId = ((await res.json()) as { thread: { id: string } }).thread.id;
  const [own] = await query<{ id: string; email_bcc: string }>('SELECT id, email_bcc FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [threadId]);
  expect(String(own.email_bcc)).toBe('fede.demo@example.test');
  const bcc = page.locator(`[data-msg="${own.id}"]`).getByTestId('mail-bcc');

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(bcc).toBeVisible({ timeout: 60_000 });
  await expect(bcc).toHaveAttribute('title', 'fede.demo@example.test');

  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(bcc).toBeVisible({ timeout: 60_000 });
        const box = (await bcc.boundingBox())!;
        const mail = (await page.locator(`[data-msg="${own.id}"] article`).boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(mail.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(mail.x + mail.width + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
