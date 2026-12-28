import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Vaciar chat" en Lines y en Inbox, como WhatsApp (lib/groups-clear.ts, lib/inbox/clear.ts), con el WhatsApp falso:
 * - el menú del chat (clic derecho) pregunta, con "Conservar mensajes destacados" marcado; Esc cierra sin borrar;
 * - al confirmar, los mensajes se van del chat abierto, el destacado se queda y el chat sigue en la lista;
 * - el diálogo en los cinco aspectos, claro y oscuro, a 1280 y 390, dentro de la pantalla y sin scroll de costado.
 * Nombres y textos inventados; por rol, testid y data-key. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('wa-clear-chat');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const jid = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;

async function exec(sql: string, args: string[]) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return errors;
}

function dm(chatId: string, name: string, body: string) {
  return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `e2e-${uid()}`, body, timestamp: new Date().toISOString() };
}

/** Un chat de Lines con un número falso nuevo y estos mensajes; devuelve su id. */
async function linesChat(request: APIRequestContext, name: string, bodies: string[]): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Clear ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const chat = jid();
  for (const body of bodies) expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [dm(chat, name, body)] } })).ok()).toBe(true);
  const [row] = await exec('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [id, chat]);
  return String(row.id);
}

/** Un chat de Inbox con el WhatsApp falso vinculado y estos mensajes; devuelve su id. */
async function inboxChat(request: APIRequestContext, name: string, bodies: string[]): Promise<string> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const [acc] = await exec("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const chat = jid();
  for (const body of bodies) expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [dm(chat, name, body)] } })).ok()).toBe(true);
  const [thread] = await exec('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), chat]);
  return String(thread.id);
}

/** Clic derecho sobre la fila y la opción del menú por su clave. */
async function rowAction(page: Page, row: ReturnType<Page['locator']>, key: string) {
  await row.scrollIntoViewIfNeeded();
  await row.click({ button: 'right' });
  const menu = page.getByTestId('context-menu');
  await expect(menu).toBeVisible();
  await menu.locator(`[role="menuitem"][data-key="${key}"]`).click();
  await expect(menu).toHaveCount(0);
}

test('Lines: clear a chat from its menu, keeping the starred message', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const name = `Clear me ${tag}`;
  const chat = await linesChat(request, name, [`first ${tag}`, `keep ${tag}`, `last ${tag}`]);
  await exec(`UPDATE groups_messages SET meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.starred', json('true')) WHERE chat_id = ? AND body = ?`, [chat, `keep ${tag}`]);
  // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de la pantalla.
  expect((await request.get('/api/groups/chats?filter=all&meta=0', { timeout: 180_000 })).ok()).toBe(true);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/lines/inbox/${chat}`, { waitUntil: 'networkidle' });
  const msgs = page.locator('.gr-msg-in');
  await expect(msgs.filter({ hasText: `last ${tag}` })).toBeVisible({ timeout: 120_000 });
  const row = page.locator(`[data-chat-id="${chat}"]`);
  await expect(row).toBeVisible();

  // Esc cierra sin borrar.
  await rowAction(page, row, 'clear');
  const dialog = page.getByTestId('clear-chat-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('clear-chat-keep-starred')).toBeChecked();
  await expect(dialog.getByTestId('clear-chat-cancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(msgs).toHaveCount(3);

  // Confirmar: se van los mensajes, el destacado se queda y el chat sigue en la lista.
  await rowAction(page, row, 'clear');
  await dialog.getByTestId('clear-chat-confirm').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(msgs.filter({ hasText: `first ${tag}` })).toHaveCount(0, { timeout: 60_000 });
  await expect(msgs.filter({ hasText: `last ${tag}` })).toHaveCount(0);
  await expect(msgs.filter({ hasText: `keep ${tag}` })).toBeVisible();
  await expect(row).toBeVisible();
  const left = await exec('SELECT body FROM groups_messages WHERE chat_id = ?', [chat]);
  expect(left.map((r) => r.body)).toEqual([`keep ${tag}`]);
  expect(errors).toEqual([]);
});

test('Inbox: clear a WhatsApp chat from its menu, keeping the starred message', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const chat = await inboxChat(request, `Clear me ${tag}`, [`first ${tag}`, `keep ${tag}`, `last ${tag}`]);
  await exec('UPDATE inbox_messages SET starred_at = ? WHERE thread_id = ? AND body = ?', [new Date().toISOString(), chat, `keep ${tag}`]);
  for (const url of ['/api/inbox/state', `/api/inbox/threads/${chat}`]) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  // El resumen del día va arriba de la lista: cerrado por hoy.
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/inbox?t=${chat}`, { waitUntil: 'networkidle' });
  const msgs = page.locator('.ib-wa-thread .gr-msg-in');
  await expect(msgs.filter({ hasText: `last ${tag}` })).toBeVisible({ timeout: 120_000 });
  const row = page.locator('[data-chat-row]', { hasText: `Clear me ${tag}` });
  await expect(row).toBeVisible();

  await rowAction(page, row, 'clear');
  const dialog = page.getByTestId('clear-chat-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('clear-chat-keep-starred')).toBeChecked();
  await dialog.getByTestId('clear-chat-confirm').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(msgs.filter({ hasText: `first ${tag}` })).toHaveCount(0, { timeout: 60_000 });
  await expect(msgs.filter({ hasText: `keep ${tag}` })).toBeVisible();
  await expect(row).toBeVisible();
  const left = await exec('SELECT body FROM inbox_messages WHERE thread_id = ?', [chat]);
  expect(left.map((r) => r.body)).toEqual([`keep ${tag}`]);
  expect(errors).toEqual([]);
});

test('the Clear chat dialog: five looks, light and dark, 1280 and 390', async ({ page, request, baseURL }) => {
  const tag = uid();
  const long = `Very long contact name for a chat that is about to be cleared ${tag}`;
  const lines = await linesChat(request, long, [`hello ${tag}`]);
  const inbox = await inboxChat(request, long, [`hello ${tag}`]);
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });

  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        for (const app of ['lines', 'inbox'] as const) {
          await page.goto(app === 'lines' ? '/en/app/lines/inbox' : '/en/app/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const row = app === 'lines' ? page.locator(`[data-chat-id="${lines}"]`) : page.locator('[data-chat-row]', { hasText: long });
          await expect(row).toBeVisible({ timeout: 120_000 });
          await rowAction(page, row, 'clear');
          const dialog = page.getByTestId('clear-chat-dialog');
          await expect(dialog).toBeVisible();
          const box = (await dialog.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          // El nombre largo ocupa dos renglones como mucho.
          const title = dialog.getByRole('heading');
          const titleRows = await title.evaluate((el) => {
            const cs = getComputedStyle(el);
            const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2;
            return Math.round(el.getBoundingClientRect().height / lh);
          });
          expect(titleRows).toBeLessThanOrEqual(2);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/clear-chat-${app}-${look}-${theme}-${width}.png`, animations: 'disabled' });
          // Un clic afuera también cierra sin borrar.
          await page.mouse.click(2, 2);
          await expect(dialog).toBeHidden();
        }
      });
    }
  }
  expect(Number((await exec('SELECT COUNT(*) AS n FROM groups_messages WHERE chat_id = ?', [lines]))[0].n)).toBe(1);
  expect(Number((await exec('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ?', [inbox]))[0].n)).toBe(1);
  await request.put('/api/profile/look', { data: { look: 'current' } });
});
