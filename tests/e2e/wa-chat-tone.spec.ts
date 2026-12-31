import path from 'path';
import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Tono de notificación por chat, como "Notificaciones personalizadas" de WhatsApp, en Lines y en Inbox (WhatsApp falso):
 * - en la info del chat hay un select con los tonos; elegir uno lo hace sonar una vez (se cuentan las notas que arma
 *   el AudioContext: Campanitas son tres, Pop una) y "Ninguno" no suena;
 * - queda guardado en este navegador (después de recargar sigue elegido) y otro chat sigue con el de siempre;
 * - a 1280 y 390 sin scroll lateral, y en los cinco aspectos, claro a 1280 y oscuro a 390.
 * Nombres y números inventados. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

const FIRST_MS = 60_000;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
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

/** Cuenta los osciladores que arma la página (cada nota de un tono es uno), sin sonar de verdad. */
async function countNotes(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __zsNotes: number };
    w.__zsNotes = 0;
    const orig = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function (this: AudioContext) {
      w.__zsNotes += 1;
      return orig.call(this);
    };
  });
}
const notes = (page: Page) => page.evaluate(() => (window as unknown as { __zsNotes: number }).__zsNotes);

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
}

async function shot(page: Page, name: string) {
  await noSideScroll(page);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `chat-tone-${name}.png`) });
}

/** Un número falso de Lines conectado con dos chats 1:1 que acaban de escribir. */
async function linesChats(request: APIRequestContext): Promise<Array<{ chatId: string; name: string }>> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Tono ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const out: Array<{ chatId: string; name: string }> = [];
  for (const first of ['Rosalba', 'Teodoro']) {
    const name = `${first} ${uid()}`;
    const jid = `${phone()}@s.whatsapp.net`;
    expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [message(jid, 'hola', name)] } })).ok()).toBe(true);
    const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]);
    out.push({ chatId: String(chat.id), name });
  }
  return out;
}

/** El WhatsApp falso de Inbox conectado con un chat 1:1 nuevo. */
async function inboxThread(request: APIRequestContext): Promise<{ threadId: string; name: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect
    .poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 })
    .toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const name = `Clemente ${uid()}`;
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
  const select = page.getByTestId('chat-tone-select');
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
  const select = page.getByTestId('chat-tone-select');
  await select.scrollIntoViewIfNeeded({ timeout: FIRST_MS });
  await expect(select).toBeVisible();
  return select;
}

for (const width of [1280, 390]) {
  test.describe(`a ${width}`, () => {
    test.beforeEach(async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width, height: 800 });
      await countNotes(page);
    });

    test('Lines: elegir el tono de un chat suena una vez, queda guardado y no cambia el de otro chat', async ({ page, request }) => {
      const errors = watchErrors(page);
      await request.put('/api/groups/prefs', { data: { line: 'all' } });
      const [a, b] = await linesChats(request);

      let select = await openLinesDetails(page, a.chatId, a.name);
      await expect(select).toHaveValue('default');
      await expect(select).toHaveAccessibleName('Notification tone');
      const before = await notes(page);
      await select.selectOption('chime');
      await expect.poll(async () => (await notes(page)) - before).toBe(3);
      await shot(page, `lines-${width}`);

      // "Ninguno" no suena.
      const mid = await notes(page);
      await select.selectOption('none');
      await select.selectOption('pop');
      await expect.poll(async () => (await notes(page)) - mid).toBe(1);

      // Recargar: sigue elegido. El otro chat sigue con el de siempre.
      select = await openLinesDetails(page, a.chatId, a.name);
      await expect(select).toHaveValue('pop');
      select = await openLinesDetails(page, b.chatId, b.name);
      await expect(select).toHaveValue('default');
      await noSideScroll(page);
      expect(errors, errors.join('\n')).toEqual([]);
    });

    test('Inbox: el tono del chat en la info del contacto, guardado al recargar', async ({ page, request }) => {
      const errors = watchErrors(page);
      const { threadId, name } = await inboxThread(request);

      let select = await openInboxInfo(page, threadId, name);
      await expect(select).toHaveValue('default');
      await expect(page.getByTestId('chat-tone')).toBeVisible();
      // El select va debajo de la ayuda, que usa el ancho de la fila (antes, a su lado, quedaba en renglones angostos).
      const row = (await page.getByTestId('chat-tone').boundingBox())!;
      const help = (await page.getByTestId('chat-tone').locator('.ib-wa-muted').boundingBox())!;
      const sel = (await select.boundingBox())!;
      expect(sel.y, 'select debajo de la ayuda').toBeGreaterThanOrEqual(help.y + help.height - 1);
      expect(help.width, 'ayuda a lo ancho').toBeGreaterThan(row.width * 0.6);
      expect(sel.x + sel.width).toBeLessThanOrEqual(row.x + row.width + 1);
      const before = await notes(page);
      await select.selectOption('bell');
      await expect.poll(async () => (await notes(page)) - before).toBe(2);
      await shot(page, `inbox-${width}`);

      select = await openInboxInfo(page, threadId, name);
      await expect(select).toHaveValue('bell');
      // Volver al de siempre no deja nada guardado.
      await select.selectOption('default');
      expect(await page.evaluate(() => window.localStorage.getItem('zs.wa.tones'))).toBeNull();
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

test('el tono en la info del chat de Lines e Inbox, en los cinco aspectos, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(420_000);
  await request.put('/api/groups/prefs', { data: { line: 'all' } });
  const [a] = await linesChats(request);
  const t = await inboxThread(request);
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
        await info.attach(`tone-lines-${look}-${theme}-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `chat-tone-look-lines-${look}-${theme}-${width}.png`) });
        await openInboxInfo(page, t.threadId, t.name);
        await noSideScroll(page);
        await info.attach(`tone-inbox-${look}-${theme}-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `chat-tone-look-inbox-${look}-${theme}-${width}.png`) });
        expect(errors, errors.join('\n')).toEqual([]);
        await context.close();
      }
    }
  } finally {
    await setLook(request, 'current');
  }
});
