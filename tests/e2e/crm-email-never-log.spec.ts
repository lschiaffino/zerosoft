import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM › Ajustes › Integraciones › Nunca registrar (como el "Never log" de
 * HubSpot): el admin guarda direcciones y dominios, una por línea; una línea
 * que no es dirección ni dominio se avisa y no se guarda. Un miembro la ve sin
 * poder editarla, y guarda la suya personal sin tocar la del workspace ni la
 * de otros. A 1280 y 390, sin scroll lateral. Los dominios son únicos de
 * cada corrida y la lista del workspace demo vuelve a como estaba.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const BASE = Number(process.env.E2E_PORT) || 3210;

test.describe.configure({ mode: 'serial', timeout: 150_000 });

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const saved = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith('/api/crm/email-settings') && r.request().method() === 'PATCH');

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function neverLog(request: APIRequestContext): Promise<string[]> {
  const res = await request.get('/api/crm/email-settings');
  expect(res.ok()).toBe(true);
  return ((await res.json()) as { neverLog: string[] }).neverLog;
}

/** Otra persona del workspace demo con el CRM, como miembro (cookie zs_e2e_as). */
async function member(browser: Browser, demoReq: APIRequestContext) {
  const email = `never-log-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL: `http://localhost:${BASE}` });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: `http://localhost:${BASE}` }]);
  const p = await ctx.newPage();
  await p.goto('/en/app', { waitUntil: 'domcontentloaded' });
  await p.close();
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await demoReq.get('/api/crm/email-settings');
  const demo = String((await sql("SELECT id FROM users WHERE email = 'demo@zerosoft.ai'"))[0].id);
  let team = (await sql('SELECT id FROM teams WHERE owner_id = ? ORDER BY created_at, id LIMIT 1', [demo]))[0]?.id as string | undefined;
  if (!team) {
    team = `team-${uid()}`;
    await sql("INSERT INTO teams (id, name, owner_id) VALUES (?, 'Demo team', ?)", [team, demo]);
  }
  await sql("UPDATE users SET onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [team, id]);
  await sql("INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '[\"crm\"]')", [team, id]);
  return ctx;
}

let original: string[] = [];
test.beforeAll(async ({ playwright }) => {
  const req = await playwright.request.newContext({ baseURL: `http://localhost:${BASE}` });
  original = await neverLog(req);
  await req.dispose();
});
test.afterAll(async ({ playwright }) => {
  const req = await playwright.request.newContext({ baseURL: `http://localhost:${BASE}` });
  await req.patch('/api/crm/email-settings', { data: { neverLog: original } });
  await req.dispose();
});

for (const width of [1280, 390] as const) {
  test(`admin: guarda direcciones y dominios normalizados y avisa las líneas inválidas (${width})`, async ({ page, request }) => {
    const tag = uid();
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
    const section = page.locator('[data-setting="crm-never-log"]');
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByRole('heading').first()).toBeVisible();
    const input = section.getByTestId('crm-never-log-input');
    await expect(input).toBeEditable();

    // Una línea inválida: aviso y nada cambia.
    const before = await neverLog(request);
    await input.fill(`*@NL-${tag}.test\nno es un dominio`);
    let res = saved(page);
    await section.getByTestId('crm-never-log-save').click();
    expect((await res).status()).toBe(400);
    await expect(section.getByTestId('crm-never-log-error')).toBeVisible();
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(await neverLog(request)).toEqual(before);

    // Válidas: se guardan en minúsculas, sin "*@" ni repetidos.
    await input.fill(`*@NL-${tag}.test\nAna@nl-${tag}.example\nnl-${tag}.test`);
    res = saved(page);
    await section.getByTestId('crm-never-log-save').click();
    expect((await res).status()).toBe(200);
    await expect(section.getByTestId('crm-never-log-error')).toHaveCount(0);
    await expect(section.getByTestId('crm-never-log').getByRole('status')).toBeVisible();
    await expect(input).toHaveValue(`nl-${tag}.test\nana@nl-${tag}.example`);
    expect(await neverLog(request)).toEqual([`nl-${tag}.test`, `ana@nl-${tag}.example`]);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(0);

    // Sigue ahí al volver.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('[data-setting="crm-never-log"]').getByTestId('crm-never-log-input')).toHaveValue(
      `nl-${tag}.test\nana@nl-${tag}.example`,
    );
  });
}

for (const width of [1280, 390] as const) {
  test(`miembro: guarda su lista personal, que no toca la del workspace ni la de otros (${width})`, async ({ browser, request }) => {
    const tag = uid();
    const ownerBefore = ((await (await request.get('/api/crm/email-settings/personal')).json()) as { neverLog: string[] }).neverLog;
    const workspaceBefore = await neverLog(request);
    const ctx = await member(browser, request);
    try {
      const page = await ctx.newPage();
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
      const section = page.locator('[data-setting="crm-never-log-personal"]');
      await section.scrollIntoViewIfNeeded();
      await expect(section.getByRole('heading').first()).toBeVisible();
      const input = section.getByTestId('crm-never-log-personal-input');
      await expect(input).toBeEditable();
      await expect(input).toHaveValue('');
      const personalSaved = () =>
        page.waitForResponse((r) => r.url().endsWith('/api/crm/email-settings/personal') && r.request().method() === 'PATCH');

      // Una línea inválida: aviso y no se guarda.
      await input.fill(`mine-${tag}.test\nno es un dominio`);
      let res = personalSaved();
      await section.getByTestId('crm-never-log-personal-save').click();
      expect((await res).status()).toBe(400);
      await expect(section.getByTestId('crm-never-log-personal-error')).toBeVisible();
      await expect(input).toHaveAttribute('aria-invalid', 'true');

      // Válidas: se guardan normalizadas.
      await input.fill(`*@Mine-${tag}.test\nYo@mine-${tag}.example`);
      res = personalSaved();
      await section.getByTestId('crm-never-log-personal-save').click();
      expect((await res).status()).toBe(200);
      await expect(section.getByTestId('crm-never-log-personal-error')).toHaveCount(0);
      await expect(section.getByTestId('crm-never-log-personal').getByRole('status')).toBeVisible();
      await expect(input).toHaveValue(`mine-${tag}.test\nyo@mine-${tag}.example`);
      expect(await noSideScroll(page)).toBeLessThanOrEqual(0);

      // Sigue ahí al volver; la del workspace sigue igual y la del owner también.
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByTestId('crm-never-log-personal-input')).toHaveValue(`mine-${tag}.test\nyo@mine-${tag}.example`);
      expect(await neverLog(request)).toEqual(workspaceBefore);
      const ownerAfter = ((await (await request.get('/api/crm/email-settings/personal')).json()) as { neverLog: string[] }).neverLog;
      expect(ownerAfter).toEqual(ownerBefore);
    } finally {
      await ctx.close();
    }
  });
}

test('miembro: ve la lista sin poder editarla y la API no lo deja guardar', async ({ browser, request }) => {
  const ctx = await member(browser, request);
  try {
    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
    const section = page.locator('[data-setting="crm-never-log"]');
    await section.scrollIntoViewIfNeeded();
    await expect(section.getByTestId('crm-never-log-input')).toBeDisabled();
    await expect(section.getByTestId('crm-never-log-save')).toHaveCount(0);
    const res = await ctx.request.patch('/api/crm/email-settings', { data: { neverLog: ['nl-member.test'] } });
    expect(res.status()).toBe(403);
  } finally {
    await ctx.close();
  }
});
