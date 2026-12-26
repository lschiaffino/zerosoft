import path from 'path';
import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Silenciar un chat por 8 horas, 1 semana o siempre, como WhatsApp, en Lines y en Inbox (WhatsApp falso):
 * - Lines: el ⋯ del chat, el menú de la fila y la llave de los detalles abren el cuadro de WhatsApp Web
 *   (8 horas elegido); Esc y el telón lo cierran sin silenciar; 1 semana guarda la fecha y los detalles
 *   dicen hasta cuándo; siempre no muestra fecha; apagar la llave vuelve a avisar;
 * - Inbox: el ⋯ del chat tiene un solo "Silenciar" (con íconos en cada ítem, como Lines) que abre el mismo cuadro; el
 *   menú de la fila ofrece "Silenciar siempre" junto a 8 horas y 1 semana;
 * - a 1280 y 390, sin scroll lateral; el cuadro entero en la pantalla en los cinco aspectos, claro y oscuro.
 * Nombres y números inventados. Con MUTE_SHOTS=<carpeta> deja capturas.
 */

const FIRST_MS = 60_000;
const SHOTS = process.env.MUTE_SHOTS;
const ALWAYS = '9999-12-31T00:00:00.000Z';
const HOUR = 3_600_000;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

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

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

function message(chatId: string, body: string, senderName: string) {
  return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName, providerMessageId: `e2e-${uid()}`, body, timestamp: new Date().toISOString() };
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
}

/** El cuadro entero en la pantalla, ya quieto (en el teléfono sube desde abajo como hoja); 1px de redondeo. */
async function insideViewport(page: Page, el: Locator) {
  await el.evaluate((node) => Promise.all(node.closest('dialog')!.getAnimations({ subtree: true }).map((a) => a.finished)));
  const b = (await el.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(b.x).toBeGreaterThanOrEqual(-1);
  expect(b.y).toBeGreaterThanOrEqual(-1);
  expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 1);
  expect(b.y + b.height).toBeLessThanOrEqual(vp.height + 1);
}

async function shot(page: Page, name: string) {
  await noSideScroll(page);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

/** Un número falso de Lines conectado con un chat 1:1 que acaba de escribir. */
async function linesChat(request: APIRequestContext): Promise<{ chatId: string; name: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Silencio ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const name = `Matilde ${uid()}`;
  const jid = `${phone()}@s.whatsapp.net`;
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [message(jid, 'hola', name)] } })).ok()).toBe(true);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]);
  return { chatId: String(chat.id), name };
}

const linesMutedUntil = async (chatId: string) => (await sql('SELECT muted_until FROM groups_chats WHERE id = ?', [chatId]))[0]?.muted_until ?? null;

for (const width of [1280, 390]) {
  test.describe(`a ${width}`, () => {
    test.beforeEach(async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width, height: 800 });
    });

    test('Lines: silenciar 1 semana o siempre desde el ⋯, la fila y los detalles; Esc y el telón no silencian', async ({ page, request }) => {
      const errors = watchErrors(page);
      await request.put('/api/groups/prefs', { data: { line: 'all' } });
      const { chatId, name } = await linesChat(request);

      await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: FIRST_MS });
      const more = page.getByRole('button', { name: 'More chat actions' });
      const dialog = page.locator('dialog[data-testid="mute-dialog"][open]');

      // El ⋯ abre el cuadro con 8 horas elegido y el foco ahí; Esc lo cierra sin silenciar.
      await more.click();
      await page.getByTestId('menu-mute').click();
      await expect(dialog).toBeVisible({ timeout: FIRST_MS });
      await expect(page.getByTestId('mute-choice-8h')).toBeChecked();
      await expect(page.getByTestId('mute-choice-8h')).toBeFocused();
      await expect(dialog.getByRole('radio')).toHaveCount(3);
      await insideViewport(page, dialog.locator('form'));
      await shot(page, `lines-${width}-dialog`);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      expect(await linesMutedUntil(chatId)).toBeNull();

      // Un clic en el telón tampoco silencia.
      await more.click();
      await page.getByTestId('menu-mute').click();
      await expect(dialog).toBeVisible();
      await page.mouse.click(3, 3);
      await expect(dialog).toBeHidden();
      expect(await linesMutedUntil(chatId)).toBeNull();

      // 1 semana: la fecha queda a 7 días.
      await more.click();
      await page.getByTestId('menu-mute').click();
      await page.getByTestId('mute-choice-week').check();
      const before = Date.now();
      await page.getByTestId('mute-confirm').click();
      await expect(dialog).toBeHidden();
      await expect.poll(async () => linesMutedUntil(chatId)).not.toBeNull();
      const until = Date.parse(String(await linesMutedUntil(chatId)));
      expect(until - before).toBeGreaterThan(7 * 24 * HOUR - 5 * 60_000);
      expect(until - before).toBeLessThan(7 * 24 * HOUR + 5 * 60_000);

      // Los detalles: la llave prendida y hasta cuándo.
      await more.click();
      await page.getByTestId('menu-details').click();
      const sw = page.getByTestId('details-mute');
      await sw.scrollIntoViewIfNeeded({ timeout: FIRST_MS });
      await expect(sw).toBeChecked();
      await expect(page.getByTestId('details-muted-until')).toBeVisible();
      await shot(page, `lines-${width}-details-week`);

      // Apagarla vuelve a avisar; prenderla abre el cuadro y "siempre" no muestra fecha.
      await sw.click();
      await expect(sw).not.toBeChecked();
      await expect.poll(async () => linesMutedUntil(chatId)).toBeNull();
      await sw.click();
      await expect(dialog).toBeVisible();
      await page.getByTestId('mute-choice-always').check();
      await page.getByTestId('mute-confirm').click();
      await expect.poll(async () => linesMutedUntil(chatId)).toBe(ALWAYS);
      await expect(sw).toBeChecked();
      await expect(page.getByTestId('details-muted-until')).toHaveCount(0);
      await shot(page, `lines-${width}-details-always`);
      await page.keyboard.press('Escape');

      // Desde la fila de la lista (en el teléfono, la lista es otra pantalla): volver a avisar y silenciar 8 horas.
      await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
      const row = page.locator(`[data-testid="chat-row"][data-chat-id="${chatId}"]`);
      await expect(row).toHaveClass(/is-muted/, { timeout: FIRST_MS });
      await page.getByRole('button', { name: `Options for ${name}` }).click();
      await page.getByTestId('menu-mute').click();
      await expect.poll(async () => linesMutedUntil(chatId)).toBeNull();
      await expect(row).not.toHaveClass(/is-muted/);
      await page.getByRole('button', { name: `Options for ${name}` }).click();
      await page.getByTestId('menu-mute').click();
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeHidden();
      await expect(row).toHaveClass(/is-muted/);
      const eight = Date.parse(String(await linesMutedUntil(chatId))) - Date.now();
      expect(eight).toBeGreaterThan(7 * HOUR);
      expect(eight).toBeLessThan(9 * HOUR);
      await shot(page, `lines-${width}-row`);
      expect(errors, errors.join('\n')).toEqual([]);
    });

    test('Inbox: el ⋯ del chat abre el cuadro de silenciar, siempre no muestra "hasta"', async ({ page, request }) => {
      const errors = watchErrors(page);
      await request.post('/api/inbox/whatsapp', waLinkIp());
      await expect
        .poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 })
        .toBe('connected');
      const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
      const name = `Ofelia ${uid()}`;
      const jid = `${phone()}@s.whatsapp.net`;
      expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [message(jid, 'hola', name)] } })).ok()).toBe(true);
      const [thread] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
      const threadId = String(thread.id);
      const mutedUntil = async () => (await sql('SELECT muted_until FROM inbox_threads WHERE id = ?', [threadId]))[0]?.muted_until ?? null;

      await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
      const conv = page.locator('.ib-wa-thread');
      await expect(conv.locator('.gr-thread-head')).toContainText(name, { timeout: FIRST_MS });
      const more = conv.locator('.gr-thread-actions').getByRole('button', { name: 'More actions' });
      const dialog = page.locator('dialog[data-testid="mute-dialog"][open]');
      // Un solo "Silenciar" en el ⋯ (como Lines), y cada ítem con su ícono.
      await more.click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      await expect(page.getByTestId('menu-mute8h')).toHaveCount(0);
      await expect(page.getByTestId('menu-muteWeek')).toHaveCount(0);
      await expect(page.getByTestId('menu-muteAlways')).toHaveCount(0);
      expect(await menu.getByRole('menuitem').count()).toBeGreaterThan(10);
      await expect(menu.locator('[role="menuitem"]:not(:has(.gr-menu-glyph))')).toHaveCount(0);
      await shot(page, `inbox-${width}-menu`);
      // Abre el cuadro de WhatsApp Web con 8 horas elegido; Esc lo cierra sin silenciar.
      await page.getByTestId('menu-mute').click();
      await expect(dialog).toBeVisible({ timeout: FIRST_MS });
      await expect(page.getByTestId('mute-choice-8h')).toBeChecked();
      await insideViewport(page, dialog.locator('form'));
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      expect(await mutedUntil()).toBeNull();
      // Siempre.
      await more.click();
      await page.getByTestId('menu-mute').click();
      await page.getByTestId('mute-choice-always').check();
      await page.getByTestId('mute-confirm').click();
      await expect(dialog).toBeHidden();
      await expect.poll(mutedUntil).toBe(ALWAYS);

      // En la info del contacto: silenciado, sin "hasta 9999".
      await more.click();
      await page.getByTestId('menu-unmute').waitFor();
      await page.keyboard.press('Escape');
      await more.click();
      await page.getByRole('menuitem', { name: 'Contact info' }).click();
      await expect(page.getByTestId('ib-mute-row')).toBeVisible({ timeout: FIRST_MS });
      await expect(page.getByTestId('ib-muted-until')).toHaveCount(0);
      await shot(page, `inbox-${width}-info`);
      expect(errors, errors.join('\n')).toEqual([]);
    });
  });
}

/** El aspecto es de la cuenta (users.ui_look manda sobre la cookie zs_look); el usuario demo es compartido. */
async function setLook(request: APIRequestContext, look: (typeof LOOKS)[number]) {
  const res = await request.put('/api/profile/look', { data: { look } });
  expect(res.ok(), await res.text()).toBe(true);
}

test('Lines: el cuadro de silenciar entra entero en los cinco aspectos, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(300_000);
  await request.put('/api/groups/prefs', { data: { line: 'all' } });
  const { chatId, name } = await linesChat(request);
  try {
    for (const look of LOOKS) {
      await setLook(request, look);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        const context = await browser.newContext({ baseURL });
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        const page = await context.newPage();
        const errors = watchErrors(page);
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: FIRST_MS });
        await page.getByRole('button', { name: 'More chat actions' }).click();
        await page.getByTestId('menu-mute').click();
        const dialog = page.locator('dialog[data-testid="mute-dialog"][open]');
        await expect(dialog).toBeVisible({ timeout: FIRST_MS });
        await insideViewport(page, dialog.locator('form'));
        await noSideScroll(page);
        await info.attach(`mute-${look}-${theme}-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `look-${look}-${theme}-${width}.png`) });
        await page.getByTestId('mute-cancel').click();
        await expect(dialog).toBeHidden();
        expect(errors, errors.join('\n')).toEqual([]);
        await context.close();
      }
    }
  } finally {
    await setLook(request, 'current');
  }
  expect(await linesMutedUntil(chatId)).toBeNull();
});
