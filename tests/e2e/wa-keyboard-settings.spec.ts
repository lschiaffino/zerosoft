import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * Teclado del chat, como WhatsApp Web (Ajustes › Chats), en Lines y en Inbox (Ajustes › Visualización › Teclado,
 * lib/chat-display.ts):
 * - "Enter manda el mensaje" apagado: Enter hace un renglón nuevo y ⌘/Ctrl+Enter manda;
 * - "Reemplazar texto por emojis": ":)" se vuelve 🙂 mientras se escribe (lib/emoticons.ts);
 * - "Revisar la ortografía" apagado: el campo lleva spellcheck="false";
 * - las tres casillas en la sección de las dos apps, en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll
 *   de costado; se guardan solas.
 * Nombres inventados; por rol y testid. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('wa-keyboard');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const jid = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;
const BACK = { enterSends: true, spellCheck: true, emojiReplace: false };

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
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

function dm(chatId: string, name: string) {
  return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `e2e-${uid()}`, body: 'Hi there', timestamp: new Date().toISOString() };
}

async function linesChat(request: APIRequestContext, name: string): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Keys ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const chat = jid();
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [dm(chat, name)] } })).ok()).toBe(true);
  const [row] = await query<{ id: string }>('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [id, chat]);
  return String(row.id);
}

async function inboxChat(request: APIRequestContext, name: string): Promise<string> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const [acc] = await query<{ id: string; webhook_secret: string }>("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const chat = jid();
  expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [dm(chat, name)] } })).ok()).toBe(true);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), chat]);
  return String(thread.id);
}

/** Lo mismo en el campo de cada app: emojis por texto, Enter hace renglón, ⌘/Ctrl+Enter manda, ortografía. */
async function walkComposer(page: Page) {
  const input = page.getByTestId('composer-input');
  await expect(input).toBeVisible({ timeout: 120_000 });
  await expect(input).toHaveAttribute('spellcheck', 'false');
  // El chat terminó de cargar (los mensajes a la vista): antes, el campo todavía puede volver a armarse.
  await expect(page.getByTestId('wa-message').first()).toBeVisible({ timeout: 120_000 });
  await page.waitForLoadState('networkidle');
  await input.fill('x');
  await expect(input).toHaveValue('x');
  await input.fill('');
  await input.pressSequentially('Thanks :)', { delay: 30 });
  await expect(input).toHaveValue('Thanks 🙂');
  // Con "Enter manda" apagado, Enter es un renglón nuevo y el mensaje no sale.
  await input.press('Enter');
  await input.pressSequentially('see you :D ', { delay: 30 });
  await expect(input).toHaveValue('Thanks 🙂\nsee you 😀 ');
  // ⌘/Ctrl+Enter manda igual.
  await input.press('ControlOrMeta+Enter');
  await expect(input).toHaveValue('', { timeout: 30_000 });
}

test('Lines and Inbox: Enter adds a line, Cmd/Ctrl+Enter sends, :) turns into an emoji, no spell check', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const lines = await linesChat(request, `Keys ${tag}`);
  const inbox = await inboxChat(request, `Keys ${tag}`);
  const put = await request.put('/api/chat-style', { data: { display: { enterSends: false, spellCheck: false, emojiReplace: true } } });
  expect(put.ok()).toBe(true);
  expect(((await put.json()) as { display: Record<string, unknown> }).display).toMatchObject({ enterSends: false, spellCheck: false, emojiReplace: true });
  await page.setViewportSize({ width: 1280, height: 860 });

  await page.goto(`/en/app/lines/inbox/${lines}`, { waitUntil: 'networkidle' });
  await walkComposer(page);
  await page.goto(`/en/app/inbox?t=${inbox}`, { waitUntil: 'networkidle' });
  await walkComposer(page);

  // De vuelta como antes: Enter manda y lo escrito queda como está.
  await request.put('/api/chat-style', { data: { display: BACK } });
  await page.goto(`/en/app/inbox?t=${inbox}`, { waitUntil: 'networkidle' });
  const input = page.getByTestId('composer-input');
  await expect(input).toBeVisible({ timeout: 120_000 });
  await expect(input).not.toHaveAttribute('spellcheck', 'false');
  await input.fill('x');
  await expect(input).toHaveValue('x');
  await input.fill('');
  await input.pressSequentially('ok :)', { delay: 30 });
  await expect(input).toHaveValue('ok :)');
  await input.press('Enter');
  await expect(input).toHaveValue('', { timeout: 30_000 });
  expect(errors).toEqual([]);
});

test('the Keyboard options in Lines and Inbox settings: five looks, light and dark, 1280 and 390', async ({ page, request, baseURL }) => {
  await request.put('/api/chat-style', { data: { display: BACK } });
  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        for (const app of ['lines', 'inbox'] as const) {
          await page.goto(app === 'lines' ? '/en/app/lines/settings?tab=appearance#chat-display' : '/en/app/inbox/settings#chat-display', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const box = page.getByTestId('display-keyboard');
          await box.scrollIntoViewIfNeeded();
          await expect(box).toBeVisible({ timeout: 60_000 });
          const enter = box.getByTestId('display-enterSends');
          await expect(enter).toBeChecked();
          await expect(box.getByTestId('display-spellCheck')).toBeChecked();
          await expect(box.getByTestId('display-emojiReplace')).not.toBeChecked();
          // Apagar "Enter manda" se guarda solo y explica cómo se manda.
          const saved = page.waitForResponse((r) => r.url().endsWith('/api/chat-style') && r.request().method() === 'PUT');
          await enter.uncheck();
          expect((await saved).ok()).toBe(true);
          await expect(box.locator('.ui-help, .ib-help')).toBeVisible();
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await box.screenshot({ path: `${SHOTS}/wa-keyboard-${app}-${look}-${theme}-${width}.png`, animations: 'disabled' });
          expect(((await (await request.get('/api/chat-style')).json()) as { display: { enterSends: boolean } }).display.enterSends).toBe(false);
          await enter.check();
          await expect(box.locator('.ui-help, .ib-help')).toHaveCount(0);
          await expect.poll(async () => ((await (await request.get('/api/chat-style')).json()) as { display: { enterSends: boolean } }).display.enterSends).toBe(true);
        }
      });
    }
  }
  await request.put('/api/profile/look', { data: { look: 'current' } });
});
