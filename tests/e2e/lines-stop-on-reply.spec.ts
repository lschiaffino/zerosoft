import path from 'path';
import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Cancelar si responde" en los mensajes programados, en Inbox y en Lines (WhatsApp falso):
 * - Inbox: el interruptor del diálogo de "Enviar más tarde" queda en el programado (la etiqueta abajo de la
 *   conversación); cuando la otra persona escribe, el programado deja de verse y no sale.
 * - Lines: la casilla de cada programado de la tira se guarda; cuando el chat escribe, la tira se va.
 * Nombres y números inventados. Con STOP_REPLY_SHOTS=<carpeta>, el recorrido de capturas en los cinco
 * aspectos, claro y oscuro, a 1280 y 390 (cambia el aspecto del usuario demo: solo a mano, no en CI).
 */

/** La primera vez que se abre una vista o un chat (local, con `next dev`, se compila en ese momento). */
const FIRST_MS = 60_000;
const SHOTS = process.env.STOP_REPLY_SHOTS;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
const inHour = () => new Date(Date.now() + 3600_000).toISOString();

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

function message(chatId: string, body: string, senderName: string) {
  return {
    type: 'message',
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: chatId.replace(/@.*/, ''),
    senderName,
    providerMessageId: `e2e-${uid()}`,
    body,
    timestamp: new Date().toISOString(),
  };
}

/* ---------------- Inbox ---------------- */

async function linkWhatsapp(request: APIRequestContext): Promise<{ id: string; secret: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect
    .poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 })
    .toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  return { id: String(row.id), secret: String(row.webhook_secret) };
}

async function inboxEvents(request: APIRequestContext, acc: { id: string; secret: string }, list: unknown[]) {
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, { data: { events: list } });
  expect(res.ok()).toBe(true);
}

/** Un chat nuevo de Inbox con un mensaje de la otra persona; devuelve su hilo. */
async function inboxChat(request: APIRequestContext, name: string) {
  const acc = await linkWhatsapp(request);
  const jid = `${phone()}@s.whatsapp.net`;
  await inboxEvents(request, acc, [message(jid, 'hola', name)]);
  const [thread] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [acc.id, jid]);
  return { acc, jid, threadId: String(thread.id) };
}

async function openInboxChat(page: Page, threadId: string) {
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: FIRST_MS });
}

async function inboxScheduled(request: APIRequestContext, threadId: string) {
  const { scheduled } = (await (await request.get('/api/inbox/scheduled')).json()) as { scheduled: Array<{ threadId: string; body: string; stopOnReply: boolean }> };
  return scheduled.filter((s) => s.threadId === threadId);
}

/* ---------------- Lines ---------------- */

interface NumberInfo {
  id: string;
  webhookUrl: string;
}

async function fakeNumber(request: APIRequestContext): Promise<NumberInfo> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Stop ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return { id, webhookUrl: info.webhookUrl };
}

async function linesInbound(request: APIRequestContext, n: NumberInfo, chatId: string, body: string, senderName: string) {
  const res = await request.post(new URL(n.webhookUrl).pathname, { data: { events: [message(chatId, body, senderName)] } });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Un chat nuevo de Lines con un mensaje programado para dentro de una hora. */
async function linesChat(request: APIRequestContext, name: string) {
  const n = await fakeNumber(request);
  const jid = `${phone()}@c.us`;
  await linesInbound(request, n, jid, 'hola', name);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [n.id, jid]);
  const chatId = String(chat.id);
  const res = await request.post('/api/groups/broadcasts', { data: { chatIds: [chatId], body: `¿pudiste verlo? ${uid()}`, kind: 'scheduled', scheduledAt: inHour() } });
  expect(res.status(), await res.text()).toBe(201);
  const { id } = (await res.json()) as { id: string };
  return { n, jid, chatId, broadcastId: id };
}

async function openLinesChat(page: Page, chatId: string) {
  await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('lines-scheduled-strip')).toBeVisible({ timeout: FIRST_MS });
}

/* ---------------- Tests ---------------- */

test.beforeEach(async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('Inbox: programar con "Cancelar si responde"; si la otra persona escribe, no sale', async ({ page, request }) => {
  const errors = watchErrors(page);
  const name = `Stop ${uid()}`;
  const { acc, jid, threadId } = await inboxChat(request, name);
  await openInboxChat(page, threadId);

  await page.getByRole('textbox', { name: 'Message' }).fill('¿lo pudiste ver?');
  await page.getByTestId('inbox-send-later').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const toggle = dialog.getByTestId('ib-schedule-stop-on-reply');
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(toggle).toBeChecked();
  await dialog.locator('[data-when-n="1"]').click();
  await expect(dialog).toBeHidden();

  // El programado lleva la etiqueta, y el servidor lo guardó así.
  await expect(page.getByTestId('scheduled-stop-on-reply')).toBeVisible();
  await expect.poll(async () => (await inboxScheduled(request, threadId)).map((s) => s.stopOnReply)).toEqual([true]);

  // Editar lo abre con el interruptor prendido.
  await page.locator('.ib-sched').getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('dialog').getByTestId('ib-schedule-stop-on-reply')).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  // La otra persona responde: el programado deja de verse y no va a salir.
  await inboxEvents(request, acc, [message(jid, 'sí, ya lo vi', name)]);
  await expect.poll(async () => (await inboxScheduled(request, threadId)).length).toBe(0);
  const rows = await sql('SELECT status, error FROM inbox_scheduled WHERE thread_id = ?', [threadId]);
  expect(rows.map((r) => [r.status, r.error])).toEqual([['cancelled', 'replied']]);
  await openInboxChat(page, threadId);
  await expect(page.getByTestId('scheduled-stop-on-reply')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Lines: la casilla "Cancelar si responde" de la tira se guarda; si el chat escribe, la tira se va', async ({ page, request }) => {
  const errors = watchErrors(page);
  const name = `Stop ${uid()}`;
  const { n, jid, chatId, broadcastId } = await linesChat(request, name);
  await openLinesChat(page, chatId);

  const box = page.getByTestId('lines-scheduled-stop-on-reply');
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(box).toBeChecked();
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/broadcasts/${broadcastId}`)).json()) as { broadcast: { stopOnReply: boolean } }).broadcast.stopOnReply)
    .toBe(true);
  // Se ve igual al volver.
  await openLinesChat(page, chatId);
  await expect(box).toBeChecked();
  // Y también en la lista de todos los programados.
  await page.getByTestId('lines-scheduled-all').click();
  const all = page.getByRole('dialog');
  await expect(all.getByTestId('lines-scheduled-item').filter({ has: page.getByTestId('lines-scheduled-stop-on-reply') }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(all).toBeHidden();

  // El chat escribe: no le va a salir y la tira se va.
  await linesInbound(request, n, jid, 'ya lo vi, gracias', name);
  await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('textbox').first()).toBeVisible({ timeout: FIRST_MS });
  await expect(page.getByTestId('lines-scheduled-strip')).toHaveCount(0);
  const [rec] = await sql('SELECT status, error FROM groups_broadcast_recipients WHERE broadcast_id = ?', [broadcastId]);
  expect([rec.status, rec.error]).toEqual(['skipped', 'replied']);
  const [b] = await sql('SELECT status FROM groups_broadcasts WHERE id = ?', [broadcastId]);
  expect(b.status).toBe('cancelled');
  expect(errors, errors.join('\n')).toEqual([]);
});

/* ---------------- Capturas (a mano) ---------------- */

async function setLook(request: APIRequestContext, look: (typeof LOOKS)[number]) {
  const res = await request.put('/api/profile/look', { data: { look } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function shotPage(browser: Browser, baseURL: string, theme: 'light' | 'dark', width: number) {
  const context = await browser.newContext({ baseURL });
  await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
  const page = await context.newPage();
  await page.setViewportSize({ width, height: 860 });
  return { context, page };
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test('capturas en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL, request }) => {
  test.skip(!SHOTS, 'Solo con STOP_REPLY_SHOTS');
  test.setTimeout(900_000);
  const ib = await inboxChat(request, `Shots ${uid()}`);
  const res = await request.post('/api/inbox/scheduled', { data: { threadId: ib.threadId, sendAt: inHour(), parts: [{ body: 'te escribo de nuevo' }, { body: '¿lo pudiste ver?', delaySec: 3600 }], stopOnReply: true } });
  expect(res.status(), await res.text()).toBe(201);
  const ln = await linesChat(request, `Shots ${uid()}`);
  expect((await request.patch(`/api/groups/broadcasts/${ln.broadcastId}`, { data: { stopOnReply: true } })).ok()).toBe(true);
  try {
    for (const look of LOOKS) {
      await setLook(request, look);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          const tag = `${look}-${theme}-${width}`;
          const { context, page } = await shotPage(browser, baseURL!, theme, width);
          const errors = watchErrors(page);
          // Inbox: la etiqueta del programado y el diálogo al editarlo.
          await openInboxChat(page, ib.threadId);
          await expect(page.getByTestId('scheduled-stop-on-reply')).toBeVisible();
          await noSideScroll(page);
          await page.screenshot({ path: path.join(SHOTS!, `inbox-strip-${tag}.png`) });
          await page.locator('.ib-sched').getByRole('button', { name: 'Edit' }).click();
          const dialog = page.getByRole('dialog');
          await expect(dialog.getByTestId('ib-schedule-stop-on-reply')).toBeChecked();
          await page.screenshot({ path: path.join(SHOTS!, `inbox-dialog-${tag}.png`) });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          // Lines: la tira con la casilla.
          await openLinesChat(page, ln.chatId);
          await expect(page.getByTestId('lines-scheduled-stop-on-reply')).toBeChecked();
          await noSideScroll(page);
          await page.screenshot({ path: path.join(SHOTS!, `lines-strip-${tag}.png`) });
          expect(errors, errors.join('\n')).toEqual([]);
          await context.close();
        }
      }
    }
  } finally {
    await setLook(request, 'current');
  }
});
