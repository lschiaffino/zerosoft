import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Como WhatsApp: una respuesta tuya desde el teléfono deja el chat leído. Sin globito en la lista y sin
 * "N mensajes no leídos" arriba de lo que ya contestaste. Lines y su par Inbox, con el WhatsApp falso.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

type Ev = Record<string, unknown>;

/** Dos mensajes que llegan y, un minuto después, la respuesta desde el teléfono (fromMe). */
function conversation(chatId: string, name: string, tag: string): [Ev[], Ev[]] {
  const p = chatId.replace(/@.*/, '');
  const t0 = Date.now() - 10 * 60_000;
  const at = (min: number) => new Date(t0 + min * 60_000).toISOString();
  const base = { type: 'message', chatId, isGroup: false };
  return [
    [
      { ...base, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `in1-${tag}`, body: 'hola', timestamp: at(0) },
      { ...base, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `in2-${tag}`, body: 'una pregunta', timestamp: at(1) },
    ],
    [{ ...base, fromMe: true, senderPhone: '', senderName: '', providerMessageId: `out-${tag}`, body: 'respuesta', status: 'sent', timestamp: at(2) }],
  ];
}

async function linesWebhook(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Leído ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return new URL(webhookUrl).pathname;
}

async function inboxWebhook(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const [row] = (await db.execute("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'")).rows;
    return `/api/inbox/webhook/${String(row.id)}/${String(row.webhook_secret)}`;
  } finally {
    db.close();
  }
}

async function post(request: APIRequestContext, path: string, events: Ev[]) {
  const res = await request.post(path, { data: { events } });
  expect(res.ok()).toBe(true);
}

test('Lines: responder desde el teléfono deja el chat leído, como WhatsApp', async ({ page, request }) => {
  const errors = watchErrors(page);
  const hook = await linesWebhook(request);
  const name = `Leído ${uid()}`;
  const [incoming, reply] = conversation(`${phone()}@s.whatsapp.net`, name, uid());
  await post(request, hook, incoming);

  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  const row = page.getByRole('link', { name: new RegExp(name) }).first();
  await expect(row.getByTestId('row-unread')).toHaveText('2');

  await post(request, hook, reply);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(row).toBeVisible();
  await expect(row.getByTestId('row-unread')).toHaveCount(0);
  await row.click();
  await expect(page.locator('.gr-msg-out').first()).toBeVisible();
  await expect(page.locator('#wa-unread')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox: responder desde el teléfono deja el chat leído, igual que Lines', async ({ page, request }) => {
  const errors = watchErrors(page);
  const hook = await inboxWebhook(request);
  const name = `Leído ${uid()}`;
  const [incoming, reply] = conversation(`${phone()}@s.whatsapp.net`, name, uid());
  await post(request, hook, incoming);

  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const row = page.locator('.ib-item', { hasText: name });
  await expect(row.getByTestId('row-unread')).toHaveText('2');

  await post(request, hook, reply);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(row).toBeVisible();
  await expect(row.getByTestId('row-unread')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});
