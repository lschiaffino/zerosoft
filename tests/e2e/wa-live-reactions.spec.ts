import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lines e Inbox, con el chat abierto: una reacción que llega de WhatsApp (por webhook) aparece en su mensaje sin
 * recargar ni tocar nada, por el aviso en vivo (lib/wa-live.ts); sacarla desde el teléfono también se ve. Y
 * "escribiendo…" aparece cuando WhatsApp manda la presencia. Sin recargas: la página no navega en toda la prueba.
 * WhatsApp falso (GROUPS_FAKE=1); nombres y números inventados.
 */

test.describe.configure({ timeout: 180_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const LIVE_MS = 8_000;
const OPEN_MS = 90_000;

/** Cuenta las navegaciones de la página principal: con el chat ya abierto no tiene que haber ninguna. */
function countNavigations(page: Page): () => number {
  let n = 0;
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) n += 1;
  });
  return () => n;
}

const bubble = (page: Page, text: string) => page.getByTestId('wa-message').filter({ hasText: text });

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

// ---------------------------------------------------------------- Lines

async function linesChat(request: APIRequestContext) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Live ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const path = new URL(webhookUrl).pathname;
  const chatId = `549${Date.now().toString().slice(-9)}${Math.floor(Math.random() * 9)}@c.us`;
  const name = `Lia${uid()}`;
  const msgId = `lv-${uid()}`;
  const body = `mirá esto ${uid()}`;
  const send = async (events: Array<Record<string, unknown>>) => expect((await request.post(path, { data: { events } })).ok()).toBe(true);
  await send([{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: msgId, body, timestamp: new Date().toISOString() }]);
  return { name, chatId, msgId, body, send };
}

test('Lines: con el chat abierto, la reacción y "escribiendo…" llegan en vivo, sin recargar', async ({ page, request }) => {
  const c = await linesChat(request);
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await expect(async () => {
    await page.locator('.gr-row', { hasText: c.name }).click();
    await expect(page.getByRole('heading', { level: 2, name: c.name })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: OPEN_MS });
  await expect(bubble(page, c.body)).toBeVisible();
  await page.waitForLoadState('networkidle');
  const navs = countNavigations(page);

  const sender = c.chatId.replace(/@.*/, '');
  await c.send([{ type: 'reaction', chatId: c.chatId, targetProviderMessageId: c.msgId, emoji: '🎉', senderPhone: sender, senderName: c.name, fromMe: false }]);
  const chip = bubble(page, c.body).getByTestId('wa-reactions-chip');
  await expect(chip).toBeVisible({ timeout: LIVE_MS });
  await expect(chip).toContainText('🎉');
  // Sacada desde el teléfono (emoji vacío, como WhatsApp): se va en vivo también.
  await c.send([{ type: 'reaction', chatId: c.chatId, targetProviderMessageId: c.msgId, emoji: '', senderPhone: sender, senderName: c.name, fromMe: false }]);
  await expect(chip).toHaveCount(0, { timeout: LIVE_MS });

  await c.send([{ type: 'presence', chatId: c.chatId, who: '', state: 'composing' }]);
  await expect(page.getByTestId('wa-head-sub')).toHaveClass(/is-typing/, { timeout: LIVE_MS });
  expect(navs()).toBe(0);
});

// ---------------------------------------------------------------- Inbox

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function inboxChat(request: APIRequestContext) {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const path = `/api/inbox/webhook/${row.id}/${row.webhook_secret}`;
  const phone = `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}3`;
  const chatId = `${phone}@s.whatsapp.net`;
  const name = `Lía ${uid()}`;
  const msgId = `lv-${uid()}`;
  const body = `mirá esto ${uid()}`;
  const send = async (events: Array<Record<string, unknown>>) => expect((await request.post(path, { data: { events } })).ok()).toBe(true);
  await send([{ type: 'message', chatId, chatName: name, isGroup: false, fromMe: false, senderPhone: phone, senderName: name, providerMessageId: msgId, body, timestamp: new Date().toISOString() }]);
  return { name, chatId, phone, msgId, body, send };
}

async function openInbox(page: Page, name: string) {
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(async () => {
    await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click();
    await expect(page.locator('.ib-wa-thread').getByRole('heading', { level: 2, name })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: OPEN_MS });
}

for (const width of [1280, 390]) {
  test(`Inbox a ${width}: con el chat abierto, la reacción y "escribiendo…" llegan en vivo, sin recargar`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: width > 400 ? 800 : 844 });
    const c = await inboxChat(request);
    await openInbox(page, c.name);
    await expect(bubble(page, c.body)).toBeVisible();
    await page.waitForLoadState('networkidle');
    const navs = countNavigations(page);

    await c.send([{ type: 'reaction', chatId: c.chatId, targetProviderMessageId: c.msgId, emoji: '🎉', senderPhone: c.phone, senderName: c.name, fromMe: false }]);
    const chip = bubble(page, c.body).getByTestId('wa-reactions-chip');
    await expect(chip).toBeVisible({ timeout: LIVE_MS });
    await expect(chip).toContainText('🎉');
    await noSideScroll(page);
    await c.send([{ type: 'reaction', chatId: c.chatId, targetProviderMessageId: c.msgId, emoji: '', senderPhone: c.phone, senderName: c.name, fromMe: false }]);
    await expect(chip).toHaveCount(0, { timeout: LIVE_MS });

    await c.send([{ type: 'presence', chatId: c.chatId, who: c.phone, state: 'composing' }]);
    await expect(page.locator('.ib-wa-thread').getByTestId('wa-head-sub')).toHaveClass(/is-typing/, { timeout: LIVE_MS });
    expect(navs()).toBe(0);
  });
}
