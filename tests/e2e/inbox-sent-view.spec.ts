import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, la vista Enviados (como Enviados de Superhuman y Gmail): /app/inbox/v/sent lista los hilos donde escribiste,
 * del último mensaje tuyo al más viejo, también los hechos, con su entrada en la barra lateral marcada. Los que esperan
 * respuesta lo dicen. Se ve en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado. Con la cuenta
 * de Gmail de prueba; todo por testid, rol o href.
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('mail-sent');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function exec<T>(sql: string, args: string[]): Promise<T[]> {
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
  const [account] = await exec<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const accountId = String(account.id);
  const sync = await request.post('/api/inbox/gmail', { data: { accountId } });
  expect(sync.ok(), await sync.text()).toBe(true);
  for (const url of ['/api/inbox/state', '/api/inbox/threads?view=sent&cursor=&limit=60', '/en/app/inbox/v/sent'])
    expect((await request.get(url, { timeout: 240_000 })).ok(), url).toBe(true);
  return accountId;
}

async function threadId(accountId: string, external: string): Promise<string> {
  const [row] = await exec<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [accountId, external]);
  expect(row, external).toBeTruthy();
  return String(row.id);
}

test('sent view: threads you wrote in, newest first, also done, awaiting reply tag, sidebar entry, looks', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const accountId = await connect(request);
  const rows = page.getByTestId('inbox-row');

  // Lo que la cuenta de prueba trae: nada escrito por la persona.
  await exec('UPDATE inbox_threads SET last_outbound_at = NULL WHERE account_id = ?', [accountId]);
  await page.goto('/en/app/inbox/v/sent', { waitUntil: 'networkidle' });
  await expect(page.locator('.ib-list-empty')).toBeVisible({ timeout: 90_000 });
  await expect(rows).toHaveCount(0);

  // Dos hilos con un mensaje tuyo: el más reciente espera respuesta; el otro, ya contestado, está hecho.
  const a = await threadId(accountId, 'fake-t1');
  const b = await threadId(accountId, 'fake-t3');
  const now = Date.now();
  await exec('UPDATE inbox_threads SET last_outbound_at = ?, last_from_me = 1 WHERE id = ?', [new Date(now - 30 * 60_000).toISOString(), a]);
  await exec('UPDATE inbox_threads SET last_outbound_at = ?, last_from_me = 0 WHERE id = ?', [new Date(now - 3 * 86_400_000).toISOString(), b]);
  const done = await request.post('/api/inbox/threads', { data: { ids: [b], action: 'done' } });
  expect(done.ok(), await done.text()).toBe(true);

  await page.goto('/en/app/inbox/v/sent', { waitUntil: 'networkidle' });
  await expect(rows).toHaveCount(2, { timeout: 90_000 });
  await expect(rows.nth(0)).toHaveAttribute('data-thread', a);
  await expect(rows.nth(1)).toHaveAttribute('data-thread', b);
  await expect(rows.nth(0).getByTestId('inbox-row-awaiting')).toBeVisible();
  await expect(rows.nth(1).getByTestId('inbox-row-awaiting')).toHaveCount(0);
  await expect(page.locator('a[href$="/app/inbox/v/sent"][aria-current="page"]').first()).toBeVisible();

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390.
  for (const look of LOOKS) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const width of [1280, 390]) {
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await test.step(`${look}/${theme}/${width}`, async () => {
          await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
          await page.goto('/en/app/inbox/v/sent', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(rows).toHaveCount(2, { timeout: 60_000 });
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: testInfo.outputPath(`sent-${look}-${theme}-${width}.png`) });
        });
      }
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
