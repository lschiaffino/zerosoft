import { expect, test } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Deals en tabla: arriba de la tabla salen la cantidad, el monto total, el
 * ponderado y lo ganado de todo lo filtrado (como en el board), y cambian con
 * la búsqueda. Un workspace propio; datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

test('la tabla de deals muestra los totales de lo filtrado', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const tag = uid();
  const email = `totals-${tag}@crm-totals-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Totals', locale: 'en', apps: ['crm'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  const p = (await ok<{ id: string }>(r.post('/api/crm/pipelines', { data: { name: `Totals ${tag}` } }))).id;
  const s = await ok<{ id: string }>(r.post(`/api/crm/pipelines/${p}/stages`, { data: { name: 'Proposal', probability: 50 } }));
  await ok(r.post('/api/crm/deals', { data: { name: `Alpha ${tag}`, pipelineId: p, stageId: s.id, amount: 1000, currency: 'USD' } }));
  await ok(r.post('/api/crm/deals', { data: { name: `Beta ${tag}`, pipelineId: p, stageId: s.id, amount: 300, currency: 'USD' } }));
  await setup.close();

  for (const [phone, theme] of [[false, 'light'], [true, 'dark']] as const) {
    const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    await setTheme(ctx, baseURL!, theme);
    const page = await ctx.newPage();
    await page.goto(`/en/app/crm/deals?pipeline=${p}&view=table`);
    const summary = page.getByTestId('deals-table-summary');
    // Por rol: mientras el server streamea, la misma tabla puede estar también en un <div hidden> (S:0).
    await expect(page.getByRole('checkbox', { name: `Beta ${tag}`, exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(summary).toContainText('2');
    await expect(page.getByTestId('deals-table-total')).toHaveText(/1,300/);
    await expect(summary).toContainText(/650/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    // Con una búsqueda, los totales son los de lo que queda.
    await page.goto(`/en/app/crm/deals?pipeline=${p}&view=table&q=${encodeURIComponent(`Alpha ${tag}`)}`);
    await expect(page.getByRole('checkbox', { name: `Beta ${tag}`, exact: true })).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId('deals-table-total')).toHaveText(/1,000/);
    await expect(summary).toContainText(/500/);
    await ctx.close();
  }

  // Los cinco aspectos: la franja se ve y no corre la página de costado a 390.
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const page = await ctx.newPage();
  for (const look of LOOKS) {
    await ok(ctx.request.put('/api/profile/look', { data: { look } }));
    await page.goto(`/en/app/crm/deals?pipeline=${p}&view=table`);
    await expect(page.locator('html')).toHaveAttribute('data-look', look);
    await expect(page.getByTestId('deals-table-total')).toHaveText(/1,300/, { timeout: 60_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
  await ctx.close();
});
