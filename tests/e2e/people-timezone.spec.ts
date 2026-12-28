import { e2eDb } from './helpers/db';
import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * People: la zona horaria de la ficha. La persona la elige al editar sus
 * datos; su ficha y el directorio muestran su hora local. Una zona inventada
 * se rechaza.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

/** Una persona más en el workspace demo, con su propia sesión (cookie zs_e2e_as), como en people.spec.ts. */
async function member(browser: Browser, baseURL: string, name: string) {
  const demoTeam = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  const email = `ppl-tz-${name.toLowerCase().replace(/\W+/g, '-')}-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  await page.goto('/en/app', { waitUntil: 'networkidle' });
  const userId = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = ? WHERE id = ?", [name, userId]);
  await sql('INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, ?, ?)', [demoTeam, userId, 'member', '*']);
  await sql('UPDATE users SET active_team_id = ? WHERE id = ?', [demoTeam, userId]);
  expect((await ctx.request.post('/api/people/me')).ok()).toBe(true);
  const me = await ok<{ employeeId: string }>(ctx.request.get('/api/people/me'));
  return { ctx, page, userId, employeeId: me.employeeId };
}

test('una persona elige su zona horaria y su hora local aparece en la ficha y el directorio', async ({ page, browser, baseURL, request }) => {
  // HR (el usuario demo) abre People primero: crea la base y su workspace.
  await ok(request.get('/api/people/me'));
  const name = `Tess Zone ${uid()}`;
  const tess = await member(browser, baseURL!, name);
  const errors: string[] = [];
  tess.page.on('pageerror', (err) => errors.push(err.message));

  await tess.page.goto(`/en/app/people/${tess.employeeId}`, { waitUntil: 'networkidle' });
  await expect(tess.page.getByTestId('people-local-time')).toHaveCount(0);
  await tess.page.getByTestId('people-edit').click();
  const tz = tess.page.getByTestId('people-timezone');
  await expect(tz).toBeVisible();
  await expect(tz).toHaveValue('');
  await tz.selectOption('America/Bogota');
  const saved = tess.page.waitForResponse((r) => r.url().endsWith(`/api/people/employees/${tess.employeeId}`) && r.request().method() === 'PATCH');
  await tess.page.locator('dialog[open] button[type="submit"]').click();
  expect((await saved).status()).toBe(200);
  const local = tess.page.getByTestId('people-local-time');
  await expect(local).toHaveAttribute('data-tz', 'America/Bogota');
  await expect(local).toHaveAttribute('aria-label', /.+/);

  // El directorio (HR) muestra su hora local en la fila.
  await page.goto(`/en/app/people?q=${encodeURIComponent(name)}`, { waitUntil: 'networkidle' });
  const row = page.getByTestId('people-row');
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId('people-local-time')).toHaveAttribute('data-tz', 'America/Bogota');

  // Una zona que no existe no se guarda.
  const bad = await tess.ctx.request.patch(`/api/people/employees/${tess.employeeId}`, { data: { timezone: 'Mars/Olympus' } });
  expect(bad.status()).toBe(400);
  expect(((await bad.json()) as { error: string }).error).toBe('invalid_timezone');
  expect(errors).toEqual([]);
  await tess.ctx.close();
});
