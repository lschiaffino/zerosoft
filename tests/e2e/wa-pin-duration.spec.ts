import path from 'path';
import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Fijar un mensaje por 24 horas, 7 días o 30 días, como en WhatsApp, en Lines y en Inbox (WhatsApp falso):
 * - "Fijar" del menú del mensaje abre el cuadro con 7 días elegido y el foco ahí; Esc y el telón lo cierran sin fijar;
 * - 24 horas fija (la franja de arriba) y el pin vence a las 24 horas;
 * - un pin vencido sale de la franja y el menú vuelve a ofrecer Fijar;
 * - a 1280 y 390, sin scroll lateral; el cuadro entero en la pantalla en los cinco aspectos, claro y oscuro.
 * Nombres, números y textos inventados; por testid y rol. Con E2E_SHOTS_DIR (o en CI) deja capturas.
 */

test.describe.configure({ timeout: 300_000 });

// Un workspace propio: la prueba de los aspectos cambia el de la cuenta.
const email = ownWorkspace('wa-pin-duration');
const FIRST_MS = 60_000;
const HOUR = 3_600_000;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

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
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `pin-duration-${name}.png`), animations: 'disabled' });
}

/** Un número falso de Lines conectado con un chat 1:1 que acaba de escribir. */
async function linesChat(request: APIRequestContext, body: string): Promise<{ chatId: string; name: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Fijar ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 15_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const name = `Matilde ${uid()}`;
  const jid = `${phone()}@s.whatsapp.net`;
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [message(jid, body, name)] } })).ok()).toBe(true);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]);
  return { chatId: String(chat.id), name };
}

/** WhatsApp de Inbox vinculado (falso) y un chat 1:1 que acaba de escribir. */
async function inboxChat(request: APIRequestContext, body: string): Promise<{ threadId: string; name: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const name = `Matilde ${uid()}`;
  const jid = `${phone()}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [message(jid, body, name)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const [th] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
  return { threadId: String(th.id), name };
}

/** "Fijar" desde el menú del mensaje (clic derecho, el mismo menú que la flecha). */
async function openPin(page: Page, bubble: Locator) {
  await expect(bubble).toBeVisible({ timeout: FIRST_MS });
  await bubble.click({ button: 'right' });
  await page.getByTestId('menu-pin').click();
}

/** Lo mismo en las dos apps, con el chat abierto: `bubble` es el mensaje y `pinnedOf()` lee pinned_at y pinned_until. */
async function pinFlow(page: Page, bubble: Locator, pinnedOf: () => Promise<{ at: unknown; until: unknown }>, shotName: string) {
  const dialog = page.locator('dialog[data-testid="pin-dialog"][open]');
  await expect(bubble).toBeVisible({ timeout: FIRST_MS });

  // 7 días elegido y con el foco, tres opciones; Esc cierra sin fijar.
  await openPin(page, bubble);
  await expect(dialog).toBeVisible({ timeout: FIRST_MS });
  await expect(page.getByTestId('pin-choice-604800')).toBeChecked();
  await expect(page.getByTestId('pin-choice-604800')).toBeFocused();
  await expect(dialog.getByRole('radio')).toHaveCount(3);
  await insideViewport(page, dialog.locator('form'));
  await shot(page, shotName);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect((await pinnedOf()).at).toBeNull();

  // Un clic en el telón tampoco fija.
  await openPin(page, bubble);
  await expect(dialog).toBeVisible();
  await page.mouse.click(3, 3);
  await expect(dialog).toBeHidden();
  expect((await pinnedOf()).at).toBeNull();

  // 24 horas: la franja de arriba y el vencimiento a las 24 horas.
  await openPin(page, bubble);
  await page.getByTestId('pin-choice-86400').check();
  const before = Date.now();
  await page.getByTestId('pin-confirm').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('pinned-bar').getByTestId('pinned-row')).toHaveCount(1, { timeout: 15_000 });
  await expect.poll(async () => (await pinnedOf()).until).not.toBeNull();
  const until = Date.parse(String((await pinnedOf()).until));
  expect(until - before).toBeGreaterThan(24 * HOUR - 5 * 60_000);
  expect(until - before).toBeLessThan(24 * HOUR + 5 * 60_000);
  await noSideScroll(page);
}

for (const width of [1280, 390]) {
  test.describe(`a ${width}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
    });

    test('Lines: fijar por 24 horas; Esc y el telón no fijan; vencido sale de la franja', async ({ page, request }) => {
      const errors = watchErrors(page);
      const body = `la dirección ${uid()}`;
      const { chatId } = await linesChat(request, body);
      const pinnedOf = async () => {
        const [r] = await sql('SELECT pinned_at, pinned_until FROM groups_messages WHERE chat_id = ? AND body = ?', [chatId, body]);
        return { at: r?.pinned_at ?? null, until: r?.pinned_until ?? null };
      };
      await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
      const bubble = page.locator('.gr-msg', { hasText: body });
      await pinFlow(page, bubble, pinnedOf, `lines-${width}`);

      // Pasan las 24 horas: al volver a abrir el chat ya no está fijado y el menú ofrece Fijar otra vez.
      await sql('UPDATE groups_messages SET pinned_until = ? WHERE chat_id = ? AND body = ?', [new Date(Date.now() - 60_000).toISOString(), chatId, body]);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(bubble).toBeVisible({ timeout: FIRST_MS });
      await expect(page.getByTestId('pinned-bar')).toHaveCount(0);
      await openPin(page, bubble);
      await expect(page.locator('dialog[data-testid="pin-dialog"][open]')).toBeVisible();
      await page.keyboard.press('Escape');
      expect(errors, errors.join('\n')).toEqual([]);
    });

    test('Inbox: fijar por 24 horas; Esc y el telón no fijan; vencido sale de la franja', async ({ page, request }) => {
      const errors = watchErrors(page);
      const body = `a las 9 ${uid()}`;
      const { threadId } = await inboxChat(request, body);
      const pinnedOf = async () => {
        const [r] = await sql('SELECT pinned_at, pinned_until FROM inbox_messages WHERE thread_id = ? AND body = ?', [threadId, body]);
        return { at: r?.pinned_at ?? null, until: r?.pinned_until ?? null };
      };
      await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
      const thread = page.locator('.ib-wa-thread');
      const bubble = thread.locator('.gr-msg', { hasText: body });
      await pinFlow(page, bubble, pinnedOf, `inbox-${width}`);

      await sql('UPDATE inbox_messages SET pinned_until = ? WHERE thread_id = ? AND body = ?', [new Date(Date.now() - 60_000).toISOString(), threadId, body]);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(bubble).toBeVisible({ timeout: FIRST_MS });
      await expect(thread.getByTestId('pinned-bar')).toHaveCount(0);
      await openPin(page, bubble);
      await expect(page.locator('dialog[data-testid="pin-dialog"][open]')).toBeVisible();
      await page.keyboard.press('Escape');
      expect(errors, errors.join('\n')).toEqual([]);
    });
  });
}

test('el cuadro de cuánto dura el pin en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, baseURL }) => {
  test.setTimeout(480_000);
  const lines = await linesChat(request, `el código ${uid()}`);
  const inbox = await inboxChat(request, `el horario ${uid()}`);
  const dialog = page.locator('dialog[data-testid="pin-dialog"][open]');
  try {
    for (const look of LOOKS) {
      // Fuera de la app antes de cambiar el aspecto: la página abierta se entera del cambio, se recarga sola y cortaba
      // el goto siguiente (net::ERR_ABORTED en el primer paso de un aspecto nuevo, CI de main 2026-12-24).
      await page.goto('about:blank');
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      // Lines claro a 1280 y oscuro a 390; Inbox al revés: las cuatro combinaciones en cada aspecto.
      for (const [app, theme, width] of [
        ['lines', 'light', 1280],
        ['lines', 'dark', 390],
        ['inbox', 'dark', 1280],
        ['inbox', 'light', 390],
      ] as const) {
        await test.step(`${app} ${look} ${theme} ${width}`, async () => {
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
          await page.goto(app === 'lines' ? `/en/app/lines/inbox/${lines.chatId}` : `/en/app/inbox?t=${inbox.threadId}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const bubble = page.locator('.gr-msg', { hasText: app === 'lines' ? 'el código' : 'el horario' });
          await expect(bubble).toBeVisible({ timeout: FIRST_MS });
          await openPin(page, bubble);
          await expect(dialog).toBeVisible({ timeout: FIRST_MS });
          await insideViewport(page, dialog.locator('form'));
          // Las tres opciones y los dos botones a la vista, sin cortarse.
          for (const el of [...(await dialog.getByRole('radio').all()), page.getByTestId('pin-cancel'), page.getByTestId('pin-confirm')]) await expect(el).toBeInViewport();
          await shot(page, `${app}-${look}-${theme}-${width}`);
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        });
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
