import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { waitForHydrated } from './helpers/hydration';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: descuento de monto fijo y plazo en los line items (como "Unit discount" y "Term"
 * de HubSpot). Un plan mensual de 50 × 2 con plazo de 12 meses da 1.200; un descuento
 * fijo de 5 por unidad lo deja en 1.080 (y el amount del deal lo sigue). Pasar el
 * descuento a % reinterpreta el número (5%); vaciar el plazo vuelve a un período. Una
 * línea de pago único no tiene plazo. El quote lleva el descuento fijo y el plazo.
 * Después la ficha a 390 en los cinco aspectos (claro y oscuro alternados) y a 1280 en
 * oscuro, sin scroll lateral. Workspace propio; datos inventados.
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

test('descuento fijo y plazo en la línea: amount del deal, cambio de tipo, quote; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(360_000);
  const tag = uid();
  const email = `term-${tag}@crm-term-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Term', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });

  const plan = await ok<{ id: string }>(ctx.request.post('/api/crm/products', { data: { name: `Plan ${tag}`, price: 50, recurring: 'monthly' } }));
  const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Term ${tag}` } }));
  const stage = await ok<{ id: string }>(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Demo' } }));
  const deal = await ok<{ id: string }>(ctx.request.post('/api/crm/deals', { data: { name: `Deal ${tag}`, pipelineId: pipeline.id, stageId: stage.id } }));
  await ok(ctx.request.post(`/api/crm/deals/${deal.id}/line-items`, { data: { productId: plan.id, quantity: 2 } }));
  await ok(ctx.request.post(`/api/crm/deals/${deal.id}/line-items`, { data: { name: 'Setup', unitPrice: 300 } }));

  await page.goto(`/en/app/crm/deals/${deal.id}`, { waitUntil: 'domcontentloaded' });
  const rows = page.getByTestId('li-row');
  await expect(rows).toHaveCount(2, { timeout: 90_000 });
  const planRow = rows.first();
  const setupRow = rows.nth(1);
  // Pago único: sin plazo.
  await expect(setupRow.getByTestId('li-term-none')).toBeVisible();
  await expect(setupRow.getByTestId('li-term-months')).toHaveCount(0);

  // Plazo de 12 meses: 2 × 50 × 12.
  const term = planRow.getByTestId('li-term-months');
  await waitForHydrated(term);
  await term.fill('12');
  // La primera vez la ruta puede tardar (next dev compila): se espera la respuesta, no un tiempo fijo.
  const patched = page.waitForResponse((r) => r.url().includes('/line-items/') && r.request().method() === 'PATCH', { timeout: 150_000 });
  await term.press('Enter');
  expect((await patched).ok()).toBe(true);
  // El refresco de la ficha también compila la primera vez con next dev.
  await expect(rows.first().getByTestId('li-net')).toHaveAttribute('data-net', '1200', { timeout: 150_000 });

  // Descuento fijo de 5 por unidad (y por mes): 1200 − 2 × 5 × 12.
  await rows.first().getByTestId('li-discount-mode').selectOption('amount');
  const disc = rows.first().getByTestId('li-discount');
  await disc.fill('5');
  await disc.press('Enter');
  await expect(rows.first().getByTestId('li-net')).toHaveAttribute('data-net', '1080', { timeout: 60_000 });
  await expect(rows.first().getByTestId('li-discount-mode')).toHaveValue('amount');
  const amount = async () => (await ok<{ deal: { amount: number } }>(page.request.get(`/api/crm/deals/${deal.id}`))).deal.amount;
  await expect.poll(amount).toBe(1380);

  // El quote (lo ve el cliente) lleva el descuento fijo y el plazo.
  const quote = await ok<{ items: string }>(page.request.post('/api/crm/quotes', { data: { dealId: deal.id, title: `Q ${tag}` } }));
  const items = (typeof quote.items === 'string' ? JSON.parse(quote.items) : quote.items) as Array<{ discount_amount?: number; term_months?: number | null; net: number }>;
  expect(items[0]).toMatchObject({ discount_amount: 5, term_months: 12, net: 1080 });

  // Pasar a %: el 5 queda como 5% (1200 − 60).
  await rows.first().getByTestId('li-discount-mode').selectOption('pct');
  await expect(rows.first().getByTestId('li-net')).toHaveAttribute('data-net', '1140', { timeout: 60_000 });
  // Vaciar el plazo vuelve a un mes: 100 − 5%.
  await rows.first().getByTestId('li-term-months').fill('');
  await rows.first().getByTestId('li-term-months').press('Enter');
  await expect(rows.first().getByTestId('li-net')).toHaveAttribute('data-net', '95', { timeout: 60_000 });
  // Para las capturas: plazo de 12 y descuento fijo otra vez.
  await ok(page.request.patch(`/api/crm/deals/${deal.id}/line-items/${await rows.first().getAttribute('data-id')}`, { data: { termMonths: 12, discountAmount: 5, discountPct: 0 } }));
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
      const row = p.getByTestId('li-row').first();
      await row.scrollIntoViewIfNeeded();
      await expect(row.getByTestId('li-discount-mode')).toBeVisible();
      await expect(row.getByTestId('li-term-months')).toHaveValue('12');
      await check(p, `crm line term ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await c.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
