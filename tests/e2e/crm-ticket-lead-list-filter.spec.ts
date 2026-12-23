import fs from 'fs';
import path from 'path';
import { expect as baseExpect, test, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM: el filtro "Miembro de la lista" en los índices de Tickets y de Leads,
 * como en HubSpot. Elegir una lista estática en la barra deja solo sus
 * miembros, la URL lo guarda (recargar lo mantiene) y "Todas las listas" lo
 * quita. A 1280 y 390, claro y oscuro y en los cinco aspectos, sin scroll
 * lateral. Cada prueba usa una cuenta propia. Se busca por rol, testid o
 * atributo; los nombres son datos de la prueba. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
test.describe.configure({ timeout: 300_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function shot(page: Page, info: TestInfo, name: string, el?: Locator) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const body = el ? await el.screenshot() : await page.screenshot({ fullPage: true });
  await info.attach(name, { body, contentType: 'image/png' });
  const dir = process.env.E2E_SHOT_DIR;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function ok<T>(p: Promise<import('@playwright/test').APIResponse>, status = 200): Promise<T> {
  const res = await p;
  expect(res.status(), await res.text()).toBe(status);
  return (await res.json()) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Cuenta nueva, ya onboardeada y sin tours: su propio workspace. */
async function person(browser: Browser, width: number) {
  const baseURL = test.info().project.use.baseURL as string;
  const email = `tl-filter-${uid()}@crm-ticket-lead-list-filter-e2e.io`;
  const ctx: BrowserContext = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.request.get('/api/notes');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'Filter Owner' WHERE id = ?", [id]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page, request: ctx.request, errors, baseURL };
}

/** Tickets y leads de la prueba, y una lista estática de cada objeto con uno de ellos adentro. */
async function seed(page: Page, request: import('@playwright/test').APIRequestContext) {
  const tag = uid();
  // Abrir Tickets y Leads siembra sus pipelines y etapas.
  await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
  await page.goto('/en/app/crm/leads', { waitUntil: 'networkidle' });
  const inTicket = await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Escalated login ${tag}` } }), 201);
  const outTicket = await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Routine question ${tag}` } }), 201);
  const inLead = await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name: `Call today ${tag}` } }), 201);
  const outLead = await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name: `Call later ${tag}` } }), 201);
  const ticketList = await ok<{ id: string }>(request.post('/api/crm/lists', { data: { name: `Escalated ${tag}`, entity: 'tickets', kind: 'static' } }), 201);
  const leadList = await ok<{ id: string }>(request.post('/api/crm/lists', { data: { name: `Call list ${tag}`, entity: 'leads', kind: 'static' } }), 201);
  await ok(request.post(`/api/crm/lists/${ticketList.id}/members`, { data: { recordIds: [inTicket.id] } }));
  await ok(request.post(`/api/crm/lists/${leadList.id}/members`, { data: { recordIds: [inLead.id] } }));
  return { inTicket, outTicket, inLead, outLead, ticketList, leadList };
}

const row = (page: Page, kind: 'ticket' | 'lead', id: string) => page.locator(`[data-testid="${kind}-row"][data-record-id="${id}"]`);

for (const width of [1280, 390] as const) {
  test(`tickets y leads: filtrar por "Miembro de la lista" (${width})`, async ({ browser }, info) => {
    const { ctx, page, request, errors } = await person(browser, width);
    try {
      const s = await seed(page, request);

      // Tickets: los dos están; elegir la lista deja el miembro; recargar lo mantiene; "Todas las listas" lo quita.
      await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
      await expect(row(page, 'ticket', s.inTicket.id)).toBeVisible();
      await expect(row(page, 'ticket', s.outTicket.id)).toBeVisible();
      const ticketFilter = page.getByTestId('tickets-filter-list');
      await expect(ticketFilter.locator(`option[value="${s.ticketList.id}"]`)).toHaveCount(1);
      // Solo las listas de tickets: la de leads no se ofrece.
      await expect(ticketFilter.locator(`option[value="${s.leadList.id}"]`)).toHaveCount(0);
      await ticketFilter.selectOption(s.ticketList.id);
      await page.waitForURL((u) => u.searchParams.get('list') === s.ticketList.id);
      await expect(row(page, 'ticket', s.outTicket.id)).toHaveCount(0);
      await expect(row(page, 'ticket', s.inTicket.id)).toBeVisible();
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `tickets-list-filter-${width}`);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByTestId('tickets-filter-list')).toHaveValue(s.ticketList.id);
      await expect(row(page, 'ticket', s.outTicket.id)).toHaveCount(0);
      await page.getByTestId('tickets-filter-list').selectOption('');
      await page.waitForURL((u) => !u.searchParams.get('list'));
      await expect(row(page, 'ticket', s.outTicket.id)).toBeVisible();

      // Una lista que no es de tickets en la URL no filtra.
      await page.goto(`/en/app/crm/tickets?list=${s.leadList.id}`, { waitUntil: 'networkidle' });
      await expect(row(page, 'ticket', s.outTicket.id)).toBeVisible();

      // Leads: lo mismo.
      await page.goto('/en/app/crm/leads', { waitUntil: 'networkidle' });
      await expect(row(page, 'lead', s.outLead.id)).toBeVisible();
      const leadFilter = page.getByTestId('leads-filter-list');
      await expect(leadFilter.locator(`option[value="${s.ticketList.id}"]`)).toHaveCount(0);
      await leadFilter.selectOption(s.leadList.id);
      await page.waitForURL((u) => u.searchParams.get('list') === s.leadList.id);
      await expect(row(page, 'lead', s.outLead.id)).toHaveCount(0);
      await expect(row(page, 'lead', s.inLead.id)).toBeVisible();
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `leads-list-filter-${width}`);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByTestId('leads-filter-list')).toHaveValue(s.leadList.id);
      await page.getByTestId('leads-filter-list').selectOption('');
      await page.waitForURL((u) => !u.searchParams.get('list'));
      await expect(row(page, 'lead', s.outLead.id)).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('la barra con el filtro de lista en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser }, info) => {
  const { ctx, page, request, errors, baseURL } = await person(browser, 1280);
  try {
    const s = await seed(page, request);
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        for (const width of [1280, 390] as const) {
          await page.setViewportSize({ width, height: 900 });
          for (const [kind, list] of [
            ['tickets', s.ticketList.id],
            ['leads', s.leadList.id],
          ] as const) {
            await page.goto(`/en/app/crm/${kind}?list=${list}`, { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
            const filter = page.getByTestId(`${kind}-filter-list`);
            await expect(filter).toHaveValue(list);
            // El select entra entero en la pantalla y la página no se corre de costado.
            const box = (await filter.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(width);
            expect(await sideScroll(page)).toBeLessThanOrEqual(0);
            await shot(page, info, `${kind}-list-filter-${look}-${theme}-${width}`, page.locator('.crm-list-toolbar'));
          }
        }
      }
    }
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
