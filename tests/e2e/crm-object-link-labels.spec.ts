import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * CRM: etiquetas de asociación en los objetos propios, como los labels de
 * HubSpot. Cada objeto tiene su juego en Ajustes › Datos; en la ficha del
 * registro se eligen (varias) en las tarjetas de asociados y se ven desde la
 * otra punta. Datos propios con un tag único, en un workspace propio.
 */
ownWorkspace('crm-object-link-labels');

const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>, status = 200): Promise<T> {
  const r = await res;
  expect(r.status(), `${r.url()} → ${await r.text()}`).toBe(status);
  return (await r.json()) as T;
}

/**
 * La tarjeta que se ve. Al cargar, React deja cada bloque ya terminado del streaming en un <div hidden id="S:n">
 * y lo pasa a su lugar un rato después (hasta ~300 ms, el $RC/$RV de react-dom): en ese lapso la misma tarjeta
 * está dos veces en el DOM, una oculta, y el locator estricto fallaba (CI de main 2026-12-28, run 52356439000).
 */
const shown = (cards: Locator) => cards.filter({ visible: true });

async function noHorizontalScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

type Obj = { id: string; slug: string };

/** Un objeto Vehículos con un camión asociado a un contacto, y dos etiquetas del objeto. */
async function seed(request: APIRequestContext, tag: string) {
  const vehicles = await ok<Obj>(request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}`, primaryLabel: 'Plate' } }), 201);
  const truck = await ok<{ id: string }>(request.post(`/api/crm/objects/${vehicles.id}/records`, { data: { name: `Truck ${tag}` } }), 201);
  const contact = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: `Driver${tag}`, email: `driver-${tag}@example.com` } }), 201);
  await ok(request.post(`/api/crm/records/${truck.id}/links`, { data: { entity: 'contact', entityId: contact.id } }), 201);
  const label = (name: string) => ok<{ id: string }>(request.post('/api/crm/association-labels', { data: { pair: `object:${vehicles.id}`, name } }), 201);
  const owner = await label(`Owner ${tag}`);
  const driver = await label(`Driver ${tag}`);
  return { vehicles, truck, contact, owner: `custom:${owner.id}`, driver: `custom:${driver.id}` };
}

/** Marca exactamente `values` en el panel del botón y espera a que el servidor lo guarde (reintenta si la página no hidrató). */
async function pickLabels(page: Page, button: Locator, values: string[], saved: () => Promise<string[]>) {
  await expect(async () => {
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
    const pop = page.getByTestId('assoc-labels-pop');
    await expect(pop).toBeVisible({ timeout: 3_000 });
    for (const box of await pop.getByTestId('assoc-label-option').all()) {
      const want = values.includes((await box.getAttribute('data-value')) ?? '');
      if ((await box.isChecked()) === want) continue;
      await box.setChecked(want);
      await expect(box).toBeEnabled();
    }
    await expect.poll(async () => (await saved()).slice().sort(), { timeout: 5_000 }).toEqual(values.slice().sort());
  }).toPass({ timeout: 60_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('assoc-labels-pop')).toHaveCount(0);
}

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`etiquetas de asociación de un objeto propio a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('se crean en Ajustes, se eligen en la ficha del registro y se ven desde el contacto', async ({ page, request }) => {
      test.setTimeout(180_000);
      const tag = uid();
      const s = await seed(request, tag);
      const saved = async () => {
        const links = await ok<{ contacts: Array<{ id: string; labels: string[] }> }>(request.get(`/api/crm/records/${s.truck.id}/links`));
        return links.contacts.find((c) => c.id === s.contact.id)?.labels ?? [];
      };

      // Ajustes › Datos: una sección por objeto, donde se suma otra etiqueta.
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      const section = page.getByTestId(`assoc-labels-object-${s.vehicles.slug}`);
      await expect(section).toBeVisible(NAV);
      await expect(section.getByTestId('assoc-labels-row')).toHaveCount(2);
      await section.getByTestId(`assoc-labels-input-object-${s.vehicles.slug}`).fill(`Renter ${tag}`);
      await section.getByTestId(`assoc-labels-input-object-${s.vehicles.slug}`).press('Enter');
      await expect(section.getByTestId('assoc-labels-row')).toHaveCount(3, NAV);
      await noHorizontalScroll(page);

      // Ficha del registro: la tarjeta Contactos elige dos etiquetas.
      // A 390 la columna de asociados es la pestaña "related".
      await page.goto(`/en/app/crm/objects/${s.vehicles.slug}/${s.truck.id}${name === '390' ? '?tab=related' : ''}`, { waitUntil: 'networkidle' });
      const card = shown(page.locator('[data-card="object.contacts"]'));
      const button = card.getByTestId('assoc-labels-btn');
      await expect(button).toHaveAttribute('data-labels', '', NAV);
      await pickLabels(page, button, [s.owner, s.driver], saved);
      await expect(button).toBeFocused();
      await expect(button).toContainText(`Owner ${tag}`);
      await noHorizontalScroll(page);

      // Desde el contacto, la tarjeta del objeto muestra las mismas y se cambian ahí.
      await page.goto(`/en/app/crm/contacts/${s.contact.id}${name === '390' ? '?tab=related' : ''}`, { waitUntil: 'networkidle' });
      const fromContact = shown(page.getByTestId(`related-object-${s.vehicles.slug}`)).getByTestId('assoc-labels-btn');
      await expect(fromContact).toHaveAttribute('data-labels', `${s.owner} ${s.driver}`, NAV);
      await pickLabels(page, fromContact, [s.driver], saved);
      await noHorizontalScroll(page);

      // Borrar la etiqueta la saca del vínculo.
      expect((await request.delete(`/api/crm/association-labels?id=${s.driver.slice('custom:'.length)}`)).status()).toBe(204);
      expect(await saved()).toEqual([]);
    });
  });
}

test('las etiquetas de un registro se leen en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const s = await seed(request, tag);
  await ok(request.patch(`/api/crm/records/${s.truck.id}/links`, { data: { entity: 'contact', entityId: s.contact.id, labels: [s.owner, s.driver] } }));
  const url = `/en/app/crm/objects/${s.vehicles.slug}/${s.truck.id}?tab=related`;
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
          const button = shown(page.locator('[data-card="object.contacts"]')).getByTestId('assoc-labels-btn');
          await expect(button).toHaveAttribute('data-labels', `${s.owner} ${s.driver}`, NAV);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`object-link-labels-${look}-${theme}-${vw}.png`) });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
