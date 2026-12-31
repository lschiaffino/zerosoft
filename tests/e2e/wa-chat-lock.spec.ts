import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * Chats bloqueados en Lines y en Inbox, como "Bloquear chat" de WhatsApp (lib/chat-lock.ts), con el WhatsApp falso:
 * - Bloquear chat en el menú del chat pide poner el PIN la primera vez (Esc cierra sin bloquear; dos PIN distintos
 *   no se guardan); el chat sale de la lista y aparece la fila "Chats bloqueados";
 * - la fila pide el PIN (uno mal da error), muestra el chat y lo abre; salir cierra la carpeta;
 * - el link a un chat bloqueado muestra el candado y abre con el PIN;
 * - Desbloquear chat lo devuelve a la lista;
 * - la fila, el PIN, la carpeta y el candado en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll de
 *   costado y con el diálogo dentro de la pantalla.
 * Nombres inventados; por rol, testid y data-key. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('wa-chat-lock');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const PIN = '2580';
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

/** Chats de Lines con un número falso nuevo, uno por nombre; devuelve sus ids en el mismo orden. */
async function linesChats(request: APIRequestContext, names: string[]): Promise<string[]> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Lock ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const ids: string[] = [];
  for (const name of names) {
    const chat = jid();
    expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [dm(chat, name)] } })).ok()).toBe(true);
    const [row] = await query<{ id: string }>('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [id, chat]);
    ids.push(String(row.id));
  }
  return ids;
}

/** Chats de Inbox con el WhatsApp falso vinculado; devuelve sus ids en el mismo orden. */
async function inboxChats(request: APIRequestContext, names: string[]): Promise<string[]> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const [acc] = await query<{ id: string; webhook_secret: string }>("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const ids: string[] = [];
  for (const name of names) {
    const chat = jid();
    expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [dm(chat, name)] } })).ok()).toBe(true);
    const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), chat]);
    ids.push(String(thread.id));
  }
  return ids;
}

/** El PIN de la persona (vale para las dos apps): lo pone si no tiene. */
async function ensurePin(request: APIRequestContext) {
  const r = await request.post('/api/groups/chat-lock', { data: { action: 'setPin', pin: PIN } });
  expect(r.ok() || r.status() === 409, await r.text()).toBe(true);
}

/** Clic derecho sobre la fila y la opción del menú por su clave. */
async function rowAction(page: Page, row: ReturnType<Page['locator']>, key: string) {
  await row.scrollIntoViewIfNeeded();
  await row.click({ button: 'right' });
  const menu = page.getByTestId('context-menu');
  await expect(menu).toBeVisible();
  await menu.locator(`[role="menuitem"][data-key="${key}"]`).click();
  await expect(menu).toHaveCount(0);
}

async function enterPin(page: Page, pin: string) {
  // Con un chat bloqueado abierto hay dos modales del PIN en la página (el de la lista y el del candado): el abierto.
  const dialog = page.getByTestId('chat-lock-pin-dialog').filter({ visible: true });
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('chat-lock-pin').fill(pin);
  await dialog.getByTestId('chat-lock-submit').click();
}

test('Lines: lock a chat, set the PIN, open Locked chats and a locked link with it, unlock it', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const [secret, open] = await linesChats(request, [`Secret ${tag}`, `Open ${tag}`]);
  // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de la pantalla.
  for (const url of ['/api/groups/chat-lock', '/api/groups/chats?filter=all&meta=0']) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  const row = page.locator(`[data-chat-id="${secret}"]`);
  await expect(row).toBeVisible({ timeout: 120_000 });
  await expect(page.locator(`[data-chat-id="${open}"]`)).toBeVisible();
  await expect(page.getByTestId('chat-lock-entry')).toHaveCount(0);

  // La primera vez pide el PIN; Esc cierra sin bloquear.
  await rowAction(page, row, 'lock');
  const dialog = page.getByTestId('chat-lock-pin-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('chat-lock-pin')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(row).toBeVisible();

  // Dos PIN distintos no se guardan; iguales, sí, y el chat se va de la lista.
  await rowAction(page, row, 'lock');
  await dialog.getByTestId('chat-lock-pin').fill(PIN);
  await dialog.getByTestId('chat-lock-again').fill('2581');
  await page.keyboard.press('Enter');
  await expect(dialog.getByTestId('chat-lock-error')).toBeVisible();
  await dialog.getByTestId('chat-lock-again').fill(PIN);
  await dialog.getByTestId('chat-lock-submit').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(row).toHaveCount(0);
  const entry = page.getByTestId('chat-lock-entry');
  await expect(entry).toBeVisible();
  await expect(page.locator(`[data-chat-id="${open}"]`)).toBeVisible();

  // Al volver a entrar sigue afuera; la fila pide el PIN (uno mal da error).
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await expect(page.locator(`[data-chat-id="${open}"]`)).toBeVisible({ timeout: 60_000 });
  await expect(row).toHaveCount(0);
  await page.getByTestId('chat-lock-entry').click();
  await enterPin(page, '0000');
  await expect(dialog.getByTestId('chat-lock-error')).toBeVisible();
  await dialog.getByTestId('chat-lock-pin').fill(PIN);
  await dialog.getByTestId('chat-lock-submit').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('chat-lock-head')).toBeVisible();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(`[data-chat-id="${open}"]`)).toHaveCount(0);
  // Se abre como cualquier chat.
  await row.click();
  await expect(page.locator('textarea.wa-input')).toBeVisible({ timeout: 120_000 });

  // Salir cierra la carpeta: el link al chat muestra el candado y abre con el PIN.
  await page.getByTestId('chat-lock-back').click();
  await expect(page.getByTestId('chat-lock-head')).toHaveCount(0);
  await page.goto(`/en/app/lines/inbox/${secret}`, { waitUntil: 'networkidle' });
  const gate = page.getByTestId('chat-lock-gate');
  await expect(gate).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('textarea.wa-input')).toHaveCount(0);
  await gate.getByTestId('chat-lock-gate-open').click();
  await enterPin(page, PIN);
  await expect(page.locator('textarea.wa-input')).toBeVisible({ timeout: 120_000 });

  // Desbloquear chat, adentro de la carpeta (ya abierta), lo devuelve a la lista.
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.getByTestId('chat-lock-entry').click();
  await expect(page.getByTestId('chat-lock-head')).toBeVisible({ timeout: 30_000 });
  await rowAction(page, row, 'lock');
  await expect(row).toHaveCount(0);
  await page.getByTestId('chat-lock-back').click();
  await expect(row).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});

test('Inbox: lock a WhatsApp chat, open Locked chats and a locked link with the PIN, unlock it', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  await ensurePin(request);
  const [secret, open] = await inboxChats(request, [`Secret ${tag}`, `Open ${tag}`]);
  for (const url of ['/api/inbox/chat-lock', '/api/inbox/state', `/api/inbox/threads/${open}`]) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  // El resumen del día va arriba de la lista: cerrado por hoy.
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const row = page.locator('[data-chat-row]', { hasText: `Secret ${tag}` });
  const other = page.locator('[data-chat-row]', { hasText: `Open ${tag}` });
  await expect(row).toBeVisible({ timeout: 120_000 });

  // Con el PIN ya puesto (es el mismo de Lines), bloquear no pregunta nada.
  await rowAction(page, row, 'lock');
  await expect(row).toHaveCount(0);
  await expect(other).toBeVisible();
  const entry = page.getByTestId('chat-lock-entry');
  await expect(entry).toBeVisible({ timeout: 30_000 });

  await entry.click();
  await enterPin(page, PIN);
  await expect(page).toHaveURL(/\/app\/inbox\/v\/locked/, { timeout: 60_000 });
  await expect(page.getByTestId('chat-lock-head')).toBeVisible({ timeout: 60_000 });
  await expect(row).toBeVisible({ timeout: 60_000 });
  await expect(other).toHaveCount(0);

  // Salir cierra la carpeta; el link al chat muestra el candado y abre con el PIN.
  await page.getByTestId('chat-lock-back').click();
  await expect(page).not.toHaveURL(/\/v\/locked/, { timeout: 60_000 });
  await page.goto(`/en/app/inbox?t=${secret}`, { waitUntil: 'networkidle' });
  const gate = page.getByTestId('chat-lock-gate');
  await expect(gate).toBeVisible({ timeout: 120_000 });
  await gate.getByTestId('chat-lock-gate-open').click();
  await enterPin(page, PIN);
  await expect(page.getByTestId('composer-input')).toBeVisible({ timeout: 120_000 });

  // La carpeta cerrada no se abre por la URL: vuelve a la bandeja.
  await request.post('/api/inbox/chat-lock', { data: { action: 'relock' } });
  await page.context().clearCookies({ name: 'zs_chat_unlock' });
  await page.goto('/en/app/inbox/v/locked', { waitUntil: 'networkidle' });
  await expect(page).not.toHaveURL(/\/v\/locked/, { timeout: 60_000 });

  // Desbloquear chat lo devuelve a la bandeja.
  await page.getByTestId('chat-lock-entry').click();
  await enterPin(page, PIN);
  await expect(page.getByTestId('chat-lock-head')).toBeVisible({ timeout: 60_000 });
  await rowAction(page, row, 'lock');
  await expect(row).toHaveCount(0);
  await page.getByTestId('chat-lock-back').click();
  await expect(row).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('the Locked chats row, the PIN, the folder and the lock screen: five looks, light and dark, 1280 and 390', async ({ page, request, baseURL }) => {
  const tag = uid();
  await ensurePin(request);
  const long = `Very long contact name for a locked chat that does not fit in one row ${tag}`;
  const [lines] = await linesChats(request, [long]);
  const [inbox] = await inboxChats(request, [long]);
  for (const r of [
    request.post('/api/groups/chat-lock', { data: { action: 'lock', ids: [lines] } }),
    request.post('/api/inbox/chat-lock', { data: { action: 'lock', ids: [inbox] } }),
  ])
    expect((await r).ok()).toBe(true);
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });

  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        const name = `${look}-${theme}-${width}`;
        for (const app of ['lines', 'inbox'] as const) {
          await page.context().clearCookies({ name: 'zs_chat_unlock' });
          await page.goto(app === 'lines' ? '/en/app/lines/inbox' : '/en/app/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const entry = page.getByTestId('chat-lock-entry');
          await expect(entry).toBeVisible({ timeout: 120_000 });
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/chat-lock-row-${app}-${name}.png`, animations: 'disabled' });

          // El PIN: dentro de la pantalla; Esc cierra y un clic afuera también.
          await entry.click();
          const dialog = page.getByTestId('chat-lock-pin-dialog');
          await expect(dialog).toBeVisible();
          const box = (await dialog.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/chat-lock-pin-${app}-${name}.png`, animations: 'disabled' });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          await entry.click();
          await expect(dialog).toBeVisible();
          await page.mouse.click(2, 2);
          await expect(dialog).toBeHidden();

          // La carpeta abierta, con el nombre largo.
          await entry.click();
          await enterPin(page, PIN);
          const head = page.getByTestId('chat-lock-head');
          await expect(head).toBeVisible({ timeout: 60_000 });
          // El mismo encabezado en las dos apps: flecha sola (con su nombre para lectores), el título de la carpeta y "Cambiar PIN".
          await expect(head.getByRole('heading')).toBeVisible();
          await expect(page.getByTestId('chat-lock-back')).toHaveAttribute('aria-label', /.+/);
          expect((await page.getByTestId('chat-lock-back').innerText()).trim()).toBe('');
          // En el teléfono, el selector de vista de Inbox dice la carpeta abierta (no "Inbox").
          if (app === 'inbox' && width < 1024) await expect(page.locator('#ib-view-select')).toHaveValue('v:locked');
          await expect(page.locator(app === 'lines' ? `[data-chat-id="${lines}"]` : '[data-chat-row]', { hasText: long })).toBeVisible({ timeout: 60_000 });
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/chat-lock-folder-${app}-${name}.png`, animations: 'disabled' });
          await page.getByTestId('chat-lock-back').click();
          await expect(page.getByTestId('chat-lock-head')).toHaveCount(0, { timeout: 60_000 });

          // El candado en lugar del chat.
          await page.goto(app === 'lines' ? `/en/app/lines/inbox/${lines}` : `/en/app/inbox?t=${inbox}`, { waitUntil: 'networkidle' });
          await expect(page.getByTestId('chat-lock-gate')).toBeVisible({ timeout: 120_000 });
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/chat-lock-gate-${app}-${name}.png`, animations: 'disabled' });
          // En el teléfono la lista no se ve: la flecha vuelve a los chats. En la computadora la lista está al lado.
          const back = page.getByTestId('chat-lock-gate-back');
          if (width < 1024) {
            await back.click();
            await expect(page.getByTestId('chat-lock-gate')).toHaveCount(0, { timeout: 60_000 });
            await expect(page.getByTestId('chat-lock-entry')).toBeVisible({ timeout: 60_000 });
          } else await expect(back).toBeHidden();
        }
      });
    }
  }
  await request.put('/api/profile/look', { data: { look: 'current' } });
});
