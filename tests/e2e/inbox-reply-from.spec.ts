import fs from 'node:fs';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, elegir desde qué dirección sale una respuesta de correo (alias "Enviar como" de Gmail, como Superhuman;
 * lib/inbox/send-as.ts). Con alias, el selector "De" sobre el campo arranca en la dirección a la que llegó el último
 * correo y lista las de la cuenta; cierra con Esc y con un clic afuera. Ninguna dirección mía recibe la respuesta.
 * Programar recuerda el alias (la lista de programados lo muestra) y mandar sale desde él (el mensaje lo muestra). Se
 * ve en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado. Todo por rol, id y testid;
 * direcciones inventadas.
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('mail-reply-from');
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const SALES = 'sales.demo@example.test';
const HELLO = 'hello.demo@example.test';

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Conecta el Gmail de prueba con dos alias y deja un hilo cuyo último correo (de otra persona) llegó al alias de ventas y a Bruno. */
async function aliasThread(request: APIRequestContext): Promise<{ threadId: string; own: string }> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string; address: string }>("SELECT a.id, a.address FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const own = String(account.address).toLowerCase();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const sendAs = JSON.stringify({ at: new Date().toISOString(), list: [{ email: own, name: '' }, { email: SALES, name: 'Sales team' }, { email: HELLO, name: '' }] });
  await query('UPDATE inbox_accounts SET send_as = ? WHERE id = ?', [sendAs, String(account.id)]);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? ORDER BY id LIMIT 1', [String(account.id)]);
  expect(thread, 'un hilo de correo').toBeTruthy();
  const threadId = String(thread.id);
  await query('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [threadId]);
  await query("UPDATE inbox_messages SET email_to = ?, email_cc = '' WHERE id = (SELECT id FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1)", [`Sales team <${SALES}>, Bruno Demo <bruno.demo@example.test>`, threadId]);
  // Con next dev (E2E_DEV) la ruta del hilo compila en el primer pedido: que no sea el de la pantalla.
  for (const url of [`/api/inbox/threads/${threadId}`, '/api/inbox/state', '/api/inbox/threads?view=inbox&cursor=&limit=60', '/api/inbox/scheduled']) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  return { threadId, own };
}

test('reply from a send-as alias: picker, defaults to the address it came to, scheduled and sent from it', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: 'off' } } })).ok()).toBe(true);
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const { threadId, own } = await aliasThread(request);
  const from = page.getByTestId('ib-reply-from');
  const to = page.getByTestId('ib-reply-to');
  const field = page.getByTestId('ib-composer-input');
  const later = page.getByTestId('ib-send-later');
  const menu = page.getByRole('listbox');

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(from).toBeVisible({ timeout: 90_000 });
  await expect(from).toHaveAttribute('aria-expanded', 'false');
  // Ninguna dirección mía recibe la respuesta: va a quien escribió y a Bruno, no al alias.
  await expect(to).toHaveAttribute('title', /bruno\.demo@example\.test/);
  await expect(to).not.toHaveAttribute('title', /sales\.demo@example\.test/);

  // El menú lista las tres direcciones, con el alias al que llegó el correo elegido; Esc y un clic afuera lo cierran.
  await from.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('option')).toHaveCount(3);
  await expect(menu.locator(`[data-value="${SALES}"]`)).toHaveAttribute('aria-selected', 'true');
  await expect(menu.locator(`[data-value="${own}"]`)).toHaveAttribute('aria-selected', 'false');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(from).toBeFocused();
  await from.click();
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(menu).toBeHidden();

  // Elegir otro alias: queda elegido y el foco vuelve al campo.
  await from.click();
  await menu.locator(`[data-value="${HELLO}"]`).click();
  await expect(menu).toBeHidden();
  await expect(field).toBeFocused();
  await from.click();
  await expect(menu.locator(`[data-value="${HELLO}"]`)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');

  // Programarla: el pedido lleva el alias y la lista de programados lo muestra.
  await field.fill(`Talk soon ${uid()}`);
  const scheduled = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/scheduled');
  await later.click();
  const when = page.getByRole('dialog');
  await expect(when).toBeVisible();
  await when.locator('[data-when-n="1"]').click();
  const sres = await scheduled;
  expect(sres.status()).toBe(201);
  expect(JSON.parse(sres.request().postData() ?? '{}')).toMatchObject({ from: HELLO });
  await expect(when).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('scheduled-from')).toHaveAttribute('title', HELLO, { timeout: 30_000 });
  const [plan] = ((await sres.json()) as { scheduled: Array<{ id: string; from?: string }> }).scheduled;
  expect(plan.from).toBe(HELLO);
  expect((await request.delete(`/api/inbox/scheduled/${plan.id}?all=1`)).ok()).toBe(true);

  // Mandar: el pedido lleva el alias, el correo guardado lo recuerda y el mensaje del hilo lo muestra.
  await expect(from).toBeVisible();
  await field.fill(`Talk soon ${uid()}`);
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inbox/threads/${threadId}/messages`);
  await field.press('ControlOrMeta+Enter');
  const res = await sent;
  expect(res.status()).toBe(201);
  expect(JSON.parse(res.request().postData() ?? '{}')).toMatchObject({ from: HELLO });
  await expect(field).toHaveValue('');
  const [mine] = await query<{ id: string; email_to: string; meta: string }>('SELECT id, email_to, meta FROM inbox_messages WHERE thread_id = ? AND from_me = 1 ORDER BY sent_at DESC, rowid DESC LIMIT 1', [threadId]);
  expect(mine.email_to).toContain('bruno.demo@example.test');
  expect(mine.email_to).not.toContain(SALES);
  expect(JSON.parse(mine.meta)).toMatchObject({ from: HELLO });
  await expect(page.locator(`[data-msg="${mine.id}"]`).getByTestId('mail-from')).toHaveAttribute('title', HELLO, { timeout: 30_000 });
  // Después de mandar desde un alias, la siguiente respuesta arranca en ese mismo alias.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(from).toBeVisible({ timeout: 60_000 });
  await from.click();
  await expect(menu.locator(`[data-value="${HELLO}"]`)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390: el selector y su lista dentro de la pantalla, sin scroll de costado.
  await query('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [threadId]);
  for (const look of LOOKS) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const width of [1280, 390]) {
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(from).toBeVisible({ timeout: 60_000 });
          const composer = (await page.locator('.ib-composer').boundingBox())!;
          const box = (await from.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(composer.x - 1);
          expect(box.x + box.width).toBeLessThanOrEqual(composer.x + composer.width + 1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          const shot = `inbox-reply-from-${look}-${theme}-${width}.png`;
          await page.screenshot({ path: SHOTS ? `${SHOTS}/${shot}` : testInfo.outputPath(shot) });
          await from.click();
          await expect(menu).toBeVisible();
          const list = (await menu.boundingBox())!;
          expect(list.x).toBeGreaterThanOrEqual(0);
          expect(list.x + list.width).toBeLessThanOrEqual(width + 1);
          // A 1280 la dirección de cada opción entra entera (antes la cortaba el ancho de la lista compartida).
          if (width > 500) {
            const cut = await menu.locator('.zs-msel-label').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length);
            expect(cut).toBe(0);
          }
          // Hover estable: pasar por una opción no mueve la lista.
          await menu.getByRole('option').nth(1).hover();
          expect((await menu.boundingBox())!.x).toBe(list.x);
          const open = `inbox-reply-from-menu-${look}-${theme}-${width}.png`;
          await page.screenshot({ path: SHOTS ? `${SHOTS}/${open}` : testInfo.outputPath(open) });
          await page.keyboard.press('Escape');
          await expect(menu).toBeHidden();
        });
      }
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
