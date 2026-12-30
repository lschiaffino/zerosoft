import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Filtrar por las etiquetas de las asociaciones de objetos propios, como en
 * HubSpot: los contactos que son "Driver" de un vehículo, los vehículos cuyo
 * contacto es "Owner", y entre registros de dos objetos desde las dos puntas.
 * Datos propios con un tag único, en un workspace propio.
 */
ownWorkspace('crm-object-label-filter');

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

/** Vehículos (camión con Ana "Driver", camioneta con Beto "Owner") y una rueda "Spare" del camión. */
async function seed(request: APIRequestContext, tag: string) {
  const vehicles = await ok<Obj>(request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}` } }), 201);
  const parts = await ok<Obj>(request.post('/api/crm/objects', { data: { singular: `Part ${tag}`, plural: `Parts ${tag}` } }), 201);
  const label = async (o: Obj, name: string) =>
    `custom:${(await ok<{ id: string }>(request.post('/api/crm/association-labels', { data: { pair: `object:${o.id}`, name } }), 201)).id}`;
  const driver = await label(vehicles, `Driver ${tag}`);
  const owner = await label(vehicles, `Owner ${tag}`);
  const spare = await label(parts, `Spare ${tag}`);
  const record = (o: Obj, name: string) => ok<{ id: string }>(request.post(`/api/crm/objects/${o.id}/records`, { data: { name } }), 201);
  const truck = await record(vehicles, `Truck ${tag}`);
  const van = await record(vehicles, `Van ${tag}`);
  const wheel = await record(parts, `Wheel ${tag}`);
  const contact = (first: string) =>
    ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: first, lastName: `Olf${tag}`, email: `${first.toLowerCase()}-${tag}@example.com` } }), 201);
  const ana = await contact('Ana');
  const beto = await contact('Beto');
  const link = async (id: string, entity: string, entityId: string, labels: string[]) => {
    await ok(request.post(`/api/crm/records/${id}/links`, { data: { entity, entityId } }), 201);
    await ok(request.patch(`/api/crm/records/${id}/links`, { data: { entity, entityId, labels } }));
  };
  await link(truck.id, 'contact', ana.id, [driver]);
  await link(van.id, 'contact', beto.id, [owner]);
  await link(wheel.id, 'record', truck.id, [spare]);
  return { vehicles, parts, driver, owner, spare, ana, beto };
}

/** Busca la propiedad y la elige con Enter (el foco está en el buscador). */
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

const contactsUrl = (tag: string, extra: Array<Record<string, unknown>> = []) =>
  `/en/app/crm/contacts?filters=${encodeURIComponent(JSON.stringify({ v: 1, groups: [{ rules: [{ f: 'lastName', o: 'contains', v: [`Olf${tag}`] }, ...extra] }] }))}`;

/** Los nombres que lista la tabla del objeto. */
async function rowNames(page: Page): Promise<string[]> {
  const table = page.getByTestId('object-records');
  await expect(table).toBeVisible(NAV);
  return (await table.locator('tbody tr').getByTestId('record-name').allInnerTexts()).map((s) => s.trim()).sort();
}

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`etiquetas de objetos propios en los filtros a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('contactos por la etiqueta de su vehículo, y vehículos y piezas por las de sus asociados', async ({ page, request }) => {
      test.setTimeout(180_000);
      const tag = uid();
      const s = await seed(request, tag);
      const contact = (first: string) => page.getByRole('link', { name: `${first} Olf${tag}`, exact: true });

      // Contactos: desde el panel, "Vehicle asociado: Etiqueta de asociación" es Driver.
      await page.goto(contactsUrl(tag));
      await expect(contact('Ana')).toBeVisible(NAV);
      await expect(contact('Beto')).toBeVisible();
      await page.getByTestId('adv-filters-open').click();
      const panel = page.getByTestId('adv-filters-panel');
      await expect(panel).toBeVisible();
      await panel.getByTestId('adv-filters-group').nth(0).getByTestId('adv-filters-add-rule').click();
      const rule = panel.getByTestId('adv-filters-rule').nth(1);
      await pickProperty(rule, `Vehicle ${tag}`, `assoc.obj:${s.vehicles.id}.label`);
      await rule.getByTestId('adv-filters-options').getByRole('checkbox', { name: `Driver ${tag}` }).check();
      await noHorizontalScroll(page);
      await panel.getByTestId('adv-filters-apply').click();
      await expect(panel).toBeHidden();
      await expect(page).toHaveURL(/\.label/, NAV);
      await expect(contact('Beto')).toHaveCount(0, NAV);
      await expect(contact('Ana')).toBeVisible();
      await expect(page.getByTestId('crm-total')).toHaveAttribute('data-total', '1');
      await noHorizontalScroll(page);

      // La API con la misma regla.
      const api = await ok<{ rows: Array<{ id: string }> }>(
        request.get(`/api/crm/contacts?filters=${encodeURIComponent(JSON.stringify({ v: 1, groups: [{ rules: [{ f: 'lastName', o: 'contains', v: [`Olf${tag}`] }, { f: `assoc.obj:${s.vehicles.id}.label`, o: 'is', v: [s.owner] }] }] }))}`),
      );
      expect(api.rows.map((r) => r.id)).toEqual([s.beto.id]);

      // Vehículos: desde el panel de filtros, su contacto asociado lleva "Owner".
      await page.goto(`/en/app/crm/objects/${s.vehicles.slug}`);
      await page.getByTestId('adv-filters-open').click();
      const objPanel = page.getByTestId('adv-filters-panel');
      await expect(objPanel).toBeVisible();
      const objRule = objPanel.getByTestId('adv-filters-rule').nth(0);
      await pickProperty(objRule, 'Associated contact', 'assoc.contact.label');
      await objRule.getByTestId('adv-filters-options').getByRole('checkbox', { name: `Owner ${tag}` }).check();
      await noHorizontalScroll(page);
      await objPanel.getByTestId('adv-filters-apply').click();
      await expect(objPanel).toBeHidden();
      await expect(page).toHaveURL(/filters=/, NAV);
      await expect.poll(() => rowNames(page), NAV).toEqual([`Van ${tag}`]);

      // Entre registros, desde las dos puntas (el vínculo se guardó del lado de la rueda).
      const open = async (o: Obj, rules: unknown[]) => {
        await page.goto(`/en/app/crm/objects/${o.slug}?filters=${encodeURIComponent(JSON.stringify(rules))}`);
        return rowNames(page);
      };
      expect(await open(s.vehicles, [{ f: `assoc.obj:${s.parts.id}.label`, o: 'is', v: s.spare }])).toEqual([`Truck ${tag}`]);
      expect(await open(s.parts, [{ f: `assoc.obj:${s.vehicles.id}.label`, o: 'is', v: s.spare }])).toEqual([`Wheel ${tag}`]);
      await noHorizontalScroll(page);
    });
  });
}

test('el filtro por etiqueta se lee en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(480_000);
  const tag = uid();
  const s = await seed(request, tag);
  const objectUrl = `/en/app/crm/objects/${s.vehicles.slug}?filters=${encodeURIComponent(JSON.stringify([{ f: 'assoc.contact.label', o: 'is', v: s.driver }]))}`;
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, request);
        await setTheme(context, baseURL, theme);
        for (const vw of [1280, 390]) {
          await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
          await page.goto(objectUrl);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          // Con filtros aplicados se ven como chips arriba de la tabla.
          await expect(page.getByTestId('adv-filters-chip')).toHaveCount(1, NAV);
          expect(await rowNames(page)).toEqual([`Truck ${tag}`]);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`object-label-filter-${look}-${theme}-${vw}.png`) });

          await page.goto(contactsUrl(tag, [{ f: `assoc.obj:${s.vehicles.id}.label`, o: 'is', v: [s.driver] }]));
          await expect(page.getByTestId('crm-total')).toHaveAttribute('data-total', '1', NAV);
          await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`contacts-object-label-filter-${look}-${theme}-${vw}.png`) });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
