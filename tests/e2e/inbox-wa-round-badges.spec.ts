import { expect, test, type APIRequestContext, type Locator } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * El contador de no leídos de la lista es redondo como en WhatsApp Web, en Lines y en Inbox por igual. En Inbox era
 * un cuadrado con las esquinas apenas redondeadas, distinto de Lines. El aspecto Retro sigue cuadrado en los dos.
 * Cuenta propia, datos inventados.
 */

const email = ownWorkspace('inbox-wa-round-badges');

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function inbound(request: APIRequestContext, path: string) {
  const who = phone();
  const res = await request.post(path, {
    data: {
      events: [
        { type: 'message', chatId: `${who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: who, senderName: `RB ${uid()}`, providerMessageId: `rb-${uid()}`, body: 'Hello', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return who;
}

/** Radio de la esquina y alto del contador, en px. */
const shape = (badge: Locator) =>
  badge.evaluate((el) => ({ radius: parseFloat(getComputedStyle(el).borderTopLeftRadius), height: el.getBoundingClientRect().height }));

test('el contador de no leídos es redondo en Lines e Inbox, y cuadrado en Retro', async ({ page, request }) => {
  test.setTimeout(360_000);
  // Lines: una línea falsa con un chat sin leer.
  const line = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `RB ${uid()}` } });
  expect(line.ok(), await line.text()).toBe(true);
  const { id: numberId } = (await line.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  await inbound(request, new URL(webhookUrl).pathname);
  let chatId = '';
  await expect.poll(async () => (chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ?', [numberId]))[0]?.id ?? ''))).not.toBe('');

  // Inbox: el WhatsApp vinculado con un chat sin leer.
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const handle = await inbound(request, `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`);
  let threadId = '';
  await expect
    .poll(async () => (threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [String(acc.id), handle]))[0]?.id ?? '')))
    .not.toBe('');

  await page.setViewportSize({ width: 1280, height: 800 });
  const linesBadge = () => page.locator(`[data-testid="chat-row"][data-chat-id="${chatId}"]`).getByTestId('row-unread');
  const inboxBadge = () => page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`).getByTestId('row-unread');

  try {
    for (const look of ['current', 'retro'] as const) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);

      await page.goto('/en/app/lines/inbox');
      await expect(linesBadge()).toBeVisible({ timeout: 60_000 });
      const lines = await shape(linesBadge());

      await page.goto('/en/app/inbox');
      await expect(inboxBadge()).toBeVisible({ timeout: 60_000 });
      const inbox = await shape(inboxBadge());

      if (look === 'current') {
        // Un solo dígito: un círculo (el radio es la mitad del alto), igual que en Lines.
        expect(inbox.radius, 'Inbox').toBeGreaterThanOrEqual(inbox.height / 2 - 0.5);
        expect(lines.radius, 'Lines').toBeGreaterThanOrEqual(lines.height / 2 - 0.5);
      } else {
        expect(inbox.radius, 'Inbox Retro').toBe(0);
        expect(lines.radius, 'Lines Retro').toBe(0);
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
