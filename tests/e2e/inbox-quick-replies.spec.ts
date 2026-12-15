import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, respuestas rápidas de un correo (Instant Reply, components/inbox/InstantReplies.tsx) con el Gmail de prueba
 * y el modelo falso. Al entrar al campo vacío de un hilo cuyo último correo es de otra persona aparecen tres
 * opciones; una (con el mouse o con el teclado) queda en el campo para revisarla y las opciones se van. Con texto en
 * el campo no se muestran. Se ve en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado.
 * Todo por rol, id y testid.
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('mail-quick-replies');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Conecta el Gmail de prueba y devuelve un hilo cuyo último correo es de otra persona. */
async function mailThread(request: APIRequestContext): Promise<string> {
  const connect = await request.get('/api/inbox/gmail', { maxRedirects: 0 });
  expect(connect.status(), await connect.text()).toBeLessThan(400);
  const [account] = await query<{ id: string }>("SELECT a.id FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'gmail' AND u.email = ?", [email]);
  expect(account, 'cuenta de Gmail de prueba').toBeTruthy();
  const sync = await request.post('/api/inbox/gmail', { data: { accountId: String(account.id) } });
  expect(sync.ok(), await sync.text()).toBe(true);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? ORDER BY id LIMIT 1', [String(account.id)]);
  expect(thread, 'un hilo de correo').toBeTruthy();
  const threadId = String(thread.id);
  await query('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [threadId]);
  await query("UPDATE inbox_threads SET draft = '' WHERE id = ?", [threadId]);
  // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de la pantalla.
  for (const url of [`/api/inbox/threads/${threadId}`, '/api/inbox/state', '/api/inbox/threads?view=inbox&cursor=&limit=60']) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  expect((await request.post('/api/inbox/ai', { data: { action: 'quick', threadId }, timeout: 180_000 })).ok()).toBe(true);
  return threadId;
}

test('quick replies on an email: three options, one goes to the field to review', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const threadId = await mailThread(request);
  const field = page.getByTestId('ib-composer-input');
  const quick = page.getByTestId('ib-quick-replies');
  const options = quick.getByTestId('ib-quick-reply');

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(field).toBeVisible({ timeout: 90_000 });
  // Sin entrar al campo no se pide nada.
  await expect(quick).toHaveCount(0);
  await field.focus();
  await expect(options).toHaveCount(3, { timeout: 60_000 });
  await expect(quick).toHaveAttribute('role', 'group');
  await page.screenshot({ path: testInfo.outputPath('quick-shown.png') });

  // Con el mouse: la opción queda en el campo, con el foco ahí, y las opciones se van.
  const first = (await options.first().textContent())!.trim();
  await options.first().click();
  await expect(field).toHaveValue(first);
  await expect(field).toBeFocused();
  await expect(quick).toHaveCount(0);

  // Con el campo vacío otra vez vuelven (sin otro pedido); con el teclado: Shift+Tab desde el campo y Enter.
  await field.fill('');
  await expect(options).toHaveCount(3);
  const last = (await options.last().textContent())!.trim();
  await field.press('Shift+Tab');
  await expect(options.last()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue(last);
  await expect(field).toBeFocused();

  // En los cinco aspectos, claro y oscuro, a 1280 y a 390: las opciones dentro del campo, sin scroll de costado.
  for (const [i, look] of LOOKS.entries()) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await query("UPDATE inbox_threads SET draft = '' WHERE id = ?", [threadId]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await field.fill('');
        await field.focus();
        await expect(options).toHaveCount(3, { timeout: 60_000 });
        const composer = (await page.locator('.ib-composer').boundingBox())!;
        for (const el of await options.all()) {
          const box = (await el.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(composer.x - 1);
          expect(box.x + box.width).toBeLessThanOrEqual(composer.x + composer.width + 1);
        }
        // Hover estable: pasar por una opción no mueve las otras.
        const before = (await options.last().boundingBox())!;
        await options.first().hover();
        expect((await options.last().boundingBox())!.y).toBe(before.y);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await page.screenshot({ path: testInfo.outputPath(`quick-${look}-${theme}-${width}.png`) });
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
