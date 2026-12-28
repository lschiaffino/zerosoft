import { expect, test, type APIResponse, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: "limitar quién edita deals en estas etapas" en lo que cuelga del deal.
 * El owner cierra la etapa Contract (nadie en la lista: solo owners y admins).
 * El miembro recibe 403 `stage_locked` al sumar o quitar line items, subir o
 * borrar archivos y cambiar splits de un deal en Contract, y en la ficha el
 * alta de un line item muestra el aviso (1280 y 390, claro y oscuro, los cinco
 * aspectos). En un deal de otra etapa, y para el owner, todo sigue andando.
 * Workspace propio; datos inventados.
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
  const ownerEmail = `lsub-owner-${tag}@crm-lsub-e2e.test`;
  const memberEmail = `lsub-member-${tag}@crm-lsub-e2e.test`;
  const owner = await contextFor(browser, baseURL, ownerEmail);
  const member = await contextFor(browser, baseURL, memberEmail);
  try {
    await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Lock', locale: 'en', apps: ['crm'] } }));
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
    const pipeline = await ok<{ id: string }>(owner.request.post('/api/crm/pipelines', { data: { name: `Lock ${tag}` } }));
    const stage = async (name: string) => (await ok<{ id: string }>(owner.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name } }))).id;
    const stages = { demo: await stage('Demo'), contract: await stage('Contract') };
    await ok(owner.request.patch(`/api/crm/pipelines/${pipeline.id}`, { data: { editRule: { stageIds: [stages.contract], people: [] } } }));
    return { baseURL, ownerEmail, memberEmail, memberId, pipelineId: pipeline.id, stages };
  } finally {
    await owner.close();
    await member.close();
  }
}

/** Deal del miembro con un line item y un archivo (los crea el owner). */
async function newDeal(browser: Browser, c: Ctx, stageId: string): Promise<{ id: string; itemId: string; fileId: string }> {
  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    const id = (await ok<{ id: string }>(owner.request.post('/api/crm/deals', { data: { name: `Deal ${uid()}`, pipelineId: c.pipelineId, stageId, ownerId: c.memberId } }))).id;
    const item = await ok<{ id: string }>(owner.request.post(`/api/crm/deals/${id}/line-items`, { data: { name: 'Seat', quantity: 1, unitPrice: 10 } }));
    const file = await ok<{ id: string }>(
      owner.request.post(`/api/crm/deals/${id}/files`, { multipart: { file: { name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('brief') } } }),
    );
    return { id, itemId: item.id, fileId: file.id };
  } finally {
    await owner.close();
  }
}

async function writes(ctx: BrowserContext, c: Ctx, d: { id: string; itemId: string; fileId: string }) {
  const base = `/api/crm/deals/${d.id}`;
  return {
    addItem: (await ctx.request.post(`${base}/line-items`, { data: { name: 'Extra', quantity: 1, unitPrice: 5 } })).status(),
    editItem: (await ctx.request.patch(`${base}/line-items/${d.itemId}`, { data: { quantity: 2 } })).status(),
    upload: (await ctx.request.post(`${base}/files`, { multipart: { file: { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('b') } } })).status(),
    splits: (await ctx.request.put(`${base}/splits`, { data: { splits: [{ ownerId: c.memberId, percent: 100 }] } })).status(),
    deleteFile: (await ctx.request.delete(`${base}/files?fileId=${d.fileId}`)).status(),
    deleteItem: (await ctx.request.delete(`${base}/line-items/${d.itemId}`)).status(),
  };
}

test('candado por etapa: line items, archivos y splits del deal', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const c = await setup(browser, baseURL!);
  const locked = await newDeal(browser, c, c.stages.contract);
  const open = await newDeal(browser, c, c.stages.demo);

  const member = await contextFor(browser, c.baseURL, c.memberEmail);
  try {
    expect(await writes(member, c, locked)).toEqual({ addItem: 403, editItem: 403, upload: 403, splits: 403, deleteFile: 403, deleteItem: 403 });
    const err = await member.request.post(`/api/crm/deals/${locked.id}/line-items`, { data: { name: 'X' } });
    expect(await err.json()).toEqual({ error: 'stage_locked' });
    // Nada cambió: el line item y el archivo siguen.
    const items = await ok<{ items: Array<{ id: string; quantity: number }> }>(member.request.get(`/api/crm/deals/${locked.id}/line-items`));
    expect(items.items.map((i) => [i.id, i.quantity])).toEqual([[locked.itemId, 1]]);
    const files = await ok<{ rows: Array<{ id: string }> }>(member.request.get(`/api/crm/deals/${locked.id}/files`));
    expect(files.rows.map((f) => f.id)).toEqual([locked.fileId]);

    // En otra etapa, el miembro edita como siempre.
    expect(await writes(member, c, open)).toEqual({ addItem: 201, editItem: 200, upload: 201, splits: 200, deleteFile: 204, deleteItem: 204 });

    // La ficha: sumar un line item a mano muestra el aviso y no lo agrega.
    const page = await member.newPage();
    await page.goto(`/en/app/crm/deals/${locked.id}`, { waitUntil: 'networkidle' });
    await page.getByTestId('li-add-custom').click();
    await page.getByTestId('li-custom-name').fill('Extra');
    const added = page.waitForResponse((r) => r.url().endsWith(`/api/crm/deals/${locked.id}/line-items`) && r.request().method() === 'POST');
    await page.getByTestId('li-custom-add').click();
    expect((await added).status()).toBe(403);
    await expect(page.getByTestId('li-error')).toBeVisible();
  } finally {
    await member.close();
  }

  // El owner no cumple la regla.
  const owner = await contextFor(browser, c.baseURL, c.ownerEmail);
  try {
    expect(await writes(owner, c, await newDeal(browser, c, c.stages.contract))).toEqual({ addItem: 201, editItem: 200, upload: 201, splits: 200, deleteFile: 204, deleteItem: 204 });
  } finally {
    await owner.close();
  }
});

test('candado por etapa: el aviso del line item en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const c = await setup(browser, baseURL!);
  const locked = await newDeal(browser, c, c.stages.contract);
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
      await page.goto(`/en/app/crm/deals/${locked.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await page.getByTestId('li-add-custom').scrollIntoViewIfNeeded();
      await page.getByTestId('li-add-custom').click();
      await page.getByTestId('li-custom-name').fill('Extra');
      const added = page.waitForResponse((r) => r.url().endsWith(`/api/crm/deals/${locked.id}/line-items`) && r.request().method() === 'POST');
      await page.getByTestId('li-custom-add').click();
      expect((await added).status()).toBe(403);
      await expect(page.getByTestId('li-error')).toBeVisible();
      await check(page, `crm stage lock line item ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
