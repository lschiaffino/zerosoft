import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { waitForHydrated } from './helpers/hydration';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: costo unitario y margen (como "Unit cost" y "Margin" de HubSpot).
 * Un admin carga un producto con costo desde el catálogo y ve su margen en la
 * tabla; lo suma a un deal, la línea trae el costo y el margen, y el deal
 * muestra el margen de sus líneas. Una línea custom sin costo no cuenta;
 * vaciar el costo la saca del margen. El quote no lleva el costo. Después la
 * ficha en los cinco aspectos a 390 (claro y oscuro alternados) y el aspecto
 * por defecto a 1280 en oscuro, sin scroll lateral. Workspace propio; datos
 * inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

test('costo unitario: catálogo, línea del deal, margen del deal, vaciar y quote; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  const tag = uid();
  const email = `cost-${tag}@crm-cost-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Cost', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });

  // Catálogo: nuevo producto con precio 250 y costo 150 → 40% de margen.
  await page.goto('/en/app/crm/products', { waitUntil: 'domcontentloaded' });
  const create = page.getByTestId('crm-quick-product');
  await waitForHydrated(create);
  await create.click();
  await page.getByTestId('product-name').fill(`Seat ${tag}`);
  await page.getByTestId('product-price').fill('250');
  await page.getByTestId('product-unit-cost').fill('150');
  // La primera vez la ruta puede tardar (next dev compila): se espera la respuesta, no un tiempo fijo.
  const created = page.waitForResponse((r) => r.url().endsWith('/api/crm/products') && r.request().method() === 'POST', { timeout: 90_000 });
  await page.getByTestId('product-unit-cost').press('Enter');
  expect((await created).ok()).toBe(true);
  const productRow = page.getByTestId('product-row').filter({ has: page.locator('.prod-name', { hasText: `Seat ${tag}` }) });
  await expect(productRow.getByTestId('product-margin')).toHaveAttribute('data-pct', '40', { timeout: 60_000 });
  const productId = await productRow.getAttribute('data-id');
  expect(productId).toBeTruthy();

  // El deal: se suma el producto (2 unidades) desde el selector de la ficha.
  const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Cost ${tag}` } }));
  const stage = await ok<{ id: string }>(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Demo' } }));
  const deal = await ok<{ id: string }>(ctx.request.post('/api/crm/deals', { data: { name: `Deal ${tag}`, pipelineId: pipeline.id, stageId: stage.id } }));
  await page.goto(`/en/app/crm/deals/${deal.id}`, { waitUntil: 'domcontentloaded' });
  const add = page.getByTestId('li-add-product');
  await waitForHydrated(add);
  await add.selectOption(productId!);
  const rows = page.getByTestId('li-row');
  await expect(rows).toHaveCount(1, { timeout: 90_000 });
  await expect(rows.first().getByTestId('li-unit-cost')).toHaveValue('150');
  // Cantidad 2: neto 500, costo 300, margen 200 (40%).
  await rows.first().getByTestId('li-quantity').fill('2');
  await rows.first().getByTestId('li-quantity').press('Enter');
  await expect(page.getByTestId('li-margin')).toHaveAttribute('data-margin', '200', { timeout: 90_000 });
  await expect(rows.first().getByTestId('li-line-margin')).toHaveAttribute('data-margin', '200');

  // Una línea custom sin costo no cuenta para el margen.
  await page.getByTestId('li-add-custom').click();
  await page.getByTestId('li-custom-name').fill('Setup');
  await page.getByTestId('li-custom-add').click();
  await expect(rows).toHaveCount(2, { timeout: 30_000 });
  await expect(page.getByTestId('li-margin')).toHaveAttribute('data-margin', '200');
  await expect(rows.nth(1).getByTestId('li-line-margin')).toHaveCount(0);

  // Costo a mano en la custom (40 sobre 0 de precio: margen negativo) y vaciarlo la saca otra vez.
  const customCost = rows.nth(1).getByTestId('li-unit-cost');
  await customCost.fill('40');
  await customCost.press('Enter');
  await expect(page.getByTestId('li-margin')).toHaveAttribute('data-margin', '160', { timeout: 30_000 });
  await rows.nth(1).getByTestId('li-unit-cost').fill('');
  await rows.nth(1).getByTestId('li-unit-cost').press('Enter');
  await expect(page.getByTestId('li-margin')).toHaveAttribute('data-margin', '200', { timeout: 30_000 });

  // El quote (lo ve el cliente) no lleva el costo.
  const quote = await ok<{ items: string }>(ctx.request.post('/api/crm/quotes', { data: { dealId: deal.id, title: `Q ${tag}` } }));
  expect(JSON.stringify(quote)).not.toMatch(/unit_cost|"margin"/);
  await ctx.close();

  // La ficha en los cinco aspectos.
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  for (const { look, theme, phone } of combos) {
    const c = await contextFor(browser, baseURL!, email, phone, theme);
    try {
      await ok(c.request.put('/api/profile/look', { data: { look } }));
      const p = await c.newPage();
      p.on('pageerror', (e) => errors.push(`${look} pageerror ${e.message}`));
      await p.goto(`/en/app/crm/deals/${deal.id}`, { waitUntil: 'domcontentloaded' });
      await settle(p);
      await expect(p.locator('html')).toHaveAttribute('data-look', look);
      await p.getByTestId('li-margin').scrollIntoViewIfNeeded();
      await expect(p.getByTestId('li-margin')).toBeVisible();
      await check(p, `crm unit cost ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
      await p.goto('/en/app/crm/products', { waitUntil: 'domcontentloaded' });
      await settle(p);
      await check(p, `crm products ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await c.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
