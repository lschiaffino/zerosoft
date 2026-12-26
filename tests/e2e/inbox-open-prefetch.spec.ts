import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox: el pedido de una conversación sale al apretar su fila, antes de soltar el botón, como en Lines
 * (components/inbox/thread-prefetch.ts), y al abrirla no se pide otra vez. Con el WhatsApp falso (GROUPS_FAKE=1);
 * nombres y números inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const OPEN_MS = 90_000;

test.describe.configure({ timeout: 240_000 });

async function inboxChat(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  let hook = '';
  try {
    const rows = (await db.execute("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'")).rows as unknown as Array<Record<string, unknown>>;
    hook = `/api/inbox/webhook/${String(rows[0].id)}/${String(rows[0].webhook_secret)}`;
  } finally {
    db.close();
  }
  const name = `Xenia${uid()}`;
  const p = phone();
  const res = await request.post(hook, {
    data: { events: [{ type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `pf-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return name;
}

test('Inbox: apretar una fila ya pide la conversación, y abrirla no la pide de nuevo', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const name = await inboxChat(request);
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const row = page.locator('.ib-item', { hasText: name });
  await expect(row).toBeVisible({ timeout: OPEN_MS });
  const id = await row.getAttribute('data-thread');
  expect(id).toBeTruthy();
  // Leída de antemano: abrirla no dispara el "marcar leída" (que avisa en vivo y haría releer la conversación).
  expect((await request.post('/api/inbox/threads', { data: { ids: [id], action: 'read' } })).ok()).toBe(true);
  await expect(row).not.toHaveClass(/is-unread/, { timeout: 20_000 });

  // Los pedidos de esta conversación sin ETag (abrirla; las relecturas de fondo llevan If-None-Match).
  const opens: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (req.method() === 'GET' && url.pathname === `/api/inbox/threads/${id}` && !req.headers()['if-none-match']) opens.push(url.pathname + url.search);
  });

  const box = (await row.locator('.ib-row-btn').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const asked = page.waitForRequest((req) => new URL(req.url()).pathname === `/api/inbox/threads/${id}`, { timeout: 10_000 });
  await page.mouse.down();
  // Con el botón todavía apretado, el pedido ya salió.
  await asked;
  await expect(page.locator('.ib-wa-thread')).toHaveCount(0);
  await page.mouse.up();

  await expect(page.locator('.ib-wa-thread .wa-composer textarea').first()).toBeVisible({ timeout: OPEN_MS });
  await expect(page.locator('.ib-wa-thread .gr-msg-in', { hasText: 'hola' })).toBeVisible();
  // Un solo pedido para abrirla: el adelantado.
  expect(opens).toEqual([`/api/inbox/threads/${id}`]);
});
