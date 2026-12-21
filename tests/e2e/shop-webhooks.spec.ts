import { expect, test } from '@playwright/test';

/**
 * Shop en los webhooks salientes: el grupo Shop aparece en Ajustes › API y
 * webhooks, se elige un evento y un pedido de la tienda deja su entrega en el
 * log del webhook, con el pedido en el cuerpo.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

test('webhook con eventos de Shop: se crea desde Ajustes y un pedido deja su entrega', async ({ page, request }) => {
  test.setTimeout(180_000);
  const url = `https://127.0.0.1/zs-shop-${uid()}`;

  await page.goto('/en/app/settings/api', { waitUntil: 'networkidle' });
  await page.locator('#st-hook-url').fill(url);
  const group = page.locator('.st-event-group').filter({ has: page.locator('input[value="shop.order.created"]') });
  await group.locator('input[value="shop.order.created"]').check();
  await expect(group.locator('input[type="checkbox"]:checked')).toHaveCount(1);
  await page.getByTestId('webhook-create').click();

  const findHook = async () => (await ok<{ rows: Array<{ id: string; url: string; events: string[] }> }>(request.get('/api/webhooks'))).rows.find((w) => w.url === url);
  await expect.poll(async () => (await findHook())?.events).toEqual(['shop.order.created']);
  const hook = (await findHook())!;

  // Un pedido de la tienda: la entrega queda en el log con el pedido.
  await ok(request.put('/api/shop/payments', { data: { manual: { enabled: true, label: 'Transfer', instructions: 'Bank 123' } } }));
  await ok(request.patch('/api/shop/store', { data: { published: true } }));
  const { store } = await ok<{ store: { handle: string } }>(request.get('/api/shop/store'));
  const { product } = await ok<{ product: { variants: Array<{ id: string }> } }>(
    request.post('/api/shop/products', { data: { title: `Mate ${uid()}`, status: 'active', requiresShipping: false, variants: [{ options: [], priceCents: 1000, initialStock: 50 }] } }),
  );
  const email = `hook-${uid()}@example.com`;
  await ok(request.post(`/api/shop/public/${store.handle}/checkout`, { data: { email, lines: [{ variantId: product.variants[0].id, quantity: 1 }], paymentMethod: 'manual' } }));

  await expect
    .poll(async () => {
      const { rows } = await ok<{ rows: Array<{ event: string; payload: string }> }>(request.get(`/api/webhooks/${hook.id}/deliveries`));
      return rows.map((r) => ({ event: r.event, email: (JSON.parse(r.payload) as { data?: { order?: { email?: string } } }).data?.order?.email }));
    })
    .toEqual([{ event: 'shop.order.created', email }]);

  expect((await request.delete(`/api/webhooks/${hook.id}`)).ok()).toBe(true);
});
