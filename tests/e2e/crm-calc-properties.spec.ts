import fs from 'fs';
import path from 'path';
import { expect as baseExpect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM: propiedades de cálculo y de rollup (HubSpot "calculation" y "rollup
 * properties"). Un admin crea en Ajustes › Datos "Net amount" (monto menos
 * descuento) en deals y "Won revenue" (suma del monto de los deals ganados)
 * en empresas; la ficha las muestra de solo lectura, cambiar el descuento
 * recalcula, la tabla de empresas las muestra como columna y ordena por ellas,
 * y la vista previa también las trae. Cada prueba usa una cuenta propia. A
 * 1280 y 390, en los cinco aspectos en claro y oscuro. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const ALL_LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** E2E_LOOKS=retro,liquid recorre solo esos (para repetir uno a mano); por defecto, los cinco. */
const LOOKS = ALL_LOOKS.filter((l) => !process.env.E2E_LOOKS || process.env.E2E_LOOKS.split(',').includes(l));
test.describe.configure({ timeout: 240_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function shot(page: Page, info: TestInfo, name: string, el?: Locator) {
  const body = el ? await el.screenshot() : await page.screenshot();
  await info.attach(name, { body, contentType: 'image/png' });
  const dir = process.env.E2E_SHOT_DIR;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function ok<T>(p: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const res = await p;
  expect(res.ok(), await res.text()).toBe(true);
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

/** Cuenta nueva, ya onboardeada y sin tours: su propio workspace, owner de él. */
async function person(browser: Browser, opts: { width?: number; theme?: 'light' | 'dark' } = {}) {
  const baseURL = test.info().project.use.baseURL as string;
  const email = `calc-props-${uid()}@crm-calc-e2e.io`;
  const ctx: BrowserContext = await browser.newContext({ baseURL, viewport: { width: opts.width ?? 1280, height: 900 } });
  const cookies = [{ name: 'zs_e2e_as', value: email, url: baseURL }];
  if (opts.theme) cookies.push({ name: 'zs_theme', value: opts.theme, url: baseURL });
  await ctx.addCookies(cookies);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.request.get('/api/notes');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'Calc Owner' WHERE id = ?", [id]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page, request: ctx.request, errors };
}

interface Seed {
  companyId: string;
  otherCompanyId: string;
  dealId: string;
}

/** Discount (número) en deals; Acme con un deal ganado de 1000 (descuento 150) y uno abierto de 400; Beta con uno ganado de 50. */
async function seed(request: APIRequestContext): Promise<Seed> {
  await ok(request.post('/api/crm/custom-fields', { data: { entity: 'deals', name: 'discount', label: 'Discount', type: 'number' } }));
  const p = await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: 'Calc sales' } }));
  const open = await ok<{ id: string }>(request.post(`/api/crm/pipelines/${p.id}/stages`, { data: { name: 'Open' } }));
  const won = await ok<{ id: string }>(request.post(`/api/crm/pipelines/${p.id}/stages`, { data: { name: 'Won' } }));
  await sql('UPDATE crm_stages SET is_won = 1 WHERE id = ?', [won.id]);
  const acme = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: 'Acme Calc' } }));
  const beta = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: 'Beta Calc' } }));
  const deal = await ok<{ id: string }>(
    request.post('/api/crm/deals', { data: { name: 'Acme renewal', pipelineId: p.id, stageId: won.id, amount: 1000, companyId: acme.id, custom: { discount: 150 } } }),
  );
  await ok(request.post('/api/crm/deals', { data: { name: 'Acme upsell', pipelineId: p.id, stageId: open.id, amount: 400, companyId: acme.id } }));
  await ok(request.post('/api/crm/deals', { data: { name: 'Beta pilot', pipelineId: p.id, stageId: won.id, amount: 50, companyId: beta.id } }));
  return { companyId: acme.id, otherCompanyId: beta.id, dealId: deal.id };
}

/** Las dos propiedades por API (para las vueltas de aspectos). */
async function seedProps(request: APIRequestContext) {
  await ok(
    request.post('/api/crm/custom-fields', {
      data: { entity: 'deals', name: 'net_amount', label: 'Net amount', type: 'number', calc: { kind: 'calc', op: 'sub', a: { prop: 'amount' }, b: { prop: 'custom:discount' } } },
    }),
  );
  await ok(
    request.post('/api/crm/custom-fields', {
      data: {
        entity: 'companies',
        name: 'won_revenue',
        label: 'Won revenue',
        type: 'number',
        format: 'currency',
        currency: 'USD',
        calc: { kind: 'rollup', target: 'deals', agg: 'sum', prop: 'amount', deals: 'won' },
      },
    }),
  );
}

/** Abre el editor de una propiedad nueva (con next dev la página puede tardar en hidratar). */
async function openNew(panel: Locator) {
  await expect(async () => {
    if (!(await panel.getByTestId('calc-editor').isVisible())) await panel.getByTestId('calc-new').click();
    await expect(panel.getByTestId('calc-editor')).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  return panel.getByTestId('calc-editor');
}

async function save(page: Page, editor: Locator) {
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/crm/custom-fields') && ['POST', 'PATCH'].includes(r.request().method()) && r.ok()),
    editor.getByTestId('calc-save').click(),
  ]);
}

for (const width of [1280, 390] as const) {
  test(`propiedades calculadas: Ajustes, ficha, recálculo, tabla y vista previa (${width})`, async ({ browser }, info) => {
    test.setTimeout(900_000);
    const { ctx, page, request, errors } = await person(browser, { width });
    try {
      const s = await seed(request);

      // Ajustes › Datos: un cálculo en deals.
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      const panel = page.getByTestId('calc-props-panel');
      await panel.scrollIntoViewIfNeeded();
      await panel.getByTestId('calc-entity').selectOption('deals');
      let editor = await openNew(panel);
      await editor.getByTestId('calc-label').fill('Net amount');
      await editor.getByTestId('calc-op').selectOption('sub');
      await editor.getByTestId('calc-a').selectOption('amount');
      await editor.getByTestId('calc-b').selectOption('custom:discount');
      await expect(editor.getByTestId('calc-preview')).toBeVisible();
      expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `calc-editor-calc-${width}`, panel);
      await save(page, editor);
      await expect(panel.getByTestId('calc-row')).toHaveCount(1);
      await expect(panel.getByTestId('calc-row')).toHaveAttribute('data-field', 'net_amount');

      // Un rollup en empresas: suma del monto de los deals ganados, como moneda.
      await panel.getByTestId('calc-entity').selectOption('companies');
      await expect(panel.getByTestId('calc-row')).toHaveCount(0);
      editor = await openNew(panel);
      await editor.getByTestId('calc-label').fill('Won revenue');
      await editor.getByTestId('calc-kind-rollup').check();
      await editor.getByTestId('calc-target').selectOption('deals');
      await editor.getByTestId('calc-deals').selectOption('won');
      await editor.getByTestId('calc-agg').selectOption('sum');
      await editor.getByTestId('calc-prop').selectOption('amount');
      await editor.getByTestId('calc-format').selectOption('currency');
      expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `calc-editor-rollup-${width}`, panel);
      await save(page, editor);
      await expect(panel.getByTestId('calc-row')).toHaveAttribute('data-field', 'won_revenue');
      // Esc cierra el editor sin guardar.
      await panel.getByTestId('calc-edit').click();
      await expect(panel.getByTestId('calc-editor')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel.getByTestId('calc-editor')).toBeHidden();
      // Las calculadas no aparecen entre las propiedades comunes.
      await expect(page.locator('[data-testid="cf-item"][data-field="won_revenue"]')).toHaveCount(0);
      await shot(page, info, `calc-settings-${width}`, panel);

      // Ficha del deal: Net amount de solo lectura (850); cambiar el descuento la recalcula.
      await page.goto(`/en/app/crm/deals/${s.dealId}?tab=properties`, { waitUntil: 'networkidle' });
      const net = page.locator('[data-prop="custom.net_amount"]');
      await expect(net.getByTestId('prop-readonly')).toContainText('850');
      await expect(net.locator('button.prop-btn')).toHaveCount(0);
      const discount = page.locator('[data-prop="custom.discount"]');
      await expect(async () => {
        if (!(await discount.locator('input').isVisible())) await discount.locator('button.prop-btn').click();
        await expect(discount.locator('input')).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 60_000 });
      await discount.locator('input').fill('300');
      await Promise.all([
        page.waitForResponse((r) => /\/api\/crm\/deals\/[^/?]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
        discount.locator('input').press('Enter'),
      ]);
      await expect(net.getByTestId('prop-readonly')).toContainText('700');
      expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `calc-deal-record-${width}`);

      // Ficha de la empresa: el rollup (solo el deal ganado).
      await page.goto(`/en/app/crm/companies/${s.companyId}?tab=properties`, { waitUntil: 'networkidle' });
      await expect(page.locator('[data-prop="custom.won_revenue"]').getByTestId('prop-readonly')).toContainText('1,000');
      await shot(page, info, `calc-company-record-${width}`);

      // Tabla de empresas: la columna y el orden por ella (Acme 1000 antes que Beta 50, y al revés).
      await page.goto('/en/app/crm/companies', { waitUntil: 'networkidle' });
      await expect(async () => {
        if (!(await page.getByTestId('edit-columns-dialog').isVisible())) await page.getByTestId('edit-columns-btn').click();
        await expect(page.getByTestId('edit-columns-dialog')).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 60_000 });
      await page.getByTestId('edit-columns-option-custom:won_revenue').check();
      await page.getByTestId('edit-columns-apply').click();
      await expect(page.getByTestId('edit-columns-dialog')).toBeHidden();
      // A 390 la tabla se muestra como tarjetas y el encabezado queda oculto.
      const header = page.locator('th[data-col="custom:won_revenue"]');
      if (width === 1280) await expect(header).toBeVisible();
      else await expect(header).toBeAttached();
      await page.goto('/en/app/crm/companies?sort=cf:won_revenue:desc', { waitUntil: 'networkidle' });
      const rows = page.locator('table tbody tr');
      await expect(rows.first()).toContainText('Acme Calc');
      await expect(rows.first()).toContainText('$1,000');
      await shot(page, info, `calc-companies-table-${width}`);
      await page.goto('/en/app/crm/companies?sort=cf:won_revenue', { waitUntil: 'networkidle' });
      await expect(page.locator('table tbody tr').first()).toContainText('Beta Calc');
      expect(await noSideScroll(page)).toBeLessThanOrEqual(0);

      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('propiedades calculadas en los cinco aspectos, claro a 1280 y oscuro a 390', async ({ browser }, info) => {
  test.setTimeout(900_000);
  const { ctx, page, request, errors } = await person(browser);
  try {
    const s = await seed(request);
    await seedProps(request);
    const baseURL = test.info().project.use.baseURL as string;
    for (const look of LOOKS) {
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        await ok(request.put('/api/profile/look', { data: { look } }));
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: 900 });

        await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const panel = page.getByTestId('calc-props-panel');
        await panel.scrollIntoViewIfNeeded();
        await panel.getByTestId('calc-entity').selectOption('companies');
        await expect(panel.getByTestId('calc-row')).toHaveCount(1);
        await expect(async () => {
          if (!(await panel.getByTestId('calc-editor').isVisible())) await panel.getByTestId('calc-edit').click();
          await expect(panel.getByTestId('calc-prop')).toBeVisible({ timeout: 3_000 });
        }).toPass({ timeout: 60_000 });
        expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
        await shot(page, info, `calc-panel-${look}-${theme}-${width}`, panel);

        await page.goto(`/en/app/crm/companies/${s.companyId}?tab=properties`, { waitUntil: 'networkidle' });
        const prop = page.locator('[data-prop="custom.won_revenue"]');
        await expect(prop.getByTestId('prop-readonly')).toContainText('1,000');
        await prop.scrollIntoViewIfNeeded();
        expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
        await shot(page, info, `calc-record-${look}-${theme}-${width}`);
      }
    }
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
