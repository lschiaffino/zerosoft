import { expect, test, type APIResponse, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: "limitar quién edita deals en estas etapas" (permisos de edición por
 * etapa de HubSpot). El owner elige la etapa Contract en Ajustes › Ventas sin
 * nadie en la lista (solo owners y admins); el miembro ve el deal en Contract
 * con el aviso y sin poder moverlo, la API le responde 403, y en el board no
 * puede llevar otro deal a Contract. El owner sigue moviendo. La ficha del
 * miembro en los cinco aspectos (1280 claro y oscuro, 390). Workspace propio;
 * datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

type Ctx = { baseURL: string; ownerEmail: string; memberEmail: string; memberId: string; pipelineId: string; stages: Record<'demo' | 'contract', string> };

async function contextFor(browser: Browser, baseURL: string, email: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL, viewport: opts.phone ? PHONE : { width: 1280, height: 900 }, ...(opts.phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  if (opts.theme) await setTheme(ctx, baseURL, opts.theme);
  return ctx;
}

async function setup(browser: Browser, baseURL: string): Promise<Ctx> {
  const tag = uid();
  const ownerEmail = `per-owner-${tag}@crm-per-e2e.test`;
  const memberEmail = `per-member-${tag}@crm-per-e2e.test`;
  const owner = await contextFor(browser, baseURL, ownerEmail);
  const member = await contextFor(browser, baseURL, memberEmail);
  try {
    await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Edit', locale: 'en', apps: ['crm'] } }));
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
    const pipeline = await ok<{ id: string }>(owner.request.post('/api/crm/pipelines', { data: { name: `Edit ${tag}` } }));
    const stage = async (name: string) => (await ok<{ id: string }>(owner.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name } }))).id;
    const stages = { demo: await stage('Demo'), contract: await stage('Contract') };
    return { baseURL, ownerEmail, memberEmail, memberId, pipelineId: pipeline.id, stages };
  } finally {
    await owner.close();
    await member.close();
  }
}

async function newDeal(browser: Browser, c: Ctx, stageId: string): Promise<string> {
  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    return (await ok<{ id: string }>(owner.request.post('/api/crm/deals', { data: { name: `Deal ${uid()}`, pipelineId: c.pipelineId, stageId, ownerId: c.memberId } }))).id;
  } finally {
    await owner.close();
  }
}

async function stageOf(ctx: BrowserContext, dealId: string): Promise<string> {
  const body = await ok<{ deal?: { stage_id: string }; stage_id?: string }>(ctx.request.get(`/api/crm/deals/${dealId}`));
  return (body.deal ?? (body as { stage_id: string })).stage_id;
}

test('quién edita deals en estas etapas: el owner la prende y el miembro solo mira', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const c = await setup(browser, baseURL!);

  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    const page = await owner.newPage();
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('pipeline-rules');
    await panel.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    const saved = page.waitForResponse((r) => r.url().endsWith(`/api/crm/pipelines/${c.pipelineId}`) && r.request().method() === 'PATCH');
    await panel.locator(`[data-testid="pipeline-rule-edit-stage"][data-stage-id="${c.stages.contract}"]`).check();
    expect((await saved).ok()).toBe(true);
    // Con una etapa elegida aparece la lista de personas; nadie elegido = solo owners y admins.
    await expect(panel.locator(`[data-testid="pipeline-rule-edit-person"][data-person-id="${c.memberId}"]`)).not.toBeChecked();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    await expect(page.locator(`[data-testid="pipeline-rule-edit-stage"][data-stage-id="${c.stages.contract}"]`)).toBeChecked();
  } finally {
    await owner.close();
  }

  const locked = await newDeal(browser, c, c.stages.contract);
  const open = await newDeal(browser, c, c.stages.demo);
  const member = await contextFor(browser, c.baseURL, c.memberEmail);
  try {
    // La API, no solo la UI.
    const patch = await member.request.patch(`/api/crm/deals/${locked}`, { data: { nextStep: 'Call' } });
    expect(patch.status()).toBe(403);
    expect(await patch.json()).toEqual({ error: 'stage_locked' });
    expect((await member.request.post(`/api/crm/deals/${locked}/move`, { data: { stageId: c.stages.demo } })).status()).toBe(403);
    expect((await member.request.delete(`/api/crm/deals/${locked}`)).status()).toBe(403);
    expect(await stageOf(member, locked)).toBe(c.stages.contract);

    const page = await member.newPage();
    await page.goto(`/en/app/crm/deals/${locked}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('deal-stage-locked')).toBeVisible();
    await expect(page.locator(`.stage-step-btn[data-stage-id="${c.stages.demo}"]`)).toBeDisabled();

    // Board: llevar otro deal a Contract con el teclado (M); aviso y la card no se mueve.
    await page.goto(`/en/app/crm/deals?pipeline=${c.pipelineId}`, { waitUntil: 'networkidle' });
    const card = page.locator(`.kb-card[data-deal-id="${open}"]`);
    await card.focus();
    await page.keyboard.press('m');
    const menu = page.getByTestId('kb-move-menu');
    await expect(menu).toBeVisible();
    const moveReq = page.waitForResponse((r) => r.url().endsWith(`/api/crm/deals/${open}/move`));
    await menu.getByRole('menuitem', { name: 'Contract', exact: true }).click();
    expect((await moveReq).status()).toBe(403);
    await expect(page.getByTestId('board-error')).toBeVisible();
    expect(await stageOf(member, open)).toBe(c.stages.demo);
  } finally {
    await member.close();
  }

  const owner2 = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    await ok(owner2.request.post(`/api/crm/deals/${locked}/move`, { data: { stageId: c.stages.demo } }));
    expect(await stageOf(owner2, locked)).toBe(c.stages.demo);
  } finally {
    await owner2.close();
  }
});

test('quién edita deals en estas etapas: un equipo de venta elegido edita y mueve', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const c = await setup(browser, baseURL!);

  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    const team = await ok<{ id: string }>(owner.request.post('/api/crm/sales-teams', { data: { name: `East ${uid()}`, members: [c.memberId] } }));
    const page = await owner.newPage();
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('pipeline-rules');
    await panel.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    const patched = () => page.waitForResponse((r) => r.url().endsWith(`/api/crm/pipelines/${c.pipelineId}`) && r.request().method() === 'PATCH');
    let saved = patched();
    await panel.locator(`[data-testid="pipeline-rule-edit-stage"][data-stage-id="${c.stages.contract}"]`).check();
    expect((await saved).ok()).toBe(true);
    // Nadie elegido todavía: el aviso de "solo owners y admins".
    await expect(panel.getByTestId('pipeline-rule-edit-admins-only')).toBeVisible();
    saved = patched();
    await panel.locator(`[data-testid="pipeline-rule-edit-team"][data-team-id="${team.id}"]`).check();
    expect((await saved).ok()).toBe(true);
    await expect(panel.getByTestId('pipeline-rule-edit-admins-only')).toHaveCount(0);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    await expect(page.locator(`[data-testid="pipeline-rule-edit-team"][data-team-id="${team.id}"]`)).toBeChecked();
  } finally {
    await owner.close();
  }

  const locked = await newDeal(browser, c, c.stages.contract);
  const member = await contextFor(browser, c.baseURL, c.memberEmail);
  try {
    // El miembro está en el equipo: la ficha no muestra el aviso y puede mover el deal.
    const page = await member.newPage();
    await page.goto(`/en/app/crm/deals/${locked}`, { waitUntil: 'networkidle' });
    await expect(page.locator(`.stage-step-btn[data-stage-id="${c.stages.demo}"]`)).toBeEnabled();
    await expect(page.getByTestId('deal-stage-locked')).toHaveCount(0);
    await ok(member.request.patch(`/api/crm/deals/${locked}`, { data: { nextStep: 'Call' } }));
    await ok(member.request.post(`/api/crm/deals/${locked}/move`, { data: { stageId: c.stages.demo } }));
    expect(await stageOf(member, locked)).toBe(c.stages.demo);
    await ok(member.request.post(`/api/crm/deals/${locked}/move`, { data: { stageId: c.stages.contract } }));
    expect(await stageOf(member, locked)).toBe(c.stages.contract);
  } finally {
    await member.close();
  }
});

test('quién edita deals en estas etapas: una etapa con su propia lista', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const c = await setup(browser, baseURL!);

  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    const page = await owner.newPage();
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('pipeline-rules');
    await panel.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    const patched = () => page.waitForResponse((r) => r.url().endsWith(`/api/crm/pipelines/${c.pipelineId}`) && r.request().method() === 'PATCH');
    const step = async (selector: string, on = true) => {
      const saved = patched();
      const box = panel.locator(selector);
      if (on) await box.check();
      else await box.uncheck();
      expect((await saved).ok()).toBe(true);
    };
    // Demo y Contract cerradas; en la lista común, el miembro.
    await step(`[data-testid="pipeline-rule-edit-stage"][data-stage-id="${c.stages.demo}"]`);
    await expect(panel.getByTestId('pipeline-rule-edit-by-stage')).toHaveCount(0);
    await step(`[data-testid="pipeline-rule-edit-stage"][data-stage-id="${c.stages.contract}"]`);
    await step(`[data-testid="pipeline-rule-edit-person"][data-person-id="${c.memberId}"]`);
    // Contract con su propia lista: arranca con la común y se le saca el miembro.
    await expect(panel.getByTestId('pipeline-rule-edit-by-stage')).toBeVisible();
    await step(`[data-testid="pipeline-rule-edit-own"][data-stage-id="${c.stages.contract}"]`);
    const stagePerson = `[data-testid="pipeline-rule-edit-stage-person"][data-stage-id="${c.stages.contract}"][data-person-id="${c.memberId}"]`;
    await expect(panel.locator(stagePerson)).toBeChecked();
    await step(stagePerson, false);
    await expect(panel.locator(`[data-testid="pipeline-rule-edit-stage-admins-only"][data-stage-id="${c.stages.contract}"]`)).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
    await expect(page.locator(`[data-testid="pipeline-rule-edit-own"][data-stage-id="${c.stages.contract}"]`)).toBeChecked();
    await expect(page.locator(stagePerson)).not.toBeChecked();
    await expect(page.locator(`[data-testid="pipeline-rule-edit-person"][data-person-id="${c.memberId}"]`)).toBeChecked();
  } finally {
    await owner.close();
  }

  const inDemo = await newDeal(browser, c, c.stages.demo);
  const inContract = await newDeal(browser, c, c.stages.contract);
  const member = await contextFor(browser, c.baseURL, c.memberEmail);
  try {
    const page = await member.newPage();
    await page.goto(`/en/app/crm/deals/${inContract}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('deal-stage-locked')).toBeVisible();
    await page.goto(`/en/app/crm/deals/${inDemo}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('deal-stage-locked')).toHaveCount(0);
    // En Demo edita (la lista común) pero no lleva el deal a Contract (su lista propia, sin él).
    await expect(page.locator(`.stage-step-btn[data-stage-id="${c.stages.contract}"]`)).toBeDisabled();
    await ok(member.request.patch(`/api/crm/deals/${inDemo}`, { data: { nextStep: 'Call' } }));
    expect((await member.request.patch(`/api/crm/deals/${inContract}`, { data: { nextStep: 'Call' } })).status()).toBe(403);
    expect((await member.request.post(`/api/crm/deals/${inDemo}/move`, { data: { stageId: c.stages.contract } })).status()).toBe(403);
  } finally {
    await member.close();
  }
});

test('quién edita deals en estas etapas: Ajustes y la ficha en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const c = await setup(browser, baseURL!);
  {
    const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
    try {
      // Un equipo sin el miembro, con nombre largo: la lista de equipos sale en las capturas y el miembro sigue sin editar.
      const team = await ok<{ id: string }>(owner.request.post('/api/crm/sales-teams', { data: { name: 'Equipo de ventas enterprise para cuentas grandes' } }));
      // Demo con su propia lista (el miembro), para que la lista por etapa también salga en las capturas.
      await ok(
        owner.request.patch(`/api/crm/pipelines/${c.pipelineId}`, {
          data: { editRule: { stageIds: [c.stages.demo, c.stages.contract], people: [], teams: [team.id], byStage: { [c.stages.demo]: { people: [c.memberId], teams: [] } } } },
        }),
      );
    } finally {
      await owner.close();
    }
  }
  const dealId = await newDeal(browser, c, c.stages.contract);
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
        const label = `crm stage edit ${who} ${look} ${theme} ${phone ? 390 : 1280}`;
        if (who === 'owner') {
          await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'domcontentloaded' });
          await settle(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const panel = page.getByTestId('pipeline-rules');
          await panel.getByTestId('pipeline-rules-pipeline').selectOption(c.pipelineId);
          await expect(panel.locator(`[data-testid="pipeline-rule-edit-stage"][data-stage-id="${c.stages.contract}"]`)).toBeChecked();
          await expect(panel.getByTestId('pipeline-rule-edit-team')).toBeChecked();
          await expect(panel.locator(`[data-testid="pipeline-rule-edit-own"][data-stage-id="${c.stages.demo}"]`)).toBeChecked();
          await expect(panel.locator(`[data-testid="pipeline-rule-edit-stage-person"][data-stage-id="${c.stages.demo}"][data-person-id="${c.memberId}"]`)).toBeChecked();
          await panel.getByTestId('pipeline-rule-edit').scrollIntoViewIfNeeded();
          await check(page, `${label} settings`, { tap: phone });
        } else {
          await page.goto(`/en/app/crm/deals/${dealId}`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.getByTestId('deal-stage-locked')).toBeVisible();
          await check(page, `${label} deal`, { tap: phone });
        }
      } finally {
        await ctx.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
