import { e2eDb } from './helpers/db';
import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * People: cada persona decide si comparte su cumpleaños con el equipo. Con la
 * casilla apagada, el resto deja de verlo en su ficha; HR lo sigue viendo y la
 * ficha le avisa que la persona no lo comparte.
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
  const email = `ppl-bday-${name.toLowerCase().replace(/\W+/g, '-')}-${uid()}@darwin-e2e.io`;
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

test('una persona deja de compartir su cumpleaños: el equipo no lo ve y HR ve el aviso', async ({ page, browser, baseURL, request }) => {
  await ok(request.get('/api/people/me'));
  const bea = await member(browser, baseURL!, `Bea Birthday ${uid()}`);
  const cam = await member(browser, baseURL!, `Cam Coworker ${uid()}`);
  // HR carga la fecha de nacimiento.
  await ok(request.patch(`/api/people/employees/${bea.employeeId}`, { data: { personal: { birthDate: '1991-07-14' } } }));
  const errors: string[] = [];
  bea.page.on('pageerror', (err) => errors.push(err.message));

  // Un compañero lo ve en la ficha mientras se comparte.
  await cam.page.goto(`/en/app/people/${bea.employeeId}`, { waitUntil: 'networkidle' });
  await expect(cam.page.getByTestId('people-birthday')).toBeVisible();

  // La persona apaga la casilla en su ficha; se guarda sola.
  await bea.page.goto(`/en/app/people/${bea.employeeId}`, { waitUntil: 'networkidle' });
  const share = bea.page.getByTestId('people-share-birthday');
  await expect(share).toBeChecked();
  const saved = bea.page.waitForResponse((r) => r.url().endsWith('/api/people/me') && r.request().method() === 'PATCH');
  await share.click();
  expect((await saved).status()).toBe(200);
  await expect(share).not.toBeChecked();
  // Ella lo sigue viendo.
  await expect(bea.page.getByTestId('people-birthday')).toBeVisible();

  // El compañero ya no lo ve, ni en la página ni por la API.
  await cam.page.reload({ waitUntil: 'networkidle' });
  await expect(cam.page.getByTestId('people-birthday')).toHaveCount(0);
  const viaApi = await ok<{ employee: { birthday: string | null; shareBirthday: boolean | null } }>(cam.ctx.request.get(`/api/people/employees/${bea.employeeId}`));
  expect(viaApi.employee.birthday).toBeNull();
  expect(viaApi.employee.shareBirthday).toBeNull();

  // HR lo ve, con el aviso de que no se comparte.
  await page.goto(`/en/app/people/${bea.employeeId}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('people-birthday')).toBeVisible();
  await expect(page.getByTestId('people-birthday-hidden')).toBeVisible();

  // Un valor que no es sí o no se rechaza.
  const bad = await bea.ctx.request.patch('/api/people/me', { data: { shareBirthday: 'nope' } });
  expect(bad.status()).toBe(400);

  // Volver a compartir.
  await share.click();
  await expect(share).toBeChecked();
  await cam.page.reload({ waitUntil: 'networkidle' });
  await expect(cam.page.getByTestId('people-birthday')).toBeVisible();
  expect(errors).toEqual([]);
  await bea.ctx.close();
  await cam.ctx.close();
});
