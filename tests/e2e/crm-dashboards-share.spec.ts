import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM Dashboards: compartir con personas puntuales desde Administrar acceso.
 * La persona elegida lo ve (solo mirar); otra del mismo workspace no. Cada
 * prueba arma su dashboard y sus personas (la base es compartida).
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const BASE = Number(process.env.E2E_PORT) || 3210;

test.describe.configure({ timeout: 150_000 });

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|Failed to load resource/i.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });
  return errors;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Otra persona del workspace demo con el CRM (cookie zs_e2e_as). */
async function member(browser: Browser, demoReq: APIRequestContext) {
  const email = `dash-share-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL: `http://localhost:${BASE}` });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: `http://localhost:${BASE}` }]);
  const p = await ctx.newPage();
  await p.goto('/en/app', { waitUntil: 'domcontentloaded' });
  await p.close();
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  // El workspace del usuario demo (su id depende de la base; el primer pedido del demo lo crea).
  await demoReq.get('/api/crm/dashboards');
  const demo = String((await sql("SELECT id FROM users WHERE email = 'demo@zerosoft.ai'"))[0].id);
  let team = (await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [demo]))[0]?.id as string | undefined;
  if (!team) {
    team = `team-${uid()}`;
    await sql("INSERT INTO teams (id, name, owner_id) VALUES (?, 'Demo team', ?)", [team, demo]);
  }
  await sql("UPDATE users SET onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [team, id]);
  await sql("INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '[\"crm\"]')", [team, id]);
  return { ctx, id };
}

for (const width of [1280, 390]) {
  test(`compartir con una persona puntual a ${width}px: ella lo ve sin editar, otra no`, async ({ page, request, browser }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 900 });
    const chosen = await member(browser, request);
    const other = await member(browser, request);
    const name = `Shared ${uid()}`;
    const created = await request.post('/api/crm/dashboards', { data: { name, template: 'blank' } });
    expect(created.ok(), await created.text()).toBe(true);
    const d = (await created.json()) as { id: string };

    await page.goto(`/en/app/crm/dashboards?d=${d.id}`, { waitUntil: 'networkidle' });
    await page.getByTestId('cdb-visibility').click();
    const dialog = page.getByTestId('cdb-share');
    await expect(dialog).toBeVisible();
    await dialog.locator('input[name="cdb-vis"][value="people"]').check();
    // Sin nadie elegido no se guarda.
    await expect(dialog.getByTestId('cdb-share-save')).toBeDisabled();
    await dialog.getByTestId('cdb-share-add').selectOption(`person:${chosen.id}`);
    const row = dialog.getByTestId('cdb-share-row');
    await expect(row).toHaveCount(1);
    await expect(row.getByRole('combobox')).toHaveValue('view');
    // Quitar y volver a sumar.
    await row.getByRole('button').click();
    await expect(row).toHaveCount(0);
    await dialog.getByTestId('cdb-share-add').selectOption(`person:${chosen.id}`);
    await expect(row).toHaveCount(1);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    const saved = page.waitForResponse((r) => r.url().includes(`/api/crm/dashboards/${d.id}`) && r.request().method() === 'PATCH');
    await dialog.getByTestId('cdb-share-save').click();
    expect((await saved).status()).toBe(200);
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('cdb-visibility')).toBeVisible();

    // Al reabrir, la lista quedó guardada.
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('cdb-visibility').click();
    await expect(page.getByTestId('cdb-share').getByTestId('cdb-share-row')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('cdb-share')).toBeHidden();

    // La persona elegida lo abre y solo mira; la otra no lo tiene.
    const p1 = await chosen.ctx.newPage();
    await p1.goto(`/en/app/crm/dashboards?d=${d.id}`, { waitUntil: 'networkidle' });
    await expect(p1.getByTestId('cdb-switcher')).toContainText(name);
    await expect(p1.getByTestId('cdb-add-report')).toHaveCount(0);
    expect((await chosen.ctx.request.get(`/api/crm/dashboards/${d.id}`)).status()).toBe(200);
    expect((await other.ctx.request.get(`/api/crm/dashboards/${d.id}`)).status()).toBe(404);
    const list = (await (await other.ctx.request.get('/api/crm/dashboards')).json()) as { rows: Array<{ id: string }> };
    expect(list.rows.some((r) => r.id === d.id)).toBe(false);

    await chosen.ctx.close();
    await other.ctx.close();
    expect(errors, errors.join('\n')).toEqual([]);
  });
}
