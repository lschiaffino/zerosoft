import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * CRM: un CSV de deals con fechas día primero (como en Argentina o Brasil). Una fila con 25/03/2026
 * deja claro el orden de la columna, así que 05/03/2026 entra como 5 de marzo, no como 3 de mayo.
 * Workspace propio. Datos inventados.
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
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `impdate-owner-${uid()}@crm-impdate-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'ImpDate', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

test('importar deals con fechas día primero', async ({ browser }) => {
  const ctx = await ownWorkspace(browser);
  const tag = uid();
  try {
    const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Imp ${tag}` } }));
    await ok(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Open' } }));

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
    await page.getByTestId('imp-entity').selectOption('deals');
    await page
      .getByTestId('imp-textarea')
      .fill(['Deal Name,Pipeline,Close Date', `March fifth ${tag},Imp ${tag},05/03/2026`, `March 25 ${tag},Imp ${tag},25/03/2026`].join('\n'));
    await page.getByTestId('imp-parse').click();
    await page.getByTestId('imp-next').click();
    await page.getByTestId('imp-run').click();
    await expect(page.getByTestId('imp-result')).toBeVisible({ timeout: 30_000 });

    const list = await ok<{ rows: Array<{ name: string; close_date: string | null }> }>(
      ctx.request.get(`/api/crm/deals?pipelineId=${pipeline.id}&q=${encodeURIComponent(tag)}`),
    );
    const dates = Object.fromEntries(list.rows.map((r) => [r.name, (r.close_date ?? '').slice(0, 10)]));
    expect(dates).toEqual({ [`March fifth ${tag}`]: '2026-03-05', [`March 25 ${tag}`]: '2026-03-25' });

    // 390 px: el resultado del import no deja scroll lateral.
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  } finally {
    await ctx.close();
  }
});
