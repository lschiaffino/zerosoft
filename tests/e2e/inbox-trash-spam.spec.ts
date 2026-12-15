import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, papelera y spam de correo (lib/inbox/email-bin.ts) con la cuenta de Gmail de prueba: # manda el hilo a la
 * papelera desde la lista (sale al instante, Deshacer lo devuelve), ! desde el menú Más del hilo abierto lo reporta
 * como spam, y en Sacados de Inbox queda marcado y se recupera. El menú Más y Sacados se ven en los cinco aspectos,
 * claro y oscuro, a 1280 y a 390, sin scroll de costado. Todo por testid, rol y la base; datos inventados.
 */

test.describe.configure({ timeout: process.env.ZS_SHOTS_DIR ? 900_000 : 300_000, mode: 'serial' });

const email = ownWorkspace('mail-bin');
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

/** Conecta el Gmail de prueba (una vez) y devuelve el id de cada hilo por su id de Gmail. */
async function mailThreads(request: APIRequestContext): Promise<Record<string, string>> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const rows = await query<{ id: string; external_id: string }>('SELECT id, external_id FROM inbox_threads WHERE account_id = ?', [String(account.id)]);
  return Object.fromEntries(rows.map((r) => [String(r.external_id), String(r.id)]));
}

const bin = async (id: string) => (await query<{ email_bin: string | null; removed_at: string | null }>('SELECT email_bin, removed_at FROM inbox_threads WHERE id = ?', [id]))[0];
const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const row = (page: Page, id: string) => page.locator(`[data-testid="inbox-row"][data-thread="${id}"]`);

test('# moves an email to the trash from the list, with Undo; ! from More reports spam; Removed from Inbox restores it', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const ids = await mailThreads(request);
  const asado = ids['fake-t3'];
  const contract = ids['fake-t1'];

  // # sobre el hilo abierto (foco fuera de los campos): sale de la lista y queda en la papelera.
  await page.goto(`/en/app/inbox?t=${asado}`, { waitUntil: 'networkidle' });
  await expect(row(page, asado)).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('inbox-convo-more')).toBeVisible({ timeout: 90_000 });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const trashed = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/threads' && (r.request().postData() ?? '').includes('"trash"'));
  await page.keyboard.press('#');
  const res = await trashed;
  expect(await res.json()).toEqual({ changed: [asado] });
  await expect(row(page, asado)).toHaveCount(0);
  expect(await bin(asado)).toMatchObject({ email_bin: 'trash', removed_at: expect.any(String) });

  // Deshacer en el aviso: vuelve a la lista y sale de la papelera.
  const toast = page.locator('.ib-toast').filter({ has: page.locator('button') }).last();
  const restored = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/inbox/threads' && (r.request().postData() ?? '').includes('"restore"'));
  await toast.getByRole('button').click();
  expect(await (await restored).json()).toEqual({ changed: [asado] });
  expect(await bin(asado)).toMatchObject({ email_bin: null, removed_at: null });
  await expect(row(page, asado)).toBeVisible({ timeout: 30_000 });

  // ! desde el menú Más del hilo abierto.
  await page.goto(`/en/app/inbox?t=${contract}`, { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-convo-more').click();
  const more = page.getByRole('dialog').filter({ has: page.getByTestId('inbox-more-spam') });
  await expect(more).toBeVisible();
  await expect(more.getByTestId('inbox-more-trash')).toBeVisible();
  await more.getByTestId('inbox-more-spam').click();
  await expect(more).toBeHidden();
  await expect(row(page, contract)).toHaveCount(0);
  await expect.poll(async () => (await bin(contract)).email_bin, { timeout: 30_000 }).toBe('spam');

  // Sacados de Inbox: marcado como spam; Recuperar lo devuelve.
  await page.goto('/en/app/inbox/v/removed', { waitUntil: 'networkidle' });
  const item = page.locator(`[data-testid="inbox-removed-item"][data-thread-id="${contract}"]`);
  await expect(item).toBeVisible({ timeout: 60_000 });
  await expect(item.getByTestId('inbox-removed-bin')).toHaveAttribute('data-bin', 'spam');
  await item.getByTestId('inbox-removed-restore').click();
  await expect(item).toHaveCount(0);
  await expect.poll(async () => (await bin(contract)).email_bin, { timeout: 30_000 }).toBeNull();
  expect(errors).toEqual([]);
});

test('the More menu and Removed from Inbox in every look, light and dark, at 1280 and 390', async ({ page, request, baseURL }) => {
  const ids = await mailThreads(request);
  const lucia = ids['fake-t5'];
  const invite = ids['fake-t4'];
  // Uno en la papelera para ver la marca en Sacados.
  const r = await request.post('/api/inbox/threads', { data: { ids: [invite], action: 'trash' } });
  expect(await r.json()).toEqual({ changed: [invite] });
  const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('inbox-more-trash') });
  for (const [i, look] of LOOKS.entries()) {
    const themes = SHOTS ? (['light', 'dark'] as const) : ([i % 2 === 0 ? 'light' : 'dark'] as const);
    for (const theme of themes) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      for (const width of [1280, 390]) {
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto(`/en/app/inbox?t=${lucia}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await page.getByTestId('inbox-convo-more').click();
          await expect(dialog).toBeVisible();
          // La tecla al lado de cada acción, dentro del menú.
          const btn = (await dialog.getByTestId('inbox-more-spam').boundingBox())!;
          const box = (await dialog.boundingBox())!;
          expect(btn.x + btn.width).toBeLessThanOrEqual(box.x + box.width + 1);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/bin-more-${look}-${theme}-${width}.png` });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          await page.goto('/en/app/inbox/v/removed', { waitUntil: 'networkidle' });
          const item = page.locator(`[data-testid="inbox-removed-item"][data-thread-id="${invite}"]`);
          await expect(item.getByTestId('inbox-removed-bin')).toHaveAttribute('data-bin', 'trash', { timeout: 60_000 });
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/bin-removed-${look}-${theme}-${width}.png` });
        });
      }
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL! }]);
});
