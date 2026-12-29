import { expect as baseExpect, test, type APIRequestContext, type Browser, type Locator, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * CRM: límites de asociaciones por par de objetos (Ajustes › Datos), como en HubSpot: "cada deal con hasta 1
 * empresa". Cada test usa un workspace propio (los límites son del workspace); nombres inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const PHONE = { width: 390, height: 844 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

test.describe.configure({ timeout: 240_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<{ ok(): boolean; text(): Promise<string>; json(): Promise<unknown> }>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

/** Un workspace nuevo con CRM, sin tours. */
async function workspace(browser: Browser, baseURL: string, tag: string, opts: { phone?: boolean; scheme?: 'light' | 'dark' } = {}) {
  const ctx = await browser.newContext({
    baseURL,
    ...(opts.phone ? { viewport: PHONE, hasTouch: true, isMobile: true } : {}),
    colorScheme: opts.scheme ?? 'light',
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `limits-${tag}@crm-assoc-limits-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Limits ${tag}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function firstPipeline(request: APIRequestContext) {
  type Pipes = { rows: Array<{ id: string; stages: Array<{ id: string; is_won: number; is_lost: number }> }> };
  let body = await ok<Pipes>(request.get('/api/crm/pipelines'));
  if (!body.rows.length) {
    const pipe = await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `Limits ${uid()}` } }));
    await ok(request.post(`/api/crm/pipelines/${pipe.id}/stages`, { data: { name: 'Intro' } }));
    body = await ok<Pipes>(request.get('/api/crm/pipelines'));
  }
  const p = body.rows[0];
  return { id: p.id, stageId: p.stages.find((s) => !s.is_won && !s.is_lost)!.id };
}

async function searchAndPick(page: Page, panel: Locator, type: 'contact' | 'company', text: string) {
  // Las tarjetas con "+ Agregar" en la cabecera esconden el botón de adentro (data-head-add).
  const headAdd = panel.getByTestId('record-card-add');
  await ((await headAdd.isVisible()) ? headAdd : panel.getByTestId('assoc-add')).click();
  const input = panel.getByTestId('assoc-picker-search');
  await expect(input).toBeFocused();
  const searched = page.waitForResponse((r) => r.url().includes('/api/crm/associations/search') && r.url().includes(`type=${type}`));
  await input.fill(text);
  expect((await searched).ok()).toBe(true);
  await panel.getByTestId('assoc-picker-option').first().click();
}

test('un admin pone "empresas por deal: 1" en Ajustes; la ficha del deal no deja sumar una segunda', async ({ browser, baseURL }) => {
  const tag = uid();
  const ctx = await workspace(browser, baseURL!, tag);
  try {
    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('assoc-limits');
    // Plegado por defecto: lo usa poca gente.
    await expect(panel.getByTestId('assoc-limits-input').first()).toBeHidden();
    await panel.locator('summary').click();
    const dealCompanies = panel.locator('[data-pair="deal:company"]').getByTestId('assoc-limits-input');
    await dealCompanies.fill('1');
    const saved = page.waitForResponse((r) => r.url().includes('/api/crm/association-limits') && r.request().method() === 'PUT');
    await dealCompanies.press('Enter');
    expect((await saved).ok()).toBe(true);
    await expect(panel.locator('[data-pair="deal:company"]').getByRole('status')).toBeVisible();
    expect((await ok<{ rows: unknown[] }>(ctx.request.get('/api/crm/association-limits'))).rows).toEqual([{ from: 'deal', to: 'company', max: 1 }]);
    // Esc deshace lo tipeado sin guardar; un valor fuera de rango no se guarda.
    const dealContacts = panel.locator('[data-pair="deal:contact"]').getByTestId('assoc-limits-input');
    await dealContacts.fill('7');
    await dealContacts.press('Escape');
    await expect(dealContacts).toHaveValue('');
    await dealContacts.fill('0');
    await dealContacts.blur();
    await expect(panel.getByRole('alert')).toBeVisible();
    await expect(dealContacts).toHaveValue('');

    const p = await firstPipeline(ctx.request);
    const deal = await ok<{ id: string }>(ctx.request.post('/api/crm/deals', { data: { name: `Limited deal ${tag}`, pipelineId: p.id, stageId: p.stageId, amount: 10 } }));
    for (const name of ['Acme', 'Bolt']) await ok(ctx.request.post('/api/crm/companies', { data: { name: `${name} Lim ${tag}` } }));
    await page.goto(`/en/app/crm/deals/${deal.id}?tab=related`, { waitUntil: 'networkidle' });
    const card = page.locator('[data-card="deal.companies"]');
    await searchAndPick(page, card, 'company', `Acme Lim ${tag}`);
    await expect(card.locator('.assoc-row')).toHaveCount(1);
    await searchAndPick(page, card, 'company', `Bolt Lim ${tag}`);
    await expect(card.getByRole('alert')).toBeVisible();
    await expect(card.locator('.assoc-row')).toHaveCount(1);
    // La API de asociaciones dice lo mismo.
    const companies = await ok<{ rows: Array<{ id: string; name: string }> }>(ctx.request.get(`/api/crm/companies?q=${encodeURIComponent(`Bolt Lim ${tag}`)}`));
    const res = await ctx.request.post('/api/crm/associations', { data: { fromType: 'deal', fromId: deal.id, toType: 'company', toId: companies.rows[0].id } });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'assoc_limit_company' });

    // Sacar el límite (vaciar el campo) vuelve a dejar asociar.
    await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
    await page.getByTestId('assoc-limits').locator('summary').click();
    const again = page.getByTestId('assoc-limits').locator('[data-pair="deal:company"]').getByTestId('assoc-limits-input');
    await expect(again).toHaveValue('1');
    await again.fill('');
    const cleared = page.waitForResponse((r) => r.url().includes('/api/crm/association-limits') && r.request().method() === 'PUT');
    await again.press('Enter');
    expect((await cleared).ok()).toBe(true);
    expect((await ok<{ rows: unknown[] }>(ctx.request.get('/api/crm/association-limits'))).rows).toEqual([]);
    expect((await ctx.request.post('/api/crm/associations', { data: { fromType: 'deal', fromId: deal.id, toType: 'company', toId: companies.rows[0].id } })).ok()).toBe(true);
  } finally {
    await ctx.close();
  }
});

test('contactos por lead: 1. Con uno puesto, la ficha del lead ya no ofrece Agregar; la API rechaza el segundo', async ({ browser, baseURL }) => {
  const tag = uid();
  const ctx = await workspace(browser, baseURL!, tag);
  try {
    await ok(ctx.request.put('/api/crm/association-limits', { data: { from: 'lead', to: 'contact', max: 1 } }));
    const mk = (first: string) => ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: first, lastName: `Lim ${tag}`, email: `${first.toLowerCase()}-${tag}@limits.example` } }));
    const [ana, beto] = [await mk('Ana'), await mk('Beto')];
    const lead = await ok<{ id: string }>(ctx.request.post('/api/crm/leads', { data: { name: `Limited lead ${tag}` } }));
    const page = await ctx.newPage();
    await page.goto(`/en/app/crm/leads/${lead.id}?tab=related`, { waitUntil: 'networkidle' });
    const card = page.locator('[data-card="lead.contact"]');
    await searchAndPick(page, card, 'contact', `Ana Lim ${tag}`);
    await expect(card.locator('.assoc-row')).toHaveCount(1);
    await expect(card.getByTestId('assoc-add')).toHaveCount(0);
    const res = await ctx.request.post(`/api/crm/leads/${lead.id}/contacts`, { data: { contactId: beto.id } });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'assoc_limit_contact' });
    expect(ana.id).toBeTruthy();
    // Un par sin asociaciones entre sí no tiene límite.
    expect((await ctx.request.put('/api/crm/association-limits', { data: { from: 'deal', to: 'ticket', max: 1 } })).status()).toBe(400);
  } finally {
    await ctx.close();
  }
});

test('objetos propios: "contactos por vehículo: 1" en Ajustes; la ficha del vehículo no deja sumar un segundo', async ({ browser, baseURL }) => {
  const tag = uid();
  const ctx = await workspace(browser, baseURL!, `obj-${tag}`);
  try {
    const obj = await ok<{ id: string; slug: string }>(
      ctx.request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}`, primaryLabel: 'Plate' } }),
    );
    const car = await ok<{ id: string }>(ctx.request.post(`/api/crm/objects/${obj.id}/records`, { data: { name: `Car ${tag}` } }));
    const mk = (first: string) => ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: first, lastName: `Obj ${tag}`, email: `${first.toLowerCase()}-obj-${tag}@limits.example` } }));
    const [, beto] = [await mk('Ana'), await mk('Beto')];

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('assoc-limits');
    await panel.locator('summary').click();
    // El objeto tiene su grupo, y cada objeto de fábrica una fila para él.
    await expect(panel.getByTestId(`assoc-limits-obj:${obj.id}`)).toBeVisible();
    await expect(panel.getByTestId('assoc-limits-contact').locator(`[data-pair="contact:obj:${obj.id}"]`)).toBeVisible();
    const perVehicle = panel.locator(`[data-pair="obj:${obj.id}:contact"]`).getByTestId('assoc-limits-input');
    await perVehicle.fill('1');
    const saved = page.waitForResponse((r) => r.url().includes('/api/crm/association-limits') && r.request().method() === 'PUT');
    await perVehicle.press('Enter');
    expect((await saved).ok()).toBe(true);
    expect((await ok<{ rows: unknown[] }>(ctx.request.get('/api/crm/association-limits'))).rows).toEqual([{ from: `obj:${obj.id}`, to: 'contact', max: 1 }]);

    await page.goto(`/en/app/crm/objects/${obj.slug}/${car.id}`, { waitUntil: 'networkidle' });
    const card = page.locator('[data-card="object.contacts"]');
    await searchAndPick(page, card, 'contact', `Ana Obj ${tag}`);
    await expect(card.locator('.assoc-row')).toHaveCount(1);
    await searchAndPick(page, card, 'contact', `Beto Obj ${tag}`);
    await expect(card.getByRole('alert')).toBeVisible();
    await expect(card.locator('.assoc-row')).toHaveCount(1);
    // La API de vínculos dice lo mismo; un objeto que no existe no tiene límite.
    const res = await ctx.request.post(`/api/crm/records/${car.id}/links`, { data: { entity: 'contact', entityId: beto.id } });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'assoc_limit_contact' });
    expect((await ctx.request.put('/api/crm/association-limits', { data: { from: 'obj:missing', to: 'contact', max: 1 } })).status()).toBe(400);
  } finally {
    await ctx.close();
  }
});

for (const scheme of ['light', 'dark'] as const) {
  test(`el panel de límites en los cinco aspectos a 390 (${scheme}): nada se sale y los campos miden 40px`, async ({ browser, baseURL }) => {
    test.setTimeout(400_000);
    const ctx = await workspace(browser, baseURL!, `${scheme}-${uid()}`, { phone: true, scheme });
    try {
      await ok(ctx.request.put('/api/crm/association-limits', { data: { from: 'company', to: 'contact', max: 25 } }));
      // Un objeto propio con nombre largo: su grupo y sus filas tampoco se salen.
      const obj = await ok<{ id: string }>(
        ctx.request.post('/api/crm/objects', { data: { singular: 'Refrigerated delivery vehicle', plural: 'Refrigerated delivery vehicles' } }),
      );
      await ok(ctx.request.put('/api/crm/association-limits', { data: { from: `obj:${obj.id}`, to: `obj:${obj.id}`, max: 3 } }));
      const page = await ctx.newPage();
      for (const look of LOOKS) {
        await switchLook(page, look, ctx.request);
        await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const panel = page.getByTestId('assoc-limits');
        await panel.scrollIntoViewIfNeeded();
        await panel.locator('summary').click();
        const row = panel.locator('[data-pair="company:contact"]');
        await expect(row.getByTestId('assoc-limits-input')).toHaveValue('25');
        const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
        expect(view.scroll, `${look}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
        const box = (await row.getByTestId('assoc-limits-input').boundingBox())!;
        expect(box.x + box.width, `${look}: el campo se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
        expect(box.height, `${look}: el campo mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
        const own = panel.locator(`[data-pair="obj:${obj.id}:obj:${obj.id}"]`).getByTestId('assoc-limits-input');
        await own.scrollIntoViewIfNeeded();
        await expect(own).toHaveValue('3');
        const ownBox = (await own.boundingBox())!;
        expect(ownBox.x + ownBox.width, `${look}: el campo del objeto propio se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
        const summary = (await panel.locator('summary').boundingBox())!;
        expect(summary.height, `${look}: el resumen mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
      }
    } finally {
      await ctx.close();
    }
  });
}
