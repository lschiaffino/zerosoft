import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, Boletines y suscripciones (cuenta de Gmail de prueba, lib/inbox/subscriptions.ts). La vista Boletines tiene
 * los correos de listas; "Administrar suscripciones" lista a quien los manda (Esc cierra), da de baja con una
 * confirmación en la fila y muestra quién sigue escribiendo después (el banco de prueba manda otro aviso después de la
 * baja). En el hilo, ese correo nuevo ofrece Bloquear: con la confirmación, el hilo sale de la bandeja y el correo dice
 * "Bloqueado"; desde la lista se desbloquea. 1280 y 390, los cinco aspectos en claro y oscuro, sin scroll de costado.
 * Todo por rol, id y testid; datos inventados.
 */

test.describe.configure({ timeout: process.env.ZS_SHOTS_DIR ? 900_000 : 300_000, mode: 'serial' });

const email = ownWorkspace('mail-subs');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.ZS_SHOTS_DIR;
const BANK = 'avisos@banco.example.test';

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

let accountId = '';

/** Conecta el Gmail de prueba (la primera vez) y sincroniza. */
async function sync(request: APIRequestContext): Promise<void> {
  if (!accountId) {
    const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
    expect(connect.status(), await connect.text()).toBeLessThan(400);
    const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
    expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
    accountId = String(account.id);
  }
  const res = await request.post('/api/inbox/gmail', { data: { accountId } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function bank(): Promise<{ threadId: string; messages: string[] }> {
  const rows = await query<{ thread_id: string; id: string }>(
    "SELECT m.thread_id, m.id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.account_id = ? AND t.external_id = 'fake-t2' AND m.from_me = 0 ORDER BY m.sent_at",
    [accountId],
  );
  expect(rows.length, 'el hilo del banco').toBeGreaterThan(0);
  return { threadId: String(rows[0].thread_id), messages: rows.map((r) => String(r.id)) };
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function openSubscriptions(page: Page) {
  await page.goto('/en/app/inbox/v/newsletters', { waitUntil: 'networkidle' });
  const open = page.getByTestId('inbox-subscriptions-open');
  await expect(open).toBeVisible({ timeout: 60_000 });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Subscriptions' });
  await expect(dialog).toBeVisible();
  const row = dialog.locator(`[data-testid="inbox-subscription"][data-handle="${BANK}"]`);
  await expect(row).toBeVisible({ timeout: 30_000 });
  return { dialog, row };
}

test('Newsletters lists the list emails; manage subscriptions unsubscribes and shows who keeps writing', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await sync(request);
  const { threadId } = await bank();

  // La vista: el banco está y el correo de una persona no.
  await page.goto('/en/app/inbox/v/newsletters', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('inbox-tab-newsletters')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator(`[data-testid="inbox-row"][data-thread="${threadId}"]`)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('inbox-row')).toHaveCount(1);

  // La lista de suscripciones: Esc cierra, el banco sin baja todavía.
  let { dialog, row } = await openSubscriptions(page);
  await expect(row).toHaveAttribute('data-unsubscribed', '0');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  ({ dialog, row } = await openSubscriptions(page));

  // Darse de baja: la fila pide confirmar (Cancelar vuelve), y al confirmar queda anotada.
  await row.getByTestId('inbox-subscription-unsubscribe').click();
  await expect(row.getByTestId('inbox-subscription-confirm')).toBeFocused();
  await row.getByRole('button', { name: 'Cancel' }).click();
  await expect(row.getByTestId('inbox-subscription-confirm')).toHaveCount(0);
  await row.getByTestId('inbox-subscription-unsubscribe').click();
  const patched = page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/api\/inbox\/messages\//.test(new URL(r.url()).pathname));
  await row.getByTestId('inbox-subscription-confirm').click();
  expect((await patched).status()).toBe(200);
  await expect(row).toHaveAttribute('data-unsubscribed', '1');
  await expect(row.getByTestId('inbox-subscription-status')).toBeVisible();
  await expect(row.getByTestId('inbox-subscription-unsubscribe')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // El banco sigue escribiendo (el Gmail de prueba manda otro aviso después de la baja): la lista lo marca.
  await sync(request);
  ({ dialog, row } = await openSubscriptions(page));
  await expect(row).toHaveAttribute('data-late', '1');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('block a sender that keeps writing from the thread, then unblock from the list', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const { threadId, messages } = await bank();
  expect(messages.length).toBeGreaterThanOrEqual(2);
  const [first, again] = messages;

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  // El primero dice que pediste la baja; el que llegó después ofrece Bloquear (y no otra vez Darse de baja).
  await expect(page.locator(`[data-msg="${first}"]`).getByTestId('mail-unsubscribed')).toBeVisible({ timeout: 90_000 });
  const late = page.locator(`[data-msg="${again}"]`);
  await expect(late.getByTestId('mail-block')).toBeVisible();
  await expect(late.getByTestId('mail-unsubscribe')).toHaveCount(0);

  // La confirmación: Esc cierra sin bloquear; al confirmar, el hilo sale de la bandeja.
  const confirm = page.getByRole('alertdialog');
  await late.getByTestId('mail-block').click();
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await late.getByTestId('mail-block').click();
  const blocked = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/subscriptions');
  await confirm.getByTestId('confirm-dialog-confirm').click();
  const res = await blocked;
  expect(res.status(), await res.text()).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, handle: BANK, threadIds: [threadId] });
  await expect.poll(async () => (await query<{ done_at: string | null }>('SELECT done_at FROM inbox_threads WHERE id = ?', [threadId]))[0]?.done_at ?? null, { timeout: 30_000 }).not.toBeNull();
  // Al volver al hilo (en Archivados): el correo dice "Bloqueado" en vez de ofrecer Bloquear.
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(late.getByTestId('mail-blocked')).toBeVisible({ timeout: 60_000 });
  await expect(late.getByTestId('mail-block')).toHaveCount(0);

  // Un aviso más del banco bloqueado llega directo a Hecho.
  await sync(request);
  await expect.poll(async () => (await bank()).messages.length, { timeout: 30_000 }).toBe(3);
  expect((await query<{ done_at: string | null; unread: number }>('SELECT done_at, unread FROM inbox_threads WHERE id = ?', [threadId]))[0]).toMatchObject({ unread: 0 });
  expect((await query<{ done_at: string | null }>('SELECT done_at FROM inbox_threads WHERE id = ?', [threadId]))[0].done_at).not.toBeNull();

  // Desde la lista: bloqueado, y se desbloquea.
  const { dialog, row } = await openSubscriptions(page);
  await expect(row).toHaveAttribute('data-blocked', '1');
  await row.getByTestId('inbox-subscription-unblock').click();
  await expect(row).toHaveAttribute('data-blocked', '0');
  await expect(row.getByTestId('inbox-subscription-block')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('newsletters bar and subscriptions dialog in the five looks, light and dark, at 1280 and 390', async ({ page, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  for (const [i, look] of LOOKS.entries()) {
    const themes = SHOTS ? (['light', 'dark'] as const) : ([i % 2 === 0 ? 'light' : 'dark'] as const);
    for (const theme of themes) {
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      for (const width of [1280, 390]) {
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          const { dialog, row } = await openSubscriptions(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const d = (await dialog.boundingBox())!;
          for (const el of [row, row.getByTestId('inbox-subscription-block')]) {
            const box = (await el.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(d.x - 1);
            expect(box.x + box.width).toBeLessThanOrEqual(d.x + d.width + 1);
          }
          if (width < 500) expect((await row.getByTestId('inbox-subscription-block').boundingBox())!.height).toBeGreaterThanOrEqual(40);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/subs-${look}-${theme}-${width}.png` });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          await expect(page.getByTestId('inbox-subscriptions-open')).toBeVisible();
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/newsletters-${look}-${theme}-${width}.png` });
        });
      }
    }
  }
  expect((await page.request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
