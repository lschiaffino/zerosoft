import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Shop: tarifas de envío por provincia o código postal. Se carga la zona desde
 * Ajustes › Envíos, se guarda y vuelve al recargar; en el checkout la tarifa
 * de la zona reemplaza a la del país cuando el código postal entra en ella.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function setup(request: APIRequestContext) {
  await ok(request.put('/api/shop/payments', { data: { manual: { enabled: true, label: 'Transfer', instructions: 'Bank 123' } } }));
  await ok(request.patch('/api/shop/store', { data: { published: true } }));
  const { store } = await ok<{ store: { handle: string } }>(request.get('/api/shop/store'));
  return store.handle;
}

test('envío por zona: se carga en Ajustes y el checkout cobra la tarifa del código postal', async ({ page, request }) => {
  test.setTimeout(180_000);
  const handle = await setup(request);
  const general = `Country ${uid()}`;
  const zone = `Patagonia ${uid()}`;
  await ok(request.put('/api/shop/shipping', { data: { rates: [{ name: general, kind: 'flat', countries: ['AR'], priceCents: 500 }] } }));
  const { product } = await ok<{ product: { handle: string } }>(
    request.post('/api/shop/products', { data: { title: `Mate ${uid()}`, status: 'active', requiresShipping: true, variants: [{ options: [], priceCents: 1000, initialStock: 10, weightGrams: 100 }] } }),
  );

  // 1. La zona se carga desde Ajustes › Envíos.
  await page.goto('/en/app/shop/settings?tab=shipping', { waitUntil: 'networkidle' });
  const before = await page.getByTestId('shop-rate-postal').count();
  await page.getByTestId('shop-add-rate').click();
  const added = page.locator('fieldset.shop-rate').last();
  await added.getByRole('textbox').first().fill(zone);
  await added.locator('input[inputmode="decimal"]').first().fill('9');
  await added.locator('input.data').first().fill('AR');
  await added.getByTestId('shop-rate-regions').fill('Santa Cruz, Tierra del Fuego');
  await added.getByTestId('shop-rate-postal').fill('9000-9499, Z94');
  await page.getByTestId('shop-save-shipping').click();
  await expect.poll(async () => (await ok<{ rates: Array<{ name: string; postalCodes: string[]; regions: string[] }> }>(request.get('/api/shop/shipping'))).rates.find((r) => r.name === zone)).toMatchObject({
    regions: ['Santa Cruz', 'Tierra del Fuego'],
    postalCodes: ['9000-9499', 'Z94'],
  });

  // Al recargar, la zona sigue ahí.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('shop-rate-postal')).toHaveCount(before + 1);
  await expect(page.getByTestId('shop-rate-postal').last()).toHaveValue('9000-9499, Z94');

  // 2. En el checkout: fuera de la zona, la tarifa del país; dentro, solo la de la zona.
  await page.goto(`/store/${handle}/products/${product.handle}`, { waitUntil: 'networkidle' });
  await page.getByTestId('sf-add-to-cart').click();
  await page.goto(`/store/${handle}/checkout`, { waitUntil: 'networkidle' });
  await page.locator('select[autocomplete="country"]').selectOption('AR');
  await page.locator('input[name="postalCode"]').fill('5000');
  await expect(page.getByRole('radio', { name: new RegExp(general) })).toBeVisible();
  await expect(page.getByRole('radio', { name: new RegExp(zone) })).toHaveCount(0);
  await page.locator('input[name="postalCode"]').fill('Z9400ABC');
  await expect(page.getByRole('radio', { name: new RegExp(zone) })).toBeChecked();
  await expect(page.getByRole('radio', { name: new RegExp(general) })).toHaveCount(0);
  await expect(page.getByTestId('sf-total')).toContainText('19');

  await ok(request.put('/api/shop/shipping', { data: { rates: [] } }));
});
