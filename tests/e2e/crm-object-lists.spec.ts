import fs from 'fs';
import path from 'path';
import { expect as baseExpect, test, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM: listas de empresas y de deals (como los segmentos de HubSpot). Crear
 * una lista estática de empresas desde la página de Listas eligiendo el
 * objeto, agregar y sacar una empresa desde la lista, sumar empresas desde la
 * tabla con Agregar a lista, y una lista dinámica de deals con su filtro y
 * Editar filtro (las propiedades son las de deals). A 1280 y 390 sin scroll
 * lateral, y un recorrido por los cinco aspectos (claro a 1280, oscuro a 390).
 * Cada prueba usa una cuenta propia. Se busca por rol, testid o atributo; los
 * nombres son datos de la prueba. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const ALL_LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** E2E_LOOKS=retro,liquid recorre solo esos; por defecto, los cinco. */
const LOOKS = ALL_LOOKS.filter((l) => !process.env.E2E_LOOKS || process.env.E2E_LOOKS.split(',').includes(l));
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
  const email = `object-lists-${uid()}@crm-object-lists-e2e.io`;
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

type Req = BrowserContext['request'];

async function seed(page: Page, request: Req, tag: string) {
  await page.goto('/en/app/crm/deals', { waitUntil: 'networkidle' });
  const companies: Record<string, string> = {};
  for (const name of [`Andes Freight ${tag}`, `Bahia Labs ${tag}`, `Cordoba Steel ${tag}`]) {
    companies[name] = (await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name } }), 201)).id;
  }
  // Un workspace nuevo no tiene pipeline: el test arma el suyo con una etapa.
  const created = await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `Lists ${tag}` } }), 201);
  await ok(request.post(`/api/crm/pipelines/${created.id}/stages`, { data: { name: 'Intro' } }), 201);
  const pipelines = await ok<{ rows: Array<{ id: string; stages: Array<{ id: string }> }> }>(request.get('/api/crm/pipelines'));
  const p = pipelines.rows.find((r) => r.id === created.id)!;
  const deals: Record<string, string> = {};
  for (const [name, amount] of [[`Big renewal ${tag}`, 25000], [`Small upsell ${tag}`, 300]] as const) {
    deals[name] = (await ok<{ id: string }>(request.post('/api/crm/deals', { data: { name, amount, pipelineId: p.id, stageId: p.stages[0].id } }), 201)).id;
  }
  return { companies, deals };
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
  test(`listas de empresas y deals: crear, agregar, sacar, filtro (${width})`, async ({ browser }, info) => {
    test.setTimeout(480_000);
    const { ctx, page, request, errors } = await person(browser, { width });
    try {
      const tag = uid();
      const { companies, deals } = await seed(page, request, tag);
      const [andes, bahia, cordoba] = Object.keys(companies);

      // Lista nueva de empresas desde la página de Listas: nombre, objeto y tipo.
      await page.goto('/en/app/crm/lists', { waitUntil: 'networkidle' });
      await page.keyboard.press('c');
      await page.getByRole('textbox', { name: 'Name' }).fill(`Target accounts ${tag}`);
      await page.getByTestId('list-form-object').selectOption('companies');
      await page.getByTestId('list-form-kind').selectOption('static');
      await shot(page, info, `object-lists-form-${width}`);
      await waitApi(page, () => page.locator('.record-inline-form form').getByRole('button', { name: /create/i }).click(), /\/api\/crm\/lists$/, 'POST');
      await page.waitForURL(/\/app\/crm\/lists\/[^/?]+$/);
      const listId = page.url().split('/').pop() as string;
      await expect(page.getByTestId('list-detail-object')).toHaveAttribute('data-entity', 'companies');
      await expect(page.getByTestId('list-members')).toHaveAttribute('data-entity', 'companies');
      await expect(page.getByTestId('list-member-row')).toHaveCount(0);

      // Buscar una empresa y agregarla; sacarla con el botón de la fila.
      await page.getByTestId('list-member-search').fill(`Andes Freight ${tag}`);
      const result = page.getByTestId('list-member-result').first();
      await expect(result).toBeVisible();
      await waitApi(page, () => result.getByTestId('list-member-add').click(), /\/api\/crm\/lists\/[^/]+\/members$/, 'POST');
      await expect(memberRow(page, companies[andes])).toBeVisible();
      await expect(memberRow(page, companies[andes]).getByRole('link')).toHaveAttribute('href', new RegExp(`/app/crm/companies/${companies[andes]}$`));
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `object-lists-static-${width}`);
      await waitApi(page, () => memberRow(page, companies[andes]).getByTestId('list-member-remove').click(), /\/api\/crm\/lists\/[^/]+\/members$/, 'DELETE');
      await expect(memberRow(page, companies[andes])).toHaveCount(0);

      // Agregar a lista desde la tabla de empresas: dos seleccionadas.
      await page.goto('/en/app/crm/companies', { waitUntil: 'networkidle' });
      await page.getByRole('checkbox', { name: bahia, exact: true }).check();
      await page.getByRole('checkbox', { name: cordoba, exact: true }).check();
      const bar = page.getByTestId('crm-bulk-bar');
      await bar.getByTestId('bulk-list').click();
      await expect(bar.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(bar.getByRole('dialog')).toHaveCount(0);
      await bar.getByTestId('bulk-list').click();
      await bar.getByRole('dialog').getByRole('combobox').selectOption(listId);
      await waitApi(page, () => bar.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click(), /\/api\/crm\/lists\/[^/]+\/members$/, 'POST');
      await expect(page.locator('.bulk-notice')).toBeVisible();
      const detail = await ok<{ companies: Array<{ id: string }>; memberCount: number }>(request.get(`/api/crm/lists/${listId}`));
      expect(detail.companies.map((c) => c.id).sort()).toEqual([companies[bahia], companies[cordoba]].sort());

      // Lista dinámica de deals: el filtro elige el grande, y Editar filtro ofrece las propiedades de deals.
      const dyn = await ok<{ id: string }>(
        request.post('/api/crm/lists', {
          data: { name: `Large deals ${tag}`, entity: 'deals', kind: 'dynamic', filter: { filters: [{ f: 'amount', o: 'gt', v: '1000' }] } },
        }),
        201,
      );
      await page.goto(`/en/app/crm/lists/${dyn.id}`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('list-detail-object')).toHaveAttribute('data-entity', 'deals');
      await expect(memberRow(page, deals[`Big renewal ${tag}`])).toBeVisible();
      await expect(memberRow(page, deals[`Small upsell ${tag}`])).toHaveCount(0);
      await expect(page.getByTestId('list-member-search')).toHaveCount(0);
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `object-lists-dynamic-deals-${width}`);
      await page.getByTestId('list-filter-summary').getByRole('button').click();
      const props = page.getByTestId('list-rules').getByRole('combobox', { name: 'Property' }).first();
      await expect(props.locator('option[value="amount"]')).toHaveCount(1);
      await expect(props.locator('option[value="lifecycle"]')).toHaveCount(0);

      // El índice muestra el objeto de cada lista.
      await page.goto('/en/app/crm/lists', { waitUntil: 'networkidle' });
      await expect(listRow(page, listId).getByTestId('list-row-object')).toHaveAttribute('data-entity', 'companies');
      await expect(listRow(page, dyn.id).getByTestId('list-row-object')).toHaveAttribute('data-entity', 'deals');
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `object-lists-index-${width}`);
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('listas de empresas y deals en los cinco aspectos, claro y oscuro', async ({ browser }, info) => {
  test.setTimeout(600_000);
  const { ctx, page, request, errors } = await person(browser);
  try {
    const tag = uid();
    const { companies, deals } = await seed(page, request, tag);
    const co = await ok<{ id: string }>(request.post('/api/crm/lists', { data: { name: `Accounts in the southern region with renewals this quarter ${tag}`, entity: 'companies', kind: 'static' } }), 201);
    await ok(request.post(`/api/crm/lists/${co.id}/members`, { data: { recordIds: Object.values(companies) } }));
    const dl = await ok<{ id: string }>(request.post('/api/crm/lists', { data: { name: `Open deals ${tag}`, entity: 'deals', kind: 'dynamic', filter: { filters: [{ f: 'status', o: 'is', v: 'open' }] } } }), 201);
    expect(Object.keys(deals)).toHaveLength(2);
    const baseURL = test.info().project.use.baseURL as string;
    for (const look of LOOKS) {
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        await ok(request.put('/api/profile/look', { data: { look } }));
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: 900 });
        for (const [name, url] of [
          ['index', '/en/app/crm/lists'],
          ['companies', `/en/app/crm/lists/${co.id}`],
          ['deals', `/en/app/crm/lists/${dl.id}`],
        ] as const) {
          await page.goto(url, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          if (name !== 'index') await expect(page.getByTestId('list-member-row').first()).toBeVisible();
          expect(await sideScroll(page), `${name} ${look} ${theme} ${width}`).toBeLessThanOrEqual(0);
          await shot(page, info, `object-lists-${name}-${look}-${theme}-${width}`);
        }
      }
    }
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
