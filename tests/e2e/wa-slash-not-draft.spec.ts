import { expect, test } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Abrir el menú "/" no deja "Borrador: /" en la fila del chat (Lines e Inbox): un "/" suelto o un "/comando" a medio
 * escribir es el menú, no un mensaje. Lo escrito de verdad sigue apareciendo como borrador. Con el WhatsApp falso;
 * nombres y textos inventados.
 */

const email = ownWorkspace('wa-slash-not-draft');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const msg = (jid: string, p: string, name: string) => ({
  type: 'message',
  chatId: jid,
  isGroup: false,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: `snd-${uid()}`,
  body: 'hola, ¿me pasás el horario?',
  timestamp: new Date().toISOString(),
});

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('Lines: dejar el chat con el menú "/" abierto no lo marca como borrador', async ({ page, request }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Slash ${uid()}` } });
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const name = `Barra ${uid()}`;
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, name)] } })).ok()).toBe(true);
  const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);

  const row = page.locator('.gr-row', { hasText: name });
  const field = page.locator('textarea.wa-input');
  await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
  await field.click();
  await field.pressSequentially('/assi');
  await expect(page.getByTestId('slash-menu')).toBeVisible();
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await expect(row).toBeVisible();
  await expect(row.locator('.gr-row-draft')).toHaveCount(0);

  // Con texto de verdad, sí.
  await row.click();
  await expect(field).toBeVisible();
  await field.fill('te confirmo mañana');
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await expect(row.locator('.gr-row-draft')).toHaveCount(1);
});

test('Inbox: el menú "/" abierto no pone "Borrador: /" en la fila', async ({ page, request }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const name = `Barra ${uid()}`;
  expect((await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, name)] } })).ok()).toBe(true);
  const [thread] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
  const threadId = String(thread.id);

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  const row = page.locator('.ib-item', { hasText: name });
  const field = page.locator('.ib-wa-thread').getByRole('textbox', { name: 'Message' });
  await field.click();
  await field.pressSequentially('/');
  await expect(page.getByTestId('slash-menu')).toBeVisible();
  await field.pressSequentially('no');
  await expect(row).toBeVisible();
  await expect(row.locator('.wa-row-draft')).toHaveCount(0);
  // Tampoco se guarda: después de recargar sigue sin borrador.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(row).toBeVisible();
  await expect(row.locator('.wa-row-draft')).toHaveCount(0);

  // Con texto de verdad, la fila lo muestra al instante.
  await field.fill('te confirmo mañana');
  await expect(row.locator('.wa-row-draft')).toHaveCount(1);
});
