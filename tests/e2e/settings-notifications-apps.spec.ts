import { e2eDb } from './helpers/db';
import { expect, test, type Browser } from '@playwright/test';

/**
 * Ajustes › Avisos › "Avisos de cada app": cada link va solo para quien usa
 * esa app. Un member sin Track no ve el link a los avisos de Track (antes lo
 * veía y llegaba a una app sin acceso); sin ninguna de esas apps, la sección no
 * está. El owner, con todo, ve los tres.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const URL = '/en/app/settings/notifications';

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Un member del workspace demo con estas apps (JSON, como en team_members.apps). */
async function memberWith(browser: Browser, apps: string[]) {
  const baseURL = test.info().project.use.baseURL as string;
  const email = `notify-apps-${uid()}@settings-notify-e2e.io`;
  const demo = await browser.newContext({ baseURL });
  await demo.addCookies([{ name: 'zs_e2e_as', value: 'session-demo', url: baseURL }]);
  await demo.request.get('/api/teams/members');
  await demo.close();
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  // El primer pedido crea la cuenta (zs_e2e_as); en next dev la ruta puede tardar en compilar.
  let rows: Array<Record<string, unknown>> = [];
  for (let i = 0; i < 5 && !rows.length; i++) {
    const res = await ctx.request.get('/api/teams/members', { timeout: 90_000 });
    expect(res.status()).toBe(200);
    rows = await sql('SELECT id FROM users WHERE email = ?', [email]);
  }
  const id = String(rows[0].id);
  const team = String((await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0].id);
  await sql("UPDATE users SET name = ?, onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [`Member ${uid()}`, team, id]);
  await sql("INSERT OR REPLACE INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', ?)", [team, id, JSON.stringify(apps)]);
  return ctx;
}

test('un member sin Track no ve el link a los avisos de Track; sin ninguna app con avisos, no hay sección', async ({ browser }) => {
  test.setTimeout(240_000);
  const crmOnly = await memberWith(browser, ['crm']);
  try {
    const page = await crmOnly.newPage();
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('notifications-crm-link')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('notifications-track-link')).toHaveCount(0);
    await expect(page.getByTestId('notifications-crew-link')).toHaveCount(0);
  } finally {
    await crmOnly.close();
  }

  const docsOnly = await memberWith(browser, ['docs']);
  try {
    const page = await docsOnly.newPage();
    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    // La página cargó (la sección de emails está) y la de avisos por app no.
    await expect(page.locator('[data-setting="notifications-email"]')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('[data-setting="notifications-apps"]')).toHaveCount(0);
  } finally {
    await docsOnly.close();
  }
});

test('el owner ve los links a los avisos de Track y del CRM', async ({ page }) => {
  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('notifications-track-link')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('notifications-crm-link')).toBeVisible();
  await expect(page.getByTestId('notifications-track-link')).toHaveAttribute('href', /\/app\/track\/settings\?tab=notifications$/);
  await expect(page.getByTestId('notifications-crm-link')).toHaveAttribute('href', /\/app\/crm\/settings\?tab=notifications$/);
});
