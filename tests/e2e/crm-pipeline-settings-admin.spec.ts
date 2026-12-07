import { expect, test, type APIResponse, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: los pipelines y sus etapas los configuran owners y admins, como en
 * HubSpot. Un miembro ve el editor de Ajustes › Ventas deshabilitado (sin
 * crear pipeline ni sumar etapas), el board sin la columna "Agregar etapa" ni
 * el "Agregar pipeline" del menú, y la API le responde 403 al renombrar,
 * crear, sumar, ordenar o cambiar una etapa. El owner sigue pudiendo todo.
 * Ajustes en los cinco aspectos (1280 claro y oscuro, 390). Workspace propio;
 * datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

type Ctx = { baseURL: string; ownerEmail: string; memberEmail: string; pipelineId: string; stageIds: string[] };

async function contextFor(browser: Browser, baseURL: string, email: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL, viewport: opts.phone ? PHONE : { width: 1280, height: 900 }, ...(opts.phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  if (opts.theme) await setTheme(ctx, baseURL, opts.theme);
  return ctx;
}

async function setup(browser: Browser, baseURL: string): Promise<Ctx> {
  const tag = uid();
  const ownerEmail = `pls-owner-${tag}@crm-pls-e2e.test`;
  const memberEmail = `pls-member-${tag}@crm-pls-e2e.test`;
  const owner = await contextFor(browser, baseURL, ownerEmail);
  const member = await contextFor(browser, baseURL, memberEmail);
  try {
    await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Settings', locale: 'en', apps: ['crm'] } }));
    await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
    await member.request.get('/api/notes');
    const db = e2eDb();
    try {
      const team = (await db.execute({ sql: 'SELECT t.id FROM teams t JOIN users u ON u.id = t.owner_id WHERE u.email = ? ORDER BY t.created_at LIMIT 1', args: [ownerEmail] })).rows[0]?.id;
      expect(team).toBeTruthy();
      await db.execute({ sql: "INSERT OR IGNORE INTO team_members (team_id, user_id, role) SELECT ?, id, 'member' FROM users WHERE email = ?", args: [String(team), memberEmail] });
      await db.execute({ sql: "UPDATE users SET onboarded_at = datetime('now'), active_team_id = ? WHERE email = ?", args: [String(team), memberEmail] });
    } finally {
      db.close();
    }
    await member.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const pipeline = await ok<{ id: string }>(owner.request.post('/api/crm/pipelines', { data: { name: `Settings ${tag}` } }));
    const stageIds: string[] = [];
    for (const name of ['Intro', 'Demo']) {
      stageIds.push((await ok<{ id: string }>(owner.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name } }))).id);
    }
    return { baseURL, ownerEmail, memberEmail, pipelineId: pipeline.id, stageIds };
  } finally {
    await owner.close();
    await member.close();
  }
}

test('pipelines y etapas: el miembro los ve sin poder cambiarlos; el owner sí', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const c = await setup(browser, baseURL!);

  const member = await contextFor(browser, c.baseURL, c.memberEmail);
  try {
    // La API, no solo la UI.
    const [first, second] = c.stageIds;
    expect((await member.request.patch(`/api/crm/pipelines/${c.pipelineId}`, { data: { name: 'Member name' } })).status()).toBe(403);
    expect((await member.request.post('/api/crm/pipelines', { data: { name: 'Member pipeline' } })).status()).toBe(403);
    expect((await member.request.post(`/api/crm/pipelines/${c.pipelineId}/stages`, { data: { name: 'Member stage' } })).status()).toBe(403);
    expect((await member.request.post(`/api/crm/pipelines/${c.pipelineId}/stages/reorder`, { data: { stageIds: [second, first] } })).status()).toBe(403);
    expect((await member.request.patch(`/api/crm/stages/${first}`, { data: { probability: 90 } })).status()).toBe(403);
    expect((await member.request.patch(`/api/crm/stages/${first}`, { data: { isWon: true } })).status()).toBe(403);
    expect((await member.request.patch(`/api/crm/stages/${first}`, { data: { requiredFields: ['amount'] } })).status()).toBe(403);
    // Mirar sigue abierto.
    const list = await ok<{ rows: Array<{ id: string; name: string }> }>(member.request.get('/api/crm/pipelines'));
    expect(list.rows.find((p) => p.id === c.pipelineId)?.name).toMatch(/^Settings /);

    const page = await member.newPage();
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const editor = page.getByTestId('pipelines-editor');
    await expect(editor).toHaveAttribute('data-readonly', 'true');
    await expect(page.getByTestId('pipelines-admin-only')).toBeVisible();
    await expect(editor.locator('.pl-create')).toHaveCount(0);
    await expect(editor.locator('.stage-add')).toHaveCount(0);
    const row = editor.getByTestId('stage-row').first();
    await expect(row.locator('input.stage-name')).toBeDisabled();
    await expect(row.locator('input.stage-prob')).toBeDisabled();

    // Board: sin "Agregar etapa"; el menú de pipelines sin "Agregar pipeline".
    await page.goto(`/en/app/crm/deals?pipeline=${c.pipelineId}`, { waitUntil: 'networkidle' });
    await expect(page.locator(`.kb-cards[data-stage-id="${first}"]`)).toBeVisible();
    await expect(page.getByTestId('kb-add-stage')).toHaveCount(0);
  } finally {
    await member.close();
  }

  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    const page = await owner.newPage();
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const editor = page.getByTestId('pipelines-editor');
    await expect(editor).not.toHaveAttribute('data-readonly', 'true');
    await expect(editor.locator('.pl-create')).toHaveCount(1);
    const saved = page.waitForResponse((r) => r.url().includes('/api/crm/stages/') && r.request().method() === 'PATCH');
    const prob = editor.getByTestId('stage-row').first().locator('input.stage-prob');
    await prob.fill('35');
    await prob.blur();
    expect((await saved).ok()).toBe(true);

    await page.goto(`/en/app/crm/deals?pipeline=${c.pipelineId}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('kb-add-stage')).toBeVisible();
  } finally {
    await owner.close();
  }
});

test('pipelines de solo lectura: Ajustes en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  const c = await setup(browser, baseURL!);
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  for (const { look, theme, phone } of combos) {
    const ctx = await contextFor(browser, c.baseURL, c.memberEmail, { phone, theme });
    try {
      await ok(ctx.request.put('/api/profile/look', { data: { look } }));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${page.url()} pageerror ${e.message}`));
      page.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
      });
      await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const editor = page.getByTestId('pipelines-editor');
      await expect(editor).toHaveAttribute('data-readonly', 'true');
      await editor.scrollIntoViewIfNeeded();
      await check(page, `crm pipelines read-only ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
