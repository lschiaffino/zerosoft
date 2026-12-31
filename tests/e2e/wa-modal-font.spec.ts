import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * Los modales que se abren adentro del chat de Lines y de Inbox (Silenciar, Encuesta, Evento) van con la letra del
 * aspecto, como su título y los botones del pie, y no con la de WhatsApp que usa la bandeja (styles/groups-wa.css,
 * `.gr-inbox dialog.ui-modal`). Lo mismo que pasó con el selector del catálogo (#1900). En los cinco aspectos, claro
 * y oscuro, a 1280 y 390, sin scroll de costado. Por testid, rol y data-key. Capturas en E2E_SHOTS_DIR (en CI,
 * e2e-results/shots).
 */

test.describe.configure({ timeout: 600_000 });

const email = ownWorkspace('wa-modal-font');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const jid = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

function dm(chatId: string, name: string) {
  return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `e2e-${uid()}`, body: 'Hi there', timestamp: new Date().toISOString() };
}

async function linesChat(request: APIRequestContext, name: string): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Font ${uid()}` } });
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

/** Lo que dentro del modal tiene texto y no va con la letra de la página (salvo el título, que usa la de carteles). */
async function offFont(dialog: Locator): Promise<string[]> {
  return dialog.evaluate((d) => {
    const want = getComputedStyle(document.body).fontFamily;
    const bad: string[] = [];
    for (const el of [d, ...Array.from(d.querySelectorAll('label, button, p, span, legend'))]) {
      if (el !== d && !el.textContent?.trim()) continue;
      if (el.closest('.ui-modal-title, kbd, code')) continue;
      const font = getComputedStyle(el).fontFamily;
      if (font !== want) bad.push(`${el.tagName.toLowerCase()}.${String(el.className)}: ${font}`);
    }
    return bad;
  });
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function attach(page: Page, thread: Locator, key: 'poll' | 'event') {
  // Clic del DOM: en desarrollo el botón de Next tapa la esquina del campo a 390.
  await thread.locator('.wa-attach').first().evaluate((b) => (b as HTMLButtonElement).click());
  const menu = page.locator('.gr-menu-list.is-attach');
  await expect(menu).toBeVisible();
  await menu.locator(`[data-key="${key}"]`).click();
}

test('the modals inside the Lines and Inbox chat use the look font: five looks, light and dark, 1280 and 390', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  const name = `Font ${uid()}`;
  const lines = await linesChat(request, name);
  const inbox = await inboxChat(request, name);
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });
  // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de la pantalla.
  for (const url of [`/api/groups/chats/${lines}`, `/api/inbox/threads/${inbox}`]) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);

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
          const thread = page.locator(app === 'lines' ? '.gr-thread' : '.ib-wa-thread').first();
          await expect(thread.locator('.wa-bar')).toBeVisible({ timeout: 120_000 });
          const shot = async (what: string) => {
            expect(await sideScroll(page)).toBeLessThanOrEqual(1);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/modal-font-${what}-${app}-${look}-${theme}-${width}.png`, animations: 'disabled' });
          };

          // Silenciar: las filas de duraciones.
          const more = app === 'lines' ? page.getByRole('button', { name: 'More chat actions' }) : thread.locator('.gr-thread-actions').getByRole('button', { name: 'More actions' });
          await more.click();
          await page.getByTestId('menu-mute').click();
          const mute = page.locator('dialog[data-testid="mute-dialog"][open]');
          await expect(mute).toBeVisible({ timeout: 120_000 });
          expect(await offFont(mute)).toEqual([]);
          await shot('mute');
          await page.keyboard.press('Escape');
          await expect(mute).toHaveCount(0);

          // Encuesta y evento, desde el +.
          await attach(page, thread, 'poll');
          const poll = page.getByRole('dialog').filter({ has: page.locator('.gr-poll-fields') });
          await expect(poll).toBeVisible({ timeout: 120_000 });
          expect(await offFont(poll)).toEqual([]);
          await shot('poll');
          await page.keyboard.press('Escape');
          await expect(poll).toBeHidden();

          await attach(page, thread, 'event');
          const event = page.getByRole('dialog').filter({ has: page.getByTestId('event-dialog') });
          await expect(event).toBeVisible({ timeout: 120_000 });
          expect(await offFont(event)).toEqual([]);
          // "Empieza" es un fieldset: sin el borde gris del navegador alrededor de la fecha y la hora.
          const when = event.getByTestId('event-dialog').locator('fieldset').first();
          expect(await when.evaluate((f) => getComputedStyle(f).borderTopStyle)).toBe('none');
          await shot('event');
          await page.keyboard.press('Escape');
          await expect(event).toBeHidden();
        }
      });
    }
  }
  await request.put('/api/profile/look', { data: { look: 'current' } });
  expect(errors).toEqual([]);
});
