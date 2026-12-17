import { expect, test, type APIResponse, type Browser, type Locator, type Page } from '@playwright/test';
import { PHONE, setTheme, settle } from './responsive-audit';

/**
 * CRM: los line items en la columna del medio de la ficha del deal y el catálogo de
 * productos en el teléfono no cortan columnas. Con un nombre y un SKU largos:
 * - la tabla de line items no scrollea de costado (cada línea pasa a tarjeta) y el
 *   margen de la línea queda entero dentro del panel, a 1280 y a 390;
 * - en el catálogo, a 1280 se ven impuesto, estado y acciones; a 390, las acciones
 *   de cada producto entran en la pantalla y el botón "nuevo" contiene su texto.
 * Workspace propio; datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean) {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, phone ? 'dark' : 'light');
  return ctx;
}

async function noInnerScroll(loc: Locator) {
  const [scroll, client] = await loc.evaluate((el) => [el.scrollWidth, el.clientWidth]);
  expect(scroll, 'sin scroll de costado').toBeLessThanOrEqual(client + 1);
}

/** El borde derecho de `inner` no pasa el de `outer` (un locator) o el de la pantalla. */
async function inside(inner: Locator, outer: Locator | null, page: Page) {
  const a = await inner.boundingBox();
  expect(a).toBeTruthy();
  const box = outer ? await outer.boundingBox() : null;
  const right = box ? box.x + box.width : page.viewportSize()!.width;
  expect(a!.x + a!.width).toBeLessThanOrEqual(right + 1);
}

test('line items y catálogo sin columnas cortadas, a 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const tag = uid();
  const email = `fit-${tag}@crm-fit-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false);
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Fit', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const product = await ok<{ id: string }>(
    setup.request.post('/api/crm/products', {
      data: { name: `Enterprise platform license with priority support and onboarding ${tag}`, sku: 'ENT-PLAT-LIC-2026-ANNUAL-EXTENDED', price: 125000, unitCost: 48250.5, recurring: 'yearly', taxPct: 21 },
    }),
  );
  const pipeline = await ok<{ id: string }>(setup.request.post('/api/crm/pipelines', { data: { name: `Fit ${tag}` } }));
  const stage = await ok<{ id: string }>(setup.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Demo' } }));
  const deal = await ok<{ id: string }>(setup.request.post('/api/crm/deals', { data: { name: `Deal ${tag}`, pipelineId: pipeline.id, stageId: stage.id } }));
  await ok(setup.request.post(`/api/crm/deals/${deal.id}/line-items`, { data: { productId: product.id, quantity: 3, discountPct: 12.5 } }));
  await setup.close();

  for (const phone of [false, true]) {
    const ctx = await contextFor(browser, baseURL!, email, phone);
    const page = await ctx.newPage();
    await page.goto(`/en/app/crm/deals/${deal.id}`, { waitUntil: 'domcontentloaded' });
    await settle(page);
    const panel = page.locator('.li-panel');
    const row = page.getByTestId('li-row').first();
    await expect(row).toBeVisible({ timeout: 90_000 });
    await noInnerScroll(page.locator('.li-table-wrap'));
    // Cada cifra se ve con su rótulo y el margen de la línea no se sale del panel.
    await expect(row.getByTestId('li-unit-cost')).toBeVisible();
    await inside(row.getByTestId('li-line-margin'), panel, page);
    await inside(row.getByTestId('li-tax-pct'), panel, page);

    await page.goto('/en/app/crm/products', { waitUntil: 'domcontentloaded' });
    await settle(page);
    const prow = page.getByTestId('product-row').filter({ hasText: tag });
    await expect(prow).toBeVisible({ timeout: 60_000 });
    // Las acciones del producto (archivar y borrar) quedan dentro de la pantalla.
    await inside(prow.locator('.prod-actions'), null, page);
    await noInnerScroll(page.locator('.table-wrap').filter({ has: prow }));
    // El texto del botón "nuevo producto" no se sale del botón.
    const btn = page.getByTestId('crm-quick-product');
    const [sw, cw] = await btn.evaluate((el) => [el.scrollWidth, el.clientWidth]);
    expect(sw).toBeLessThanOrEqual(cw + 1);
    await ctx.close();
  }
});
