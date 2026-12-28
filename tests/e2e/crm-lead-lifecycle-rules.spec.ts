import { expect, test, type APIResponse, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: reglas de pipeline para el pipeline de leads y el lifecycle. El owner
 * elige "Pipeline de leads" en Ajustes › Ventas › Reglas de pipeline y prende
 * "no saltear" en todas las etapas; el miembro ve atenuadas las etapas que
 * saltean en la ficha del lead y la API le responde 409. Con el lifecycle en
 * "no volver atrás" desde MQL, el miembro no puede bajar un contacto; el
 * owner sí. Ajustes (owner) y la ficha del lead (miembro) en los cinco
 * aspectos (1280 claro y oscuro, 390). Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

type Stage = { id: string; kind: string };
type Ctx = { baseURL: string; ownerEmail: string; memberEmail: string; memberId: string; stages: Stage[] };

async function contextFor(browser: Browser, baseURL: string, email: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL, viewport: opts.phone ? PHONE : { width: 1280, height: 900 }, ...(opts.phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  if (opts.theme) await setTheme(ctx, baseURL, opts.theme);
  return ctx;
}

async function setup(browser: Browser, baseURL: string): Promise<Ctx> {
  const tag = uid();
  const ownerEmail = `llr-owner-${tag}@crm-llr-e2e.test`;
  const memberEmail = `llr-member-${tag}@crm-llr-e2e.test`;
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
    const { rows } = await ok<{ rows: Stage[] }>(owner.request.get('/api/crm/lead-stages'));
    return { baseURL, ownerEmail, memberEmail, memberId, stages: rows };
  } finally {
    await owner.close();
    await member.close();
  }
}

async function newLead(browser: Browser, c: Ctx, stageId: string): Promise<string> {
  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    return (await ok<{ id: string }>(owner.request.post('/api/crm/leads', { data: { name: `Lead ${uid()}`, stageId, ownerId: c.memberId } }))).id;
  } finally {
    await owner.close();
  }
}

test('reglas de leads y lifecycle: el owner las prende y el miembro las cumple', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const c = await setup(browser, baseURL!);
  const open = c.stages.filter((s) => s.kind === 'open');
  expect(open.length).toBeGreaterThanOrEqual(3);

  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    const page = await owner.newPage();
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('pipeline-rules');
    await panel.getByTestId('pipeline-rules-pipeline').selectOption('object:lead');
    await expect(panel.getByTestId('pipeline-rules-object-desc')).toBeVisible();
    await expect(panel.getByTestId('pipeline-rule-edit')).toBeVisible();
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/crm/stage-rules') && r.request().method() === 'PATCH');
    await panel.getByTestId('pipeline-rule-skip-mode').selectOption('all');
    expect((await saved).ok()).toBe(true);
    // El lifecycle: solo saltear y volver atrás.
    await panel.getByTestId('pipeline-rules-pipeline').selectOption('object:lifecycle');
    await expect(panel.getByTestId('pipeline-rule-create')).toHaveCount(0);
    await expect(panel.getByTestId('pipeline-rule-edit')).toHaveCount(0);
    const savedLc = page.waitForResponse((r) => r.url().endsWith('/api/crm/stage-rules') && r.request().method() === 'PATCH');
    await panel.getByTestId('pipeline-rule-back-mode').selectOption('all');
    expect((await savedLc).ok()).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('pipeline-rules-pipeline').selectOption('object:lead');
    await expect(page.getByTestId('pipeline-rule-skip-mode')).toHaveValue('all');
  } finally {
    await owner.close();
  }

  const lead = await newLead(browser, c, open[0].id);
  const member = await contextFor(browser, c.baseURL, c.memberEmail);
  let contactId = '';
  try {
    const skip = await member.request.patch(`/api/crm/leads/${lead}`, { data: { stageId: open[2].id } });
    expect(skip.status()).toBe(409);
    expect(await skip.json()).toEqual({ error: 'lead_rule_skip' });

    const page = await member.newPage();
    await page.goto(`/en/app/crm/leads/${lead}`, { waitUntil: 'networkidle' });
    await expect(page.locator(`[data-testid="lead-path-step"][data-stage-id="${open[2].id}"]`)).toBeDisabled();
    const next = page.locator(`[data-testid="lead-path-step"][data-stage-id="${open[1].id}"]`);
    await expect(next).toBeEnabled();
    const moved = page.waitForResponse((r) => r.url().endsWith(`/api/crm/leads/${lead}`) && r.request().method() === 'PATCH');
    await next.click();
    expect((await moved).status()).toBe(200);

    // Lifecycle: el miembro no baja un contacto desde MQL.
    const contact = await ok<{ id: string }>(
      member.request.post('/api/crm/contacts', { data: { firstName: 'Rules', email: `rules-${uid()}@crm-llr-e2e.test`, lifecycleStage: 'mql' } }),
    );
    contactId = contact.id;
    const back = await member.request.patch(`/api/crm/contacts/${contactId}`, { data: { lifecycleStage: 'lead' } });
    expect(back.status()).toBe(409);
    expect(await back.json()).toEqual({ error: 'lifecycle_rule_backward' });
  } finally {
    await member.close();
  }

  const owner2 = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    await ok(owner2.request.patch(`/api/crm/contacts/${contactId}`, { data: { lifecycleStage: 'lead' } }));
    await ok(owner2.request.patch(`/api/crm/leads/${lead}`, { data: { stageId: open[0].id } }));
  } finally {
    await owner2.close();
  }
});

test('reglas de leads: Ajustes y la ficha del lead en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const c = await setup(browser, baseURL!);
  const open = c.stages.filter((s) => s.kind === 'open');
  {
    const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
    try {
      await ok(owner.request.patch('/api/crm/stage-rules', { data: { object: 'lead', editRule: { stageIds: [open[0].id], people: [] } } }));
    } finally {
      await owner.close();
    }
  }
  const lead = await newLead(browser, c, open[0].id);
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
        const label = `crm lead rules ${who} ${look} ${theme} ${phone ? 390 : 1280}`;
        if (who === 'owner') {
          await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'domcontentloaded' });
          await settle(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const panel = page.getByTestId('pipeline-rules');
          await panel.getByTestId('pipeline-rules-pipeline').selectOption('object:lead');
          await expect(panel.locator(`[data-testid="pipeline-rule-edit-stage"][data-stage-id="${open[0].id}"]`)).toBeChecked();
          await panel.getByTestId('pipeline-rule-edit').scrollIntoViewIfNeeded();
          await check(page, `${label} settings`, { tap: phone });
        } else {
          await page.goto(`/en/app/crm/leads/${lead}`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.getByTestId('lead-stage-locked')).toBeVisible();
          await expect(page.locator(`[data-testid="lead-path-step"][data-stage-id="${open[1].id}"]`)).toBeDisabled();
          await check(page, `${label} lead`, { tap: phone });
        }
      } finally {
        await ctx.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
