import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * El panel de emojis de Lines y de Inbox (components/groups/wa/EmojiPicker.tsx), como el de WhatsApp:
 * - trae el conjunto completo (las manos que señalan, personas, oficios) y se busca también en español y portugués;
 * - las manos y personas llevan la marca de tonos; clic derecho (o dejarlo apretado con el dedo) abre sus seis tonos
 *   arriba del emoji, elegir uno lo pone en el campo y queda como tono para las demás;
 * - el botón al lado de la búsqueda elige el tono de una vez; Esc cierra primero los tonos y después el panel;
 * - los cinco aspectos, claro y oscuro, a 1280 y 390, con los tonos adentro del panel y sin scroll de costado.
 * Nombres y textos inventados; por rol y testid. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('wa-emoji-skin-tones');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const jid = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;
const WAVE = '\u{1F44B}';
const TONES = ['', '\u{1F3FB}', '\u{1F3FC}', '\u{1F3FD}', '\u{1F3FE}', '\u{1F3FF}'];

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

/** Un chat de Lines con un número falso nuevo y un mensaje; devuelve su id. */
async function linesChat(request: APIRequestContext, name: string, body: string): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Tones ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const chat = jid();
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [dm(chat, name, body)] } })).ok()).toBe(true);
  const [row] = await exec('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [id, chat]);
  return String(row.id);
}

/** Un chat de Inbox con el WhatsApp falso vinculado y un mensaje; devuelve su id. */
async function inboxChat(request: APIRequestContext, name: string, body: string): Promise<string> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const [acc] = await exec("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const chat = jid();
  expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [dm(chat, name, body)] } })).ok()).toBe(true);
  const [thread] = await exec('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), chat]);
  return String(thread.id);
}

/** Abre el panel en Emoji con el atajo de WhatsApp Web y espera el conjunto completo (llega con el botón de tono). */
async function openEmoji(page: Page): Promise<Locator> {
  await page.getByTestId('composer-input').click();
  await page.keyboard.press('Control+Alt+KeyE');
  const panel = page.getByTestId('expression-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('wa-emoji-skin-tone')).toBeVisible({ timeout: 20_000 });
  return panel;
}

async function search(panel: Locator, q: string) {
  await panel.getByRole('searchbox').fill(q);
  await expect(panel.locator('.wa-emoji-grid button[data-emoji]').first()).toBeVisible();
}

async function walk(page: Page) {
  const field = page.getByTestId('composer-input');
  const panel = await openEmoji(page);
  const grid = panel.locator('.wa-emoji-grid');

  // El conjunto completo: la mano que señala está (con tonos), y se busca en español y portugués.
  await search(panel, 'point right');
  await expect(grid.locator('button[data-emoji][data-skins]').first()).toBeVisible();
  for (const q of ['pulgar', 'polegar', 'saludando']) await search(panel, q);

  // Clic derecho en la mano que saluda: sus seis tonos arriba; elegir uno la pone en el campo.
  await search(panel, 'wave');
  const wave = grid.locator('button[data-emoji][data-skins]').first();
  await expect(wave).toHaveText(WAVE);
  await wave.click({ button: 'right' });
  const skins = panel.getByTestId('wa-emoji-skins');
  await expect(skins).toBeVisible();
  await expect(skins.getByRole('button')).toHaveCount(6);
  const gridBox = (await grid.boundingBox())!;
  const skinsBox = (await skins.boundingBox())!;
  expect(skinsBox.x).toBeGreaterThanOrEqual(gridBox.x - 1);
  expect(skinsBox.x + skinsBox.width).toBeLessThanOrEqual(gridBox.x + gridBox.width + 1);
  await skins.locator('button[data-tone="4"]').click();
  await expect(skins).toHaveCount(0);
  await expect(field).toHaveValue(WAVE + TONES[4]);
  // El tono queda: la grilla muestra las manos con ese tono, y el botón lo dice.
  await expect(wave).toHaveText(WAVE + TONES[4]);

  // Esc con los tonos abiertos cierra solo los tonos; un clic en otro lado del panel también, sin elegir nada.
  await wave.click({ button: 'right' });
  await expect(skins).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(skins).toHaveCount(0);
  await expect(panel).toBeVisible();
  await wave.click({ button: 'right' });
  await expect(skins).toBeVisible();
  await panel.getByRole('searchbox').click();
  await expect(skins).toHaveCount(0);
  await wave.click({ button: 'right' });
  await expect(skins).toBeVisible();
  await wave.click();
  await expect(skins).toHaveCount(0);
  await expect(field).toHaveValue(WAVE + TONES[4]);

  // El botón de tono: la fila de seis, volver al amarillo; la grilla vuelve a la mano sin tono.
  await panel.getByTestId('wa-emoji-skin-tone').click();
  const row = panel.getByTestId('wa-emoji-tones');
  await expect(row.getByRole('radio')).toHaveCount(6);
  await expect(row.locator('[data-tone="4"]')).toHaveAttribute('aria-checked', 'true');
  await row.locator('[data-tone="0"]').click();
  await expect(row).toHaveCount(0);
  await expect(wave).toHaveText(WAVE);
  // Un clic normal manda la mano como se ve.
  await wave.click();
  await expect(field).toHaveValue(WAVE + TONES[4] + WAVE);

  // Con el dedo: dejarla apretada abre los tonos y ese toque no agrega nada.
  await wave.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, bubbles: true });
  await expect(skins).toBeVisible({ timeout: 3_000 });
  await wave.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true, bubbles: true });
  await wave.dispatchEvent('click', { bubbles: true });
  await expect(field).toHaveValue(WAVE + TONES[4] + WAVE);
  await skins.locator('button[data-tone="2"]').click();
  await expect(field).toHaveValue(WAVE + TONES[4] + WAVE + WAVE + TONES[2]);

  // Esc: primero nada que cerrar en los tonos, el panel se cierra.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('expression-panel')).toHaveCount(0);
}

test('Lines: skin tones in the emoji panel, the full set and search in Spanish and Portuguese', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const chat = await linesChat(request, `Tones ${tag}`, `hello ${tag}`);
  expect((await request.get('/api/groups/chats?filter=all&meta=0', { timeout: 180_000 })).ok()).toBe(true);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/lines/inbox/${chat}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.gr-msg-in').filter({ hasText: `hello ${tag}` })).toBeVisible({ timeout: 120_000 });
  await walk(page);
  expect(errors).toEqual([]);
});

test('Inbox: skin tones in the emoji panel, the full set and search in Spanish and Portuguese', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const chat = await inboxChat(request, `Tones ${tag}`, `hello ${tag}`);
  for (const url of ['/api/inbox/state', `/api/inbox/threads/${chat}`]) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/inbox?t=${chat}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.ib-wa-thread .gr-msg-in').filter({ hasText: `hello ${tag}` })).toBeVisible({ timeout: 120_000 });
  await walk(page);
  expect(errors).toEqual([]);
});

test('skin tones: five looks, light and dark, 1280 and 390', async ({ page, request, baseURL }) => {
  const tag = uid();
  const lines = await linesChat(request, `Tones look ${tag}`, `hello ${tag}`);
  const inbox = await inboxChat(request, `Tones look ${tag}`, `hello ${tag}`);
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });
  try {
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
            const panel = await openEmoji(page);
            // La fila de tonos y, en la grilla, los tonos de una mano (la primera de Smileys y personas con tonos).
            await panel.getByTestId('wa-emoji-skin-tone').click();
            await expect(panel.getByTestId('wa-emoji-tones')).toBeVisible();
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/emoji-tones-row-${app}-${look}-${theme}-${width}.png`, animations: 'disabled' });
            await page.keyboard.press('Escape');
            await expect(panel.getByTestId('wa-emoji-tones')).toHaveCount(0);
            // La segunda pestaña de categorías (la primera es Recientes): Smileys y personas.
            await panel.locator('.wa-emoji-tabs [role="tab"]').nth(1).click();
            const hand = panel.locator('.wa-emoji-grid button[data-emoji][data-skins]').first();
            await hand.scrollIntoViewIfNeeded();
            await hand.click({ button: 'right' });
            const skins = panel.getByTestId('wa-emoji-skins');
            await expect(skins).toBeVisible();
            for (const box of [(await panel.boundingBox())!, (await skins.boundingBox())!]) {
              expect(box.x).toBeGreaterThanOrEqual(0);
              expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
            }
            const pb = (await panel.boundingBox())!;
            const sb = (await skins.boundingBox())!;
            expect(sb.x + sb.width).toBeLessThanOrEqual(pb.x + pb.width + 1);
            expect(await sideScroll(page)).toBeLessThanOrEqual(1);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/emoji-tones-pop-${app}-${look}-${theme}-${width}.png`, animations: 'disabled' });
            await page.keyboard.press('Escape');
            await expect(skins).toHaveCount(0);
            await page.keyboard.press('Escape');
            await expect(page.getByTestId('expression-panel')).toHaveCount(0);
          }
        });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
