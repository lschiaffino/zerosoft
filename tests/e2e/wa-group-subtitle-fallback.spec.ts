import { expect, test } from '@playwright/test';
import en from '../../messages/en/inboxWa.json';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox: debajo del nombre de un grupo que acaba de llegar, antes de que WhatsApp mande la lista de miembros, van
 * quienes escribieron ("Ana, Beto") como en Lines, y nunca "info del contacto", que es de un chat 1 a 1. 1280 y 390,
 * sin scroll lateral. Cuenta propia, nombres y números inventados.
 */

const email = ownWorkspace('wa-group-subtitle-fallback');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

test('Inbox: un grupo sin la lista de miembros nombra a quienes escribieron', async ({ page, request }) => {
  test.setTimeout(180_000);
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const tag = uid();
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const base = { type: 'message', chatId: gid, isGroup: true, chatName: `Fallback ${tag}`, fromMe: false, timestamp: new Date().toISOString() };
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, {
    data: {
      events: [
        { ...base, senderPhone: phone(), senderName: `Ana ${tag}`, providerMessageId: `f1-${tag}`, body: 'hello' },
        { ...base, senderPhone: phone(), senderName: `Beto ${tag}`, providerMessageId: `f2-${tag}`, body: 'bye' },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  let threadId = '';
  await expect.poll(async () => (threadId = String((await sql("SELECT id FROM inbox_threads WHERE account_id = ? AND kind = 'group'", [String(acc.id)]))[0]?.id ?? ''))).not.toBe('');
  // Sin la lista de miembros de WhatsApp: es el caso que se prueba.
  await sql("UPDATE inbox_threads SET info = json_remove(COALESCE(NULLIF(info, ''), '{}'), '$.participants') WHERE id = ?", [threadId]);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
    await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'load' });
    const sub = page.locator('.ib-wa-thread').getByTestId('wa-head-sub');
    await expect(sub).toContainText(`Ana ${tag}`, { timeout: 60_000 });
    await expect(sub).toContainText(`Beto ${tag}`);
    // El más reciente primero, como lo deja la lista.
    expect(((await sub.textContent()) ?? '').split(', ')[0]).toBe(`Beto ${tag}`);
    await expect(sub).not.toContainText(en.clickInfo);
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  }
});
