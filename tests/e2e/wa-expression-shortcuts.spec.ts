import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * Los atajos de WhatsApp Web del panel de expresiones, en Lines y en Inbox (components/groups/wa/useExpressionShortcuts.ts):
 * - con el foco en el campo, Ctrl+Alt+G abre el panel en GIF, Ctrl+Alt+S salta a Stickers y otra vez Ctrl+Alt+S lo cierra;
 * - Ctrl+Alt+E lo abre en Emoji con el foco en la búsqueda, y Esc lo cierra y vuelve al campo;
 * - nada se escribe en el campo;
 * - el panel abierto con el atajo en los cinco aspectos, claro y oscuro, a 1280 y 390, dentro de la pantalla y sin scroll de costado.
 * Nombres y textos inventados; por rol y testid. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('wa-expression-keys');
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

function dm(chatId: string, name: string, body: string) {
  return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `e2e-${uid()}`, body, timestamp: new Date().toISOString() };
}

/** Un chat de Lines con un número falso nuevo y estos mensajes; devuelve su id. */
async function linesChat(request: APIRequestContext, name: string, bodies: string[]): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Expr ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const chat = jid();
  for (const body of bodies) expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [dm(chat, name, body)] } })).ok()).toBe(true);
  const [row] = await exec('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [id, chat]);
  return String(row.id);
}

/** Un chat de Inbox con el WhatsApp falso vinculado y estos mensajes; devuelve su id. */
async function inboxChat(request: APIRequestContext, name: string, bodies: string[]): Promise<string> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const [acc] = await exec("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const chat = jid();
  for (const body of bodies) expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [dm(chat, name, body)] } })).ok()).toBe(true);
  const [thread] = await exec('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), chat]);
  return String(thread.id);
}

/** El panel abierto y la pestaña elegida (Emoji, GIF o Stickers). */
async function expectPanel(page: Page, tab: 'emoji' | 'gifs' | 'stickers') {
  const panel = page.getByTestId('expression-panel');
  await expect(panel).toBeVisible();
  await expect(panel.locator(`[role="tab"][data-panel="${tab}"]`)).toHaveAttribute('aria-selected', 'true');
  return panel;
}

async function walkShortcuts(page: Page) {
  const field = page.getByTestId('composer-input');
  await field.click();
  await page.keyboard.press('Control+Alt+KeyG');
  await expectPanel(page, 'gifs');
  await page.keyboard.press('Control+Alt+KeyS');
  await expectPanel(page, 'stickers');
  // El mismo atajo otra vez lo cierra, como el botón.
  await page.keyboard.press('Control+Alt+KeyS');
  await expect(page.getByTestId('expression-panel')).toHaveCount(0);
  await field.click();
  await page.keyboard.press('Control+Alt+KeyE');
  const panel = await expectPanel(page, 'emoji');
  await expect(panel.getByRole('searchbox')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('expression-panel')).toHaveCount(0);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
}

test('Lines: Ctrl+Alt+E, G and S open the emoji, GIF and sticker panels', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const chat = await linesChat(request, `Panels ${tag}`, [`hello ${tag}`]);
  expect((await request.get('/api/groups/chats?filter=all&meta=0', { timeout: 180_000 })).ok()).toBe(true);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/lines/inbox/${chat}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.gr-msg-in').filter({ hasText: `hello ${tag}` })).toBeVisible({ timeout: 120_000 });
  await walkShortcuts(page);
  // En una nota interna no hay GIF ni stickers: el atajo no abre nada; Ctrl+Alt+E sí.
  await page.locator('.wa-mode-note').click();
  await page.getByTestId('composer-input').click();
  await page.keyboard.press('Control+Alt+KeyG');
  await expect(page.getByTestId('expression-panel')).toHaveCount(0);
  await page.keyboard.press('Control+Alt+KeyE');
  // Con una sola pestaña (Emoji) no hay fila de pestañas: alcanza con el panel abierto.
  await expect(page.getByTestId('expression-panel')).toBeVisible();
  await expect(page.getByTestId('expression-panel').getByRole('searchbox')).toBeFocused();
  expect(errors).toEqual([]);
});

test('Inbox: Ctrl+Alt+E, G and S open the emoji, GIF and sticker panels', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const chat = await inboxChat(request, `Panels ${tag}`, [`hello ${tag}`]);
  for (const url of ['/api/inbox/state', `/api/inbox/threads/${chat}`]) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/inbox?t=${chat}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.ib-wa-thread .gr-msg-in').filter({ hasText: `hello ${tag}` })).toBeVisible({ timeout: 120_000 });
  await walkShortcuts(page);
  expect(errors).toEqual([]);
});

test('the panel opened by its shortcut: five looks, light and dark, 1280 and 390', async ({ page, request, baseURL }) => {
  const tag = uid();
  const lines = await linesChat(request, `Panels look ${tag}`, [`hello ${tag}`]);
  const inbox = await inboxChat(request, `Panels look ${tag}`, [`hello ${tag}`]);
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });

  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        for (const app of ['lines', 'inbox'] as const) {
          await page.goto(app === 'lines' ? `/en/app/lines/inbox/${lines}` : `/en/app/inbox?t=${inbox}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.locator(app === 'lines' ? '.gr-msg-in' : '.ib-wa-thread .gr-msg-in').filter({ hasText: `hello ${tag}` })).toBeVisible({ timeout: 120_000 });
          await page.getByTestId('composer-input').click();
          await page.keyboard.press('Control+Alt+KeyG');
          const panel = await expectPanel(page, 'gifs');
          const box = (await panel.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/expression-keys-${app}-${look}-${theme}-${width}.png`, animations: 'disabled' });
          await page.keyboard.press('Escape');
          await expect(page.getByTestId('expression-panel')).toHaveCount(0);
        }
      });
    }
  }
  await request.put('/api/profile/look', { data: { look: 'current' } });
});
