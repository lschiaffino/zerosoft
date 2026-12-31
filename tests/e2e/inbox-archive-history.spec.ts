import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Historial de archivado (lib/archive-events.ts) en Inbox: archivar un chat con E y verlo en Archivados › Historial
 * de archivado, con el origen y el estado del pedido a WhatsApp. Esc cierra, y en el teléfono no hay scroll de costado.
 * Con el WhatsApp falso; nombres y números inventados.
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
const phone = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

async function linkWhatsapp(request: APIRequestContext): Promise<{ id: string; secret: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  return { id: String(row.id), secret: String(row.webhook_secret) };
}

async function inbound(request: APIRequestContext, acc: { id: string; secret: string }, name: string) {
  const p = phone();
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, {
    data: {
      events: [
        { type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `in-${uid()}`, body: 'Hola', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(res.ok()).toBe(true);
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

test('archivar con E y verlo en el historial de archivado', async ({ page, request }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const acc = await linkWhatsapp(request);
  const name = `Historia ${uid()}`;
  await inbound(request, acc, name);
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const row = page.locator('.ib-item', { hasText: name });
  await expect(row).toBeVisible();
  await row.locator('.ib-row-btn').click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('e');
  await expect(row).toHaveCount(0);

  await page.getByTestId('inbox-archived-entry').click();
  await page.getByTestId('inbox-archive-history-entry').click();
  const dialog = page.getByTestId('inbox-archive-history-dialog');
  await expect(dialog.getByRole('heading', { name: 'Archive history' })).toBeVisible();
  const entry = dialog.getByTestId('inbox-archive-history-row').filter({ hasText: name });
  await expect(entry).toBeVisible();
  await expect(entry).toContainText('Archived');
  await expect(entry).toContainText('Here');

  // Filtrar por "Teléfono": no está (se archivó acá).
  await dialog.getByTestId('inbox-archive-history-source').selectOption('phone');
  await expect(entry).toHaveCount(0);
  await dialog.getByTestId('inbox-archive-history-source').selectOption('');
  await expect(dialog.getByTestId('inbox-archive-history-row').filter({ hasText: name })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('heading', { name: 'Archive history' })).toBeHidden();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('en el teléfono el historial no se corre de costado', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const acc = await linkWhatsapp(request);
  const name = `Historia larga ${uid()} con un nombre bastante largo para la fila del historial`;
  await inbound(request, acc, name);
  const [t] = await sql('SELECT id FROM inbox_threads WHERE title = ? LIMIT 1', [name]);
  const res = await request.post('/api/inbox/threads', { data: { ids: [String(t.id)], action: 'archive' } });
  expect(res.ok()).toBe(true);
  await page.goto('/en/app/inbox/v/archived', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-archive-history-entry').click();
  const dialog = page.getByTestId('inbox-archive-history-dialog');
  await expect(dialog.getByTestId('inbox-archive-history-row').filter({ hasText: name.slice(0, 20) })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const close = dialog.getByRole('button', { name: 'Close' });
  const box = (await close.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(40);
  expect(box.height).toBeGreaterThanOrEqual(40);
});
