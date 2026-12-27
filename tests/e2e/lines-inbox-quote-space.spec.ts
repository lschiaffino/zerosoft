import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Como en WhatsApp, una cita es "> " (el signo y un espacio), en Lines y en Inbox (components/groups/wa/RichText.tsx):
 * ">50 people confirmed" es texto, con su ">", y no una cita. WhatsApp falso; nombres inventados.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('quote-space');
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const PLAIN = '>50 people confirmed';
const BODY = `${PLAIN}\n> what you said`;

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const msg = (jid: string, p: string, name: string, body: string) => ({
  type: 'message',
  chatId: jid,
  isGroup: false,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: `qs-${uid()}`,
  body,
  timestamp: new Date(Date.now() - 5_000).toISOString(),
});

/** ">50" como texto y "> " como cita; a 1280 y a 390, claro y oscuro. */
async function checkQuote(page: Page, baseURL: string, url: string, tag: string) {
  for (const [width, theme] of [[1280, 'light'], [390, 'dark']] as const) {
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const quote = page.locator('.wa-bq', { hasText: 'what you said' }).last();
    await expect(quote).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText(PLAIN, { exact: true }).last()).toBeVisible();
    await expect(page.locator('.wa-bq', { hasText: 'people confirmed' })).toHaveCount(0);
    const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(side, `${tag} ${width}: scroll de costado`).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/quote-space-${tag}-${theme}-${width}.png`, animations: 'disabled' });
  }
}

test('Lines: ">50" no es una cita', async ({ page, request, baseURL }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Quote ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Quote Lines ${uid()}`, BODY)] } });
    expect(res.ok(), await res.text()).toBe(true);
    const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);
    await checkQuote(page, baseURL!, `/en/app/lines/inbox/${chatId}`, 'lines');
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: ">50" no es una cita', async ({ page, request, baseURL }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, `Quote Inbox ${uid()}`, BODY)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);
  await checkQuote(page, baseURL!, `/en/app/inbox?t=${threadId}`, 'inbox');
});
