import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Un link en negrita o cursiva ("*https://…/promo*") abre y muestra la vista previa de la página correcta en Lines y
 * en Inbox: la tarjeta pedía "https://…/promo*" (lib/wa-url-end.ts). La pestaña Links de la info del chat usa la
 * misma regla: conserva los paréntesis propios del link (Wikipedia) y deja afuera la marca de formato. Un link entre
 * comillas tipográficas (las que pone el iPhone, “así”) tampoco se lleva la comilla de cierre, ni uno con un emoji
 * pegado ("…/fire🔥") se lleva el emoji.
 * WhatsApp falso; nombres inventados.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('link-marks-end');
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const PROMO = 'https://example.com/promo';
const WIKI = 'https://en.wikipedia.org/wiki/Mercury_(planet)';
const BODY = `*${PROMO}*`;
const BODY2 = `read ${WIKI} and _more at https://example.com/guide_`;
const QUOTED = 'https://example.com/quoted';
const BODY3 = `look “${QUOTED}”`;
const FIRE = 'https://example.com/fire';
const BODY4 = `deal ${FIRE}🔥🔥`;

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const msg = (jid: string, p: string, name: string, body: string, ago: number) => ({
  type: 'message',
  chatId: jid,
  isGroup: false,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: `lm-${uid()}`,
  body,
  timestamp: new Date(Date.now() - ago).toISOString(),
});

/** El link en negrita va a la página correcta y la tarjeta la pide sin el "*"; a 1280 claro y 390 oscuro. */
async function checkMessage(page: Page, baseURL: string, url: string, tag: string) {
  const asked: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/wa/link-preview') asked.push(u.searchParams.get('url') ?? '');
  });
  for (const [width, theme] of [[1280, 'light'], [390, 'dark']] as const) {
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const link = page.locator(`strong a[href="${PROMO}"]`).last();
    await expect(link).toBeVisible({ timeout: 120_000 });
    await expect(link).toHaveText(PROMO);
    await expect(page.locator(`a[href="${PROMO}*"]`)).toHaveCount(0);
    const quoted = page.locator(`a[href="${QUOTED}"]`).last();
    await expect(quoted).toHaveText(QUOTED);
    await expect(page.locator(`a[href="${QUOTED}”"]`)).toHaveCount(0);
    const fire = page.locator(`a[href="${FIRE}"]`).last();
    await expect(fire).toHaveText(FIRE);
    await expect(page.locator(`a[href^="${FIRE}"]:not([href="${FIRE}"])`)).toHaveCount(0);
    const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(side, `${tag} ${width}: scroll de costado`).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/link-marks-end-${tag}-${theme}-${width}.png`, animations: 'disabled' });
  }
  await expect.poll(() => asked.includes(PROMO), { timeout: 30_000 }).toBe(true);
  expect(asked.filter((u) => /[*_~”]$|\p{Extended_Pictographic}|%F0/u.test(u))).toEqual([]);
}

test('Lines: un link en negrita abre la página correcta', async ({ page, request, baseURL }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Marks ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const name = `Marks Lines ${uid()}`;
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, name, BODY2, 60_000), msg(jid, p, name, BODY3, 30_000), msg(jid, p, name, BODY4, 20_000), msg(jid, p, name, BODY, 5_000)] } });
    expect(res.ok(), await res.text()).toBe(true);
    const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);
    const shared = (await (await request.get(`/api/groups/chats/${chatId}?shared=links`)).json()) as { items: Array<{ urls?: string[] }> };
    expect(shared.items.flatMap((i) => i.urls ?? []).sort()).toEqual([PROMO, 'https://example.com/guide', WIKI, QUOTED, FIRE].sort());
    await checkMessage(page, baseURL!, `/en/app/lines/inbox/${chatId}`, 'lines');
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: un link en negrita abre la página correcta', async ({ page, request, baseURL }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const name = `Marks Inbox ${uid()}`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, name, BODY2, 60_000), msg(jid, p, name, BODY3, 30_000), msg(jid, p, name, BODY4, 20_000), msg(jid, p, name, BODY, 5_000)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);
  const shared = (await (await request.get(`/api/inbox/threads/${threadId}/wa?part=shared&kind=links`)).json()) as { items: Array<{ urls?: string[] }> };
  expect(shared.items.flatMap((i) => i.urls ?? []).sort()).toEqual([PROMO, 'https://example.com/guide', WIKI, QUOTED, FIRE].sort());
  await checkMessage(page, baseURL!, `/en/app/inbox?t=${threadId}`, 'inbox');
});
