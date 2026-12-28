import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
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

      // Desde el constructor: vehículos con un contacto cuyo nombre contiene el tag.
      await page.goto(base);
      await page.getByTestId('filter-builder-toggle').click();
      await page.getByTestId('filter-builder-add').click();
      await page.getByRole('main').getByTestId('filter-builder-prop').selectOption('assoc.contact.name');
      await page.getByTestId('filter-builder-op').selectOption('contains');
      await page.getByTestId('filter-builder-value').fill(`Ana${tag}`);
      await noHorizontalScroll(page);
      await page.getByTestId('filter-builder-apply').click();
      await expect(page).toHaveURL(/filters=/, NAV);
      await expect.poll(() => rowNames(page), NAV).toEqual([`Truck ${tag}`]);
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
          // Con filtros aplicados el constructor ya está abierto, con su regla.
          await expect(page.getByRole('main').getByTestId('filter-builder-prop')).toHaveValue(`assoc.obj:${s.parts.id}.name`, NAV);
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
