import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Inbox, respuesta automática de ausencia (lib/inbox/away.ts). En Ajustes › Cuentas, cada cuenta de correo prende
 * "Respuesta automática cuando no estás" con un mensaje y, si quiere, el último día. Prendida, el correo de una persona
 * que llega después recibe la respuesta (marcada como automática en el hilo y el hilo sigue en Para responder); el
 * correo automático de una dirección no-reply, no. Arriba de la lista, un aviso con Apagar. El ajuste y el aviso se ven
 * en los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado. Con la cuenta de Gmail de prueba
 * (que manda los dos correos al sincronizar con la respuesta prendida); todo por testid; textos inventados.
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('mail-away');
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
  for (const url of ['/api/inbox/state', '/api/inbox/threads?view=inbox&cursor=&limit=60', '/en/app/inbox/settings'])
    expect((await request.get(url, { timeout: 240_000 })).ok(), url).toBe(true);
  return accountId;
}

async function threadOf(accountId: string, external: string): Promise<{ id: string; last_from_me: number } | undefined> {
  const [row] = await query<{ id: string; last_from_me: number }>('SELECT id, last_from_me FROM inbox_threads WHERE account_id = ? AND external_id = ?', [accountId, external]);
  return row ? { id: String(row.id), last_from_me: Number(row.last_from_me) } : undefined;
}

async function repliesIn(threadId: string): Promise<number> {
  const [row] = await query<{ n: number }>("SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND from_me = 1 AND meta LIKE '%\"away\":true%'", [threadId]);
  return Number(row?.n ?? 0);
}

/** Un día local dentro de `days` días, como lo escribe el campo de fecha (AAAA-MM-DD). */
function dayIn(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

test('away reply: on per account with a message and a last day; replies once to a person, never to an automated email; banner turns it off', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const accountId = await connect(request);
  const toggle = page.getByTestId('email-away-toggle');

  // Ajustes: apagada por defecto; prenderla abre el mensaje y las fechas; se guarda con Guardar.
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await expect(toggle).toBeVisible({ timeout: 90_000 });
  await expect(toggle).not.toBeChecked();
  await expect(page.getByTestId('email-away-text')).toHaveCount(0);
  await toggle.check();
  const save = page.getByTestId('email-away-save');
  await expect(save).toBeDisabled();
  await page.getByTestId('email-away-text').fill('Estoy afuera unos días. Te contesto a la vuelta.');
  await page.getByTestId('email-away-until').fill(dayIn(3));
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/inbox/accounts');
  await save.click();
  expect((await saved).ok()).toBe(true);
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await expect(toggle).toBeChecked({ timeout: 60_000 });
  await expect(page.getByTestId('email-away-status')).toHaveAttribute('data-active', '1');
  await expect(page.getByTestId('email-away-until')).toHaveValue(dayIn(3));

  // Llegan dos correos (la cuenta de prueba los manda al sincronizar con la respuesta prendida) y corre el cron.
  expect((await request.post('/api/inbox/gmail', { data: { accountId } })).ok()).toBe(true);
  await expect
    .poll(
      async () => {
        expect((await request.get('/api/cron/minute', { headers: { authorization: 'Bearer e2e-cron' }, timeout: 240_000 })).ok()).toBe(true);
        const t = await threadOf(accountId, 'fake-away-1');
        return t ? repliesIn(t.id) : 0;
      },
      { timeout: 150_000, intervals: [1_000, 3_000, 5_000] },
    )
    .toBe(1);
  const person = (await threadOf(accountId, 'fake-away-1'))!;
  const robot = (await threadOf(accountId, 'fake-away-2'))!;
  expect(robot, 'correo automático').toBeTruthy();
  expect(await repliesIn(robot.id)).toBe(0);
  // Sigue en Para responder: lo último que cuenta es lo que llegó.
  expect(person.last_from_me).toBe(0);
  // Otra corrida no contesta de nuevo.
  expect((await request.get('/api/cron/minute', { headers: { authorization: 'Bearer e2e-cron' }, timeout: 240_000 })).ok()).toBe(true);
  expect(await repliesIn(person.id)).toBe(1);

  // En el hilo, la respuesta se ve marcada como automática.
  await page.goto(`/en/app/inbox?t=${person.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('mail-away')).toBeVisible({ timeout: 90_000 });
  await page.screenshot({ path: testInfo.outputPath('thread-away-reply.png') });

  // El aviso arriba de la lista y el ajuste, en los cinco aspectos, claro y oscuro, a 1280 y a 390.
  for (const [i, look] of LOOKS.entries()) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const banner = page.getByTestId('inbox-away-banner');
        await expect(banner).toBeVisible({ timeout: 60_000 });
        const b = (await banner.boundingBox())!;
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(width + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await banner.screenshot({ path: testInfo.outputPath(`banner-${look}-${theme}-${width}.png`) });

        await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
        const field = page.getByTestId('email-away');
        await expect(field).toBeVisible({ timeout: 60_000 });
        await field.scrollIntoViewIfNeeded();
        const box = (await page.getByTestId('inbox-gmail-card').boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await field.screenshot({ path: testInfo.outputPath(`settings-${look}-${theme}-${width}.png`) });
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);

  // Apagar desde el aviso: se va y queda apagada en Ajustes.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const off = page.waitForResponse((r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname === '/api/inbox/accounts');
  await page.getByTestId('inbox-away-off').click();
  expect((await off).ok()).toBe(true);
  await expect(page.getByTestId('inbox-away-banner')).toHaveCount(0, { timeout: 30_000 });
  const [row] = await query<{ away_on: number }>('SELECT away_on FROM inbox_accounts WHERE id = ?', [accountId]);
  expect(Number(row.away_on)).toBe(0);
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await expect(toggle).not.toBeChecked({ timeout: 60_000 });
  expect(errors).toEqual([]);
});
