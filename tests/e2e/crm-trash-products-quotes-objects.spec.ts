import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: los productos, las cotizaciones y los registros de objetos propios
 * borrados van a la papelera (como en HubSpot). Un producto se borra desde el
 * catálogo, la cotización y el registro por la API; cada uno aparece en su
 * pestaña de la papelera, se restaura y el aviso abre lo restaurado. Después,
 * la papelera con los tres tipos pasa la auditoría en los cinco aspectos, en
 * claro y oscuro, a 1280 y 390. Un workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

/** Un producto, una cotización y un registro de objeto propio, recién creados. */
async function seed(ctx: BrowserContext, tag: string) {
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Bin', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const product = await ok<{ id: string }>(ctx.request.post('/api/crm/products', { data: { name: `Pro plan ${tag}`, price: 50 } }));
  const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Bin ${tag}` } }));
  const stage = await ok<{ id: string }>(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Open' } }));
  const deal = await ok<{ id: string }>(ctx.request.post('/api/crm/deals', { data: { name: `Deal ${tag}`, pipelineId: pipeline.id, stageId: stage.id, amount: 100 } }));
  await ok(ctx.request.post(`/api/crm/deals/${deal.id}/line-items`, { data: { productId: product.id, quantity: 2 } }));
  const quote = await ok<{ id: string }>(ctx.request.post('/api/crm/quotes', { data: { dealId: deal.id, title: `Proposal ${tag}` } }));
  const object = await ok<{ id: string; slug: string }>(ctx.request.post('/api/crm/objects', { data: { singular: 'Vehicle', plural: 'Vehicles' } }));
  const record = await ok<{ id: string }>(ctx.request.post(`/api/crm/objects/${object.id}/records`, { data: { name: `Truck ${tag}` } }));
  return { product, deal, quote, object, record };
}

/** Restaura la fila de la papelera y sigue el enlace del aviso. */
async function restoreAndOpen(page: Page, entity: string, tag: string, url: RegExp) {
  await page.goto(`/en/app/crm/trash?entity=${entity}&q=${encodeURIComponent(tag)}`, { waitUntil: 'networkidle' });
  const row = page.locator(`[data-testid="trash-row"][data-entity="${entity}"]`);
  await expect(row).toHaveCount(1, NAV);
  await row.getByTestId('trash-restore').click();
  await expect(page.getByRole('status')).toBeVisible(NAV);
  await expect(row).toHaveCount(0, NAV);
  await page.getByRole('status').getByRole('link').click();
  await page.waitForURL(url, NAV);
}

test('productos, cotizaciones y registros de objetos propios van a la papelera y vuelven', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const tag = uid();
  const ctx = await contextFor(browser, baseURL!, `bin-${tag}@crm-bin-e2e.test`, false, 'light');
  try {
    const s = await seed(ctx, tag);
    const page = await ctx.newPage();

    // Producto: se borra desde el catálogo (la confirmación dice que va a la papelera).
    await page.goto('/en/app/crm/products', { waitUntil: 'networkidle' });
    const row = page.locator(`[data-testid="product-row"][data-id="${s.product.id}"]`);
    // En dev, un clic antes de hidratar se pierde: se reintenta hasta que aparece la confirmación.
    await expect(async () => {
      await row.getByTestId('product-delete').click();
      await expect(row.getByTestId('product-delete-confirm')).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await Promise.all([
      // Bajo next dev la primera escritura puede compilar de más: margen amplio para la respuesta.
      page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().includes(`/api/crm/products/${s.product.id}`), { timeout: 120_000 }),
      row.getByTestId('product-delete-confirm').click(),
    ]);
    await expect(row).toHaveCount(0, NAV);
    const items = await ok<{ items: Array<{ product_id: string | null }> }>(ctx.request.get(`/api/crm/deals/${s.deal.id}/line-items`));
    expect(items.items[0].product_id).toBeNull();
    await restoreAndOpen(page, 'product', tag, /\/app\/crm\/products\?q=/);
    await expect(page.locator(`[data-testid="product-row"][data-id="${s.product.id}"]`)).toBeVisible(NAV);
    const back = await ok<{ items: Array<{ product_id: string | null }> }>(ctx.request.get(`/api/crm/deals/${s.deal.id}/line-items`));
    expect(back.items[0].product_id).toBe(s.product.id);

    // Cotización.
    expect((await ctx.request.delete(`/api/crm/quotes/${s.quote.id}`)).status()).toBe(204);
    expect((await ctx.request.get(`/api/crm/quotes/${s.quote.id}`)).status()).toBe(404);
    await restoreAndOpen(page, 'quote', tag, new RegExp(`/app/crm/quotes/${s.quote.id}`));
    expect((await ctx.request.get(`/api/crm/quotes/${s.quote.id}`)).ok()).toBe(true);

    // Registro de objeto propio: el aviso abre su ficha en el objeto.
    expect((await ctx.request.delete(`/api/crm/records/${s.record.id}`)).status()).toBe(204);
    expect((await ctx.request.get(`/api/crm/records/${s.record.id}`)).status()).toBe(404);
    await restoreAndOpen(page, 'object_record', tag, new RegExp(`/app/crm/objects/${s.object.slug}/${s.record.id}`));
    expect((await ctx.request.get(`/api/crm/records/${s.record.id}`)).ok()).toBe(true);
  } finally {
    await ctx.close();
  }
});

test('la papelera con productos, cotizaciones y objetos propios en los cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  const tag = uid();
  const email = `bin-looks-${tag}@crm-bin-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  const errors: string[] = [];
  try {
    const s = await seed(ctx, tag);
    await ok(ctx.request.delete(`/api/crm/products/${s.product.id}`));
    await ok(ctx.request.delete(`/api/crm/quotes/${s.quote.id}`));
    await ok(ctx.request.delete(`/api/crm/records/${s.record.id}`));
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        for (const phone of [false, true]) {
          const c = await contextFor(browser, baseURL!, email, phone, theme);
          try {
            await ok(c.request.put('/api/profile/look', { data: { look } }));
            const p = await c.newPage();
            p.on('pageerror', (e) => errors.push(`${p.url()} pageerror ${e.message}`));
            p.on('response', (r) => {
              if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
            });
            await p.goto('/en/app/crm/trash', { waitUntil: 'networkidle' });
            await expect(p.locator('html')).toHaveAttribute('data-look', look);
            await expect(p.getByTestId('trash-row')).toHaveCount(3, NAV);
            await settle(p);
            const label = `crm bin ${look} ${theme} ${phone ? 390 : 1280}`;
            if (process.env.E2E_SHOTS) await p.screenshot({ path: test.info().outputPath(`${label.replace(/ /g, '-')}.png`) });
            await check(p, label, { tap: phone });
          } finally {
            await c.close();
          }
        }
      }
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
