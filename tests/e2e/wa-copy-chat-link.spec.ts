import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Copiar link al chat" (como Front y Missive), en Lines y en Inbox: en el menú de la fila (clic derecho) y en el ⋯
 * de la cabecera. El link copiado abre ese chat. Con el WhatsApp falso, a 1280 y a 390, sin scroll de costado; el
 * menú cierra con Esc y tocando afuera. Nombres y textos inventados.
 */

test.describe.configure({ timeout: 240_000 });
test.skip(({ browserName }) => browserName !== 'chromium', 'Leer el portapapeles solo en Chromium');

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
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
  providerMessageId: `l-${uid()}`,
  body,
  timestamp: new Date().toISOString(),
});

/** Abre el menú, prueba Esc y clic afuera, elige Copiar link y devuelve lo que quedó en el portapapeles. */
async function copyFrom(page: Page, openMenu: () => Promise<void>): Promise<string> {
  // Los dos menús (components/groups/wa/Menu.tsx y components/ui/ContextMenu.tsx) marcan cada ítem con data-key.
  const item = page.locator('[role="menuitem"][data-key="copyLink"]');
  await openMenu();
  await expect(item).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(item).toBeHidden();
  // Clic afuera, en la computadora (en el teléfono, abajo a la izquierda hay otro chat: lo abriría).
  if ((page.viewportSize()?.width ?? 0) >= 1000) {
    await openMenu();
    await expect(item).toBeVisible();
    await page.mouse.click(5, (page.viewportSize()?.height ?? 800) - 5);
    await expect(item).toBeHidden();
  }
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await openMenu();
  await item.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).not.toBe('');
  return page.evaluate(() => navigator.clipboard.readText());
}

const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

test('Lines: copiar link al chat desde la fila y la cabecera', async ({ page, request, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Link ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect
      .poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
      .toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };

    for (const width of [1280, 390]) {
      const tag = uid();
      const p = phone();
      const jid = `${p}@s.whatsapp.net`;
      const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Link Prueba ${tag}`, `hola ${tag}`)] } });
      expect(res.ok(), await res.text()).toBe(true);
      const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);
      const want = `${new URL(baseURL!).origin}/en/app/lines/inbox/${chatId}`;

      await page.setViewportSize({ width, height: 860 });
      await page.goto('/en/app/lines/inbox', { waitUntil: 'domcontentloaded' });
      const row = page.locator(`[data-testid="chat-row"][data-chat-id="${chatId}"]`);
      await expect(row).toBeVisible({ timeout: 60_000 });
      expect(await copyFrom(page, () => row.click({ button: 'right' }))).toBe(want);
      await noSideScroll(page);

      // El link abre el chat; y desde su ⋯ se copia el mismo.
      await page.goto(want, { waitUntil: 'domcontentloaded' });
      const head = page.locator('.wa-head').getByRole('button', { name: 'More chat actions', exact: true });
      await expect(head).toBeVisible({ timeout: 60_000 });
      await expect(page).toHaveURL(new RegExp(`/app/lines/inbox/${chatId}`));
      expect(await copyFrom(page, () => head.click())).toBe(want);
      await noSideScroll(page);
    }
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: copiar link al chat desde la fila y la cabecera', async ({ page, request, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);

  for (const width of [1280, 390]) {
    const tag = uid();
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [msg(jid, p, `Link Inbox ${tag}`, `hola ${tag}`)] } });
    expect(res.ok(), await res.text()).toBe(true);
    const [thread] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id LIKE ?', [String(acc.id), `%${p}%`]);
    const threadId = String(thread.id);
    const want = `${new URL(baseURL!).origin}/en/app/inbox?t=${threadId}`;

    await page.setViewportSize({ width, height: 860 });
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    const row = page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`);
    await expect(row).toBeVisible({ timeout: 60_000 });
    expect(await copyFrom(page, () => row.click({ button: 'right' }))).toBe(want);
    await noSideScroll(page);

    await page.goto(want, { waitUntil: 'networkidle' });
    const head = page.locator('.ib-wa-thread .wa-head').getByRole('button', { name: 'More actions', exact: true });
    await expect(head).toBeVisible({ timeout: 60_000 });
    expect(await copyFrom(page, () => head.click())).toBe(want);
    await noSideScroll(page);
  }
});
