import { expect, test, type APIResponse, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: reglas de pipeline (como Pipeline rules de HubSpot). El owner prende
 * "no saltear etapas" en todas y "no volver atrás" desde una etapa elegida en
 * Ajustes › Ventas; un miembro ve esas etapas deshabilitadas en la ficha del
 * deal, el board le avisa si intenta saltear una (y el deal queda donde
 * estaba), la API de la app responde 409 y el owner sigue moviendo libre.
 * Ajustes y la ficha en el aspecto por defecto a 1280 (claro y oscuro) y en
 * los cinco aspectos a 390. Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

type Ctx = { baseURL: string; ownerEmail: string; memberEmail: string; memberId: string; pipelineId: string; stages: Record<'lead' | 'contacted' | 'demo' | 'proposal' | 'won', string> };

async function contextFor(browser: Browser, baseURL: string, email: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL, viewport: opts.phone ? PHONE : { width: 1280, height: 900 }, ...(opts.phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  if (opts.theme) await setTheme(ctx, baseURL, opts.theme);
  return ctx;
}

/** Workspace propio con un miembro y un pipeline Lead → Contacted → Demo → Proposal → Won. */
async function setup(browser: Browser, baseURL: string): Promise<Ctx> {
  const tag = uid();
  const ownerEmail = `plr-owner-${tag}@crm-plr-e2e.test`;
  const memberEmail = `plr-member-${tag}@crm-plr-e2e.test`;
  const owner = await contextFor(browser, baseURL, ownerEmail);
  const member = await contextFor(browser, baseURL, memberEmail);
  try {
    await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Rules', locale: 'en', apps: ['crm'] } }));
    await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
    await member.request.get('/api/notes');
    const db = e2eDb();
    let memberId = '';
    try {
      const team = (await db.execute({ sql: 'SELECT t.id FROM teams t JOIN users u ON u.id = t.owner_id WHERE u.email = ? ORDER BY t.created_at LIMIT 1', args: [ownerEmail] })).rows[0]?.id;
      expect(team).toBeTruthy();
      await db.execute({ sql: "INSERT OR IGNORE INTO team_members (team_id, user_id, role) SELECT ?, id, 'member' FROM users WHERE email = ?", args: [String(team), memberEmail] });
      await db.execute({ sql: "UPDATE users SET onboarded_at = datetime('now'), active_team_id = ? WHERE email = ?", args: [String(team), memberEmail] });
      memberId = String((await db.execute({ sql: 'SELECT id FROM users WHERE email = ?', args: [memberEmail] })).rows[0]?.id ?? '');
    } finally {
      db.close();
    }
    await member.request.post('/api/tours', { data: { kind: 'off', off: true } });

    const pipeline = await ok<{ id: string }>(owner.request.post('/api/crm/pipelines', { data: { name: `Rules ${tag}` } }));
    const stage = async (name: string) =>
      (await ok<{ id: string }>(owner.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name } }))).id;
    const stages = { lead: await stage('Lead'), contacted: await stage('Contacted'), demo: await stage('Demo'), proposal: await stage('Proposal'), won: await stage('Won') };
    await ok(owner.request.patch(`/api/crm/stages/${stages.won}`, { data: { isWon: true } }));
    return { baseURL, ownerEmail, memberEmail, memberId, pipelineId: pipeline.id, stages };
  } finally {
    await owner.close();
    await member.close();
  }
}

async function newDeal(browser: Browser, c: Ctx, stageId: string): Promise<string> {
  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    const d = await ok<{ id: string }>(owner.request.post('/api/crm/deals', { data: { name: `Deal ${uid()}`, pipelineId: c.pipelineId, stageId, ownerId: c.memberId } }));
    return d.id;
  } finally {
    await owner.close();
  }
}

async function stageOf(ctx: BrowserContext, dealId: string): Promise<string> {
  const body = await ok<{ deal?: { stage_id: string }; stage_id?: string }>(ctx.request.get(`/api/crm/deals/${dealId}`));
  return (body.deal ?? (body as { stage_id: string })).stage_id;
}

test('reglas de pipeline: el owner las prende y el miembro no saltea ni vuelve atrás', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const c = await setup(browser, baseURL!);

  // Owner: Ajustes › Ventas › Reglas de pipeline.
  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    const page = await owner.newPage();
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('pipeline-rules');
    await panel.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    const save = () => page.waitForResponse((r) => r.url().endsWith(`/api/crm/pipelines/${c.pipelineId}`) && r.request().method() === 'PATCH');
    let saved = save();
    await panel.getByTestId('pipeline-rule-skip-mode').selectOption('all');
    expect((await saved).ok()).toBe(true);
    saved = save();
    await panel.getByTestId('pipeline-rule-back-mode').selectOption('some');
    expect((await saved).ok()).toBe(true);
    // Elegida: Demo (una vez ahí, no vuelve a Lead ni a Contacted).
    const demoBox = panel.locator(`[data-testid="pipeline-rule-back-stage"][data-stage-id="${c.stages.demo}"]`);
    await expect(demoBox).toBeVisible();
    // Won es una etapa cerrada: no se elige.
    await expect(panel.locator(`[data-testid="pipeline-rule-back-stage"][data-stage-id="${c.stages.won}"]`)).toHaveCount(0);
    saved = save();
    await demoBox.check();
    expect((await saved).ok()).toBe(true);

    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    await expect(page.getByTestId('pipeline-rule-skip-mode')).toHaveValue('all');
    await expect(page.getByTestId('pipeline-rule-back-mode')).toHaveValue('some');
    await expect(page.locator(`[data-testid="pipeline-rule-back-stage"][data-stage-id="${c.stages.demo}"]`)).toBeChecked();
  } finally {
    await owner.close();
  }

  const dealId = await newDeal(browser, c, c.stages.lead);
  const member = await contextFor(browser, c.baseURL, c.memberEmail);
  try {
    const page = await member.newPage();

    // Ajustes: el miembro ve las reglas, sin poder cambiarlas.
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    await page.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    await expect(page.getByTestId('pipeline-rule-skip-mode')).toBeDisabled();
    expect((await member.request.patch(`/api/crm/pipelines/${c.pipelineId}`, { data: { skipRule: { mode: 'off', stageIds: [] } } })).status()).toBe(403);

    // Ficha del deal: desde Lead solo Contacted (y ganar); el resto, deshabilitado.
    await page.goto(`/en/app/crm/deals/${dealId}`, { waitUntil: 'networkidle' });
    const step = (id: string) => page.locator(`.stage-step-btn[data-stage-id="${id}"]`);
    await expect(step(c.stages.demo)).toBeDisabled();
    await expect(step(c.stages.proposal)).toBeDisabled();
    await expect(step(c.stages.contacted)).toBeEnabled();
    await step(c.stages.contacted).click();
    await expect.poll(() => stageOf(member, dealId)).toBe(c.stages.contacted);
    await expect(step(c.stages.demo)).toBeEnabled();
    await step(c.stages.demo).click();
    await expect.poll(() => stageOf(member, dealId)).toBe(c.stages.demo);
    // En Demo: no vuelve atrás.
    await expect(step(c.stages.contacted)).toBeDisabled();
    await expect(step(c.stages.lead)).toBeDisabled();

    // La API de la app: 409 con el código de la regla.
    const back = await member.request.post(`/api/crm/deals/${dealId}/move`, { data: { stageId: c.stages.lead } });
    expect(back.status()).toBe(409);
    expect(await back.json()).toEqual({ error: 'pipeline_rule_backward' });

    // Board: con el teclado (M) intenta saltear de Lead a Proposal; aviso y la card no se mueve.
    const second = await newDeal(browser, c, c.stages.lead);
    await page.goto(`/en/app/crm/deals?pipeline=${c.pipelineId}`, { waitUntil: 'networkidle' });
    const card = page.locator(`.kb-card[data-deal-id="${second}"]`);
    await card.focus();
    await page.keyboard.press('m');
    const menu = page.getByTestId('kb-move-menu');
    await expect(menu).toBeVisible();
    const moveReq = page.waitForResponse((r) => r.url().endsWith(`/api/crm/deals/${second}/move`));
    await menu.getByRole('menuitem', { name: 'Proposal', exact: true }).click();
    expect((await moveReq).status()).toBe(409);
    await expect(page.getByTestId('board-error')).toBeVisible();
    await expect(page.locator(`.kb-cards[data-stage-id="${c.stages.lead}"] .kb-card[data-deal-id="${second}"]`)).toBeVisible();
    expect(await stageOf(member, second)).toBe(c.stages.lead);
  } finally {
    await member.close();
  }

  // El owner no cumple las reglas: vuelve el deal a Lead.
  const owner2 = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    await ok(owner2.request.post(`/api/crm/deals/${dealId}/move`, { data: { stageId: c.stages.lead } }));
    expect(await stageOf(owner2, dealId)).toBe(c.stages.lead);
  } finally {
    await owner2.close();
  }
});

test('reglas de pipeline: Ajustes y la ficha en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const c = await setup(browser, baseURL!);
  {
    const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
    try {
      await ok(owner.request.patch(`/api/crm/pipelines/${c.pipelineId}`, { data: { skipRule: { mode: 'some', stageIds: [c.stages.contacted, c.stages.demo] }, backRule: { mode: 'all', stageIds: [] } } }));
    } finally {
      await owner.close();
    }
  }
  const dealId = await newDeal(browser, c, c.stages.contacted);
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  for (const { look, theme, phone } of combos) {
    for (const who of ['owner', 'member'] as const) {
      const ctx = await contextFor(browser, c.baseURL, who === 'owner' ? c.ownerEmail : c.memberEmail, { phone, theme });
      try {
        await ok(ctx.request.put('/api/profile/look', { data: { look } }));
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(`${page.url()} pageerror ${e.message}`));
        page.on('response', (r) => {
          if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
        });
        const label = `crm pipeline rules ${who} ${look} ${theme} ${phone ? 390 : 1280}`;
        if (who === 'owner') {
          await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'domcontentloaded' });
          await settle(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const panel = page.getByTestId('pipeline-rules');
          await panel.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
          await expect(panel.locator(`[data-testid="pipeline-rule-skip-stage"][data-stage-id="${c.stages.demo}"]`)).toBeChecked();
          await panel.scrollIntoViewIfNeeded();
          await check(page, `${label} settings`, { tap: phone });
        } else {
          await page.goto(`/en/app/crm/deals/${dealId}`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.locator(`.stage-step-btn[data-stage-id="${c.stages.lead}"]`)).toBeDisabled();
          await expect(page.locator(`.stage-step-btn[data-stage-id="${c.stages.proposal}"]`)).toBeDisabled();
          await expect(page.locator(`.stage-step-btn[data-stage-id="${c.stages.demo}"]`)).toBeEnabled();
          await check(page, `${label} deal`, { tap: phone });
        }
      } finally {
        await ctx.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
