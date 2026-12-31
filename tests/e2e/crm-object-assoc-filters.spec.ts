import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * El listado de un objeto propio se filtra por sus asociados (contactos,
 * empresas, leads, tickets y registros de otros objetos), como en HubSpot.
 * Datos propios con un tag único, en un workspace propio.
 */
ownWorkspace('crm-object-assoc-filters');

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

type Obj = { id: string; slug: string };

/** Vehículos (camión con contacto y ticket, camioneta con lead, bici sola) y un repuesto asociado al camión. */
async function seed(request: APIRequestContext, tag: string) {
  const vehicles = await ok<Obj>(request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}`, primaryLabel: 'Plate' } }), 201);
  const parts = await ok<Obj>(request.post('/api/crm/objects', { data: { singular: `Part ${tag}`, plural: `Parts ${tag}` } }), 201);
  const record = (o: Obj, name: string) => ok<{ id: string }>(request.post(`/api/crm/objects/${o.id}/records`, { data: { name } }), 201);
  const truck = await record(vehicles, `Truck ${tag}`);
  const van = await record(vehicles, `Van ${tag}`);
  await record(vehicles, `Bike ${tag}`);
  const wheel = await record(parts, `Wheel ${tag}`);
  const contact = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: `Ana${tag}`, email: `ana-${tag}@example.com` } }), 201);
  const lead = await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name: `Lead ${tag}` } }), 201);
  const ticket = await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Ticket ${tag}` } }), 201);
  const link = (id: string, entity: string, entityId: string) => ok(request.post(`/api/crm/records/${id}/links`, { data: { entity, entityId } }), 201);
  await link(truck.id, 'contact', contact.id);
  await link(truck.id, 'ticket', ticket.id);
  await link(van.id, 'lead', lead.id);
  await link(wheel.id, 'record', truck.id);
  return { vehicles, parts };
}

/** Elige una propiedad en el buscador de la regla (filtra por texto y baja hasta la clave). */
async function pickProperty(rule: Locator, search: string, key: string) {
  const input = rule.getByTestId('adv-filters-prop-search');
  await expect(input).toBeFocused();
  await input.fill(search);
  const option = rule.locator(`[data-key="${key}"]`);
  await expect(option).toBeVisible();
  for (let i = 0; i < 30 && (await option.getAttribute('aria-selected')) !== 'true'; i += 1) await input.press('ArrowDown');
  await input.press('Enter');
  await expect(rule.getByTestId('adv-filters-op')).toBeFocused();
}

/** Los nombres que lista la tabla del objeto. */
async function rowNames(page: Page): Promise<string[]> {
  const table = page.getByRole('main').getByTestId('object-records');
  await expect(table).toBeVisible(NAV);
  // Solo el enlace del nombre: la celda también trae el avatar con las iniciales.
  return (await table.locator('tbody tr').getByTestId('record-name').allInnerTexts()).map((s) => s.trim()).sort();
}

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`filtro por asociados en el listado de un objeto a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('se arma desde el constructor y filtra por contacto, ticket, lead, cantidad y otro objeto', async ({ page, request }) => {
      test.setTimeout(180_000);
      const tag = uid();
      const s = await seed(request, tag);
      const base = `/en/app/crm/objects/${s.vehicles.slug}`;

      // Desde el panel de filtros: vehículos con un contacto cuyo nombre contiene el tag.
      await page.goto(base);
      await page.getByTestId('adv-filters-open').click();
      const panel = page.getByTestId('adv-filters-panel');
      await expect(panel).toBeVisible();
      const rule = panel.getByTestId('adv-filters-rule').nth(0);
      await pickProperty(rule, 'Associated contact', 'assoc.contact.name');
      await rule.getByTestId('adv-filters-op').selectOption('contains');
      await rule.getByTestId('adv-filters-value').fill(`Ana${tag}`);
      await noHorizontalScroll(page);
      await panel.getByTestId('adv-filters-apply').click();
      await expect(panel).toBeHidden();
      await expect(page).toHaveURL(/filters=/, NAV);
      await expect.poll(() => rowNames(page), NAV).toEqual([`Truck ${tag}`]);
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(1);
      await noHorizontalScroll(page);

      // Por URL, como una vista compartida.
      const open = async (rules: unknown[]) => {
        await page.goto(`${base}?filters=${encodeURIComponent(JSON.stringify(rules))}`);
        return rowNames(page);
      };
      expect(await open([{ f: 'assoc.ticket.name', o: 'contains', v: tag }])).toEqual([`Truck ${tag}`]);
      expect(await open([{ f: 'assoc.lead.name', o: 'contains', v: tag }])).toEqual([`Van ${tag}`]);
      expect(await open([{ f: 'assoc.contact.count', o: 'eq', v: '0' }, { f: 'assoc.lead.count', o: 'eq', v: '0' }])).toEqual([`Bike ${tag}`]);
      expect(await open([{ f: `assoc.obj:${s.parts.id}.name`, o: 'contains', v: tag }])).toEqual([`Truck ${tag}`]);
      // Y desde la otra punta: el repuesto por su vehículo.
      await page.goto(`/en/app/crm/objects/${s.parts.slug}?filters=${encodeURIComponent(JSON.stringify([{ f: `assoc.obj:${s.vehicles.id}.count`, o: 'gt', v: '0' }]))}`);
      expect(await rowNames(page)).toEqual([`Wheel ${tag}`]);
    });
  });
}

test('el constructor con una regla por asociado se lee en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const s = await seed(request, tag);
  const rules = [{ f: `assoc.obj:${s.parts.id}.name`, o: 'contains', v: tag }];
  const url = `/en/app/crm/objects/${s.vehicles.slug}?filters=${encodeURIComponent(JSON.stringify(rules))}`;
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, request);
        await setTheme(context, baseURL, theme);
        for (const vw of [1280, 390]) {
          await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
          await page.goto(url);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          // Con filtros aplicados se ven como chips arriba de la tabla.
          await expect(page.getByTestId('adv-filters-chip')).toHaveCount(1, NAV);
          expect(await rowNames(page)).toEqual([`Truck ${tag}`]);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`object-assoc-filters-${look}-${theme}-${vw}.png`) });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});

/**
 * Propiedades propias de la empresa asociada y "Todos los registros asociados":
 * el camión tiene una empresa Gold y una Silver, la camioneta solo una Gold.
 */
async function seedTiers(request: APIRequestContext, tag: string) {
  const s = await seed(request, tag);
  const field = `tier_${tag}`;
  await ok(request.post('/api/crm/custom-fields', { data: { entity: 'companies', name: field, label: `Tier ${tag}`, type: 'select', options: ['Gold', 'Silver'] } }), 201);
  const gold = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Gold ${tag}`, custom: { [field]: 'Gold' } } }), 201);
  const silver = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Silver ${tag}`, custom: { [field]: 'Silver' } } }), 201);
  const list = await ok<{ rows: Array<{ id: string; name: string }> }>(request.get(`/api/crm/objects/${s.vehicles.id}/records?pageSize=100`));
  const id = (n: string) => list.rows.find((r) => r.name === `${n} ${tag}`)!.id;
  const link = (rid: string, entityId: string) => ok(request.post(`/api/crm/records/${rid}/links`, { data: { entity: 'company', entityId } }), 201);
  await link(id('Truck'), gold.id);
  await link(id('Truck'), silver.id);
  await link(id('Van'), gold.id);
  return { ...s, field };
}

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`propiedades propias y "todos los asociados" en el listado de un objeto a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('la propiedad propia de la empresa asociada, con algún asociado y con todos', async ({ page, request }) => {
      test.setTimeout(180_000);
      const tag = uid();
      const s = await seedTiers(request, tag);
      await page.goto(`/en/app/crm/objects/${s.vehicles.slug}`);
      await expect.poll(() => rowNames(page), NAV).toEqual([`Bike ${tag}`, `Truck ${tag}`, `Van ${tag}`]);

      await page.getByTestId('adv-filters-open').click();
      const panel = page.getByTestId('adv-filters-panel');
      await expect(panel).toBeVisible();
      const rule = panel.getByTestId('adv-filters-rule').nth(0);
      await pickProperty(rule, `Tier ${tag}`, `assoc.company.custom:${s.field}`);
      await rule.getByTestId('adv-filters-options').getByRole('checkbox', { name: 'Gold' }).check();
      await noHorizontalScroll(page);
      await panel.getByTestId('adv-filters-apply').click();
      await expect(panel).toBeHidden();
      // Alguna empresa Gold: el camión y la camioneta.
      await expect.poll(() => rowNames(page), NAV).toEqual([`Truck ${tag}`, `Van ${tag}`]);

      // Todas Gold: solo la camioneta (el camión también tiene una Silver).
      await page.getByTestId('adv-filters-open').click();
      await expect(panel).toBeVisible();
      await panel.getByTestId('adv-filters-rule').nth(0).getByTestId('adv-filters-quantifier').selectOption('all');
      await panel.getByTestId('adv-filters-apply').click();
      await expect(panel).toBeHidden();
      await expect(page).toHaveURL(/%22q%22%3A%22all%22|"q":"all"/, NAV);
      await expect.poll(() => rowNames(page), NAV).toEqual([`Van ${tag}`]);
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(1);
      await noHorizontalScroll(page);

      // Dos grupos (uno u otro): con un contacto asociado, o sin empresas.
      const groups = { v: 1, groups: [{ rules: [{ f: 'assoc.contact.count', o: 'gt', v: '0' }] }, { rules: [{ f: 'assoc.company.count', o: 'eq', v: '0' }] }] };
      await page.goto(`/en/app/crm/objects/${s.vehicles.slug}?filters=${encodeURIComponent(JSON.stringify(groups))}`);
      await expect.poll(() => rowNames(page), NAV).toEqual([`Bike ${tag}`, `Truck ${tag}`]);
    });
  });
}

test('el panel con "todos los asociados" en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const s = await seedTiers(request, tag);
  const rules = [{ f: `assoc.company.custom:${s.field}`, o: 'is', v: ['Gold'], q: 'all' }];
  const url = `/en/app/crm/objects/${s.vehicles.slug}?filters=${encodeURIComponent(JSON.stringify({ v: 1, groups: [{ rules }] }))}`;
  const baseURL = test.info().project.use.baseURL as string;
  const panel = page.getByTestId('adv-filters-panel');
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, request);
        await setTheme(context, baseURL, theme);
        for (const vw of [1280, 390]) {
          await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
          await page.goto(url);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          expect(await rowNames(page)).toEqual([`Van ${tag}`]);
          await expect(page.getByTestId('adv-filters-chip')).toHaveCount(1);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`object-all-assoc-${look}-${theme}-${vw}.png`) });
          await page.getByTestId('adv-filters-open').click();
          await expect(panel.getByTestId('adv-filters-quantifier')).toHaveValue('all');
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`object-all-assoc-panel-${look}-${theme}-${vw}.png`) });
          await page.keyboard.press('Escape');
          await expect(panel).toBeHidden();
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
