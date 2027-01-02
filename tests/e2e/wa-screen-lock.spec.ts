import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Bloqueo de pantalla de Lines e Inbox, como "Bloqueo de la app" de WhatsApp Web (components/chat-lock/ScreenLock.tsx):
 * - Ajustes › Apariencia › Bloqueo de pantalla: sin PIN, prenderlo pide ponerlo (Esc cierra sin prender nada);
 * - el candado de la lista y Ctrl+Alt+L tapan la pantalla; Esc no la destapa; un PIN mal da error; recargar sigue
 *   tapada; el PIN bueno la destapa;
 * - pasado el tiempo sin uso se tapa sola (reloj de la página adelantado), y una página abierta después de ese rato
 *   sale tapada desde el servidor;
 * - apagado, no hay candado;
 * - la pantalla bloqueada y el ajuste en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll de costado.
 * Por rol y testid. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('wa-screen-lock');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const PIN = '4826';
const COOKIE = 'zs_screen_lock';

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return errors;
}

async function ensurePin(request: APIRequestContext) {
  const r = await request.post('/api/groups/chat-lock', { data: { action: 'setPin', pin: PIN } });
  expect(r.ok() || r.status() === 409, await r.text()).toBe(true);
}

const uid = () => Math.random().toString(36).slice(2, 8);
const jid = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;
const dm = (chatId: string) => ({ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: `Contact ${uid()}`, providerMessageId: `e2e-${uid()}`, body: 'Hi there', timestamp: new Date().toISOString() });

/**
 * Un chat en Lines (número falso) y otro en Inbox (WhatsApp falso vinculado), una vez por archivo: sin chats las
 * dos apps muestran la bienvenida en lugar de la lista (y su fila del buscador, donde va el candado).
 */
let seeded = false;
async function seedChats(request: APIRequestContext) {
  if (seeded) return;
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Lock ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [dm(jid())] } })).ok()).toBe(true);

  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const rows = (await db.execute({ sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", args: [email] })).rows as unknown as Array<{ id: string; webhook_secret: string }>;
    const acc = rows[0];
    expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [dm(jid())] } })).ok()).toBe(true);
  } finally {
    db.close();
  }
  // El resumen del día va arriba de la lista: cerrado por hoy.
  await request.post('/api/inbox/brief', { data: { action: 'dismiss', day: new Date().toLocaleDateString('en-CA') } });
  seeded = true;
}

async function setScreenLock(request: APIRequestContext, value: 'off' | '1' | '15' | '60') {
  const r = await request.put('/api/chat-style', { data: { display: { screenLock: value } } });
  expect(r.ok(), await r.text()).toBe(true);
}

/**
 * La cookie del bloqueo escrita como la escribe la app (document.cookie, sin dominio): con addCookies quedaría otra
 * cookie del mismo nombre al lado, y la app leería la vieja.
 */
async function setLockCookie(page: Page, value: string) {
  if (!page.url().startsWith('http')) await page.goto('/robots.txt');
  await page.evaluate(([name, v]) => {
    document.cookie = `${name}=${v}; Path=/; Max-Age=86400; SameSite=Lax`;
  }, [COOKIE, value]);
}

/** Con next dev las rutas compilan en el primer pedido: que no sea el de la pantalla. */
async function warm(request: APIRequestContext) {
  for (const url of ['/api/groups/chat-lock', '/api/inbox/chat-lock', '/api/chat-style']) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
}

async function unlock(page: Page, pin: string) {
  const lock = page.getByTestId('screen-lock');
  await lock.getByTestId('screen-lock-pin').fill(pin);
  await lock.getByTestId('screen-lock-submit').click();
}

/** Tapada de verdad: el modal arriba de todo, con el foco en el PIN, y la página de atrás sin responder. */
async function expectLocked(page: Page) {
  const lock = page.getByTestId('screen-lock');
  await expect(lock).toBeVisible({ timeout: 60_000 });
  await expect(lock.getByTestId('screen-lock-pin')).toBeFocused();
  expect(await lock.evaluate((d) => (d as HTMLDialogElement).matches(':modal'))).toBe(true);
}

test.afterEach(async ({ request }) => {
  await setScreenLock(request, 'off');
});

test('Lines: turn screen lock on from Settings, lock it, unlock it with the PIN', async ({ page, request }) => {
  const errors = watchErrors(page);
  await warm(request);
  await seedChats(request);
  await setScreenLock(request, 'off');
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/lines/settings?tab=appearance', { waitUntil: 'networkidle' });
  const section = page.locator('[data-setting="screen-lock"]');
  await expect(section).toBeVisible({ timeout: 120_000 });
  await expect(section.locator('[data-option="screenLock-off"]')).toHaveAttribute('aria-pressed', 'true');

  // Sin PIN, prenderlo lo pide primero; Esc cierra sin prender nada. (El de la sección: la página tiene otro modal
  // del PIN, el de la carpeta del sidebar.)
  const dialog = section.getByTestId('chat-lock-pin-dialog');
  await section.locator('[data-option="screenLock-15"]').click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(section.locator('[data-option="screenLock-off"]')).toHaveAttribute('aria-pressed', 'true');
  await section.locator('[data-option="screenLock-15"]').click();
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('chat-lock-pin').fill(PIN);
  await dialog.getByTestId('chat-lock-again').fill(PIN);
  await dialog.getByTestId('chat-lock-submit').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(section.locator('[data-option="screenLock-15"]')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  // Poner el PIN no deja abierta la carpeta de chats bloqueados.
  expect(((await (await request.get('/api/groups/chat-lock')).json()) as { unlocked: boolean }).unlocked).toBe(false);

  // El candado de la lista tapa la pantalla; Esc no la destapa, tampoco dos seguidos (Chrome cierra el modal con el
  // segundo: se vuelve a abrir).
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.getByTestId('screen-lock-now').click({ timeout: 120_000 });
  await expectLocked(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expectLocked(page);

  // Un PIN mal da error y deja el campo vacío.
  await unlock(page, '0000');
  await expect(page.getByTestId('screen-lock-error')).toBeVisible();
  await expect(page.getByTestId('screen-lock-pin')).toHaveValue('');

  // Recargar no la destapa: sale tapada desde el servidor.
  await page.reload({ waitUntil: 'networkidle' });
  await expectLocked(page);

  await unlock(page, PIN);
  await expect(page.getByTestId('screen-lock')).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('screen-lock-now')).toBeVisible();

  // Ctrl+Alt+L, como WhatsApp Web.
  await page.keyboard.press('Control+Alt+KeyL');
  await expectLocked(page);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('screen-lock-error')).toBeVisible();
  await unlock(page, PIN);
  await expect(page.getByTestId('screen-lock')).toBeHidden({ timeout: 30_000 });
  expect(errors).toEqual([]);
});

test('Inbox: the same lock, after the idle time and when the page opens after it', async ({ page, request }) => {
  const errors = watchErrors(page);
  await warm(request);
  await seedChats(request);
  await ensurePin(request);
  await setScreenLock(request, '1');
  await page.setViewportSize({ width: 1280, height: 860 });

  // Abierta después de un rato sin uso: tapada desde el servidor.
  await setLockCookie(page, String(Date.now() - 5 * 60_000));
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expectLocked(page);
  await unlock(page, PIN);
  await expect(page.getByTestId('screen-lock')).toBeHidden({ timeout: 30_000 });

  // El candado de la lista.
  await page.getByTestId('screen-lock-now').click();
  await expectLocked(page);
  await unlock(page, PIN);
  await expect(page.getByTestId('screen-lock')).toBeHidden({ timeout: 30_000 });

  // Sin usarla, pasado el minuto se tapa sola (el reloj de la página adelantado).
  await page.clock.install();
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('screen-lock-now')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('screen-lock')).toBeHidden();
  await page.clock.fastForward('02:00');
  await page.clock.runFor(5_000);
  await expectLocked(page);
  await unlock(page, PIN);
  await expect(page.getByTestId('screen-lock')).toBeHidden({ timeout: 30_000 });

  // El ajuste también está en los Ajustes de Inbox; apagado, no hay candado.
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const section = page.locator('[data-setting="screen-lock"]');
  await expect(section).toBeVisible({ timeout: 120_000 });
  await expect(section.locator('[data-option="screenLock-1"]')).toHaveAttribute('aria-pressed', 'true');
  await section.locator('[data-option="screenLock-off"]').click();
  await expect(section.locator('[data-option="screenLock-off"]')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(page.locator('#ib-search')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('screen-lock-now')).toHaveCount(0);
  await expect(page.getByTestId('screen-lock')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the lock screen and the setting: five looks, light and dark, 1280 and 390', async ({ page, request, baseURL }) => {
  await warm(request);
  await seedChats(request);
  await ensurePin(request);
  await setScreenLock(request, '15');
  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        const name = `${look}-${theme}-${width}`;
        for (const app of ['lines', 'inbox'] as const) {
          await setLockCookie(page, 'L');
          await page.goto(app === 'lines' ? '/en/app/lines/inbox' : '/en/app/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expectLocked(page);
          const box = (await page.getByTestId('screen-lock-submit').boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/screen-lock-${app}-${name}.png`, animations: 'disabled' });
          await unlock(page, PIN);
          await expect(page.getByTestId('screen-lock')).toBeHidden({ timeout: 30_000 });
          // El candado de la lista, en la fila del buscador.
          const now = page.getByTestId('screen-lock-now');
          await expect(now).toBeVisible({ timeout: 60_000 });
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/screen-lock-list-${app}-${name}.png`, animations: 'disabled' });

          await page.goto(app === 'lines' ? '/en/app/lines/settings?tab=appearance' : '/en/app/inbox/settings', { waitUntil: 'networkidle' });
          const section = page.locator('[data-setting="screen-lock"]');
          await expect(section).toBeVisible({ timeout: 120_000 });
          await section.scrollIntoViewIfNeeded();
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await section.screenshot({ path: `${SHOTS}/screen-lock-settings-${app}-${name}.png`, animations: 'disabled' });
        }
      });
    }
  }
  await request.put('/api/profile/look', { data: { look: 'current' } });
});
