import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * La ficha del ticket muestra y edita sus registros de objetos propios
 * asociados (una tarjeta por objeto, como en HubSpot), y la asociación se ve
 * desde la ficha del registro. Datos propios con un tag único, en un
 * workspace propio.
 */
ownWorkspace('crm-ticket-objects');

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

/** Un objeto (equipos) con dos registros y un ticket. */
async function seed(request: APIRequestContext, tag: string) {
  const assets = await ok<Obj>(request.post('/api/crm/objects', { data: { singular: `Asset ${tag}`, plural: `Assets ${tag}`, primaryLabel: 'Serial' } }), 201);
  const record = (name: string) => ok<{ id: string }>(request.post(`/api/crm/objects/${assets.id}/records`, { data: { name } }), 201);
  const printer = await record(`Printer ${tag}`);
  const router = await record(`Router ${tag}`);
  const ticket = await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Ticket ${tag}` } }), 201);
  return { assets, printer, router, ticket };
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
  test.describe(`registros de objetos propios en la ficha del ticket a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('desde el ticket se asocia y se quita un registro, y se ve desde el registro', async ({ page, request }) => {
      test.setTimeout(180_000);
      const tag = uid();
      const s = await seed(request, tag);
      const tab = name === '390' ? '?tab=related' : '';
      const right = page.getByTestId('record-right');

      await page.goto(`/en/app/crm/tickets/${s.ticket.id}${tab}`);
      await expect(page.getByRole('heading', { level: 1, name: `Ticket ${tag}` })).toBeVisible(NAV);
      const card = right.locator(`[data-card="ticket.object.${s.assets.slug}"]`).filter({ visible: true });
      await expect(card).toBeVisible();
      await associate(card, `Printer ${tag}`);
      await noHorizontalScroll(page);

      // Un segundo registro del mismo objeto, y el primero sigue.
      await associate(card, `Router ${tag}`);
      await expect(card.getByRole('link', { name: `Printer ${tag}`, exact: true })).toBeVisible();

      // La API y la ficha del registro ven el ticket.
      const links = await ok<{ tickets: Array<{ id: string }> }>(request.get(`/api/crm/records/${s.printer.id}/links`));
      expect(links.tickets.map((r) => r.id)).toEqual([s.ticket.id]);
      await page.goto(`/en/app/crm/objects/${s.assets.slug}/${s.printer.id}${tab}`);
      await expect(right.getByTestId('object-assoc-tickets').getByRole('link', { name: `Ticket ${tag}`, exact: true })).toBeVisible(NAV);

      // Quitar desde el ticket.
      await page.goto(`/en/app/crm/tickets/${s.ticket.id}${tab}`);
      await card.getByRole('button', { name: new RegExp(`Router ${tag}$`) }).click();
      await expect(card.getByRole('link', { name: `Router ${tag}`, exact: true })).toHaveCount(0, NAV);
      const after = await ok<{ tickets: Array<{ id: string }> }>(request.get(`/api/crm/records/${s.router.id}/links`));
      expect(after.tickets).toEqual([]);
    });
  });
}

test('la tarjeta de registros del ticket se lee en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const s = await seed(request, tag);
  // Uno asociado y otro libre: la tarjeta lista el asociado y ofrece "+ Add".
  await ok(request.post(`/api/crm/records/${s.printer.id}/links`, { data: { entity: 'ticket', entityId: s.ticket.id } }), 201);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, request);
        await setTheme(context, baseURL, theme);
        for (const vw of [1280, 390]) {
          await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
          await page.goto(`/en/app/crm/tickets/${s.ticket.id}${vw === 390 ? '?tab=related' : ''}`);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          // La tarjeta que se ve: al cargar, React deja un rato (hasta ~300 ms) la copia del streaming en un
          // <div hidden id="S:n"> antes de pasarla a su lugar, y el locator estricto encontraba dos (CI 2026-12-29).
          const card = page.getByTestId('record-right').locator(`[data-card="ticket.object.${s.assets.slug}"]`).filter({ visible: true });
          await expect(card.getByRole('link', { name: `Printer ${tag}`, exact: true })).toBeVisible(NAV);
          await card.scrollIntoViewIfNeeded();
          await noHorizontalScroll(page);
          const head = card.getByTestId('record-card-add');
          await ((await head.isVisible()) ? head : card.getByTestId('assoc-add')).click();
          await expect(card.getByTestId('assoc-picker')).toBeVisible();
          await page.screenshot({ path: test.info().outputPath(`ticket-objects-${look}-${theme}-${vw}.png`) });
          await page.keyboard.press('Escape');
          await expect(card.getByTestId('assoc-picker')).toHaveCount(0);
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
