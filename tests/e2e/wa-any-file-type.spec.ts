import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lines e Inbox: un documento de cualquier tipo, como en WhatsApp. Adjuntar un ".gs" (Google Apps Script) muestra la
 * tarjeta genérica de archivo en la vista previa (sin error de tipo), se manda con el WhatsApp falso y queda en el chat
 * como documento con su nombre y un tipo genérico; bajarlo es siempre una descarga application/octet-stream. A 1280 y
 * a 390 (sin scroll lateral). Nombres y números inventados; con E2E_SHOTS_DIR guarda capturas.
 */

test.describe.configure({ timeout: 180_000 });

const SHOTS = process.env.E2E_SHOTS_DIR;
const OPEN_MS = 90_000;
const uid = () => Math.random().toString(36).slice(2, 8);
const SCRIPT = Buffer.from('function main() {\n  return 1;\n}\n');

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

/** Adjunta el .gs por el input de documentos del menú de adjuntar (el mismo en Lines e Inbox) y lo manda. */
async function attachAndSend(page: Page, scope: string, name: string) {
  await page.locator(`${scope} input[data-attach="doc"]`).first().setInputFiles({ name, mimeType: '', buffer: SCRIPT });
  const preview = page.getByTestId('attach-preview');
  await expect(preview).toBeVisible();
  // La tarjeta genérica de archivo, con el nombre y sin error.
  const card = preview.getByTestId('attach-doc');
  await expect(card).toBeVisible();
  await expect(card).toContainText(name);
  await expect(preview.locator('.wa-attach-err')).toHaveCount(0);
  const send = page.getByTestId('attach-send');
  await expect(send).toBeEnabled({ timeout: 30_000 });
  await noSideScroll(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/any-file-${scope.replace(/\W/g, '')}-${page.viewportSize()?.width}-preview.png` });
  await send.click();
  await expect(preview).toHaveCount(0);
}

// ---------------------------------------------------------------- Lines

async function linesChat(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Any ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const chatId = `1555000${Math.floor(1000 + Math.random() * 8999)}@c.us`;
  const name = `Script${uid()}`;
  const res = await request.post(new URL(webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `af-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return name;
}

async function linesFlow(page: Page, request: APIRequestContext) {
  const name = await linesChat(request);
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.locator('.gr-row', { hasText: name }).click({ timeout: OPEN_MS });
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: OPEN_MS });
  const file = `something-${uid()}.gs`;
  await attachAndSend(page, '', file);
  const doc = page.getByTestId('wa-message').filter({ has: page.getByTestId('wa-doc') }).filter({ hasText: file });
  await expect(doc).toBeVisible({ timeout: 30_000 });
  await expect(doc.locator('.wa-doc-icon b')).toHaveText('GS');
  await expect.poll(async () => (await sql('SELECT status, media_type FROM groups_messages WHERE media_name = ?', [file]))[0] ?? null, { timeout: 30_000 }).toMatchObject({
    status: 'sent',
    media_type: 'application/octet-stream',
  });
  // Bajarlo por la ruta del chat (la burbuja recién mandada todavía apunta a la copia local blob:): siempre descarga.
  const [{ id }] = await sql('SELECT id FROM groups_messages WHERE media_name = ?', [file]);
  const res = await page.request.get(`/api/groups/media/${String(id)}`);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('application/octet-stream');
  expect(res.headers()['content-disposition']).toMatch(/^attachment;/);
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
  expect(Buffer.from(await res.body())).toEqual(SCRIPT);
  await noSideScroll(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/any-file-lines-${page.viewportSize()?.width}-sent.png` });
}

// ---------------------------------------------------------------- Inbox

async function inboxChat(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const name = `Script ${uid()}`;
  const chatId = `1555000${Math.floor(1000 + Math.random() * 8999)}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${row.id}/${row.webhook_secret}`, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `af-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok()).toBe(true);
  return name;
}

async function inboxFlow(page: Page, request: APIRequestContext) {
  const name = await inboxChat(request);
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click({ timeout: OPEN_MS });
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: OPEN_MS });
  const file = `something-${uid()}.gs`;
  await attachAndSend(page, '.ib-wa-attach', file);
  const doc = page.getByTestId('wa-message').filter({ hasText: file });
  await expect(doc).toBeVisible({ timeout: 30_000 });
  await expect(doc.locator('[data-testid="wa-doc"], [data-testid="wa-doc-retry"]').first()).toBeVisible();
  await expect(page.locator('[data-testid="wa-message"][data-unsent="true"]')).toHaveCount(0, { timeout: 30_000 });
  await expect
    .poll(async () => (await sql("SELECT media_type, meta FROM inbox_messages WHERE media_name = ?", [file]))[0] ?? null, { timeout: 30_000 })
    .toMatchObject({ media_type: 'document' });
  const [row] = await sql('SELECT meta FROM inbox_messages WHERE media_name = ?', [file]);
  expect(JSON.parse(String(row.meta))).toMatchObject({ mime: 'application/octet-stream' });
  await noSideScroll(page);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/any-file-inbox-${page.viewportSize()?.width}-sent.png` });
}

test.describe('cualquier tipo de archivo a 1280', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('Lines: un .gs se adjunta con la tarjeta genérica, sale como documento y se baja como descarga', async ({ page, request }) => {
    await linesFlow(page, request);
  });
  test('Inbox: un .gs se adjunta con la tarjeta genérica y sale como documento', async ({ page, request }) => {
    await inboxFlow(page, request);
  });
});

test.describe('cualquier tipo de archivo a 390', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('Lines: un .gs se adjunta y sale, sin scroll lateral', async ({ page, request }) => {
    await linesFlow(page, request);
  });
  test('Inbox: un .gs se adjunta y sale, sin scroll lateral', async ({ page, request }) => {
    await inboxFlow(page, request);
  });
});
