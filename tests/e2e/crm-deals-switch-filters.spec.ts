import { expect, test } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Deals: pasar de board a tabla (y volver) o cambiar de pipeline conserva la
 * búsqueda y los filtros que la persona puso sin guardar, como Tickets y Leads.
 * Antes los links solo llevaban la vista guardada y el filtro se perdía.
 * Un workspace propio; datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

test('board ↔ tabla y otro pipeline conservan la búsqueda', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const tag = uid();
  const email = `switch-${tag}@crm-switch-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Switch', locale: 'en', apps: ['crm'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  const p1 = (await ok<{ id: string }>(r.post('/api/crm/pipelines', { data: { name: `One ${tag}` } }))).id;
  const p2 = (await ok<{ id: string }>(r.post('/api/crm/pipelines', { data: { name: `Two ${tag}` } }))).id;
  const s1 = await ok<{ id: string }>(r.post(`/api/crm/pipelines/${p1}/stages`, { data: { name: 'Qualified' } }));
  await ok(r.post(`/api/crm/pipelines/${p2}/stages`, { data: { name: 'Qualified' } }));
  await ok(r.post('/api/crm/deals', { data: { name: `Alpha ${tag}`, pipelineId: p1, stageId: s1.id, amount: 10 } }));
  await ok(r.post('/api/crm/deals', { data: { name: `Beta ${tag}`, pipelineId: p1, stageId: s1.id, amount: 20 } }));
  await setup.close();

  for (const [phone, theme] of [[false, 'light'], [true, 'dark']] as const) {
    const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    await setTheme(ctx, baseURL!, theme);
    const page = await ctx.newPage();
    await page.goto(`/en/app/crm/deals?pipeline=${p1}&q=${encodeURIComponent(`Alpha ${tag}`)}`);
    const board = page.locator('.kb-card');
    await expect(board.filter({ hasText: `Alpha ${tag}` })).toBeVisible();
    await expect(board.filter({ hasText: `Beta ${tag}` })).toHaveCount(0);

    // Board → tabla: la búsqueda sigue puesta y la tabla sale filtrada.
    const toggle = page.locator('nav.seg-toggle a');
    await toggle.nth(1).click();
    await expect(page).toHaveURL(/view=table/, { timeout: 30_000 });
    expect(new URL(page.url()).searchParams.get('q')).toBe(`Alpha ${tag}`);
    const rows = page.locator('tbody tr');
    await expect(rows.filter({ hasText: `Alpha ${tag}` })).toBeVisible();
    await expect(rows.filter({ hasText: `Beta ${tag}` })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    // Tabla → board: también.
    await toggle.nth(0).click();
    await expect(page).not.toHaveURL(/view=table/, { timeout: 30_000 });
    expect(new URL(page.url()).searchParams.get('q')).toBe(`Alpha ${tag}`);
    await expect(board.filter({ hasText: `Alpha ${tag}` })).toBeVisible();
    await expect(board.filter({ hasText: `Beta ${tag}` })).toHaveCount(0);

    // Otro pipeline: la búsqueda viaja en el link del menú.
    await page.getByTestId('pipeline-menu').click();
    const other = page.getByRole('menuitem', { name: `Two ${tag}` });
    await expect(other).toBeVisible();
    const href = new URL((await other.getAttribute('href'))!, baseURL);
    expect(href.searchParams.get('pipeline')).toBe(p2);
    expect(href.searchParams.get('q')).toBe(`Alpha ${tag}`);
    await page.keyboard.press('Escape');
    await ctx.close();
  }
});
