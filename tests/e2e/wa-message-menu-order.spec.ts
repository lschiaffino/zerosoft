import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * El menú de un mensaje recibido en un grupo, igual en Lines y en Inbox (components/groups/wa/message-menu-order.ts):
 * responder, reaccionar, destacar, fijar, reenviar, copiar | responder en privado, mensaje a quien lo mandó |
 * reportar, borrar para mí, seleccionar. Antes Inbox ponía Seleccionar antes de Reportar y Lines al final, y Lines decía
 * "Copiar texto". A 1280 y 390; Esc lo cierra. Se compara por la clave de cada ítem, no por el texto.
 * Nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const FIRST_MS = 60_000;
const uid = () => Math.random().toString(36).slice(2, 8);
const ORDER = ['reply', 'react', 'star', 'pin', 'forward', 'copy', 'replyPrivately', 'messageSender', 'report', 'delete', 'select'];

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

interface App {
  hook: string;
  chatOf: (jid: string) => Promise<string>;
  url: (id: string) => string;
  thread: string;
}

async function inboxApp(request: APIRequestContext): Promise<App> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  return {
    hook: `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`,
    chatOf: async (jid) => String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0]?.id ?? ''),
    url: (id) => `/en/app/inbox?t=${id}`,
    thread: '.ib-wa-thread',
  };
}

async function linesApp(request: APIRequestContext): Promise<App> {
  await request.put('/api/groups/prefs', { data: { line: 'all' } });
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Orden ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  return {
    hook: new URL(webhookUrl).pathname,
    chatOf: async (jid) => String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0]?.id ?? ''),
    url: (id) => `/en/app/lines/inbox/${id}`,
    thread: '.gr-thread',
  };
}

/** Abre el menú del mensaje con el clic derecho y devuelve las claves en orden y cuáles llevan raya. */
async function menuKeys(page: Page, app: App, body: string) {
  const msg = page.locator(app.thread).first().getByTestId('wa-message').filter({ hasText: body });
  await expect(msg).toBeVisible({ timeout: FIRST_MS });
  await msg.locator('.gr-bubble').first().click({ button: 'right' });
  const menu = page.locator('.gr-menu-list.is-portal[role="menu"]');
  await expect(menu).toBeVisible();
  const items = await menu.getByRole('menuitem').evaluateAll((els) => els.map((el) => ({ key: el.getAttribute('data-key') ?? '', divider: el.classList.contains('has-divider') })));
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  return items;
}

for (const width of [1280, 390]) {
  test(`${width}px: el menú de un mensaje de grupo tiene el mismo orden en Lines y en Inbox`, async ({ page, request }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.setViewportSize({ width, height: width < 600 ? 844 : 800 });
    const found: Record<string, Array<{ key: string; divider: boolean }>> = {};
    for (const [name, make] of [['lines', linesApp], ['inbox', inboxApp]] as const) {
      const app = await make(request);
      const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
      const tag = uid();
      const body = `orden del menú ${tag}`;
      const res = await request.post(app.hook, {
        data: {
          events: [
            { type: 'message', chatId: gid, isGroup: true, chatName: `Grupo orden ${tag}`, fromMe: false, senderPhone: `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`, senderName: `Ana ${tag}`, providerMessageId: `mo-${tag}`, body, timestamp: new Date().toISOString() },
          ],
        },
      });
      expect(res.ok(), await res.text()).toBe(true);
      let id = '';
      await expect.poll(async () => (id = await app.chatOf(gid))).not.toBe('');
      await page.goto(app.url(id), { waitUntil: 'load' });
      const items = await menuKeys(page, app, body);
      const keys = items.map((i) => i.key);
      // Lo de WhatsApp en ese orden (Lines suma debajo la capa del equipo: ticket y tarea).
      const wa = keys.filter((k) => ORDER.includes(k));
      expect(wa, `${name}: ${keys.join(',')}`).toEqual([...wa].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)));
      for (const k of ['reply', 'copy', 'replyPrivately', 'messageSender', 'report', 'delete', 'select']) expect(keys, name).toContain(k);
      // Un solo "Borrar", como WhatsApp Web: para mí o para todos se elige en el diálogo.
      for (const k of ['hide', 'deleteAll']) expect(keys, name).not.toContain(k);
      // Una raya al empezar cada sección: responder en privado y reportar; ninguna dentro de la primera.
      const divided = items.filter((i) => i.divider).map((i) => i.key);
      expect(divided, name).toContain('replyPrivately');
      expect(divided, name).toContain('report');
      expect(divided, name).not.toContain('select');
      found[name] = items;
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
    // Las claves que tienen las dos, en el mismo orden.
    const common = (from: string, other: string) => found[from].map((i) => i.key).filter((k) => found[other].some((o) => o.key === k));
    expect(common('lines', 'inbox')).toEqual(common('inbox', 'lines'));
    expect(errors).toEqual([]);
  });
}
