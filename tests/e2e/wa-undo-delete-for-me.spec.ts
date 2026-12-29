import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Deshacer" después de "Borrar para mí", como WhatsApp, en Lines y en Inbox con el WhatsApp falso:
 * - el mensaje sale del chat y el aviso trae Deshacer (data-testid toast-action);
 * - Deshacer lo trae de vuelta a su lugar, y sigue ahí al recargar;
 * - sin tocar Deshacer, queda borrado para mí;
 * - en Inbox, "Borrar para mí" de varios elegidos también se deshace;
 * - el aviso en los cinco aspectos, claro y oscuro, a 1280 y 390, sin tapar la caja de escribir ni scroll de costado.
 * Nombres y textos inventados; por rol, testid y data-key. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('wa-undo-delete');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const jid = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;

async function exec(sql: string, args: string[]) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return errors;
}

function dm(chatId: string, name: string, body: string, minutesAgo: number) {
  return {
    type: 'message',
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: chatId.replace(/@.*/, ''),
    senderName: name,
    providerMessageId: `e2e-${uid()}`,
    body,
    timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  };
}

/** Un chat de Lines con un número falso nuevo y estos mensajes (el último es el más nuevo); devuelve su id. */
async function linesChat(request: APIRequestContext, name: string, bodies: string[]): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Undo ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const chat = jid();
  const events = bodies.map((b, i) => dm(chat, name, b, bodies.length - i));
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events } })).ok()).toBe(true);
  const [row] = await exec('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [id, chat]);
  return String(row.id);
}

/** Un chat de Inbox con el WhatsApp falso vinculado y estos mensajes; devuelve su id. */
async function inboxChat(request: APIRequestContext, name: string, bodies: string[]): Promise<string> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const [acc] = await exec("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const chat = jid();
  const events = bodies.map((b, i) => dm(chat, name, b, bodies.length - i));
  expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events } })).ok()).toBe(true);
  const [thread] = await exec('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), chat]);
  return String(thread.id);
}

/** Clic derecho en la burbuja › Borrar › Borrar para mí. */
async function deleteForMe(page: Page, msg: Locator) {
  await msg.locator('.gr-bubble').first().click({ button: 'right' });
  const menu = page.locator('.gr-menu-list.is-portal[role="menu"]');
  await expect(menu).toBeVisible();
  await menu.getByTestId('menu-delete').click();
  await expect(menu).toHaveCount(0);
  const ask = page.getByTestId('delete-message-dialog');
  await expect(ask).toBeVisible();
  await ask.getByTestId('delete-message-for-me').click();
  await expect(ask).toBeHidden();
}

const APPS = {
  lines: { url: (id: string) => `/en/app/lines/inbox/${id}`, thread: '.gr-thread' },
  inbox: { url: (id: string) => `/en/app/inbox?t=${id}`, thread: '.ib-wa-thread' },
} as const;

for (const app of ['lines', 'inbox'] as const) {
  test(`${app}: Undo brings back a message deleted for me`, async ({ page, request }) => {
    const errors = watchErrors(page);
    const tag = uid();
    const make = app === 'lines' ? linesChat : inboxChat;
    const chat = await make(request, `Undo ${tag}`, [`first ${tag}`, `undo me ${tag}`, `gone ${tag}`, `last ${tag}`]);
    // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de la pantalla.
    if (app === 'inbox') {
      for (const url of ['/api/inbox/state', `/api/inbox/threads/${chat}`]) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
      await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });
    } else expect((await request.get('/api/groups/chats?filter=all&meta=0', { timeout: 180_000 })).ok()).toBe(true);
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(APPS[app].url(chat), { waitUntil: 'networkidle' });
    const msgs = page.locator(APPS[app].thread).first().getByTestId('wa-message');
    const msg = (body: string) => msgs.filter({ hasText: body });
    await expect(msg(`last ${tag}`)).toBeVisible({ timeout: 120_000 });
    const action = page.getByTestId('toast-action');

    // Borrar para mí y deshacer: vuelve, en su lugar (entre el primero y el último).
    await deleteForMe(page, msg(`undo me ${tag}`));
    await expect(msg(`undo me ${tag}`)).toHaveCount(0, { timeout: 30_000 });
    await expect(action).toBeVisible();
    const back = page.waitForResponse((r) => r.url().includes('/messages/') && ['POST', 'PATCH'].includes(r.request().method()) && (r.request().postData() ?? '').includes('unhide'));
    await action.click();
    expect((await back).ok()).toBe(true);
    await expect(action).toHaveCount(0);
    await expect(msg(`undo me ${tag}`)).toBeVisible({ timeout: 30_000 });
    const order = async () => (await msgs.allInnerTexts()).map((t) => ['first', 'undo me', 'gone', 'last'].find((w) => t.includes(`${w} ${tag}`))).filter(Boolean);
    await expect.poll(order).toEqual(['first', 'undo me', 'gone', 'last']);

    // Sin Deshacer, queda borrado para mí.
    await deleteForMe(page, msg(`gone ${tag}`));
    await expect(msg(`gone ${tag}`)).toHaveCount(0, { timeout: 30_000 });
    await expect(action).toBeVisible();

    await page.reload({ waitUntil: 'networkidle' });
    await expect(msg(`last ${tag}`)).toBeVisible({ timeout: 120_000 });
    await expect(msg(`undo me ${tag}`)).toBeVisible();
    await expect(msg(`gone ${tag}`)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('inbox: Undo brings back several messages deleted for me together', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const chat = await inboxChat(request, `Undo many ${tag}`, [`one ${tag}`, `two ${tag}`, `three ${tag}`]);
  for (const url of ['/api/inbox/state', `/api/inbox/threads/${chat}`]) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(APPS.inbox.url(chat), { waitUntil: 'networkidle' });
  const msgs = page.locator('.ib-wa-thread').first().getByTestId('wa-message');
  const msg = (body: string) => msgs.filter({ hasText: body });
  await expect(msg(`three ${tag}`)).toBeVisible({ timeout: 120_000 });

  // Elegir dos desde el menú (Seleccionar) y borrarlos para mí.
  await msg(`one ${tag}`).locator('.gr-bubble').first().click({ button: 'right' });
  const menu = page.locator('.gr-menu-list.is-portal[role="menu"]');
  await menu.getByTestId('menu-select').click();
  await msg(`two ${tag}`).click();
  await expect(page.getByTestId('selection-bar')).toBeVisible();
  await page.getByTestId('selection-bar').locator('[data-action="delete"]').click();
  await page.getByTestId('confirm-dialog-confirm').click();
  await expect(msg(`one ${tag}`)).toHaveCount(0, { timeout: 30_000 });
  await expect(msg(`two ${tag}`)).toHaveCount(0);
  await expect(msg(`three ${tag}`)).toBeVisible();

  await page.getByTestId('toast-action').click();
  await expect(msg(`one ${tag}`)).toBeVisible({ timeout: 30_000 });
  await expect(msg(`two ${tag}`)).toBeVisible();
  const hidden = await exec('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND hidden_at IS NOT NULL', [chat]);
  expect(Number(hidden[0].n)).toBe(0);
  expect(errors).toEqual([]);
});

test('the Undo notice: five looks, light and dark, 1280 and 390', async ({ page, request, baseURL }) => {
  const tag = uid();
  const long = `Very long contact name for a chat where a message gets deleted ${tag}`;
  const lines = await linesChat(request, long, [`hello ${tag}`, `delete me ${tag}`]);
  const inbox = await inboxChat(request, long, [`hello ${tag}`, `delete me ${tag}`]);
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });

  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        for (const app of ['lines', 'inbox'] as const) {
          await page.goto(APPS[app].url(app === 'lines' ? lines : inbox), { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const thread = page.locator(APPS[app].thread).first();
          const target = thread.getByTestId('wa-message').filter({ hasText: `delete me ${tag}` });
          await expect(target).toBeVisible({ timeout: 120_000 });
          await deleteForMe(page, target);
          await expect(target).toHaveCount(0, { timeout: 30_000 });
          const action = page.getByTestId('toast-action');
          await expect(action).toBeVisible();
          const toast = (await action.locator('xpath=..').boundingBox())!;
          expect(toast.x).toBeGreaterThanOrEqual(0);
          expect(toast.x + toast.width).toBeLessThanOrEqual(width + 1);
          // El aviso queda arriba de la caja de escribir, sin taparla.
          const field = (await page.locator('[data-testid="composer-input"]:visible').first().boundingBox())!;
          if (width < 500) expect(toast.y + toast.height).toBeLessThanOrEqual(field.y + 1);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/undo-delete-${app}-${look}-${theme}-${width}.png`, animations: 'disabled' });
          await action.click();
          await expect(target).toBeVisible({ timeout: 30_000 });
        }
      });
    }
  }
  expect(Number((await exec('SELECT COUNT(*) AS n FROM groups_message_hidden WHERE message_id IN (SELECT id FROM groups_messages WHERE chat_id = ?)', [lines]))[0].n)).toBe(0);
  expect(Number((await exec('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND hidden_at IS NOT NULL', [inbox]))[0].n)).toBe(0);
  await request.put('/api/profile/look', { data: { look: 'current' } });
});
