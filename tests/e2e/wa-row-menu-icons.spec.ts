import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * El menú de la fila de un chat (clic derecho), con un ícono en cada opción en Lines y en Inbox, como el ⋯ de la
 * cabecera y como WhatsApp Web. Antes el de Inbox era solo texto. Los íconos y los textos van alineados en columna,
 * el menú entra entero en la ventana, pasar el mouse no lo mueve y Esc lo cierra; a 1280 y a 390, sin scroll de
 * costado. Con el WhatsApp falso; nombres y textos inventados.
 */

test.describe.configure({ timeout: 240_000 });

ownWorkspace('wa-row-icons');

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
  providerMessageId: `ri-${uid()}`,
  body,
  timestamp: new Date().toISOString(),
});

/** Clic derecho en la fila: cada opción con su ícono, en columna, el menú entero en la ventana y estable. */
async function checkRowMenu(page: Page, row: Locator) {
  const vp = page.viewportSize()!;
  await row.click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect.poll(async () => (await menu.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
  const items = menu.getByRole('menuitem');
  const n = await items.count();
  expect(n).toBeGreaterThan(5);
  const lefts: number[] = [];
  const textLefts: number[] = [];
  for (let i = 0; i < n; i++) {
    const item = items.nth(i);
    const key = await item.getAttribute('data-key');
    const icon = item.locator('svg').first();
    await expect(icon, `${key} sin ícono`).toBeVisible();
    lefts.push((await icon.boundingBox())!.x);
    textLefts.push(await item.evaluate((el) => {
      const range = document.createRange();
      const text = [...el.querySelectorAll('*'), el].flatMap((node) => [...node.childNodes]).find((c) => c.nodeType === Node.TEXT_NODE && c.textContent?.trim());
      if (!text) return -1;
      range.selectNodeContents(text);
      return range.getBoundingClientRect().left;
    }));
  }
  const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
  expect(spread(lefts), 'íconos en columna').toBeLessThanOrEqual(1);
  expect(Math.min(...textLefts)).toBeGreaterThan(0);
  expect(spread(textLefts), 'textos en columna').toBeLessThanOrEqual(1);
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
  await items.nth(1).hover();
  const after = (await menu.boundingBox())!;
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(after[k] - box[k]), k).toBeLessThan(0.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
}

test('Lines: el menú de la fila con un ícono en cada opción', async ({ page, request }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Iconos ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Iconos Lines ${uid()}`, 'hola, ¿me pasás el presupuesto?')] } });
    expect(res.ok(), await res.text()).toBe(true);
    const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
      await page.goto('/en/app/lines/inbox', { waitUntil: 'domcontentloaded' });
      const row = page.locator(`[data-testid="chat-row"][data-chat-id="${chatId}"]`);
      await expect(row).toBeVisible({ timeout: 60_000 });
      await checkRowMenu(page, row);
    }
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: el menú de la fila con un ícono en cada opción', async ({ page, request }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [msg(jid, p, `Iconos Inbox ${uid()}`, 'buenas, ¿tienen stock?')] } });
  expect(res.ok(), await res.text()).toBe(true);
  const [thread] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
  const threadId = String(thread.id);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    const row = page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`);
    await expect(row).toBeVisible({ timeout: 60_000 });
    await checkRowMenu(page, row);
  }
});
