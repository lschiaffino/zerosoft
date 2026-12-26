import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox con el WhatsApp falso (GROUPS_FAKE=1): fijar un mensaje como en
 * WhatsApp (y como Lines). El menú del mensaje tiene Fijar; arriba del chat
 * aparece la franja de fijados, que lleva al mensaje y lo desfija. En 390 la
 * franja entra sin scroll lateral. Nombres y números inventados.
 */

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}${Math.floor(Math.random() * 10)}`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function linkWhatsapp(request: APIRequestContext): Promise<{ id: string; secret: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  return { id: String(row.id), secret: String(row.webhook_secret) };
}

for (const size of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`Inbox: fijar y desfijar un mensaje (${size.name})`, async ({ page, request }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: size.width, height: size.height });
    const errors = watchErrors(page);
    const acc = await linkWhatsapp(request);
    const send = async (list: unknown[]) => expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, { data: { events: list } })).ok()).toBe(true);
    const tag = uid();
    const ana = phone();
    const who = `Ana ${tag}`;
    const ev = (body: string) => ({ type: 'message', chatId: `${ana}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: ana, senderName: who, providerMessageId: `e2e-${uid()}`, body, timestamp: new Date().toISOString() });
    await send([ev(`la dirección ${tag}`), ev(`a las 9 ${tag}`)]);

    await request.get('/api/inbox/threads/ibt_warmup');
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await page.locator('.ib-item', { hasText: who }).locator('.ib-row-btn').click();
    const thread = page.locator('.ib-wa-thread');
    await expect(thread.getByRole('heading', { level: 2, name: who })).toBeVisible({ timeout: 45_000 });
    const bubble = thread.locator('.gr-msg', { hasText: `la dirección ${tag}` });
    await expect(bubble).toBeVisible();

    if (size.width >= 1000) {
      // Menú del mensaje (flecha al pasar): Fijar.
      await bubble.hover();
      await bubble.locator('.wa-chevron').click();
      await page.getByTestId('menu-pin').click();
      // Cuánto dura (7 días por defecto, como WhatsApp): wa-pin-duration.spec.ts lo prueba entero.
      await page.getByTestId('pin-confirm').click();
    } else {
      // En el teléfono el menú es el del toque largo (probado en otros specs): se fija por la API.
      const [m] = await sql('SELECT id FROM inbox_messages WHERE body = ?', [`la dirección ${tag}`]);
      expect((await request.patch(`/api/inbox/messages/${m.id}`, { data: { action: 'pin' } })).ok()).toBe(true);
    }
    const bar = thread.getByTestId('pinned-bar');
    await expect(bar.getByTestId('pinned-row')).toHaveCount(1, { timeout: 15_000 });
    const [row] = await sql('SELECT pinned_at FROM inbox_messages WHERE body = ?', [`la dirección ${tag}`]);
    expect(String(row.pinned_at ?? '')).toMatch(/^\d{4}-/);

    // La franja entra sin scroll lateral y lleva al mensaje.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await bar.getByTestId('pinned-row').locator('button').first().click();
    await expect(bubble).toBeInViewport();

    // × desfija.
    await bar.getByTestId('pinned-unpin').click();
    await expect(thread.getByTestId('pinned-bar')).toHaveCount(0, { timeout: 15_000 });
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

/**
 * Un pin hecho en el teléfono (o por otra persona del chat) llega por el webhook como `{ type: 'pin' }` (Evolution:
 * pinInChatMessage) y aparece en la franja del chat abierto sin volver a abrirlo; desfijarlo en el teléfono la saca.
 */
test('Inbox: un pin hecho en el teléfono llega a la franja del chat abierto', async ({ page, request }) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  const acc = await linkWhatsapp(request);
  const send = async (list: unknown[]) => expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, { data: { events: list } })).ok()).toBe(true);
  const tag = uid();
  const ana = phone();
  const who = `Ana ${tag}`;
  const chatId = `${ana}@s.whatsapp.net`;
  const mid = `e2e-${uid()}`;
  await send([{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: ana, senderName: who, providerMessageId: mid, body: `el código ${tag}`, timestamp: new Date().toISOString() }]);

  await request.get('/api/inbox/threads/ibt_warmup');
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: who }).locator('.ib-row-btn').click();
  const thread = page.locator('.ib-wa-thread');
  await expect(thread.getByRole('heading', { level: 2, name: who })).toBeVisible({ timeout: 45_000 });
  await expect(thread.getByTestId('pinned-bar')).toHaveCount(0);

  await send([{ type: 'pin', chatId, providerMessageId: mid, pinned: true, at: new Date().toISOString() }]);
  await expect(thread.getByTestId('pinned-bar').getByTestId('pinned-row')).toHaveCount(1, { timeout: 30_000 });
  await send([{ type: 'pin', chatId, providerMessageId: mid, pinned: false }]);
  await expect(thread.getByTestId('pinned-bar')).toHaveCount(0, { timeout: 30_000 });
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Lines: un pin hecho en el teléfono llega a la franja del chat abierto', async ({ page, request }) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  const tag = uid();
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Pins ${tag}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 15_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const send = async (list: unknown[]) => {
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: list } });
    expect(res.ok(), await res.text()).toBe(true);
  };
  const ana = phone();
  const chatId = `${ana}@c.us`;
  const mid = `e2e-${uid()}`;
  await send([{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: ana, senderName: `Ana ${tag}`, providerMessageId: mid, body: `el código ${tag}`, timestamp: new Date().toISOString() }]);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [id, chatId]);
  expect(chat, 'chat de Lines').toBeTruthy();

  const url = `/en/app/lines/inbox/${String(chat.id)}`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await expect(async () => {
    if (!(await page.locator('.gr-thread-head').isVisible())) await page.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.gr-msg', { hasText: `el código ${tag}` })).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
  await expect(page.getByTestId('pinned-bar')).toHaveCount(0);

  await send([{ type: 'pin', chatId, providerMessageId: mid, pinned: true, at: new Date().toISOString() }]);
  await expect(page.getByTestId('pinned-bar').getByTestId('pinned-row')).toHaveCount(1, { timeout: 30_000 });
  await send([{ type: 'pin', chatId, providerMessageId: mid, pinned: false }]);
  await expect(page.getByTestId('pinned-bar')).toHaveCount(0, { timeout: 30_000 });
  expect(errors, errors.join('\n')).toEqual([]);
});
