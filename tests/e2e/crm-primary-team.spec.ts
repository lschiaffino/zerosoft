import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: equipo principal y equipos extra (HubSpot "Main team" y "Additional teams").
 * En Ajustes del CRM › Acceso, quien está en dos equipos de venta aparece en "Equipo
 * principal" con el más viejo elegido; el admin elige el otro, se guarda y vuelve igual
 * después de recargar. Después la sección en los cinco aspectos, claro y oscuro, a 1280
 * y 390, sin scroll lateral. Workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/primary-team-shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function personContext(browser: Browser, email: string, phone = false, theme: 'light' | 'dark' = 'light'): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

type Team = { id: string; members: string[]; primaryMembers: string[] };

test.slow();

test('equipo principal: por defecto el más viejo, el admin elige otro y queda; cinco aspectos', async ({ browser }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const ownerEmail = `pt-owner-${tag}@crm-pt-e2e.test`;
  const repEmail = `pt-rep-${tag}@crm-pt-e2e.test`;
  const owner = await personContext(browser, ownerEmail);
  await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'PT', locale: 'en', apps: ['crm'] } }));
  await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(owner.request.post('/api/teams/invites', { data: { emails: [repEmail], role: 'member' } }));
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [repEmail]))[0]?.token);
  const rep = await personContext(browser, repEmail);
  await ok(rep.request.post('/api/teams/accept', { data: { token } }));
  await rep.close();
  const repId = String((await sql('SELECT id FROM users WHERE email = ?', [repEmail]))[0]?.id);

  const north = await ok<Team>(owner.request.post('/api/crm/sales-teams', { data: { name: `North ${tag}`, members: [repId] } }));
  // El más viejo decide el principal por defecto: que no dependa de crearlos en el mismo segundo.
  await sql("UPDATE crm_sales_teams SET created_at = '2020-01-01 00:00:00' WHERE id = ?", [north.id]);
  const south = await ok<Team>(owner.request.post('/api/crm/sales-teams', { data: { name: `South ${tag}`, members: [repId] } }));

  const errors: string[] = [];
  const page = await owner.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  await page.goto('/en/app/crm/settings?tab=access');
  const section = page.getByTestId('crm-primary-teams');
  const row = section.locator(`[data-testid="crm-primary-team-row"][data-person-id="${repId}"]`);
  const select = row.getByTestId('crm-primary-team');
  await expect(select).toHaveValue(north.id, NAV);
  // El selector se nombra por la persona (label for).
  await expect(row.getByRole('combobox')).toHaveCount(1);

  const saved = page.waitForResponse((r) => r.url().includes(`/api/crm/sales-teams/${south.id}`) && r.request().method() === 'PATCH');
  await select.selectOption(south.id);
  expect((await saved).ok()).toBe(true);
  await expect(select).toHaveValue(south.id);
  const teams = (await ok<{ teams: Team[] }>(owner.request.get('/api/crm/sales-teams'))).teams;
  expect(teams.find((t) => t.id === south.id)?.primaryMembers).toContain(repId);
  expect(teams.find((t) => t.id === north.id)?.primaryMembers).not.toContain(repId);
  await page.reload();
  await expect(page.getByTestId('crm-primary-teams').getByTestId('crm-primary-team').first()).toHaveValue(south.id, NAV);

  // Con un solo equipo no hay nada que elegir: la sección no aparece.
  await ok(owner.request.patch(`/api/crm/sales-teams/${north.id}`, { data: { members: [] } }));
  await page.reload();
  await expect(page.getByTestId('crm-team-row').first()).toBeVisible(NAV);
  await expect(page.getByTestId('crm-primary-teams')).toHaveCount(0);
  await ok(owner.request.patch(`/api/crm/sales-teams/${north.id}`, { data: { members: [repId] } }));
  await owner.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await personContext(browser, ownerEmail, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `primary-team ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto('/en/app/crm/settings?tab=access', { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('crm-primary-teams');
        await expect(box.getByTestId('crm-primary-team').first()).toHaveValue(south.id, NAV);
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, label).toBeLessThanOrEqual(0);
        if (SHOTS) await (phone ? p : box).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
