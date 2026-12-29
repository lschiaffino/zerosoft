import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Buscar dentro de un chat sin importar tildes ni mayúsculas, en Lines y en
 * Inbox: "CREDITO" encuentra "crédito" y lo marca tal como está escrito, como
 * ya hacía la búsqueda de la lista. A 1280 en claro y a 390 en oscuro, sin
 * scroll lateral. Con SA_SHOTS=<carpeta> guarda capturas.
 *
 * Nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('lines-inbox-search-accents');

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(600_000);
  const ctx = await playwright.request.newContext({ baseURL: `http://localhost:${Number(process.env.E2E_PORT) || 3210}` });
  try {
    for (const url of ['/api/inbox/threads/warm', '/api/groups/chats/warm', '/api/groups/chats/warm/messages']) await ctx.get(url, { timeout: 280_000 }).catch(() => null);
  } finally {
    await ctx.dispose();
  }
});

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}${Math.floor(Math.random() * 10)}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

function messages(chatId: string, from: string, name: string, tag: string) {
  const bodies = [`Ya te aprobaron el crédito ${tag}`, `El cradoto ${tag} no es la palabra`, `Hola ${tag}`];
  return bodies.map((body, i) => ({
    type: 'message',
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: from,
    senderName: name,
    providerMessageId: `sa${i}-${tag}`,
    body,
    timestamp: new Date(Date.now() - 600_000 + i * 20_000).toISOString(),
  }));
}

const SIZES = [
  { width: 1280, height: 860, theme: 'light' },
  { width: 390, height: 844, theme: 'dark' },
] as const;

async function searchAccents(page: Page, thread: ReturnType<Page['locator']>, tag: string, narrow: boolean, shot: string) {
  if (narrow) {
    await thread.locator('.wa-head [aria-haspopup="menu"]').last().click();
    await page.getByTestId('menu-search').click();
  } else {
    await thread.getByTestId('chat-search-open').click();
  }
  const panel = page.getByTestId('chat-search');
  const input = panel.getByTestId('chat-search-input');
  await expect(input).toBeFocused();
  await input.fill(`CREDITO ${tag}`);
  const hits = panel.getByTestId('chat-search-hit');
  await expect(hits).toHaveCount(1, { timeout: 30_000 });
  await expect(hits.first().locator('mark').first()).toHaveText('crédito');
  if (narrow) expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  if (process.env.SA_SHOTS) await page.screenshot({ path: `${process.env.SA_SHOTS}/${shot}.png` });
  await input.press('Escape');
  await expect(panel).toBeHidden();
}

for (const size of SIZES) {
  test(`Lines: buscar en el chat sin tildes encuentra con tildes (${size.width} ${size.theme})`, async ({ page, request, context, baseURL }) => {
    await context.addCookies([{ name: 'zs_theme', value: size.theme, url: baseURL! }]);
    await page.setViewportSize({ width: size.width, height: size.height });
    const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Tildes ${uid()}` } });
    expect(created.ok()).toBe(true);
    const { id: numberId } = (await created.json()) as { id: string };
    try {
      await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
      await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
      const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
      const tag = uid();
      const from = phone();
      const chatId = `${from}@s.whatsapp.net`;
      const res = await request.post(new URL(webhookUrl).pathname, { data: { events: messages(chatId, from, `Olga Tilde ${tag}`, tag) } });
      expect(res.ok(), await res.text()).toBe(true);
      const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, chatId]);
      // La API también: "credito" y "CRÉDITO" encuentran "crédito", "cradoto" solo a sí mismo.
      const api = async (q: string) => ((await (await request.get(`/api/groups/chats/${chat.id}/messages?q=${encodeURIComponent(q)}`)).json()) as { hits: unknown[] }).hits.length;
      expect(await api(`credito ${tag}`)).toBe(1);
      expect(await api(`CRÉDITO ${tag}`)).toBe(1);
      expect(await api(`cradoto ${tag}`)).toBe(1);

      await page.goto(`/en/app/lines/inbox/${chat.id}`, { waitUntil: 'networkidle' });
      const thread = page.locator('.wa-thread');
      await expect(thread.locator('.gr-msg', { hasText: `Hola ${tag}` })).toBeVisible({ timeout: 45_000 });
      await searchAccents(page, thread, tag, size.width < 720, `lines-${size.theme}-${size.width}`);
    } finally {
      await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
    }
  });

  test(`Inbox: buscar en el chat sin tildes encuentra con tildes (${size.width} ${size.theme})`, async ({ page, request, context, baseURL }) => {
    await context.addCookies([{ name: 'zs_theme', value: size.theme, url: baseURL! }]);
    await page.setViewportSize({ width: size.width, height: size.height });
    await request.post('/api/inbox/whatsapp', waLinkIp());
    await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
    const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
    const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);
    const tag = uid();
    const from = phone();
    const name = `Olga Tilde ${tag}`;
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: messages(`${from}@s.whatsapp.net`, from, name, tag) } });
    expect(res.ok(), await res.text()).toBe(true);

    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click();
    const thread = page.locator('.ib-wa-thread');
    await expect(thread.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: 45_000 });
    await searchAccents(page, thread, tag, size.width < 720, `inbox-${size.theme}-${size.width}`);
  });
}
