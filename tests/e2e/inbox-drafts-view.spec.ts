import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, la vista Borradores (como Borradores de Superhuman y Gmail): /app/inbox/v/drafts lista los chats con algo
 * escrito sin mandar, también archivados, con su entrada en la barra lateral marcada. Sin borradores, el estado vacío.
 * Abrir uno lo deja en el campo de escribir; borrarlo lo saca de la vista. Se ve en los cinco aspectos, claro y oscuro,
 * a 1280 y a 390, sin scroll de costado. Con la cuenta de Gmail de prueba; todo por testid, rol o href; textos inventados.
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('mail-drafts');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

async function connect(request: APIRequestContext): Promise<string> {
  const res = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(res.status(), await res.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const accountId = String(account.id);
  const sync = await request.post('/api/inbox/gmail', { data: { accountId } });
  expect(sync.ok(), await sync.text()).toBe(true);
  for (const url of ['/api/inbox/state', '/api/inbox/threads?view=drafts&cursor=&limit=60', '/en/app/inbox/v/drafts'])
    expect((await request.get(url, { timeout: 240_000 })).ok(), url).toBe(true);
  return accountId;
}

async function threadId(accountId: string, external: string): Promise<string> {
  const [row] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [accountId, external]);
  expect(row, external).toBeTruthy();
  return String(row.id);
}

test('drafts view: lists chats with an unsent draft (also archived), empty state, sidebar entry, open and clear', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const accountId = await connect(request);
  const rows = page.getByTestId('inbox-row');

  // Sin borradores: el estado vacío.
  await page.goto('/en/app/inbox/v/drafts', { waitUntil: 'networkidle' });
  await expect(page.locator('.ib-list-empty')).toBeVisible({ timeout: 90_000 });
  await expect(rows).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('drafts-empty.png') });

  // Dos borradores: uno en la bandeja y otro en un hilo archivado.
  const a = await threadId(accountId, 'fake-t1');
  const b = await threadId(accountId, 'fake-t3');
  for (const [id, draft] of [
    [a, 'Te confirmo mañana'],
    [b, 'Gracias, lo reviso'],
  ] as const) {
    const r = await request.patch(`/api/inbox/threads/${id}`, { data: { draft } });
    expect(r.ok(), await r.text()).toBe(true);
  }
  const done = await request.post('/api/inbox/threads', { data: { ids: [b], action: 'done' } });
  expect(done.ok(), await done.text()).toBe(true);
  const [archived] = await query<{ done_at: string | null }>('SELECT done_at FROM inbox_threads WHERE id = ?', [b]);
  expect(archived.done_at).toBeTruthy();

  await page.goto('/en/app/inbox/v/drafts', { waitUntil: 'networkidle' });
  await expect(page.locator(`[data-testid="inbox-row"][data-thread="${a}"]`)).toBeVisible({ timeout: 90_000 });
  await expect(page.locator(`[data-testid="inbox-row"][data-thread="${b}"]`)).toBeVisible();
  await expect(rows).toHaveCount(2);
  // La entrada de la barra lateral, marcada.
  const side = page.locator('a[href$="/app/inbox/v/drafts"][aria-current="page"]');
  await expect(side.first()).toBeVisible();

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390.
  for (const [i, look] of LOOKS.entries()) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto('/en/app/inbox/v/drafts', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(rows.first()).toBeVisible({ timeout: 60_000 });
        await expect(rows).toHaveCount(2);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await page.screenshot({ path: testInfo.outputPath(`drafts-${look}-${theme}-${width}.png`) });
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);

  // Abrir uno: el borrador está en el campo de escribir. Borrarlo lo saca de la vista.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/en/app/inbox/v/drafts?t=${a}`, { waitUntil: 'networkidle' });
  const field = page.getByTestId('ib-composer-input');
  await expect(field).toBeVisible({ timeout: 90_000 });
  await expect(field).not.toHaveValue('', { timeout: 30_000 });
  const cleared = await request.patch(`/api/inbox/threads/${a}`, { data: { draft: '' } });
  expect(cleared.ok()).toBe(true);
  await page.goto('/en/app/inbox/v/drafts', { waitUntil: 'networkidle' });
  await expect(page.locator(`[data-testid="inbox-row"][data-thread="${b}"]`)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(`[data-testid="inbox-row"][data-thread="${a}"]`)).toHaveCount(0);
  expect(errors).toEqual([]);
});
