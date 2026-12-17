import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: los line items de la ficha del deal (costo, margen, descuento en % y en monto,
 * plazo) y el catálogo de productos en los cinco aspectos, claro y oscuro, a 1280 y 390:
 * sin scroll lateral, sin cortes y con objetivos de toque cómodos en el teléfono.
 * Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// Capturas: LOOKS_SHOTS local; en CI quedan en test-results (artefacto del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/line-items-shots' : '');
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

test('line items y catálogo en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `lilooks-${tag}@crm-li-looks-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Looks', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const long = await ok<{ id: string }>(
    setup.request.post('/api/crm/products', {
      data: { name: `Enterprise platform license with priority support and onboarding ${tag}`, sku: 'ENT-PLAT-LIC-2026-ANNUAL-EXTENDED', price: 125000, unitCost: 48250.5, recurring: 'yearly', taxPct: 21 },
    }),
  );
  const short = await ok<{ id: string }>(setup.request.post('/api/crm/products', { data: { name: `Setup ${tag}`, sku: 'SET-1', price: 900, unitCost: 300 } }));
  const pipeline = await ok<{ id: string }>(setup.request.post('/api/crm/pipelines', { data: { name: `Looks ${tag}` } }));
  const stage = await ok<{ id: string }>(setup.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Demo' } }));
  const deal = await ok<{ id: string }>(setup.request.post('/api/crm/deals', { data: { name: `Deal ${tag}`, pipelineId: pipeline.id, stageId: stage.id } }));
  await ok(setup.request.post(`/api/crm/deals/${deal.id}/line-items`, { data: { productId: long.id, quantity: 3, discountPct: 12.5, termMonths: 24 } }));
  await ok(setup.request.post(`/api/crm/deals/${deal.id}/line-items`, { data: { productId: short.id, quantity: 1, discountAmount: 150 } }));
  await setup.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        const label = `line-items ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/deals/${deal.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const panel = p.locator('.li-panel');
        await expect(p.getByTestId('li-row')).toHaveCount(2, { timeout: 90_000 });
        // La primera línea al centro: el panel es más alto que el teléfono y, centrado, el × de la
        // primera línea quedaba pegado a la banda de arriba (no es así como se usa).
        await p.getByTestId('li-row').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await panel.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        // En el teléfono, la pantalla tal cual (la captura de un elemento más alto que la vista se cose con la banda encima).
        if (SHOTS) await (phone ? p : panel).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });

        const plabel = `products ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto('/en/app/crm/products', { waitUntil: 'domcontentloaded' });
        await expect(p.getByTestId('product-row').filter({ hasText: tag })).toHaveCount(2, { timeout: 60_000 });
        await settle(p);
        await check(p, plabel, { tap: phone });
        if (SHOTS) await p.screenshot({ path: `${SHOTS}/${plabel.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
});
