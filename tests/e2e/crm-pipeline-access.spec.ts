import { expect, test, type APIResponse, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: "limitar un pipeline a algunas personas o equipos" (el acceso a
 * pipelines de HubSpot). El owner limita el pipeline Secret en Ajustes ›
 * Ventas sin nadie elegido (solo owners y admins); el miembro no lo ve en el
 * selector del board, la ficha de su deal da 404, la API no lo lista y no
 * deja crear deals ahí. El owner lo elige por nombre y el miembro lo vuelve a
 * ver. El bloque de Ajustes en los cinco aspectos (1280 claro y oscuro, 390).
 * Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

type Ctx = {
  baseURL: string;
  ownerEmail: string;
  memberEmail: string;
  memberId: string;
  openId: string;
  secretId: string;
  secretStage: string;
  secretDeal: string;
};

async function contextFor(browser: Browser, baseURL: string, email: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL, viewport: opts.phone ? PHONE : { width: 1280, height: 900 }, ...(opts.phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  if (opts.theme) await setTheme(ctx, baseURL, opts.theme);
  return ctx;
}

async function setup(browser: Browser, baseURL: string): Promise<Ctx> {
  const tag = uid();
  const ownerEmail = `pa-owner-${tag}@crm-pa-e2e.test`;
  const memberEmail = `pa-member-${tag}@crm-pa-e2e.test`;
  const owner = await contextFor(browser, baseURL, ownerEmail);
  const member = await contextFor(browser, baseURL, memberEmail);
  try {
    await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Access', locale: 'en', apps: ['crm'] } }));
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
    const pipeline = async (name: string) => {
      const p = await ok<{ id: string }>(owner.request.post('/api/crm/pipelines', { data: { name } }));
      const stage = await ok<{ id: string }>(owner.request.post(`/api/crm/pipelines/${p.id}/stages`, { data: { name: 'Qualify' } }));
      return { id: p.id, stage: stage.id };
    };
    const open = await pipeline(`Open ${tag}`);
    const secret = await pipeline(`Secret ${tag}`);
    const deal = await ok<{ id: string }>(
      owner.request.post('/api/crm/deals', { data: { name: `Secret deal ${tag}`, pipelineId: secret.id, stageId: secret.stage, ownerId: memberId } }),
    );
    return { baseURL, ownerEmail, memberEmail, memberId, openId: open.id, secretId: secret.id, secretStage: secret.stage, secretDeal: deal.id };
  } finally {
    await owner.close();
    await member.close();
  }
}

async function pipelineIds(ctx: BrowserContext): Promise<string[]> {
  return (await ok<{ rows: Array<{ id: string }> }>(ctx.request.get('/api/crm/pipelines'))).rows.map((p) => p.id);
}

test('quién ve el pipeline: el owner lo limita y el miembro deja de verlo hasta que lo eligen', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const c = await setup(browser, baseURL!);

  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  const ownerPage = await owner.newPage();
  try {
    await ownerPage.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const panel = ownerPage.getByTestId('pipeline-rules');
    await panel.getByTestId('pipeline-rules-pipeline').selectOption(c.secretId);
    const saved = ownerPage.waitForResponse((r) => r.url().endsWith(`/api/crm/pipelines/${c.secretId}`) && r.request().method() === 'PATCH');
    await panel.getByTestId('pipeline-rule-access-mode').selectOption('some');
    expect((await saved).ok()).toBe(true);
    // Sin nadie elegido: solo owners y admins.
    await expect(panel.getByTestId('pipeline-rule-access-admins-only')).toBeVisible();
    await expect(panel.locator(`[data-testid="pipeline-rule-access-person"][data-person-id="${c.memberId}"]`)).not.toBeChecked();
    // El owner lo sigue viendo.
    expect(await pipelineIds(owner)).toContain(c.secretId);
  } catch (e) {
    await owner.close();
    throw e;
  }

  const member = await contextFor(browser, c.baseURL, c.memberEmail);
  try {
    // La API, no solo la UI: ni en la lista, ni el deal, ni crear ahí.
    expect(await pipelineIds(member)).not.toContain(c.secretId);
    expect((await member.request.get(`/api/crm/deals/${c.secretDeal}`)).status()).toBe(404);
    const create = await member.request.post('/api/crm/deals', { data: { name: 'Sneak', pipelineId: c.secretId, stageId: c.secretStage } });
    expect(create.status()).toBe(400);
    expect(await create.json()).toEqual({ error: 'invalid_pipeline' });
    const board = await ok<{ rows: unknown[] }>(member.request.get(`/api/crm/deals?board=1&pipelineId=${c.secretId}`));
    expect(board.rows).toEqual([]);

    // El selector de pipelines del board no lo ofrece (y la URL con su id cae en otro).
    const page = await member.newPage();
    await page.goto(`/en/app/crm/deals?pipeline=${c.secretId}`, { waitUntil: 'networkidle' });
    await page.getByTestId('pipeline-menu').click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.locator(`a[href*="${c.openId}"]`)).toHaveCount(1);
    await expect(menu.locator(`a[href*="${c.secretId}"]`)).toHaveCount(0);
    await page.keyboard.press('Escape');
    const detail = await page.goto(`/en/app/crm/deals/${c.secretDeal}`);
    expect(detail?.status()).toBe(404);
  } finally {
    await member.close();
  }

  try {
    // El owner elige al miembro: lo vuelve a ver.
    const panel = ownerPage.getByTestId('pipeline-rules');
    const saved = ownerPage.waitForResponse((r) => r.url().endsWith(`/api/crm/pipelines/${c.secretId}`) && r.request().method() === 'PATCH');
    await panel.locator(`[data-testid="pipeline-rule-access-person"][data-person-id="${c.memberId}"]`).check();
    expect((await saved).ok()).toBe(true);
    await expect(panel.getByTestId('pipeline-rule-access-admins-only')).toHaveCount(0);
  } finally {
    await owner.close();
  }
  const member2 = await contextFor(browser, c.baseURL, c.memberEmail);
  try {
    expect(await pipelineIds(member2)).toContain(c.secretId);
    expect((await member2.request.get(`/api/crm/deals/${c.secretDeal}`)).status()).toBe(200);
  } finally {
    await member2.close();
  }
});

test('quién ve el pipeline: Ajustes en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const c = await setup(browser, baseURL!);
  {
    const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
    try {
      await ok(owner.request.patch(`/api/crm/pipelines/${c.secretId}`, { data: { accessRule: { people: [c.memberId], teams: [] } } }));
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
      await panel.getByTestId('pipeline-rules-pipeline').selectOption(c.secretId);
      await expect(panel.locator(`[data-testid="pipeline-rule-access-person"][data-person-id="${c.memberId}"]`)).toBeChecked();
      await panel.getByTestId('pipeline-rule-access').scrollIntoViewIfNeeded();
      await check(page, `crm pipeline access ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
