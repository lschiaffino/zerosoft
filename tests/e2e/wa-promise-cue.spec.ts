import fs from 'node:fs';
import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Prometiste: …" (como las promesas del Home de Superhuman Mail), en Lines y en Inbox (WhatsApp y correo): si el
 * último mensaje mío del chat promete algo para una fecha ("mañana te paso los planos"), arriba del campo aparece la
 * tarjeta con la frase y "Recordarme <día>". En Lines deja una tarea del chat para ese día; en Inbox, el recordatorio
 * del hilo. La X la saca para ese mensaje y sigue sacada al recargar. Se ve en los cinco aspectos, claro y oscuro,
 * a 1280 y a 390 sin scroll de costado. WhatsApp falso y Gmail de prueba; nombres y números inventados; todo por
 * testid, rol o atributos.
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('promise-cue');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}${Math.floor(Math.random() * 10)}`;
const PROMISE = 'Dale, mañana te paso los planos';

async function sql<T = Record<string, unknown>>(statement: string, args: Array<string | number> = []): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

/** Un mensaje de WhatsApp falso: el de la persona y, un minuto después, el mío con la promesa. */
function wa(who: { phone: string; name: string }, body: string, fromMe: boolean, at: Date) {
  return { type: 'message', chatId: `${who.phone}@s.whatsapp.net`, isGroup: false, fromMe, senderPhone: who.phone, senderName: who.name, providerMessageId: `e2e-${uid()}`, body, timestamp: at.toISOString() };
}
function conversation(who: { phone: string; name: string }, theyPromise = false) {
  const now = Date.now();
  return [wa(who, '¿Me pasás los planos?', theyPromise, new Date(now - 120_000)), wa(who, PROMISE, !theyPromise, new Date(now - 60_000))];
}

/** La tarjeta de "Te prometió" a 1280 claro y 390 oscuro (el aspecto de siempre): entera y sin scroll de costado. */
async function themShots(page: Page, url: string, name: string, testInfo: TestInfo) {
  const origin = new URL(page.url()).origin;
  for (const [width, theme] of [[1280, 'light'], [390, 'dark']] as const) {
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: origin }]);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await page.goto(url, { waitUntil: 'networkidle' });
    const cue = page.getByTestId('promise-cue');
    await expect(cue).toHaveAttribute('data-from', 'them', { timeout: 60_000 });
    const box = await cue.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= width + 1).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    const shot = `${name}-${theme}-${width}.png`;
    await page.screenshot({ path: SHOTS ? `${SHOTS}/${shot}` : testInfo.outputPath(shot) });
  }
  await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: origin }]);
  await page.setViewportSize({ width: 1280, height: 900 });
}

/** Los cinco aspectos, claro y oscuro, a 1280 y a 390: la tarjeta se ve entera y no hay scroll de costado. */
async function looks(page: Page, request: APIRequestContext, url: string, name: string, testInfo: TestInfo) {
  const cue = page.getByTestId('promise-cue');
  // El origen de la app antes de salir a about:blank (que no tiene).
  const origin = new URL(page.url()).origin;
  for (const look of LOOKS) {
    // Fuera de la app antes de cambiar el aspecto: la página abierta se entera del cambio, se recarga sola y cortaba
    // el goto siguiente (net::ERR_ABORTED, CI 2026-12-25; mismo caso que wa-pin-duration).
    await page.goto('about:blank');
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const width of [1280, 390]) {
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: origin }]);
        await test.step(`${name} ${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto(url, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(cue).toBeVisible({ timeout: 60_000 });
          const box = await cue.boundingBox();
          expect(box && box.x >= 0 && box.x + box.width <= width + 1).toBe(true);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          const shot = `${name}-${look}-${theme}-${width}.png`;
          await page.screenshot({ path: SHOTS ? `${SHOTS}/${shot}` : testInfo.outputPath(shot) });
        });
      }
    }
  }
  await page.goto('about:blank');
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
}

test.beforeEach(() => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
});

test('Lines: la promesa del último mensaje mío deja una tarea del chat para ese día', async ({ page, request }, testInfo) => {
  const errors = watchErrors(page);
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Promesas ${uid()}` } });
  const numberId = ((await created.json()) as { id: string }).id;
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const who = { phone: phone(), name: `Rita ${uid()}` };
  expect((await request.post(new URL(info.webhookUrl).pathname, { data: { events: conversation(who) } })).ok()).toBe(true);
  const [chat] = await sql<{ id: string }>('SELECT id FROM groups_chats WHERE number_id = ? AND kind = ?', [numberId, 'dm']);
  const url = `/en/app/lines/inbox/${chat.id}`;

  await page.goto(url, { waitUntil: 'networkidle' });
  const cue = page.getByTestId('promise-cue');
  await expect(cue).toBeVisible({ timeout: 60_000 });
  await expect(cue.getByTestId('promise-cue-quote')).toContainText(PROMISE);
  await looks(page, request, url, 'promise-cue-lines', testInfo);

  await page.goto(url, { waitUntil: 'networkidle' });
  await cue.getByTestId('promise-cue-remind').click();
  await expect(cue).toHaveCount(0, { timeout: 60_000 });
  const tasks = (await (await request.get(`/api/groups/tasks?chat=${chat.id}&status=all`)).json()) as { tasks: Array<{ title: string; dueAt: string | null }> };
  expect(tasks.tasks).toHaveLength(1);
  expect(tasks.tasks[0].title).toBe(PROMISE);
  // Mañana a las 9, en la hora del navegador.
  const due = new Date(tasks.tasks[0].dueAt ?? '');
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  expect([due.getDate(), due.getHours()]).toEqual([tomorrow.getDate(), 9]);
  // Ya con recordatorio, no vuelve al recargar.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('promise-cue')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox WhatsApp: la promesa deja el recordatorio del hilo', async ({ page, request }, testInfo) => {
  const errors = watchErrors(page);
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [account] = await sql<{ id: string; webhook_secret: string }>("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const who = { phone: phone(), name: `Rita ${uid()}` };
  expect((await request.post(`/api/inbox/webhook/${account.id}/${account.webhook_secret}`, { data: { events: conversation(who) } })).ok()).toBe(true);
  const [thread] = await sql<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [String(account.id), who.phone]);
  const url = `/en/app/inbox?t=${thread.id}`;

  await page.goto(url, { waitUntil: 'networkidle' });
  const cue = page.getByTestId('promise-cue');
  await expect(cue).toBeVisible({ timeout: 90_000 });
  await expect(cue.getByTestId('promise-cue-quote')).toContainText(PROMISE);
  await looks(page, request, url, 'promise-cue-inbox-wa', testInfo);

  await page.goto(url, { waitUntil: 'networkidle' });
  await cue.getByTestId('promise-cue-remind').click();
  await expect(cue).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(async () => (await sql<{ follow_up_at: string | null }>('SELECT follow_up_at FROM inbox_threads WHERE id = ?', [thread.id]))[0]?.follow_up_at ?? '').toMatch(/^\d{4}-/);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox correo: la X la saca para ese mensaje y Recordarme deja el recordatorio', async ({ page, request }) => {
  const errors = watchErrors(page);
  const res = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(res.status(), await res.text()).toBeLessThan(400);
  const [account] = await sql<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [thread] = await sql<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(account.id), 'fake-t1']);
  await sql('UPDATE inbox_threads SET follow_up_at = NULL, follow_up_since = NULL WHERE id = ?', [thread.id]);
  const sent = await request.post(`/api/inbox/threads/${thread.id}/messages`, { data: { body: 'Thanks! I will send the signed contract tomorrow.\n\nBest' } });
  expect(sent.ok(), await sent.text()).toBe(true);
  await sql('UPDATE inbox_threads SET follow_up_at = NULL, follow_up_since = NULL WHERE id = ?', [thread.id]);
  const url = `/en/app/inbox?t=${thread.id}`;

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await page.goto(url, { waitUntil: 'networkidle' });
    const cue = page.getByTestId('promise-cue');
    await expect(cue).toBeVisible({ timeout: 90_000 });
    await expect(cue.getByTestId('promise-cue-quote')).toContainText('I will send the signed contract tomorrow.');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 1280, height: 900 });

  // La X: se va y sigue ida al recargar.
  const cue = page.getByTestId('promise-cue');
  await cue.getByTestId('promise-cue-dismiss').click();
  await expect(cue).toHaveCount(0);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('ib-composer-input')).toBeVisible({ timeout: 60_000 });
  await expect(cue).toHaveCount(0);

  // En otro navegador (sin lo guardado) vuelve, y Recordarme deja el recordatorio del hilo.
  await page.evaluate(() => localStorage.removeItem('zs-promise-cue'));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(cue).toBeVisible({ timeout: 60_000 });
  await cue.getByTestId('promise-cue-remind').click();
  await expect(cue).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(async () => (await sql<{ follow_up_at: string | null }>('SELECT follow_up_at FROM inbox_threads WHERE id = ?', [thread.id]))[0]?.follow_up_at ?? '').toMatch(/^\d{4}-/);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Lines: lo que te prometieron deja una tarea para el final de ese día', async ({ page, request }, testInfo) => {
  const errors = watchErrors(page);
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Te prometió ${uid()}` } });
  const numberId = ((await created.json()) as { id: string }).id;
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const who = { phone: phone(), name: `Rita ${uid()}` };
  expect((await request.post(new URL(info.webhookUrl).pathname, { data: { events: conversation(who, true) } })).ok()).toBe(true);
  const [chat] = await sql<{ id: string }>('SELECT id FROM groups_chats WHERE number_id = ? AND kind = ?', [numberId, 'dm']);
  const url = `/en/app/lines/inbox/${chat.id}`;

  await page.goto(url, { waitUntil: 'networkidle' });
  const cue = page.getByTestId('promise-cue');
  await expect(cue).toHaveAttribute('data-from', 'them', { timeout: 60_000 });
  await expect(cue.getByTestId('promise-cue-quote')).toContainText(PROMISE);
  await themShots(page, url, 'promise-cue-them-lines', testInfo);

  await page.goto(url, { waitUntil: 'networkidle' });
  await cue.getByTestId('promise-cue-remind').click();
  await expect(cue).toHaveCount(0, { timeout: 60_000 });
  const tasks = (await (await request.get(`/api/groups/tasks?chat=${chat.id}&status=all`)).json()) as { tasks: Array<{ title: string; dueAt: string | null }> };
  expect(tasks.tasks).toHaveLength(1);
  expect(tasks.tasks[0].title).toBe(PROMISE);
  // Mañana a las 17, en la hora del navegador: para fijarse si llegó.
  const due = new Date(tasks.tasks[0].dueAt ?? '');
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  expect([due.getDate(), due.getHours()]).toEqual([tomorrow.getDate(), 17]);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox WhatsApp: lo que te prometieron deja el recordatorio del hilo', async ({ page, request }, testInfo) => {
  const errors = watchErrors(page);
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [account] = await sql<{ id: string; webhook_secret: string }>("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const who = { phone: phone(), name: `Rita ${uid()}` };
  expect((await request.post(`/api/inbox/webhook/${account.id}/${account.webhook_secret}`, { data: { events: conversation(who, true) } })).ok()).toBe(true);
  const [thread] = await sql<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [String(account.id), who.phone]);
  const url = `/en/app/inbox?t=${thread.id}`;

  await page.goto(url, { waitUntil: 'networkidle' });
  const cue = page.getByTestId('promise-cue');
  await expect(cue).toHaveAttribute('data-from', 'them', { timeout: 90_000 });
  await expect(cue.getByTestId('promise-cue-quote')).toContainText(PROMISE);
  await themShots(page, url, 'promise-cue-them-inbox-wa', testInfo);

  await page.goto(url, { waitUntil: 'networkidle' });
  await cue.getByTestId('promise-cue-remind').click();
  await expect(cue).toHaveCount(0, { timeout: 60_000 });
  const followUp = async () => (await sql<{ follow_up_at: string | null }>('SELECT follow_up_at FROM inbox_threads WHERE id = ?', [thread.id]))[0]?.follow_up_at ?? '';
  await expect.poll(followUp).toMatch(/^\d{4}-/);
  const due = new Date(await followUp());
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  expect([due.getDate(), due.getHours()]).toEqual([tomorrow.getDate(), 17]);
  expect(errors, errors.join('\n')).toEqual([]);
});
