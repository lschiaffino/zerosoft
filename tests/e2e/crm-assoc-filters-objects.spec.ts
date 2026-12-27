import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Filtrar contactos, empresas y deals por los registros de un objeto propio
 * asociados, como en HubSpot: el nombre del registro, una propiedad propia y
 * cuántos tiene. Datos propios con un tag único, en un workspace propio.
 */
ownWorkspace('crm-assoc-objects');

const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>, status = 200): Promise<T> {
  const r = await res;
  expect(r.status(), `${r.url()} → ${await r.text()}`).toBe(status);
  return (await r.json()) as T;
}

async function noHorizontalScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

/** Un objeto "Vehicles": Ana con un camión diésel (también de Acme y del deal Fleet), Beto con una camioneta eléctrica, Caro sin vehículos. */
async function seed(request: APIRequestContext, tag: string) {
  const obj = await ok<{ id: string }>(request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}`, primaryLabel: 'Plate' } }), 201);
  const fuel = `fuel_${tag}`;
  await ok(request.post('/api/crm/custom-fields', { data: { entity: `obj:${obj.id}`, name: fuel, label: 'Fuel', type: 'select', options: ['Diesel', 'Electric'] } }), 201);
  const acme = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Acme ${tag}` } }), 201);
  const beta = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Beta ${tag}` } }), 201);
  const ana = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Ob${tag}` } }), 201);
  const beto = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Beto', lastName: `Ob${tag}` } }), 201);
  await ok(request.post('/api/crm/contacts', { data: { firstName: 'Caro', lastName: `Ob${tag}` } }), 201);
  const pipeline = await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `Ob ${tag}` } }), 201);
  const stage = await ok<{ id: string }>(request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Intro' } }), 201);
  const fleet = await ok<{ id: string }>(request.post('/api/crm/deals', { data: { name: `Fleet ${tag}`, amount: 100, pipelineId: pipeline.id, stageId: stage.id } }), 201);
  await ok(request.post('/api/crm/deals', { data: { name: `Lone ${tag}`, amount: 100, pipelineId: pipeline.id, stageId: stage.id } }), 201);
  const truck = await ok<{ id: string }>(request.post(`/api/crm/objects/${obj.id}/records`, { data: { name: `Truck ${tag}`, custom: { [fuel]: 'Diesel' } } }), 201);
  const van = await ok<{ id: string }>(request.post(`/api/crm/objects/${obj.id}/records`, { data: { name: `Van ${tag}`, custom: { [fuel]: 'Electric' } } }), 201);
  const link = (rec: string, entity: string, entityId: string) => ok(request.post(`/api/crm/records/${rec}/links`, { data: { entity, entityId } }), 201);
  await link(truck.id, 'contact', ana.id);
  await link(van.id, 'contact', beto.id);
  await link(truck.id, 'company', acme.id);
  await link(truck.id, 'deal', fleet.id);
  return { obj, fuel, acme, beta, ana, beto, fleet, pipeline };
}

const panelOf = (page: Page) => page.getByTestId('adv-filters-panel');

async function pickProperty(rule: Locator, search: string, key: string) {
  const input = rule.getByTestId('adv-filters-prop-search');
  await expect(input).toBeFocused();
  await input.fill(search);
  const option = rule.locator(`[data-key="${key}"]`);
  await expect(option).toBeVisible();
  for (let i = 0; i < 40 && (await option.getAttribute('aria-selected')) !== 'true'; i += 1) await input.press('ArrowDown');
  await input.press('Enter');
  await expect(rule.getByTestId('adv-filters-op')).toBeFocused();
}

const filtersUrl = (path: string, rules: Array<Record<string, unknown>>) => `${path}?filters=${encodeURIComponent(JSON.stringify({ v: 1, groups: [{ rules }] }))}`;

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`objetos propios asociados a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('contactos con algún vehículo, desde el panel', async ({ page, request }) => {
      test.setTimeout(150_000);
      const tag = uid();
      const s = await seed(request, tag);
      const contact = (first: string) => page.getByRole('link', { name: `${first} Ob${tag}`, exact: true });

      await page.goto(filtersUrl('/en/app/crm/contacts', [{ f: 'lastName', o: 'contains', v: [`Ob${tag}`] }]));
      await expect(contact('Caro')).toBeVisible(NAV);

      await page.getByTestId('adv-filters-open').click();
      const panel = panelOf(page);
      await expect(panel).toBeVisible();
      await panel.getByTestId('adv-filters-group').nth(0).getByTestId('adv-filters-add-rule').click();
      const rule = panel.getByTestId('adv-filters-rule').nth(1);
      await pickProperty(rule, `Vehicles ${tag}`, `assoc.obj:${s.obj.id}.count`);
      await rule.getByTestId('adv-filters-op').selectOption('gte');
      await rule.getByTestId('adv-filters-value').fill('1');
      await noHorizontalScroll(page);
      await panel.getByTestId('adv-filters-apply').click();
      await expect(panel).toBeHidden();

      await expect(contact('Caro')).toHaveCount(0, NAV);
      await expect(contact('Ana')).toBeVisible();
      await expect(contact('Beto')).toBeVisible();
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
      await noHorizontalScroll(page);
    });

    test('nombre y propiedad propia del registro en contactos, empresas, deals y la API', async ({ page, request }) => {
      test.setTimeout(150_000);
      const tag = uid();
      const s = await seed(request, tag);
      const diesel = { f: `assoc.obj:${s.obj.id}.custom:${s.fuel}`, o: 'is', v: ['Diesel'] };

      await page.goto(filtersUrl('/en/app/crm/contacts', [{ f: 'lastName', o: 'contains', v: [`Ob${tag}`] }, diesel]));
      await expect(page.getByRole('link', { name: `Ana Ob${tag}`, exact: true })).toBeVisible(NAV);
      await expect(page.getByRole('link', { name: `Beto Ob${tag}`, exact: true })).toHaveCount(0);
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
      await noHorizontalScroll(page);

      await page.goto(filtersUrl('/en/app/crm/companies', [{ f: 'name', o: 'contains', v: [tag] }, { f: `assoc.obj:${s.obj.id}.name`, o: 'contains', v: ['Truck'] }]));
      await expect(page.getByTestId('crm-total')).toHaveAttribute('data-total', '1', NAV);
      await expect(page.getByRole('link', { name: `Acme ${tag}`, exact: true })).toBeVisible();

      const api = await ok<{ rows: Array<{ id: string }> }>(
        request.get(`${filtersUrl('/api/crm/deals', [{ f: `assoc.obj:${s.obj.id}.count`, o: 'gte', v: '1' }, { f: 'name', o: 'contains', v: [tag] }])}&pipelineId=${s.pipeline.id}`),
      );
      expect(api.rows.map((r) => r.id)).toEqual([s.fleet.id]);
      const contacts = await ok<{ rows: Array<{ id: string }> }>(
        request.get(filtersUrl('/api/crm/contacts', [{ f: 'lastName', o: 'contains', v: [`Ob${tag}`] }, { ...diesel, v: ['Electric'] }])),
      );
      expect(contacts.rows.map((r) => r.id)).toEqual([s.beto.id]);
      // Una propiedad que el objeto no tiene es un 400, no una lista sin filtrar.
      const bad = await request.get(filtersUrl('/api/crm/contacts', [{ f: `assoc.obj:${s.obj.id}.custom:nope_${tag}`, o: 'known' }]));
      expect(bad.status()).toBe(400);
    });
  });
}

test('la regla de un objeto propio se lee en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const s = await seed(request, tag);
  const baseURL = test.info().project.use.baseURL as string;
  const url = filtersUrl('/en/app/crm/companies', [
    { f: 'name', o: 'contains', v: [tag] },
    { f: `assoc.obj:${s.obj.id}.name`, o: 'contains', v: ['Truck'] },
  ]);
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, request);
        await setTheme(context, baseURL, theme);
        for (const vw of [1280, 390]) {
          await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
          await page.goto(url);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.getByRole('link', { name: `Acme ${tag}`, exact: true })).toBeVisible(NAV);
          await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
          await noHorizontalScroll(page);
          await page.getByTestId('adv-filters-open').click();
          const panel = panelOf(page);
          await expect(panel).toBeVisible();
          await expect(panel.getByTestId('adv-filters-quantifier')).toHaveValue('any');
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`assoc-objects-${look}-${theme}-${vw}.png`) });
          await page.keyboard.press('Escape');
          await expect(panel).toBeHidden();
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
