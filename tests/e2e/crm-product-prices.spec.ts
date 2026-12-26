import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { waitForHydrated } from './helpers/hydration';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: precio de un producto en otras monedas (como los precios por moneda de
 * HubSpot). Un admin crea un producto en USD con un precio en EUR desde el
 * modal (agrega y quita filas; Esc cierra), el catálogo lo muestra debajo del
 * principal, al editar vuelve cargado, y un deal en EUR usa ese precio al
 * sumar el producto (el selector ya lo muestra en EUR). Después el modal con
 * dos monedas en los cinco aspectos a 390 (claro y oscuro alternados) y a
 * 1280 en oscuro, sin scroll lateral. Workspace propio; datos inventados.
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

test('precios por moneda: crear con EUR, verlo en el catálogo, editar, usarlo en un deal en EUR; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const email = `pprice-${tag}@crm-pprice-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Prices', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });

  await page.goto('/en/app/crm/products', { waitUntil: 'domcontentloaded' });
  const create = page.getByTestId('crm-quick-product');
  await waitForHydrated(create);

  // Esc cierra el modal.
  await create.click();
  await expect(page.getByTestId('product-name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('product-name')).toHaveCount(0);

  await create.click();
  await page.getByTestId('product-name').fill(`Pro ${tag}`);
  await page.getByTestId('product-price').fill('100');
  const prices = page.getByTestId('product-prices');
  await expect(prices.getByTestId('product-extra-row')).toHaveCount(0);
  // Agregar dos filas, quitar una: queda una, con el foco en su monto.
  await prices.getByTestId('product-extra-add').click();
  await expect(prices.getByTestId('product-extra-price').last()).toBeFocused();
  await prices.getByTestId('product-extra-add').click();
  await expect(prices.getByTestId('product-extra-row')).toHaveCount(2);
  await prices.getByTestId('product-extra-remove').last().click();
  await expect(prices.getByTestId('product-extra-row')).toHaveCount(1);
  await prices.getByTestId('product-extra-currency').selectOption('EUR');
  await prices.getByTestId('product-extra-price').fill('70');
  const created = page.waitForResponse((r) => r.url().endsWith('/api/crm/products') && r.request().method() === 'POST', { timeout: 90_000 });
  await page.getByTestId('product-price').press('Enter');
  const pro = (await (await created).json()) as { id: string; currency: string; prices: Record<string, number> };
  expect(pro.currency).toBe('USD');
  expect(pro.prices).toEqual({ EUR: 70 });

  // El catálogo muestra el precio en EUR debajo del principal.
  const row = page.locator(`[data-testid="product-row"][data-id="${pro.id}"]`);
  await expect(row).toBeVisible({ timeout: 60_000 });
  await expect(row.getByTestId('product-other-prices')).toBeVisible();

  // Al editar vuelve cargado.
  await row.getByRole('button', { name: `Pro ${tag}` }).click();
  await expect(page.getByTestId('product-prices').getByTestId('product-extra-currency')).toHaveValue('EUR');
  await expect(page.getByTestId('product-prices').getByTestId('product-extra-price')).toHaveValue('70');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('product-prices')).toHaveCount(0);

  // Un deal en EUR usa el precio cargado.
  const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Prices ${tag}` } }));
  const stage = await ok<{ id: string }>(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Demo' } }));
  const deal = await ok<{ id: string }>(
    ctx.request.post('/api/crm/deals', { data: { name: `Deal ${tag}`, pipelineId: pipeline.id, stageId: stage.id, currency: 'EUR' } }),
  );
  await page.goto(`/en/app/crm/deals/${deal.id}`, { waitUntil: 'domcontentloaded' });
  const add = page.getByTestId('li-add-product');
  await waitForHydrated(add);
  const added = page.waitForResponse((r) => r.url().endsWith(`/api/crm/deals/${deal.id}/line-items`) && r.request().method() === 'POST', { timeout: 90_000 });
  await add.selectOption(pro.id);
  const line = (await (await added).json()) as { unit_price: number };
  expect(line.unit_price).toBe(70);
  await expect(page.getByTestId('li-row')).toHaveCount(1, { timeout: 90_000 });
  await expect(page.getByTestId('li-unit-price')).toHaveValue('70');

  // Dos monedas, para ver el modal con filas en los cinco aspectos.
  await ok(ctx.request.patch(`/api/crm/products/${pro.id}`, { data: { prices: { EUR: 70, BRL: 480 } } }));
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
      await p.goto('/en/app/crm/products', { waitUntil: 'domcontentloaded' });
      await settle(p);
      await expect(p.locator('html')).toHaveAttribute('data-look', look);
      await check(p, `crm products prices ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
      const r = p.locator(`[data-testid="product-row"][data-id="${pro.id}"]`);
      await waitForHydrated(r.getByRole('button', { name: `Pro ${tag}` }));
      await r.getByRole('button', { name: `Pro ${tag}` }).click();
      await expect(p.getByTestId('product-prices').getByTestId('product-extra-row')).toHaveCount(2);
      await settle(p);
      await check(p, `crm product modal prices ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
      // Esc cierra el modal.
      await p.keyboard.press('Escape');
      await expect(p.getByTestId('product-prices')).toHaveCount(0);
    } finally {
      await c.close();
    }
  }

  await ctx.close();
  expect(errors, errors.join('\n')).toEqual([]);
});
