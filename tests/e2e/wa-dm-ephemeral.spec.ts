import path from 'path';
import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Mensajes temporales en un chat 1:1, como en la info del contacto de WhatsApp, en Lines y en Inbox (WhatsApp falso):
 * - en la info del chat hay un select (Desactivados, 24 horas, 7 días, 90 días) con su nombre y su ayuda;
 * - elegir uno sale a WhatsApp, deja el aviso en el chat, queda guardado al recargar y lo que se manda después vence;
 * - apagarlos deja otro aviso y lo nuevo ya no vence;
 * - a 1280 y 390 sin scroll lateral, y en los cinco aspectos, claro a 1280 y oscuro a 390.
 * Nombres y números inventados. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

const FIRST_MS = 60_000;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const WEEK = '604800';
const DAY = '86400';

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

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

function message(chatId: string, body: string, senderName: string) {
  return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName, providerMessageId: `e2e-${uid()}`, body, timestamp: new Date().toISOString() };
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
}

async function shot(page: Page, name: string) {
  await noSideScroll(page);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `dm-ephemeral-${name}.png`) });
}

/** Un número falso de Lines conectado con un chat 1:1 que acaba de escribir. */
async function linesChat(request: APIRequestContext): Promise<{ chatId: string; name: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Temporales ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const name = `Filomena ${uid()}`;
  const jid = `${phone()}@s.whatsapp.net`;
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [message(jid, 'hola', name)] } })).ok()).toBe(true);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]);
  return { chatId: String(chat.id), name };
}

/** El WhatsApp falso de Inbox conectado con un chat 1:1 nuevo. */
async function inboxThread(request: APIRequestContext): Promise<{ threadId: string; name: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect
    .poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 })
    .toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const name = `Anselmo ${uid()}`;
  const jid = `${phone()}@s.whatsapp.net`;
  expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [message(jid, 'hola', name)] } })).ok()).toBe(true);
  const [thread] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
  return { threadId: String(thread.id), name };
}

async function openLinesDetails(page: Page, chatId: string, name: string) {
  await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: FIRST_MS });
  await page.getByRole('button', { name: 'More chat actions' }).click();
  await page.getByTestId('menu-details').click();
  const select = page.getByTestId('chat-ephemeral-select');
  await select.scrollIntoViewIfNeeded({ timeout: FIRST_MS });
  await expect(select).toBeVisible();
  return select;
}

async function openInboxInfo(page: Page, threadId: string, name: string) {
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  const conv = page.locator('.ib-wa-thread');
  await expect(conv.locator('.gr-thread-head')).toContainText(name, { timeout: FIRST_MS });
  await conv.locator('.gr-thread-actions').getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Contact info' }).click();
  const select = page.getByTestId('chat-ephemeral-select');
  await select.scrollIntoViewIfNeeded({ timeout: FIRST_MS });
  await expect(select).toBeVisible();
  return select;
}

/** Los avisos de mensajes temporales guardados en el chat (meta.sys.t = 'ephemeral'), en orden. */
async function notices(table: 'groups_messages' | 'inbox_messages', id: string): Promise<number[]> {
  const rows =
    table === 'groups_messages'
      ? await sql("SELECT meta FROM groups_messages WHERE chat_id = ? AND direction = 'system' ORDER BY created_at", [id])
      : await sql("SELECT meta FROM inbox_messages WHERE thread_id = ? AND media_type = 'system' ORDER BY sent_at", [id]);
  return rows.map((r) => JSON.parse(String(r.meta)).sys).filter((s: { t: string }) => s.t === 'ephemeral').map((s: { v: number }) => s.v);
}

for (const width of [1280, 390]) {
  test.describe(`a ${width}`, () => {
    test.beforeEach(async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width, height: 800 });
    });

    test('Lines: prender y apagar los mensajes temporales de un 1:1 desde la info del chat', async ({ page, request }) => {
      const errors = watchErrors(page);
      await request.put('/api/groups/prefs', { data: { line: 'all' } });
      const { chatId, name } = await linesChat(request);

      let select = await openLinesDetails(page, chatId, name);
      await expect(select).toHaveValue('0');
      await expect(select).toHaveAccessibleName('Disappearing messages');
      await expect(select).toBeEnabled();
      const saved = page.waitForResponse((r) => r.url().includes(`/api/groups/chats/${chatId}/group`) && r.request().method() === 'POST');
      await select.selectOption(WEEK);
      expect((await saved).ok()).toBe(true);
      await expect(select).toHaveValue(WEEK);
      await expect.poll(() => notices('groups_messages', chatId)).toEqual([604800]);
      // El aviso queda en el chat, como en WhatsApp.
      await expect(page.locator('.wa-thread').locator('[data-testid="wa-group-event"][data-kind="ephemeral"]').last()).toBeVisible();
      await shot(page, `lines-${width}`);

      // Lo que se manda después vence en 7 días.
      const sent = await request.post(`/api/groups/chats/${chatId}/messages`, { data: { body: 'hasta la semana' } });
      expect(sent.ok(), await sent.text()).toBe(true);
      const [row] = await sql("SELECT expires_at FROM groups_messages WHERE chat_id = ? AND direction = 'out' ORDER BY created_at DESC LIMIT 1", [chatId]);
      expect(Date.parse(String(row.expires_at)) - Date.now()).toBeGreaterThan(6 * 86_400_000);

      // Recargar: sigue elegido. Apagarlos deja otro aviso.
      select = await openLinesDetails(page, chatId, name);
      await expect(select).toHaveValue(WEEK);
      await select.selectOption('0');
      await expect.poll(() => notices('groups_messages', chatId)).toEqual([604800, 0]);
      await noSideScroll(page);
      expect(errors, errors.join('\n')).toEqual([]);
    });

    test('Inbox: prender y apagar los mensajes temporales en la info del contacto', async ({ page, request }) => {
      const errors = watchErrors(page);
      const { threadId, name } = await inboxThread(request);

      let select = await openInboxInfo(page, threadId, name);
      await expect(select).toHaveValue('0');
      await expect(select).toHaveAccessibleName('Disappearing messages');
      // El select va debajo de la ayuda, que usa el ancho de la fila (como el tono del chat).
      const rowBox = (await page.getByTestId('chat-ephemeral').boundingBox())!;
      const help = (await page.getByTestId('chat-ephemeral').locator('.ib-wa-muted').boundingBox())!;
      const sel = (await select.boundingBox())!;
      expect(sel.y, 'select debajo de la ayuda').toBeGreaterThanOrEqual(help.y + help.height - 1);
      expect(sel.x + sel.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 1);
      const saved = page.waitForResponse((r) => r.url().includes(`/api/inbox/threads/${threadId}/wa`) && r.request().method() === 'POST');
      await select.selectOption(DAY);
      expect((await saved).ok()).toBe(true);
      await expect.poll(() => notices('inbox_messages', threadId)).toEqual([86400]);
      await expect(page.locator('.ib-wa-thread').locator('[data-testid="wa-group-event"][data-kind="ephemeral"]').last()).toBeVisible();
      await shot(page, `inbox-${width}`);

      select = await openInboxInfo(page, threadId, name);
      await expect(select).toHaveValue(DAY);
      await select.selectOption('0');
      await expect.poll(() => notices('inbox_messages', threadId)).toEqual([86400, 0]);
      await noSideScroll(page);
      expect(errors, errors.join('\n')).toEqual([]);
    });
  });
}

/** El aspecto es de la cuenta (users.ui_look manda sobre la cookie zs_look); el usuario demo es compartido. */
async function setLook(request: APIRequestContext, look: (typeof LOOKS)[number]) {
  const res = await request.put('/api/profile/look', { data: { look } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function lookPage(browser: Browser, baseURL: string, theme: 'light' | 'dark', width: number) {
  const context = await browser.newContext({ baseURL });
  await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
  const page = await context.newPage();
  await page.setViewportSize({ width, height: 800 });
  return { context, page };
}

test('los mensajes temporales en la info del chat de Lines e Inbox, en los cinco aspectos, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(420_000);
  await request.put('/api/groups/prefs', { data: { line: 'all' } });
  const a = await linesChat(request);
  const t = await inboxThread(request);
  // Prendidos, para ver la ayuda larga en cada aspecto.
  expect((await request.post(`/api/groups/chats/${a.chatId}/group`, { data: { action: 'settings', ephemeral: 604800 } })).ok()).toBe(true);
  expect((await request.post(`/api/inbox/threads/${t.threadId}/wa`, { data: { action: 'ephemeral', ephemeral: 86400 } })).ok()).toBe(true);
  try {
    for (const look of LOOKS) {
      await setLook(request, look);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        const { context, page } = await lookPage(browser, baseURL!, theme, width);
        const errors = watchErrors(page);
        await openLinesDetails(page, a.chatId, a.name);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await noSideScroll(page);
        await info.attach(`eph-lines-${look}-${theme}-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `dm-ephemeral-look-lines-${look}-${theme}-${width}.png`) });
        await openInboxInfo(page, t.threadId, t.name);
        await noSideScroll(page);
        await info.attach(`eph-inbox-${look}-${theme}-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `dm-ephemeral-look-inbox-${look}-${theme}-${width}.png`) });
        expect(errors, errors.join('\n')).toEqual([]);
        await context.close();
      }
    }
  } finally {
    await setLook(request, 'current');
  }
});
