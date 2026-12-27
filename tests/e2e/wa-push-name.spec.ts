import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Remitentes de un grupo como WhatsApp Web, en Lines e Inbox: quien no está
 * agendado sale con "~" antes de su nombre de perfil; quien está agendado,
 * con el nombre de la libreta y sin "~". Claro y oscuro, 1280 y 390.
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
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const groupId = () => `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

function message(chatId: string, over: Record<string, unknown>) {
  return { type: 'message', chatId, isGroup: true, fromMe: false, providerMessageId: `pn-${uid()}`, timestamp: new Date().toISOString(), ...over };
}

/** Agenda a alguien en la libreta de la cuenta (como si lo guardaran en el teléfono). */
async function saveContact(app: 'lines' | 'inbox', accountId: string, userId: string, digits: string, name: string) {
  await sql(
    `INSERT INTO wa_contacts (id, app, account_id, user_id, phone, saved_name, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(app, account_id, phone) WHERE phone <> '' DO UPDATE SET saved_name = excluded.saved_name`,
    [`wac_e2e_${uid()}`, app, accountId, userId, digits, name, new Date().toISOString()],
  );
}

async function checkSenders(page: Page, context: import('@playwright/test').BrowserContext, baseURL: string, unsaved: { body: string; name: string }, saved: { body: string; name: string; sentAs: string }) {
  // El chat abierto tiene su dirección: cada pasada (tema y ancho) la vuelve a abrir con la cookie del tema.
  await expect(page.locator('.gr-msg:visible', { hasText: unsaved.body })).toBeVisible({ timeout: 30_000 });
  const url = page.url();
  for (const theme of ['light', 'dark'] as const) {
    await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
      // Desde una página en blanco: la app no tiene una navegación propia en curso que corte la nueva.
      await page.goto('about:blank');
      await page.goto(url);
      // :visible: recién cargada la página, React puede dejar un instante la copia del chat que llegó por
      // streaming (<div hidden id="S:n">) junto al chat ya renderizado; el locator estricto veía dos.
      const a = page.locator('.gr-msg:visible', { hasText: unsaved.body });
      await expect(a.getByTestId('wa-push-mark')).toBeVisible({ timeout: 30_000 });
      await expect(a.getByTestId('wa-sender-name')).toHaveText(unsaved.name);
      const b = page.locator('.gr-msg:visible', { hasText: saved.body });
      await expect(b.getByTestId('wa-sender-name')).toHaveText(saved.name);
      await expect(b.getByTestId('wa-push-mark')).toHaveCount(0);
      await expect(b).not.toContainText(saved.sentAs);
      // La marca va en la misma línea que el nombre, antes que él.
      const [mark, name] = await Promise.all([a.getByTestId('wa-push-mark').boundingBox(), a.getByTestId('wa-sender-name').boundingBox()]);
      expect(mark!.x).toBeLessThan(name!.x);
      expect(Math.abs(mark!.y + mark!.height / 2 - (name!.y + name!.height / 2))).toBeLessThan(6);
      expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    }
  }
}

test('Lines: en un grupo, quien no está agendado va con ~ y el agendado con su nombre', async ({ page, context, request, baseURL }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Tilde ${uid()}` } });
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const send = async (list: unknown[]) => expect((await request.post(new URL(webhookUrl).pathname, { data: { events: list } })).ok()).toBe(true);
  const tag = uid();
  const gid = groupId();
  const title = `Tilde ${tag}`;
  const [ana, beto] = [phone(), phone()];
  await send([message(gid, { chatName: title, senderPhone: ana, senderName: `Ana ${tag}`, body: `sin agendar ${tag}` })]);
  await send([message(gid, { senderPhone: beto, senderName: `Perfil ${tag}`, body: `agendado ${tag}` })]);
  const [num] = await sql('SELECT user_id FROM groups_numbers WHERE id = ?', [id]);
  await saveContact('lines', id, String(num.user_id), beto, `Beto ${tag}`);

  // El chat por su dirección (la lista y el clic ya los prueban otros specs).
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [id, gid]);
  await page.goto(`/en/app/lines/inbox/${chat.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible({ timeout: 30_000 });
  await checkSenders(page, context, baseURL!, { body: `sin agendar ${tag}`, name: `Ana ${tag}` }, { body: `agendado ${tag}`, name: `Beto ${tag}`, sentAs: `Perfil ${tag}` });
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox: en un grupo, quien no está agendado va con ~ y el agendado con su nombre', async ({ page, context, request, baseURL }) => {
  test.setTimeout(300_000);
  const errors = watchErrors(page);
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret, a.owner_id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const send = async (list: unknown[]) => expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: list } })).ok()).toBe(true);
  const tag = uid();
  const gid = groupId();
  const title = `Tilde ${tag}`;
  const [ana, beto] = [phone(), phone()];
  // La lista de participantes del grupo (la da WhatsApp): sin ella no se sabe quién está agendado.
  await send([{ type: 'fake_contacts', contacts: [{ phone: ana, groups: [gid] }, { phone: beto, groups: [gid] }] }]);
  await send([message(gid, { chatName: title, senderPhone: ana, senderName: `Ana ${tag}`, body: `sin agendar ${tag}` })]);
  await send([message(gid, { senderPhone: beto, senderName: `Perfil ${tag}`, body: `agendado ${tag}` })]);
  await saveContact('inbox', String(acc.id), String(acc.owner_id), beto, `Beto ${tag}`);

  const [thread] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), gid]);
  await page.goto(`/en/app/inbox?t=${thread.id}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.ib-wa-thread').getByRole('heading', { level: 2, name: title })).toBeVisible({ timeout: 45_000 });
  await checkSenders(page, context, baseURL!, { body: `sin agendar ${tag}`, name: `Ana ${tag}` }, { body: `agendado ${tag}`, name: `Beto ${tag}`, sentAs: `Perfil ${tag}` });
  expect(errors, errors.join('\n')).toEqual([]);
});
