import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, recordatorios automáticos (como Auto Reminders de Superhuman; lib/inbox/auto-remind.ts). En Ajustes ›
 * Cuentas, cada cuenta de correo elige a los cuántos días recordar (apagado por defecto). Con la opción prendida, una
 * respuesta que pregunta algo deja el hilo con "Recordatorio …" y un aviso con Deshacer, que lo saca; una que no pide
 * nada no deja nada. El ajuste se ve en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
 * Con la cuenta de Gmail de prueba; todo por rol, id y testid; textos inventados.
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('mail-auto-remind');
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

/** Conecta el Gmail de prueba y deja un hilo sin recordatorio, con la cuenta en "apagado". */
async function mailThread(request: APIRequestContext): Promise<{ threadId: string; accountId: string }> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const accountId = String(account.id);
  const sync = await request.post('/api/inbox/gmail', { data: { accountId } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? ORDER BY id LIMIT 1', [accountId]);
  expect(thread, 'un hilo de correo').toBeTruthy();
  const threadId = String(thread.id);
  await query('UPDATE inbox_threads SET follow_up_at = NULL, follow_up_since = NULL WHERE id = ?', [threadId]);
  expect((await request.patch('/api/inbox/accounts', { data: { id: accountId, autoRemindDays: 0 } })).ok()).toBe(true);
  // Con next dev (E2E_DEV) la ruta del hilo compila en el primer pedido: que no sea el de la pantalla.
  for (const url of [`/api/inbox/threads/${threadId}`, '/api/inbox/state', '/api/inbox/threads?view=inbox&cursor=&limit=60', '/en/app/inbox/settings', `/en/app/inbox?t=${threadId}`])
    expect((await request.get(url, { timeout: 240_000 })).ok(), url).toBe(true);
  return { threadId, accountId };
}

const followUp = async (threadId: string) => (await query<{ follow_up_at: string | null }>('SELECT follow_up_at FROM inbox_threads WHERE id = ?', [threadId]))[0]?.follow_up_at ?? null;

test('auto reminders: setting per account, a question leaves a reminder with Undo, a thank-you does not', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: 'off' } } })).ok()).toBe(true);
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const { threadId, accountId } = await mailThread(request);
  const pick = page.getByTestId('email-auto-remind');

  // Ajustes: apagado por defecto; elegir 3 días lo guarda y queda al volver.
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await expect(pick).toBeVisible({ timeout: 90_000 });
  await expect(pick).toHaveValue('0');
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/inbox/accounts');
  await pick.selectOption('3');
  expect((await saved).ok()).toBe(true);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(pick).toHaveValue('3', { timeout: 60_000 });
  const [row] = await query<{ auto_remind_days: number }>('SELECT auto_remind_days FROM inbox_accounts WHERE id = ?', [accountId]);
  expect(Number(row.auto_remind_days)).toBe(3);

  // Una respuesta que pregunta algo: el hilo queda con el recordatorio y el aviso trae Deshacer.
  const field = page.getByTestId('ib-composer-input');
  const tag = page.getByTestId('ib-follow-up-tag');
  const toasts = page.locator('.ui-toasts');
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(field).toBeVisible({ timeout: 90_000 });
  await expect(tag).toHaveCount(0);
  await field.fill(`Can you send the deck by Friday? ${uid()}`);
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inbox/threads/${threadId}/messages`);
  await field.press('ControlOrMeta+Enter');
  const res = await sent;
  expect(res.status()).toBe(201);
  const { autoReminder } = (await res.json()) as { autoReminder?: string };
  expect(autoReminder, 'la respuesta trae la hora del recordatorio').toBeTruthy();
  await expect(tag).toBeVisible({ timeout: 30_000 });
  await expect(toasts.getByRole('button')).toBeVisible();
  expect(await followUp(threadId)).toBe(autoReminder);
  await page.screenshot({ path: testInfo.outputPath('reminder-set.png') });

  // Deshacer saca el recordatorio (en la base y en la cabecera).
  const cleared = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/threads');
  await toasts.getByRole('button').click();
  expect((await cleared).ok()).toBe(true);
  await expect(tag).toHaveCount(0, { timeout: 30_000 });
  expect(await followUp(threadId)).toBeNull();

  // Un correo que no pide nada no deja recordatorio.
  await field.fill(`Thanks, got it. ${uid()}`);
  const sent2 = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inbox/threads/${threadId}/messages`);
  await field.press('ControlOrMeta+Enter');
  const res2 = await sent2;
  expect(res2.status()).toBe(201);
  expect(((await res2.json()) as { autoReminder?: string }).autoReminder).toBeUndefined();
  await expect(field).toHaveValue('');
  await expect(tag).toHaveCount(0);
  expect(await followUp(threadId)).toBeNull();

  // El ajuste en los cinco aspectos, claro y oscuro, a 1280 y a 390: dentro de la pantalla, sin scroll de costado.
  for (const [i, look] of LOOKS.entries()) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(pick).toBeVisible({ timeout: 60_000 });
        await pick.scrollIntoViewIfNeeded();
        const box = (await pick.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await pick.screenshot({ path: testInfo.outputPath(`setting-${look}-${theme}-${width}.png`) });
        await page.getByTestId('inbox-gmail-card').screenshot({ path: testInfo.outputPath(`card-${look}-${theme}-${width}.png`) });
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect((await request.patch('/api/inbox/accounts', { data: { id: accountId, autoRemindDays: 0 } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
