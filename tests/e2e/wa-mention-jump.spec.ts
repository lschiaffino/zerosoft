import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { switchLook } from './helpers/look';

/**
 * El "@" de WhatsApp dentro de un grupo, en Lines y en Inbox (WhatsApp falso): con muchos sin leer, uno que menciona
 * a la línea (o a la cuenta) y otro que responde a un mensaje nuestro, al abrir el chat aparece un "@" arriba del
 * botón para ir al final, con cuántas quedan; cada toque lleva a la próxima (la marca) y al terminar se va. Se ve en
 * los cinco aspectos, claro y oscuro, a 1280 y a 390, sin tapar el botón de ir al final ni scroll de costado.
 * Cuenta propia, nombres, números y textos inventados; todo por testid, rol o id.
 */

test.describe.configure({ timeout: 600_000 });

const email = ownWorkspace('wa-mention-jump');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const N = 40;

const uid = () => Math.random().toString(36).slice(2, 8);
const groupJid = () => `1203630${Math.floor(10_000_000 + Math.random() * 89_999_999)}${Math.floor(1000 + Math.random() * 8999)}@g.us`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/**
 * Un mensaje nuestro y después N sin leer de dos personas: el 18 menciona a la cuenta (`me`) y el 30 responde al
 * nuestro. Devuelve los ids del proveedor de esos dos.
 */
function batch(me: string, jid: string): { events: Array<Record<string, unknown>>; mention: string; reply: string } {
  const now = Date.now();
  const at = (i: number) => new Date(now - (N + 2 - i) * 1000).toISOString();
  const ours = `mj-out-${uid()}`;
  const mention = `mj-mention-${uid()}`;
  const reply = `mj-reply-${uid()}`;
  const events: Array<Record<string, unknown>> = [
    { type: 'message', chatId: jid, isGroup: true, groupName: `Obra ${uid()}`, fromMe: true, providerMessageId: ours, body: 'Les paso el plano del lunes', timestamp: at(0) },
  ];
  for (let i = 1; i <= N; i++) {
    const who = i % 2 ? { senderPhone: '15550003001', senderName: 'Ana Prueba' } : { senderPhone: '15550003002', senderName: 'Beto Prueba' };
    const base = { type: 'message', chatId: jid, isGroup: true, fromMe: false, ...who, timestamp: at(i) };
    if (i === 18) events.push({ ...base, providerMessageId: mention, body: `@${me} ¿lo podés revisar hoy?`, mentions: [me] });
    else if (i === 30) events.push({ ...base, providerMessageId: reply, body: 'Gracias, lo vemos', replyToProviderId: ours });
    else events.push({ ...base, providerMessageId: `mj-${i}-${uid()}`, body: `Mensaje ${i}: avance de la obra, materiales y horarios de la semana` });
  }
  return { events, mention, reply };
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

/** El "@" lleva a una y después a la otra, del más viejo al más nuevo, y al terminar se va. */
async function walk(page: Page, first: string, second: string) {
  const at = page.getByTestId('to-mention');
  await expect(at).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('to-mention-count')).toHaveText('2');
  await expect(at).toHaveAccessibleName(/mention/i);
  await at.click();
  await expect(page.locator(`#m-${first}`)).toHaveClass(/is-target/);
  await expect(page.locator(`#m-${first}`)).toBeInViewport();
  await expect(page.getByTestId('to-mention-count')).toHaveCount(0);
  await at.click();
  await expect(page.locator(`#m-${second}`)).toHaveClass(/is-target/);
  await expect(page.locator(`#m-${second}`)).toBeInViewport();
  await expect(at).toHaveCount(0);
}

/** Con el "@" y el de ir al final a la vista, uno arriba del otro sin pisarse. */
async function stacked(page: Page) {
  const at = await page.getByTestId('to-mention').boundingBox();
  const end = await page.getByTestId('to-end').boundingBox();
  expect(at && end).toBeTruthy();
  expect(at!.y + at!.height).toBeLessThanOrEqual(end!.y);
}

async function looks(page: Page, baseURL: string, open: () => Promise<void>, unread: () => Promise<void>, prefix: string) {
  try {
    for (const look of LOOKS) {
      await switchLook(page, look);
      for (const width of [1280, 390]) {
        for (const theme of ['light', 'dark'] as const) {
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
          await test.step(`${look}/${theme}/${width}`, async () => {
            await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
            await unread();
            await open();
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await expect(page.getByTestId('to-mention')).toBeVisible({ timeout: 60_000 });
            await expect(page.getByTestId('to-end')).toBeVisible();
            await stacked(page);
            await noSideScroll(page);
            const shot = `${prefix}-${look}-${theme}-${width}.png`;
            await page.screenshot({ path: SHOTS ? `${SHOTS}/${shot}` : test.info().outputPath(shot) });
          });
        }
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
  }
}

test('Lines: el "@" lleva a cada mención sin leer y a la respuesta a un mensaje nuestro', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Menciones ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const [line] = await sql('SELECT phone FROM groups_numbers WHERE id = ?', [numberId]);
  const me = String(line.phone).replace(/\D/g, '');
  expect(me).toMatch(/^\d{6,}$/);
  const jid = groupJid();
  const b = batch(me, jid);
  const sent = await request.post(new URL(webhookUrl).pathname, { data: { events: b.events } });
  expect(sent.ok(), await sent.text()).toBe(true);
  let chatId = '';
  await expect.poll(async () => (chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0]?.id ?? ''))).not.toBe('');
  const msg = async (pid: string) => String((await sql('SELECT id FROM groups_messages WHERE provider_message_id = ?', [pid]))[0].id);
  const [mention, reply] = [await msg(b.mention), await msg(b.reply)];
  const unread = async () => {
    await sql('UPDATE groups_chats SET unread_count = ? WHERE id = ?', [N, chatId]);
  };
  const open = async () => {
    await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('unread-sep').filter({ visible: true })).toHaveCount(1, { timeout: 60_000 });
    // Abre en lo sin leer (también con la barra de "Prometiste" arriba del campo, que aparece después de abrir).
    await expect(page.getByTestId('unread-sep').filter({ visible: true })).toBeInViewport();
  };

  await page.setViewportSize({ width: 1280, height: 800 });
  await unread();
  await open();
  await walk(page, mention, reply);
  await noSideScroll(page);

  // Al llegar al final ya está todo leído: el "@" no vuelve.
  await unread();
  await open();
  await expect(page.getByTestId('to-mention')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('to-end')).toBeVisible();
  await page.getByTestId('to-end').click();
  await expect(page.getByTestId('to-mention')).toHaveCount(0);

  await looks(page, baseURL!, open, unread, 'lines-mention-jump');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox: el "@" lleva a cada mención sin leer y a la respuesta a un mensaje nuestro', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret, a.address FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const me = String(acc.address).replace(/\D/g, '');
  expect(me).toMatch(/^\d{6,}$/);
  const jid = groupJid();
  const b = batch(me, jid);
  const sent = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: b.events } });
  expect(sent.ok(), await sent.text()).toBe(true);
  let threadId = '';
  await expect.poll(async () => (threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0]?.id ?? ''))).not.toBe('');
  const msg = async (ext: string) => String((await sql('SELECT id FROM inbox_messages WHERE thread_id = ? AND external_id = ?', [threadId, ext]))[0].id);
  const [mention, reply] = [await msg(b.mention), await msg(b.reply)];
  const unread = async () => {
    await sql('UPDATE inbox_threads SET unread = ? WHERE id = ?', [N, threadId]);
  };
  // Desde la lista, como una persona: lo sin leer al abrir sale de la fila.
  const open = async () => {
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    const row = page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`);
    await expect(row.getByTestId('row-unread')).toBeVisible({ timeout: 60_000 });
    await row.locator('.ib-row-btn').click();
    await expect(page.getByTestId('unread-sep').filter({ visible: true })).toHaveCount(1, { timeout: 60_000 });
    // Abre en lo sin leer (también con la barra de "Prometiste" arriba del campo, que aparece después de abrir).
    await expect(page.getByTestId('unread-sep').filter({ visible: true })).toBeInViewport();
  };

  await page.setViewportSize({ width: 1280, height: 800 });
  await unread();
  await open();
  await walk(page, mention, reply);
  await noSideScroll(page);

  await unread();
  await open();
  await expect(page.getByTestId('to-mention')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('to-end')).toBeVisible();
  await page.getByTestId('to-end').click();
  await expect(page.getByTestId('to-mention')).toHaveCount(0);

  await looks(page, baseURL!, open, unread, 'inbox-mention-jump');
  expect(errors, errors.join('\n')).toEqual([]);
});
