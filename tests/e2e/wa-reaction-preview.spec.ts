import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * La última reacción en la fila de la lista, como WhatsApp, en Lines y en Inbox por igual: cuando alguien reacciona
 * a un mensaje, la fila muestra la reacción en lugar del último mensaje; sacarla la saca, y un mensaje nuevo la tapa.
 * Cuenta propia, datos inventados, sin depender del texto visible (solo de que el emoji aparezca en la fila).
 */

const email = ownWorkspace('wa-reaction-preview');

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const EMOJI = '🎉';

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function post(request: APIRequestContext, path: string, events: unknown[]) {
  const res = await request.post(path, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Un chat 1:1 con un mensaje mío y la respuesta del contacto. Devuelve el teléfono y el id del mensaje mío. */
async function seedChat(request: APIRequestContext, path: string, suffix: string) {
  const who = phone();
  const mine = `rp-out-${uid()}`;
  const t0 = new Date(Date.now() - 60_000).toISOString();
  await post(request, path, [
    { type: 'message', chatId: `${who}${suffix}`, isGroup: false, fromMe: false, senderPhone: who, senderName: `RP ${uid()}`, providerMessageId: `rp-in-${uid()}`, body: 'Hello', timestamp: t0 },
    { type: 'message', chatId: `${who}${suffix}`, isGroup: false, fromMe: true, senderPhone: '', senderName: '', providerMessageId: mine, body: 'Your order is ready', timestamp: new Date(Date.now() - 30_000).toISOString() },
  ]);
  return { who, mine };
}

const reaction = (who: string, suffix: string, target: string, emoji: string) => ({
  type: 'reaction',
  chatId: `${who}${suffix}`,
  targetProviderMessageId: target,
  emoji,
  senderPhone: who,
  senderName: '',
  fromMe: false,
  at: new Date().toISOString(),
});

async function walk(page: Page, url: string, row: () => ReturnType<Page['locator']>, react: (emoji: string) => Promise<void>, message: () => Promise<void>) {
  await page.goto(url);
  await expect(row()).toBeVisible({ timeout: 60_000 });
  await expect(row().getByTestId('row-reaction')).toHaveCount(0);

  // Reacciona: la fila lo muestra en vivo, con el emoji.
  await react(EMOJI);
  await expect(row().getByTestId('row-reaction')).toContainText(EMOJI, { timeout: 30_000 });
  // Sigue igual al recargar (está guardado).
  await page.reload();
  await expect(row().getByTestId('row-reaction')).toContainText(EMOJI, { timeout: 60_000 });

  // La saca: vuelve el último mensaje.
  await react('');
  await expect(row().getByTestId('row-reaction')).toHaveCount(0, { timeout: 30_000 });

  // Reacciona otra vez y después llega un mensaje: el mensaje tapa la reacción.
  await react(EMOJI);
  await expect(row().getByTestId('row-reaction')).toBeVisible({ timeout: 30_000 });
  await message();
  await expect(row().getByTestId('row-reaction')).toHaveCount(0, { timeout: 30_000 });
}

test('Lines: la última reacción se ve en la fila de la lista', async ({ page, request }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });

  // Una línea falsa.
  const line = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `RP ${uid()}` } });
  expect(line.ok(), await line.text()).toBe(true);
  const { id: numberId } = (await line.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const linesPath = new URL(webhookUrl).pathname;
  const lines = await seedChat(request, linesPath, '@c.us');
  let chatId = '';
  await expect.poll(async () => (chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND phone = ?', [numberId, lines.who]))[0]?.id ?? ''))).not.toBe('');

  await walk(
    page,
    '/en/app/lines/inbox',
    () => page.locator(`[data-testid="chat-row"][data-chat-id="${chatId}"]`),
    (emoji) => post(request, linesPath, [reaction(lines.who, '@c.us', lines.mine, emoji)]),
    () =>
      post(request, linesPath, [
        { type: 'message', chatId: `${lines.who}@c.us`, isGroup: false, fromMe: false, senderPhone: lines.who, senderName: '', providerMessageId: `rp-in-${uid()}`, body: 'Thanks', timestamp: new Date(Date.now() + 1000).toISOString() },
      ]),
  );
  expect(errors).toEqual([]);
});

test('Inbox: la última reacción se ve en la fila de la lista', async ({ page, request }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });

  // El WhatsApp vinculado.
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const inboxPath = `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`;
  const inbox = await seedChat(request, inboxPath, '@s.whatsapp.net');
  let threadId = '';
  await expect
    .poll(async () => (threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [String(acc.id), inbox.who]))[0]?.id ?? '')))
    .not.toBe('');

  await walk(
    page,
    '/en/app/inbox',
    () => page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`),
    (emoji) => post(request, inboxPath, [reaction(inbox.who, '@s.whatsapp.net', inbox.mine, emoji)]),
    () =>
      post(request, inboxPath, [
        { type: 'message', chatId: `${inbox.who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: inbox.who, senderName: '', providerMessageId: `rp-in-${uid()}`, body: 'Thanks', timestamp: new Date(Date.now() + 1000).toISOString() },
      ]),
  );

  expect(errors).toEqual([]);
});
