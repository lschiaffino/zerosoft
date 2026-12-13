import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, darse de baja de una lista (cuenta de Gmail de prueba, lib/inbox/unsubscribe.ts). Un correo con
 * List-Unsubscribe muestra Darse de baja al lado de quien lo manda; abre una confirmación que cierra con Esc y con un
 * clic afuera, y al confirmar pide la baja (un clic, RFC 8058), saca el hilo de la bandeja y el correo queda con "Baja
 * pedida". Si la lista solo tiene un link, se abre en otra pestaña. El botón y la confirmación se ven en los cinco
 * aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado. Todo por rol, id y testid; datos inventados.
 */

test.describe.configure({ timeout: process.env.ZS_SHOTS_DIR ? 900_000 : 300_000, mode: 'serial' });

const email = ownWorkspace('mail-unsub');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.ZS_SHOTS_DIR;

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Conecta el Gmail de prueba y devuelve el hilo y el correo recibido de `externalId`. */
async function mailThread(request: APIRequestContext, externalId: string): Promise<{ threadId: string; messageId: string }> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [row] = await query<{ thread_id: string; id: string }>(
    'SELECT m.thread_id, m.id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.account_id = ? AND t.external_id = ? AND m.from_me = 0 ORDER BY m.sent_at LIMIT 1',
    [String(account.id), externalId],
  );
  expect(row, externalId).toBeTruthy();
  return { threadId: String(row.thread_id), messageId: String(row.id) };
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('unsubscribe from a list in one click: confirm, the thread leaves the inbox, the email says so', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  // fake-t2: avisos del banco, con la baja en un clic y por correo.
  const { threadId, messageId } = await mailThread(request, 'fake-t2');
  const mail = page.locator(`[data-msg="${messageId}"]`);
  const btn = mail.getByTestId('mail-unsubscribe');
  const dialog = page.getByRole('alertdialog');

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(btn).toBeVisible({ timeout: 90_000 });
  await expect(btn).toHaveAttribute('data-method', 'oneclick');
  // Un correo sin lista no lo tiene.
  await expect(page.getByTestId('mail-unsubscribe')).toHaveCount(1);

  // Esc y un clic afuera cierran sin pedir nada.
  let patches = 0;
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && new URL(r.url()).pathname === `/api/inbox/messages/${messageId}`) patches++;
  });
  await btn.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('confirm-dialog-confirm')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await btn.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();
  expect(patches).toBe(0);

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390: el botón dentro del correo y la confirmación sin scroll de costado.
  for (const [i, look] of LOOKS.entries()) {
    // En CI, claro y oscuro alternados por aspecto; con capturas (ZS_SHOTS_DIR), los dos en cada uno.
    const themes = SHOTS ? (['light', 'dark'] as const) : ([i % 2 === 0 ? 'light' : 'dark'] as const);
    for (const theme of themes) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      for (const width of [1280, 390]) {
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await btn.scrollIntoViewIfNeeded();
          await expect(btn).toBeVisible({ timeout: 60_000 });
          const box = (await btn.boundingBox())!;
          const card = (await mail.locator('article').boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(card.x - 1);
          expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width + 1);
          // La cabecera del correo no crece por el botón: queda en la altura de una línea de botón chico.
          expect(box.height).toBeLessThanOrEqual(32);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/unsub-${look}-${theme}-${width}.png` });
          await btn.click();
          await expect(dialog).toBeVisible();
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/unsub-dialog-${look}-${theme}-${width}.png` });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        });
      }
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL! }]);
  await page.setViewportSize({ width: 1280, height: 900 });

  // Confirmar: la baja en un clic, el hilo sale de la bandeja y queda en Hecho.
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await btn.click();
  const done = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/inbox/messages/${messageId}`);
  await dialog.getByTestId('confirm-dialog-confirm').click();
  const res = await done;
  expect(res.status(), await res.text()).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, method: 'oneclick' });
  expect(JSON.parse(res.request().postData() ?? '{}')).toEqual({ action: 'unsubscribe' });
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await query<{ done_at: string | null }>('SELECT done_at FROM inbox_threads WHERE id = ?', [threadId]))[0]?.done_at ?? null, { timeout: 30_000 }).not.toBeNull();

  // Al volver al correo: "Baja pedida" en lugar del botón.
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(mail.getByTestId('mail-unsubscribed')).toBeVisible({ timeout: 60_000 });
  await expect(btn).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a list with only a link: the page opens in a new tab and the email is marked', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  // fake-t3 no tiene lista: se le pone una baja con solo un link.
  const { threadId, messageId } = await mailThread(request, 'fake-t3');
  await query('UPDATE inbox_messages SET meta = ? WHERE id = ?', [JSON.stringify({ unsub: { url: 'https://news.example.test/unsub?u=demo' } }), messageId]);
  await page.context().route('https://news.example.test/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<p>ok</p>' }));
  const mail = page.locator(`[data-msg="${messageId}"]`);
  const btn = mail.getByTestId('mail-unsubscribe');
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(btn).toBeVisible({ timeout: 90_000 });
  await expect(btn).toHaveAttribute('data-method', 'link');
  await btn.click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  const popup = page.context().waitForEvent('page');
  const done = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === `/api/inbox/messages/${messageId}`);
  await dialog.getByTestId('confirm-dialog-confirm').click();
  const tab = await popup;
  await expect.poll(() => tab.url()).toContain('news.example.test/unsub');
  await tab.close();
  const res = await done;
  expect(res.status(), await res.text()).toBe(200);
  expect(await res.json()).toMatchObject({ method: 'link' });
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(mail.getByTestId('mail-unsubscribed')).toBeVisible({ timeout: 60_000 });
  expect(errors).toEqual([]);
});
