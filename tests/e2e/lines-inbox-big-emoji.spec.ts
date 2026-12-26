import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Mensajes de solo emojis en Lines y en Inbox, como WhatsApp: sin burbuja, uno solo el más grande, tres más chicos
 * que uno, y un emoji compuesto (bandera, familia) cuenta como uno. Un emoji con texto queda en su burbuja normal.
 * Con el WhatsApp falso; nombres y números inventados. Por testid y clase del componente, nunca por el texto visible.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('big-emoji');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Cuatro mensajes entrantes: uno solo, una bandera, una familia con tres más y un emoji con texto. */
const BODIES = ['😂', '🇦🇷', '👨‍👩‍👧‍👦🎉🔥', 'ok 😂'];
function events(jid: string, p: string) {
  const start = Date.now() - 10 * 60_000;
  return BODIES.map((body, i) => ({
    type: 'message',
    chatId: jid,
    isGroup: false,
    fromMe: false,
    senderPhone: p,
    senderName: `Emoji ${uid()}`,
    providerMessageId: `be-${uid()}`,
    body,
    timestamp: new Date(start + i * 60_000).toISOString(),
  }));
}

const fontPx = (el: Locator) => el.evaluate((n) => parseFloat(getComputedStyle(n).fontSize));

async function checkSizes(page: Page, scope: Locator) {
  const msgs = scope.getByTestId('wa-message');
  await expect(msgs).toHaveCount(BODIES.length, { timeout: 90_000 });
  // Uno solo y la bandera: tamaño de un emoji. La familia con dos más: tres. Con texto: ninguno.
  await expect(msgs.nth(0).locator('.wa-text.is-emoji-1')).toHaveCount(1);
  await expect(msgs.nth(1).locator('.wa-text.is-emoji-1')).toHaveCount(1);
  await expect(msgs.nth(2).locator('.wa-text.is-emoji-3')).toHaveCount(1);
  await expect(msgs.nth(3).locator('.wa-text.is-emoji')).toHaveCount(0);
  // Sin burbuja de color los tres primeros; el de texto con la suya.
  for (const i of [0, 1, 2]) await expect(msgs.nth(i)).toHaveClass(/\bis-bare\b/);
  await expect(msgs.nth(3)).not.toHaveClass(/\bis-bare\b/);
  const one = await fontPx(msgs.nth(0).locator('.wa-text'));
  const three = await fontPx(msgs.nth(2).locator('.wa-text'));
  const text = await fontPx(msgs.nth(3).locator('.wa-text'));
  expect(one, 'uno solo más grande que tres').toBeGreaterThan(three);
  expect(three, 'tres más grandes que el texto').toBeGreaterThan(text);
  const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(side, 'sin scroll de costado').toBeLessThanOrEqual(0);
}

test('Lines: solo emojis en tres tamaños, como WhatsApp', async ({ page, request }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Emoji ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: events(jid, p) } });
    expect(res.ok(), await res.text()).toBe(true);
    const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);

    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
      await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
      await checkSizes(page, page.locator('.gr-thread:visible').first());
    }
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: solo emojis en tres tamaños, como WhatsApp', async ({ page, request }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: events(jid, p) } });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
    await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'domcontentloaded' });
    const thread = page.locator('.ib-wa-thread');
    const row = page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`);
    // En el teléfono la lista puede quedar adelante: se abre el chat desde su fila.
    await expect(page.locator(`.ib-wa-thread:visible, [data-testid="inbox-row"][data-thread-id="${threadId}"]:visible`).first()).toBeVisible({ timeout: 90_000 });
    if (!(await thread.isVisible())) await row.click();
    await checkSizes(page, thread);
  }
});
