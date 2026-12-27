import fs from 'fs';
import path from 'path';
import { expect as baseExpect, test, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM: listas de tickets y de leads (como los segmentos de HubSpot). Crear una
 * lista estática de tickets desde la página de Listas eligiendo el objeto,
 * buscar un ticket y agregarlo, sacarlo, y una lista dinámica de leads por
 * estado con Editar filtro (las propiedades son las de leads). A 1280 y 390
 * sin scroll lateral, y en oscuro a 390. Cada prueba usa una cuenta propia. Se
 * busca por rol, testid o atributo; los nombres son datos de la prueba. Datos
 * inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
test.describe.configure({ timeout: 240_000 });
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
async function person(browser: Browser, opts: { width?: number } = {}) {
  const baseURL = test.info().project.use.baseURL as string;
  const email = `tl-lists-${uid()}@crm-ticket-lead-lists-e2e.io`;
  const ctx: BrowserContext = await browser.newContext({ baseURL, viewport: { width: opts.width ?? 1280, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.request.get('/api/notes');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'List Owner' WHERE id = ?", [id]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page, request: ctx.request, errors };
}

/** Espera la respuesta de la API que dispara la acción. */
async function waitApi(page: Page, action: () => Promise<unknown>, url: RegExp, method: string) {
  const done = page.waitForResponse((r) => url.test(r.url()) && r.request().method() === method);
  await action();
  const res = await done;
  expect(res.ok(), `${method} ${res.url()} → ${res.status()}`).toBe(true);
  return res;
}

const listRow = (page: Page, id: string) => page.locator(`[data-testid="list-row"][data-list-id="${id}"]`);
const memberRow = (page: Page, id: string) => page.locator(`[data-testid="list-member-row"][data-record-id="${id}"]`);

for (const width of [1280, 390] as const) {
  test(`listas de tickets y leads: crear, agregar, sacar, filtro (${width})`, async ({ browser }, info) => {
    test.setTimeout(480_000);
    const { ctx, page, request, errors } = await person(browser, { width });
    try {
      const tag = uid();
      // Abrir Tickets y Leads siembra sus pipelines y etapas.
      await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
      await page.goto('/en/app/crm/leads', { waitUntil: 'networkidle' });
      const ticket = await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Login broken ${tag}` } }), 201);
      const stages = await ok<{ rows: Array<{ id: string; kind: string }> }>(request.get('/api/crm/lead-stages'));
      const disqualified = stages.rows.find((s) => s.kind === 'disqualified')!;
      const openLead = await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name: `Northern prospect ${tag}` } }), 201);
      const lostLead = await ok<{ id: string }>(
        request.post('/api/crm/leads', { data: { name: `Lost prospect ${tag}`, stageId: disqualified.id } }),
        201,
      );

      // Lista nueva de tickets desde la página de Listas: nombre, objeto y tipo.
      await page.goto('/en/app/crm/lists', { waitUntil: 'networkidle' });
      await page.keyboard.press('c');
      await page.getByRole('textbox', { name: 'Name' }).fill(`Escalated ${tag}`);
      await expect(page.getByTestId('list-form-object').locator('option[value="tickets"]')).toHaveCount(1);
      await expect(page.getByTestId('list-form-object').locator('option[value="leads"]')).toHaveCount(1);
      await page.getByTestId('list-form-object').selectOption('tickets');
      await page.getByTestId('list-form-kind').selectOption('static');
      await waitApi(page, () => page.locator('.record-inline-form form').getByRole('button', { name: /create/i }).click(), /\/api\/crm\/lists$/, 'POST');
      await page.waitForURL(/\/app\/crm\/lists\/[^/?]+$/);
      const listId = page.url().split('/').pop() as string;
      await expect(page.getByTestId('list-detail-object')).toHaveAttribute('data-entity', 'tickets');
      await expect(page.getByTestId('list-members')).toHaveAttribute('data-entity', 'tickets');
      await expect(page.getByTestId('list-member-row')).toHaveCount(0);

      // Buscar el ticket y agregarlo; la fila lleva a su ficha; sacarlo con el botón de la fila.
      await page.getByTestId('list-member-search').fill(`Login broken ${tag}`);
      const result = page.getByTestId('list-member-result').first();
      await expect(result).toBeVisible();
      await waitApi(page, () => result.getByTestId('list-member-add').click(), /\/api\/crm\/lists\/[^/]+\/members$/, 'POST');
      await expect(memberRow(page, ticket.id)).toBeVisible();
      await expect(memberRow(page, ticket.id).getByRole('link')).toHaveAttribute('href', new RegExp(`/app/crm/tickets/${ticket.id}$`));
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `ticket-lists-static-${width}`);
      await waitApi(page, () => memberRow(page, ticket.id).getByTestId('list-member-remove').click(), /\/api\/crm\/lists\/[^/]+\/members$/, 'DELETE');
      await expect(memberRow(page, ticket.id)).toHaveCount(0);

      // Lista dinámica de leads abiertos: entra el abierto, no el descalificado; el filtro ofrece las propiedades de leads.
      const dyn = await ok<{ id: string }>(
        request.post('/api/crm/lists', {
          data: { name: `Open leads ${tag}`, entity: 'leads', kind: 'dynamic', filter: { filters: [{ f: 'status', o: 'is', v: 'open' }] } },
        }),
        201,
      );
      await page.goto(`/en/app/crm/lists/${dyn.id}`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('list-detail-object')).toHaveAttribute('data-entity', 'leads');
      await expect(memberRow(page, openLead.id)).toBeVisible();
      await expect(memberRow(page, openLead.id).getByRole('link')).toHaveAttribute('href', new RegExp(`/app/crm/leads/${openLead.id}$`));
      await expect(memberRow(page, lostLead.id)).toHaveCount(0);
      await expect(page.getByTestId('list-member-search')).toHaveCount(0);
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `lead-lists-dynamic-${width}`);
      await page.getByTestId('list-filter-summary').getByRole('button').click();
      const props = page.getByTestId('list-rules').getByRole('combobox', { name: 'Property' }).first();
      await expect(props.locator('option[value="status"]')).toHaveCount(1);
      await expect(props.locator('option[value="stage"]')).toHaveCount(1);
      await expect(props.locator('option[value="amount"]')).toHaveCount(0);
      await expect(props.locator('option[value="lifecycle"]')).toHaveCount(0);

      // El índice muestra el objeto de cada lista.
      await page.goto('/en/app/crm/lists', { waitUntil: 'networkidle' });
      await expect(listRow(page, listId).getByTestId('list-row-object')).toHaveAttribute('data-entity', 'tickets');
      await expect(listRow(page, dyn.id).getByTestId('list-row-object')).toHaveAttribute('data-entity', 'leads');
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `ticket-lead-lists-index-${width}`);
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('lista de tickets en oscuro a 390', async ({ browser }, info) => {
  const { ctx, page, request, errors } = await person(browser, { width: 390 });
  try {
    const tag = uid();
    await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
    const ids: string[] = [];
    for (const name of [`Invoice charged twice for the annual plan renewal ${tag}`, `Export stuck ${tag}`]) {
      ids.push((await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name, priority: 'high' } }), 201)).id);
    }
    const list = await ok<{ id: string }>(request.post('/api/crm/lists', { data: { name: `Billing ${tag}`, entity: 'tickets', kind: 'static' } }), 201);
    await ok(request.post(`/api/crm/lists/${list.id}/members`, { data: { recordIds: ids } }));
    const baseURL = test.info().project.use.baseURL as string;
    await ctx.addCookies([{ name: 'zs_theme', value: 'dark', url: baseURL }]);
    await page.goto(`/en/app/crm/lists/${list.id}`, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('list-member-row')).toHaveCount(2);
    expect(await sideScroll(page)).toBeLessThanOrEqual(0);
    await shot(page, info, 'ticket-lists-dark-390');
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
