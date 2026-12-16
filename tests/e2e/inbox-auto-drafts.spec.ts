import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, borradores automáticos (como Auto Drafts de Superhuman; lib/inbox/auto-drafts.ts). En Ajustes › Cuentas,
 * cada cuenta de correo prende "Escribir borradores de respuesta con IA" (apagado por defecto). Prendido, el cron deja
 * un borrador de la IA (de prueba) en el correo que pregunta algo, que aparece en el campo de escribir del hilo sin
 * mandarse; el aviso de una lista no recibe borrador. El ajuste se ve en los cinco aspectos, claro y oscuro, a 1280 y
 * a 390, sin scroll de costado. Con la cuenta de Gmail de prueba; todo por testid; textos inventados.
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('mail-auto-drafts');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Conecta el Gmail de prueba y sincroniza. Devuelve la cuenta. */
async function connect(request: APIRequestContext): Promise<string> {
  const res = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(res.status(), await res.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const accountId = String(account.id);
  const sync = await request.post('/api/inbox/gmail', { data: { accountId } });
  expect(sync.ok(), await sync.text()).toBe(true);
  for (const url of ['/api/inbox/state', '/api/inbox/threads?view=inbox&cursor=&limit=60', '/en/app/inbox/settings'])
    expect((await request.get(url, { timeout: 240_000 })).ok(), url).toBe(true);
  return accountId;
}

/** El hilo de prueba por su id en Gmail (fake-t3 pregunta algo; fake-t2 es el aviso de una lista). */
async function threadOf(accountId: string, external: string): Promise<{ id: string; draft: string }> {
  const [row] = await query<{ id: string; draft: string }>('SELECT id, draft FROM inbox_threads WHERE account_id = ? AND external_id = ?', [accountId, external]);
  expect(row, external).toBeTruthy();
  return { id: String(row.id), draft: String(row.draft ?? '') };
}

test('auto drafts: off by default, on per account; the cron leaves an AI draft in an email that asks, never in a newsletter', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const accountId = await connect(request);
  const toggle = page.getByTestId('email-auto-drafts');

  // Apagado: el cron no escribe nada.
  expect((await request.get('/api/cron/minute', { headers: { authorization: 'Bearer e2e-cron' } })).ok()).toBe(true);
  expect((await threadOf(accountId, 'fake-t3')).draft).toBe('');

  // Ajustes: apagado por defecto; prenderlo lo guarda y queda al volver.
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await expect(toggle).toBeVisible({ timeout: 90_000 });
  await expect(toggle).not.toBeChecked();
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/inbox/accounts');
  await toggle.check();
  expect((await saved).ok()).toBe(true);
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await expect(toggle).toBeChecked({ timeout: 60_000 });

  // El cron deja el borrador en el correo que pregunta; el aviso de la lista queda sin borrador.
  await expect
    .poll(
      async () => {
        expect((await request.get('/api/cron/minute', { headers: { authorization: 'Bearer e2e-cron' } })).ok()).toBe(true);
        return (await threadOf(accountId, 'fake-t3')).draft.length;
      },
      { timeout: 150_000, intervals: [1_000, 3_000, 5_000] },
    )
    .toBeGreaterThan(0);
  const asks = await threadOf(accountId, 'fake-t3');
  expect((await threadOf(accountId, 'fake-t2')).draft).toBe('');
  // Nada se mandó.
  expect(await query<{ n: number }>('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [asks.id])).toEqual([{ n: 0 }]);

  // Al abrir el hilo, el borrador está en el campo de escribir.
  await page.goto(`/en/app/inbox?t=${asks.id}`, { waitUntil: 'networkidle' });
  const field = page.getByTestId('ib-composer-input');
  await expect(field).toBeVisible({ timeout: 90_000 });
  await expect(field).not.toHaveValue('', { timeout: 30_000 });
  expect((await field.inputValue()).trim().slice(0, 20)).toBe(asks.draft.trim().slice(0, 20));
  await page.screenshot({ path: testInfo.outputPath('draft-in-composer.png') });

  // El ajuste en los cinco aspectos, claro y oscuro, a 1280 y a 390: dentro de la pantalla, sin scroll de costado.
  for (const [i, look] of LOOKS.entries()) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(toggle).toBeVisible({ timeout: 60_000 });
        await toggle.scrollIntoViewIfNeeded();
        const box = (await page.getByTestId('inbox-gmail-card').boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await page.getByTestId('inbox-gmail-card').screenshot({ path: testInfo.outputPath(`card-${look}-${theme}-${width}.png`) });
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
