import { e2eDb } from './helpers/db';
import { expect, test, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Leer más" en los mensajes largos de Lines e Inbox, como WhatsApp Web: el texto se ve cortado con un botón que
 * lo abre entero; un mensaje corto no lo tiene. En 1280 y 390 (sin scroll lateral). Proveedor falso, textos
 * inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

/** Un texto largo (unos 2000 caracteres) que termina en `end`. */
const longBody = (end: string) => `${Array.from({ length: 40 }, (_, i) => `Punto ${i + 1} de la lista de prueba para el envío.`).join(' ')} ${end}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function expectReadMore(page: Page, end: string) {
  const long = page.getByTestId('wa-message').filter({ hasText: 'Punto 1 de la lista' });
  await expect(long.getByTestId('wa-read-more')).toHaveCount(1);
  await expect(long).not.toContainText(end);
  // El mensaje corto del mismo chat no se corta.
  await expect(page.getByTestId('wa-message').filter({ hasText: 'Mensaje corto' }).getByTestId('wa-read-more')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await long.getByTestId('wa-read-more').click();
  await expect(long.getByTestId('wa-read-more')).toHaveCount(0);
  await expect(long).toContainText(end);
}

test('Lines: un mensaje largo se ve cortado con Leer más y se abre entero', async ({ page, request }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Linea ${uid()}` } });
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const title = `Largo ${uid()}`;
  const end = `FIN-${uid()}`;
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const ev = (body: string, n: number) => ({ type: 'message', chatId: gid, isGroup: true, chatName: title, fromMe: false, senderPhone: '5491100009997', senderName: 'Prueba Larga', providerMessageId: `rm-${uid()}`, body, timestamp: new Date(Date.now() - 60_000 + n * 1000).toISOString() });
  const res = await request.post(new URL(info.webhookUrl).pathname, { data: { events: [ev(longBody(end), 0), ev('Mensaje corto', 1)] } });
  expect(res.ok(), await res.text()).toBe(true);
  let chatId = '';
  await expect
    .poll(async () => {
      const rows = ((await (await request.get('/api/groups/chats?limit=100')).json()) as { rows: Array<{ id: string; name: string }> }).rows;
      chatId = rows.find((r) => r.name === title)?.id ?? '';
      return chatId;
    }, { timeout: 30_000 })
    .not.toBe('');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
    await expectReadMore(page, end);
  }
});

test('Inbox: un mensaje largo se ve cortado con Leer más y se abre entero', async ({ page, request }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const title = `Largo ${uid()}`;
  const end = `FIN-${uid()}`;
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const ev = (body: string, n: number) => ({ type: 'message', chatId: gid, isGroup: true, chatName: title, fromMe: false, senderPhone: '15550001007', senderName: 'Prueba Larga', providerMessageId: `rm-${uid()}`, body, timestamp: new Date(Date.now() - 60_000 + n * 1000).toISOString() });
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [ev(longBody(end), 0), ev('Mensaje corto', 1)] } });
  expect(res.ok()).toBe(true);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await page.locator('.ib-item', { hasText: title }).click();
    await expectReadMore(page, end);
  }
});
