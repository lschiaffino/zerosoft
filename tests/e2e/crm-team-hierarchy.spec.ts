import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM: equipos anidados (HubSpot "parent and child teams"). El admin pone un
 * equipo dentro de otro desde Ajustes del CRM › Acceso; con visibilidad por
 * equipo, quien está en el padre ve lo del subequipo y el del subequipo no ve
 * lo del padre. Ajustes › Equipos muestra el árbol. Corre en un workspace
 * propio (la base es compartida). Datos inventados.
 */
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

async function personContext(browser: Browser, email: string, width = 1280): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  return ctx;
}

async function invite(owner: BrowserContext, browser: Browser, email: string): Promise<{ ctx: BrowserContext; id: string }> {
  await ok(owner.request.post('/api/teams/invites', { data: { emails: [email], role: 'member' } }));
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [email]))[0]?.token);
  const ctx = await personContext(browser, email);
  await ok(ctx.request.post('/api/teams/accept', { data: { token } }));
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [email]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, id: String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0]?.id) };
}

async function org(browser: Browser) {
  const tag = uid();
  const owner = await personContext(browser, `th-owner-${tag}@crm-th-e2e.test`);
  await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'TH', locale: 'en', apps: ['crm'] } }));
  await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const boss = await invite(owner, browser, `th-boss-${tag}@crm-th-e2e.test`);
  const rep = await invite(owner, browser, `th-rep-${tag}@crm-th-e2e.test`);
  await ok(owner.request.put('/api/crm/visibility', { data: { visibility: 'team' } }));
  const contact = (ownerId: string) =>
    ok<{ id: string }>(owner.request.post('/api/crm/contacts', { data: { firstName: 'Th', lastName: uid(), email: `th-${uid()}@th-e2e.test`, ownerId } }));
  return { owner, boss, rep, bossContact: await contact(boss.id), repContact: await contact(rep.id) };
}

test.describe.configure({ mode: 'serial' });
// Tres personas, dos pantallas y varias rutas que compilan la primera vez: más margen.
test.slow();

test('el admin anida un equipo; el padre ve lo del subequipo y el subequipo no ve lo del padre', async ({ browser }) => {
  const o = await org(browser);
  const page = await o.owner.newPage();
  await page.goto('/en/app/crm/settings?tab=access', { waitUntil: 'networkidle' });

  // Crear "Sales" y después "North" dentro de "Sales", desde la pantalla.
  const newName = page.getByRole('textbox', { name: 'Team name' }).last();
  const create = page.getByRole('button', { name: 'Create sales team' });
  // Hidratado: escribir habilita el botón (antes de hidratar el estado no cambia).
  await expect(async () => {
    await newName.fill('');
    await newName.fill('Sales');
    await expect(create).toBeEnabled({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  const created = page.waitForResponse((r) => r.url().endsWith('/api/crm/sales-teams') && r.request().method() === 'POST', { timeout: 90_000 });
  await create.click();
  expect((await created).status()).toBe(201);
  await expect(page.getByTestId('crm-team-row')).toHaveCount(1);
  await newName.fill('North');
  const salesId = await page.getByTestId('crm-team-row').first().getAttribute('data-team-id');
  await page.getByTestId('crm-new-team-parent').selectOption(salesId!);
  const createdChild = page.waitForResponse((r) => r.url().endsWith('/api/crm/sales-teams') && r.request().method() === 'POST', { timeout: 120_000 });
  await create.click();
  expect((await createdChild).status()).toBe(201);
  await expect(page.getByTestId('crm-team-row')).toHaveCount(2);
  const north = page.locator('[data-testid="crm-team-row"][data-depth="1"]');
  await expect(north).toHaveCount(1);
  const northId = await north.getAttribute('data-team-id');
  await expect(north.getByTestId('crm-team-parent')).toHaveValue(salesId!);
  await expect(page.locator(`[data-team-id="${salesId}"]`).getByTestId('crm-team-sees-below')).toBeVisible();
  // Un equipo no se puede poner dentro de su propio subequipo: ni aparece como opción.
  await expect(page.locator(`[data-team-id="${salesId}"]`).getByTestId('crm-team-parent').locator(`option[value="${northId}"]`)).toHaveCount(0);

  // Integrantes y la regla: el padre ve lo de abajo.
  await ok(o.owner.request.patch(`/api/crm/sales-teams/${salesId}`, { data: { members: [o.boss.id] } }));
  await ok(o.owner.request.patch(`/api/crm/sales-teams/${northId}`, { data: { members: [o.rep.id] } }));

  const bossPage = await o.boss.ctx.newPage();
  const repRes = await bossPage.goto(`/en/app/crm/contacts/${o.repContact.id}`, { waitUntil: 'domcontentloaded' });
  expect(repRes?.status()).toBe(200);
  const bossList = await ok<{ rows: Array<{ id: string }> }>(o.boss.ctx.request.get('/api/crm/contacts'));
  expect(bossList.rows.map((r) => r.id).sort()).toEqual([o.bossContact.id, o.repContact.id].sort());

  const repPage = await o.rep.ctx.newPage();
  const bossRes = await repPage.goto(`/en/app/crm/contacts/${o.bossContact.id}`, { waitUntil: 'domcontentloaded' });
  expect(bossRes?.status()).toBe(404);
  const repList = await ok<{ rows: Array<{ id: string }> }>(o.rep.ctx.request.get('/api/crm/contacts'));
  expect(repList.rows.map((r) => r.id)).toEqual([o.repContact.id]);
  const search = await ok<{ items: Array<{ id: string }> }>(o.rep.ctx.request.get('/api/search?q=Th'));
  expect(search.items.map((i) => i.id)).not.toContain(o.bossContact.id);

  // Sacar North de debajo de Sales corta la visibilidad del padre.
  await north.getByTestId('crm-team-parent').selectOption('');
  await expect(page.locator('[data-testid="crm-team-row"][data-depth="1"]')).toHaveCount(0);
  await expect.poll(async () => (await o.boss.ctx.request.get(`/api/crm/contacts/${o.repContact.id}`)).status()).toBe(404);

  // Un member no puede cambiar la jerarquía.
  expect((await o.rep.ctx.request.patch(`/api/crm/sales-teams/${northId}`, { data: { parentId: salesId } })).status()).toBe(403);
  await Promise.all([o.owner.close(), o.boss.ctx.close(), o.rep.ctx.close()]);
});

test('Ajustes › Equipos: elegir el equipo padre, el árbol se ve con sangría, Esc cierra y en mobile no hay scroll lateral', async ({ browser }) => {
  const o = await org(browser);
  const parent = await ok<{ id: string }>(o.owner.request.post('/api/teams/groups', { data: { name: `Sales ${uid()}`, apps: ['crm'] } }));
  const child = await ok<{ id: string }>(o.owner.request.post('/api/teams/groups', { data: { name: `North ${uid()}`, apps: ['crm'] } }));
  const page = await o.owner.newPage();
  await page.goto('/en/app/settings/teams', { waitUntil: 'networkidle' });
  const rows = page.getByTestId('group-row');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('[data-testid="group-row"][data-depth="1"]')).toHaveCount(0);

  // Editar el hijo y elegir el padre.
  await page.locator(`[data-testid="group-row"][data-group-id="${child.id}"]`).getByRole('button', { name: 'Edit' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // El selector no ofrece al propio equipo.
  await expect(dialog.getByTestId('group-parent').locator(`option[value="${child.id}"]`)).toHaveCount(0);
  await dialog.getByTestId('group-parent').selectOption(parent.id);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  const nested = page.locator('[data-testid="group-row"][data-depth="1"]');
  await expect(nested).toHaveCount(1);
  await expect(nested.getByTestId('group-parent-name')).toBeVisible();
  expect((await sql('SELECT parent_id FROM workspace_groups WHERE id = ?', [child.id]))[0]?.parent_id).toBe(parent.id);

  // Esc cierra el diálogo sin guardar.
  await nested.getByRole('button', { name: 'Edit' }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // El padre no puede quedar dentro de su hijo (la API lo rechaza con código).
  const cyc = await o.owner.request.patch(`/api/teams/groups/${parent.id}`, { data: { parentId: child.id } });
  expect(cyc.status()).toBe(400);
  expect(((await cyc.json()) as { error: string }).error).toBe('invalid_parent');

  // Mobile: sin scroll lateral en las dos pantallas.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ['/en/app/settings/teams', '/en/app/crm/settings?tab=access']) {
    await page.goto(url, { waitUntil: 'networkidle' });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, url).toBeLessThanOrEqual(0);
  }
  await Promise.all([o.owner.close(), o.boss.ctx.close(), o.rep.ctx.close()]);
});
