import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lines e Inbox: lo que se lee en el teléfono queda leído acá sin recargar, como entre el teléfono y WhatsApp Web
 * (lib/wa-phone-read.ts). Con el WhatsApp falso (GROUPS_FAKE=1): el recibo de lectura de un mensaje recibido y el
 * "marcar como leído / no leído" llegan por el webhook, igual que con el servidor real. Nombres y números inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const OPEN_MS = 90_000;
/** El aviso en vivo por consulta (cada 3 s) y la relectura de la lista. */
const LIVE_MS = 20_000;

test.describe.configure({ timeout: 240_000 });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function post(request: APIRequestContext, hook: string, events: Array<Record<string, unknown>>) {
  const res = await request.post(hook, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
}

const message = (p: string, name: string, id: string, body: string, secondsAgo: number) => ({
  type: 'message',
  chatId: `${p}@s.whatsapp.net`,
  isGroup: false,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: id,
  body,
  timestamp: new Date(Date.now() - secondsAgo * 1000).toISOString(),
});

async function linesHook(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Leído ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return new URL(info.webhookUrl).pathname;
}

async function inboxHook(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const rows = (await db.execute("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'")).rows as unknown as Array<Record<string, unknown>>;
    return `/api/inbox/webhook/${String(rows[0].id)}/${String(rows[0].webhook_secret)}`;
  } finally {
    db.close();
  }
}

test('Lines: leer el chat en el teléfono le saca el globito de no leídos, sin recargar', async ({ page, request }) => {
  const errors = watchErrors(page);
  const hook = await linesHook(request);
  const name = `Rita${uid()}`;
  const p = phone();
  const [m1, m2, m3] = [`pr-${uid()}`, `pr-${uid()}`, `pr-${uid()}`];
  await post(request, hook, [message(p, name, m1, 'hola', 30), message(p, name, m2, 'estás?', 20)]);

  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  const row = page.locator('.gr-row', { hasText: name });
  await expect(row.getByTestId('row-unread')).toHaveText('2', { timeout: OPEN_MS });

  // El teléfono abrió el chat: WhatsApp manda el "leído" de cada mensaje recibido.
  await post(request, hook, [
    { type: 'status', providerMessageId: m1, status: 'read' },
    { type: 'status', providerMessageId: m2, status: 'read' },
  ]);
  await expect(row.getByTestId('row-unread')).toHaveCount(0, { timeout: LIVE_MS });
  await expect(row).not.toHaveClass(/is-unread/);

  // Llega otro: vuelve a contar desde ahí (uno, no tres).
  await post(request, hook, [message(p, name, m3, 'te mando el pedido', 0)]);
  await expect(row.getByTestId('row-unread')).toHaveText('1', { timeout: LIVE_MS });

  // "Marcar como leído" en el teléfono, y después "marcar como no leído": el punto de WhatsApp.
  await post(request, hook, [{ type: 'read', chatId: `${p}@s.whatsapp.net`, read: true }]);
  await expect(row.getByTestId('row-unread')).toHaveCount(0, { timeout: LIVE_MS });
  await post(request, hook, [{ type: 'read', chatId: `${p}@s.whatsapp.net`, read: false }]);
  await expect(row.getByRole('img', { name: 'Marked as unread' })).toBeVisible({ timeout: LIVE_MS });

  // Guardado de verdad: al recargar sigue igual.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('.gr-row', { hasText: name }).getByRole('img', { name: 'Marked as unread' })).toBeVisible({ timeout: OPEN_MS });
  expect(errors).toEqual([]);
});

test('Inbox: leer el chat en el teléfono lo deja leído, sin recargar', async ({ page, request }) => {
  const errors = watchErrors(page);
  const hook = await inboxHook(request);
  const name = `Saúl${uid()}`;
  const p = phone();
  const [m1, m2, m3] = [`pr-${uid()}`, `pr-${uid()}`, `pr-${uid()}`];
  await post(request, hook, [message(p, name, m1, 'hola', 30), message(p, name, m2, 'estás?', 20)]);

  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const row = page.locator('.ib-item', { hasText: name });
  await expect(row).toHaveClass(/is-unread/, { timeout: OPEN_MS });

  await post(request, hook, [
    { type: 'status', providerMessageId: m1, status: 'read' },
    { type: 'status', providerMessageId: m2, status: 'read' },
  ]);
  await expect(row).not.toHaveClass(/is-unread/, { timeout: LIVE_MS });

  await post(request, hook, [message(p, name, m3, 'te mando el pedido', 0)]);
  await expect(row).toHaveClass(/is-unread/, { timeout: LIVE_MS });

  await post(request, hook, [{ type: 'read', chatId: `${p}@s.whatsapp.net`, read: true }]);
  await expect(row).not.toHaveClass(/is-unread/, { timeout: LIVE_MS });
  await post(request, hook, [{ type: 'read', chatId: `${p}@s.whatsapp.net`, read: false }]);
  await expect(row).toHaveClass(/is-unread/, { timeout: LIVE_MS });

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('.ib-item', { hasText: name })).toHaveClass(/is-unread/, { timeout: OPEN_MS });
  expect(errors).toEqual([]);
});
