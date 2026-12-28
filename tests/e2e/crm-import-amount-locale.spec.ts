import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * CRM: un CSV de deals escrito en Argentina o Brasil trae "1.500" para mil quinientos. En un
 * workspace con moneda base ARS el monto llega como 1500 (no 1,5); una fila en USD sigue leyendo
 * el punto como decimal. Workspace propio (cambia la moneda base). Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `impamt-owner-${uid()}@crm-impamt-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'ImpAmt', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

test('importar deals con punto de miles en un workspace en pesos', async ({ browser }) => {
  const ctx = await ownWorkspace(browser);
  const tag = uid();
  try {
    await ok(ctx.request.patch('/api/crm/settings', { data: { baseCurrency: 'ARS' } }));
    const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Imp ${tag}` } }));
    await ok(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Open' } }));

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
    await page.getByTestId('imp-entity').selectOption('deals');
    await page
      .getByTestId('imp-textarea')
      .fill(['Deal Name,Pipeline,Amount,Currency', `Pesos ${tag},Imp ${tag},1.500,`, `Reales ${tag},Imp ${tag},R$ 3.200,BRL`, `Dollars ${tag},Imp ${tag},1.500,USD`].join('\n'));
    await page.getByTestId('imp-parse').click();
    await page.getByTestId('imp-next').click();
    await page.getByTestId('imp-run').click();
    await expect(page.getByTestId('imp-result')).toBeVisible({ timeout: 30_000 });

    const list = await ok<{ rows: Array<{ name: string; amount: number; currency: string | null }> }>(
      ctx.request.get(`/api/crm/deals?pipelineId=${pipeline.id}&q=${encodeURIComponent(tag)}`),
    );
    const amounts = Object.fromEntries(list.rows.map((r) => [r.name, r.amount]));
    expect(amounts).toEqual({ [`Pesos ${tag}`]: 1500, [`Reales ${tag}`]: 3200, [`Dollars ${tag}`]: 1.5 });

    // 390 px: el resultado del import no deja scroll lateral.
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  } finally {
    await ctx.close();
  }
});
