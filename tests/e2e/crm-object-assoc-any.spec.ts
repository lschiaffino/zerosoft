import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Registros de objetos propios asociados con cualquier objeto, como en
 * HubSpot: con otros registros (del mismo objeto o de otro), con leads y con
 * tickets, desde la ficha del registro, y los registros desde la ficha del
 * lead. Datos propios con un tag único, en un workspace propio.
 */
ownWorkspace('crm-object-assoc');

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

/** Dos objetos (vehículos y repuestos), dos vehículos, un repuesto, un lead y un ticket. */
async function seed(request: APIRequestContext, tag: string) {
  const vehicles = await ok<Obj>(request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}`, primaryLabel: 'Plate' } }), 201);
  const parts = await ok<Obj>(request.post('/api/crm/objects', { data: { singular: `Part ${tag}`, plural: `Parts ${tag}`, primaryLabel: 'Code' } }), 201);
  const record = (o: Obj, name: string) => ok<{ id: string }>(request.post(`/api/crm/objects/${o.id}/records`, { data: { name } }), 201);
  const car = await record(vehicles, `Car ${tag}`);
  const van = await record(vehicles, `Van ${tag}`);
  const wheel = await record(parts, `Wheel ${tag}`);
  const lead = await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name: `Lead ${tag}` } }), 201);
  const ticket = await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Ticket ${tag}` } }), 201);
  return { vehicles, parts, car, van, wheel, lead, ticket };
}

/** Abre el selector de la tarjeta ("+ Agregar" del encabezado si lo tiene), busca y elige. */
async function associate(card: Locator, name: string) {
  const head = card.getByTestId('record-card-add');
  await ((await head.isVisible()) ? head : card.getByTestId('assoc-add')).click();
  const search = card.getByTestId('assoc-picker-search');
  await expect(search).toBeFocused();
  await search.fill(name);
  await card.getByRole('option', { name }).click();
  await expect(card.getByRole('link', { name, exact: true })).toBeVisible(NAV);
}

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`asociaciones de objetos propios a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('un registro se asocia con otro registro, un lead y un ticket, y se ve desde la otra punta', async ({ page, request }) => {
      test.setTimeout(180_000);
      const tag = uid();
      const s = await seed(request, tag);
      const tab = name === '390' ? '?tab=related' : '';
      const right = page.getByTestId('record-right');

      await page.goto(`/en/app/crm/objects/${s.vehicles.slug}/${s.car.id}${tab}`);
      await expect(page.getByRole('heading', { level: 1, name: `Car ${tag}` })).toBeVisible(NAV);

      // Otro objeto: el repuesto.
      const partsCard = right.locator(`[data-card="record.object.${s.parts.slug}"]`);
      await associate(partsCard, `Wheel ${tag}`);
      // El mismo objeto: la camioneta, y el registro no se ofrece a sí mismo.
      const vehiclesCard = right.locator(`[data-card="record.object.${s.vehicles.slug}"]`);
      await vehiclesCard.getByTestId('assoc-add').click();
      await vehiclesCard.getByTestId('assoc-picker-search').fill(tag);
      await expect(vehiclesCard.getByRole('option', { name: `Car ${tag}` })).toHaveCount(0);
      await expect(vehiclesCard.getByRole('option', { name: `Van ${tag}` })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(vehiclesCard.getByTestId('assoc-picker')).toHaveCount(0);
      await associate(vehiclesCard, `Van ${tag}`);

      await associate(right.getByTestId('object-assoc-leads'), `Lead ${tag}`);
      await associate(right.getByTestId('object-assoc-tickets'), `Ticket ${tag}`);
      await noHorizontalScroll(page);

      // Desde el repuesto se ve el auto, y desde el lead también.
      await page.goto(`/en/app/crm/objects/${s.parts.slug}/${s.wheel.id}${tab}`);
      await expect(right.locator(`[data-card="record.object.${s.vehicles.slug}"]`).getByRole('link', { name: `Car ${tag}`, exact: true })).toBeVisible(NAV);
      await page.goto(`/en/app/crm/leads/${s.lead.id}${tab}`);
      await expect(right.locator(`[data-card="lead.object.${s.vehicles.slug}"]`).getByRole('link', { name: `Car ${tag}`, exact: true })).toBeVisible(NAV);
      await noHorizontalScroll(page);

      // La API devuelve las mismas asociaciones.
      const links = await ok<{ records: Array<{ id: string }>; leads: Array<{ id: string }>; tickets: Array<{ id: string }> }>(
        request.get(`/api/crm/records/${s.car.id}/links`),
      );
      expect(links.records.map((r) => r.id).sort()).toEqual([s.van.id, s.wheel.id].sort());
      expect(links.leads.map((r) => r.id)).toEqual([s.lead.id]);
      expect(links.tickets.map((r) => r.id)).toEqual([s.ticket.id]);

      // Quitar el par desde la otra punta.
      expect((await request.delete(`/api/crm/records/${s.wheel.id}/links`, { data: { entity: 'record', entityId: s.car.id } })).status()).toBe(204);
      expect((await request.post(`/api/crm/records/${s.car.id}/links`, { data: { entity: 'record', entityId: s.car.id } })).status()).toBe(400);
      const after = await ok<{ records: Array<{ id: string }> }>(request.get(`/api/crm/records/${s.car.id}/links`));
      expect(after.records.map((r) => r.id)).toEqual([s.van.id]);
    });
  });
}

test('las tarjetas de asociaciones del registro se leen en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const s = await seed(request, tag);
  // Un segundo repuesto sin asociar: con todos asociados la tarjeta dice "Nothing left to link" y no muestra "+ Add".
  await ok(request.post(`/api/crm/objects/${s.parts.id}/records`, { data: { name: `Tire ${tag}` } }), 201);
  for (const [entity, id] of [['record', s.wheel.id], ['lead', s.lead.id], ['ticket', s.ticket.id]] as const) {
    await ok(request.post(`/api/crm/records/${s.car.id}/links`, { data: { entity, entityId: id } }), 201);
  }
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, request);
        await setTheme(context, baseURL, theme);
        for (const vw of [1280, 390]) {
          await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
          await page.goto(`/en/app/crm/objects/${s.vehicles.slug}/${s.car.id}${vw === 390 ? '?tab=related' : ''}`);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const right = page.getByTestId('record-right');
          await expect(right.getByTestId('object-assoc-leads').getByRole('link', { name: `Lead ${tag}`, exact: true })).toBeVisible(NAV);
          await expect(right.getByTestId('object-assoc-tickets').getByRole('link', { name: `Ticket ${tag}`, exact: true })).toBeVisible();
          const parts = right.locator(`[data-card="record.object.${s.parts.slug}"]`);
          await expect(parts.getByRole('link', { name: `Wheel ${tag}`, exact: true })).toBeVisible();
          await noHorizontalScroll(page);
          // Con registros, el "+ Agregar" del panel queda oculto bajo el del encabezado: se abre desde ahí.
          const head = parts.getByTestId('record-card-add');
          await ((await head.isVisible()) ? head : parts.getByTestId('assoc-add')).click();
          await expect(parts.getByTestId('assoc-picker')).toBeVisible();
          await page.screenshot({ path: test.info().outputPath(`object-assoc-${look}-${theme}-${vw}.png`) });
          await page.keyboard.press('Escape');
          await expect(parts.getByTestId('assoc-picker')).toHaveCount(0);
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
