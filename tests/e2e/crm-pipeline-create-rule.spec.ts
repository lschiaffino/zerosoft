import { expect, test, type APIResponse, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: "crear deals solo en estas etapas" (regla de pipeline de HubSpot). El
 * owner la prende en Ajustes › Ventas eligiendo Lead y Qualified; el miembro
 * ve "Agregar deal" solo en esas columnas del board, el formulario completo
 * le ofrece solo esas etapas y la API le responde 409 en otra; el owner crea
 * donde quiera. El panel con la regla en los cinco aspectos (1280 claro y
 * oscuro, 390). Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

type Ctx = { baseURL: string; ownerEmail: string; memberEmail: string; pipelineId: string; stages: Record<'lead' | 'qualified' | 'demo', string> };

async function contextFor(browser: Browser, baseURL: string, email: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL, viewport: opts.phone ? PHONE : { width: 1280, height: 900 }, ...(opts.phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  if (opts.theme) await setTheme(ctx, baseURL, opts.theme);
  return ctx;
}

async function setup(browser: Browser, baseURL: string): Promise<Ctx> {
  const tag = uid();
  const ownerEmail = `pcr-owner-${tag}@crm-pcr-e2e.test`;
  const memberEmail = `pcr-member-${tag}@crm-pcr-e2e.test`;
  const owner = await contextFor(browser, baseURL, ownerEmail);
  const member = await contextFor(browser, baseURL, memberEmail);
  try {
    await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Create', locale: 'en', apps: ['crm'] } }));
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
    const pipeline = await ok<{ id: string }>(owner.request.post('/api/crm/pipelines', { data: { name: `Create ${tag}` } }));
    const stage = async (name: string) => (await ok<{ id: string }>(owner.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name } }))).id;
    const stages = { lead: await stage('Lead'), qualified: await stage('Qualified'), demo: await stage('Demo') };
    return { baseURL, ownerEmail, memberEmail, pipelineId: pipeline.id, stages };
  } finally {
    await owner.close();
    await member.close();
  }
}

test('crear deals solo en estas etapas: el owner la prende y el miembro crea solo ahí', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const c = await setup(browser, baseURL!);

  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    const page = await owner.newPage();
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('pipeline-rules');
    await panel.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    const save = () => page.waitForResponse((r) => r.url().endsWith(`/api/crm/pipelines/${c.pipelineId}`) && r.request().method() === 'PATCH');
    // "Todas" no se ofrece: crear en todas es lo mismo que sin regla.
    await expect(panel.getByTestId('pipeline-rule-create-mode').locator('option[value="all"]')).toHaveCount(0);
    let saved = save();
    await panel.getByTestId('pipeline-rule-create-mode').selectOption('some');
    expect((await saved).ok()).toBe(true);
    await expect(panel.getByTestId('pipeline-rule-create-pick')).toBeVisible();
    for (const id of [c.stages.lead, c.stages.qualified]) {
      saved = save();
      await panel.locator(`[data-testid="pipeline-rule-create-stage"][data-stage-id="${id}"]`).check();
      expect((await saved).ok()).toBe(true);
    }
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    await expect(page.getByTestId('pipeline-rule-create-mode')).toHaveValue('some');
    await expect(page.locator(`[data-testid="pipeline-rule-create-stage"][data-stage-id="${c.stages.qualified}"]`)).toBeChecked();
    await expect(page.locator(`[data-testid="pipeline-rule-create-stage"][data-stage-id="${c.stages.demo}"]`)).not.toBeChecked();

    // El owner no cumple la regla.
    await ok(owner.request.post('/api/crm/deals', { data: { name: `Owner ${uid()}`, pipelineId: c.pipelineId, stageId: c.stages.demo } }));
    await page.goto(`/en/app/crm/deals?pipeline=${c.pipelineId}`, { waitUntil: 'networkidle' });
    await expect(page.locator(`[data-stage-col="${c.stages.demo}"] [data-testid="kb-add-deal"]`)).toBeVisible();
  } finally {
    await owner.close();
  }

  const member = await contextFor(browser, c.baseURL, c.memberEmail);
  try {
    const blocked = await member.request.post('/api/crm/deals', { data: { name: `Member ${uid()}`, pipelineId: c.pipelineId, stageId: c.stages.demo } });
    expect(blocked.status()).toBe(409);
    expect(await blocked.json()).toEqual({ error: 'pipeline_rule_create' });
    await ok(member.request.post('/api/crm/deals', { data: { name: `Member ${uid()}`, pipelineId: c.pipelineId, stageId: c.stages.lead } }));

    const page = await member.newPage();
    // Board: "Agregar deal" en Lead y Qualified, no en Demo.
    await page.goto(`/en/app/crm/deals?pipeline=${c.pipelineId}`, { waitUntil: 'networkidle' });
    await expect(page.locator(`[data-stage-col="${c.stages.lead}"] [data-testid="kb-add-deal"]`)).toBeVisible();
    await expect(page.locator(`[data-stage-col="${c.stages.qualified}"] [data-testid="kb-add-deal"]`)).toBeVisible();
    await expect(page.locator(`[data-stage-col="${c.stages.demo}"] [data-testid="kb-add-deal"]`)).toHaveCount(0);

    // Formulario completo: solo las etapas permitidas.
    await page.goto(`/en/app/crm/deals/new?full=1`, { waitUntil: 'networkidle' });
    const pipelineSelect = page.locator('#df-pipeline');
    if (await pipelineSelect.count()) await pipelineSelect.selectOption(c.pipelineId);
    const stageSelect = page.locator('#df-stage');
    await expect(stageSelect.locator(`option[value="${c.stages.lead}"]`)).toHaveCount(1);
    await expect(stageSelect.locator(`option[value="${c.stages.qualified}"]`)).toHaveCount(1);
    await expect(stageSelect.locator(`option[value="${c.stages.demo}"]`)).toHaveCount(0);
  } finally {
    await member.close();
  }
});

test('crear deals solo en estas etapas: el panel en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  const c = await setup(browser, baseURL!);
  {
    const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
    try {
      await ok(owner.request.patch(`/api/crm/pipelines/${c.pipelineId}`, { data: { createRule: { mode: 'some', stageIds: [c.stages.lead] } } }));
    } finally {
      await owner.close();
    }
  }
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  for (const { look, theme, phone } of combos) {
    const ctx = await contextFor(browser, c.baseURL, c.ownerEmail, { phone, theme });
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
      const panel = page.getByTestId('pipeline-rules');
      await panel.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
      await expect(panel.locator(`[data-testid="pipeline-rule-create-stage"][data-stage-id="${c.stages.lead}"]`)).toBeChecked();
      await panel.getByTestId('pipeline-rule-create').scrollIntoViewIfNeeded();
      await check(page, `crm pipeline create rule ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
