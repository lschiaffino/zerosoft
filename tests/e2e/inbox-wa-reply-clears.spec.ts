import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Responder citando en Inbox, con WhatsApp lento: Enter vacía el campo y saca la cita al instante, la burbuja aparece
 * ya con el reloj y su cita, y lo que se escribe después es un mensaje nuevo (antes el texto quedaba en el campo hasta
 * que contestaba el servidor, Enter no hacía nada y lo escrito se sumaba al mensaje anterior). Con el WhatsApp falso.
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

async function linkWhatsapp(request: APIRequestContext): Promise<{ id: string; secret: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  return { id: String(row.id), secret: String(row.webhook_secret) };
}

test('responder con WhatsApp lento: el campo queda libre ya y lo siguiente es otro mensaje', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const acc = await linkWhatsapp(request);
  const phone = `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}3`;
  const name = `Rita ${uid()}`;
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, {
    data: {
      events: [
        { type: 'message', chatId: `${phone}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: phone, senderName: name, providerMessageId: `in-${uid()}`, body: '¿A qué hora llegás?', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(res.ok()).toBe(true);

  // Cada envío tarda 3 s en contestar (WhatsApp lento).
  await page.route('**/api/inbox/threads/*/messages', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });

  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click();
  const thread = page.locator('.ib-wa-thread');
  const incoming = thread.locator('.gr-msg-in', { hasText: '¿A qué hora llegás?' });
  await incoming.hover();
  await incoming.locator('.wa-chevron').click();
  await page.getByTestId('menu-reply').click();
  await expect(thread.locator('.wa-replying .gr-quote')).toContainText('¿A qué hora llegás?');

  const field = page.getByRole('textbox', { name: 'Message' });
  await field.fill('A las 9');
  await field.press('Enter');
  // Al instante (antes de que conteste el servidor): campo vacío, sin la barra de la cita, burbuja con reloj y cita.
  await expect(field).toHaveValue('', { timeout: 1000 });
  await expect(thread.locator('.wa-replying')).toHaveCount(0, { timeout: 1000 });
  const first = thread.locator('.gr-msg-out', { hasText: 'A las 9' });
  await expect(first).toBeVisible({ timeout: 1000 });
  await expect(first.locator('.gr-quote')).toContainText('¿A qué hora llegás?');
  await expect(first.locator('.wa-ticks')).toBeVisible();

  // Lo que se escribe mientras sale el primero es otro mensaje, y Enter lo manda también.
  await field.pressSequentially('y llevo el postre');
  await field.press('Enter');
  await expect(field).toHaveValue('', { timeout: 1000 });
  await expect(thread.locator('.gr-msg-out', { hasText: 'y llevo el postre' })).toBeVisible({ timeout: 1000 });

  // Cuando salen: dos mensajes separados, el primero con su cita, y el borrador vacío.
  await expect.poll(async () => (await sql("SELECT body FROM inbox_messages WHERE from_me = 1 AND body IN ('A las 9', 'y llevo el postre')")).length, { timeout: 15_000 }).toBe(2);
  await expect(thread.locator('.gr-msg-out', { hasText: 'A las 9y llevo' })).toHaveCount(0);
  await expect(field).toHaveValue('');
});
