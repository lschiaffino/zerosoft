import { expect, test, type Page } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Tabla de deals: "Ordenar por" + "Después por". Con el monto empatado, la
 * fecha de cierre decide; el orden queda en la URL (y se guarda con la vista)
 * y un orden por fecha de creación esconde el segundo. Un workspace propio;
 * datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function names(page: Page, tag: string): Promise<string[]> {
  const cells = await page.locator('tbody tr').filter({ hasText: tag }).allInnerTexts();
  return cells.map((t) => (/(Deal [a-e]) /.exec(t)?.[1] ?? '').replace('Deal ', ''));
}

test('deals: ordenar por monto y después por fecha de cierre', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const tag = uid();
  const email = `thenby-${tag}@crm-then-by-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Then by', locale: 'en', apps: ['crm'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  const p = (await ok<{ id: string }>(r.post('/api/crm/pipelines', { data: { name: `Then ${tag}` } }))).id;
  const s = await ok<{ id: string }>(r.post(`/api/crm/pipelines/${p}/stages`, { data: { name: 'Proposal', probability: 50 } }));
  // b, c y d empatan en monto; la fecha de cierre los ordena: c, d, b.
  const deals = [
    ['b', 500, '2027-03-01'],
    ['a', 900, '2027-05-01'],
    ['c', 500, '2027-01-15'],
    ['d', 500, '2027-02-10'],
    ['e', 100, '2027-01-01'],
  ] as const;
  for (const [n, amount, closeDate] of deals) {
    await ok(r.post('/api/crm/deals', { data: { name: `Deal ${n} ${tag}`, pipelineId: p, stageId: s.id, amount, currency: 'USD', closeDate } }));
  }
  await setup.close();

  for (const [phone, theme] of [[false, 'light'], [true, 'dark']] as const) {
    const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    await setTheme(ctx, baseURL!, theme);
    const page = await ctx.newPage();
    await page.goto(`/en/app/crm/deals?pipeline=${p}&view=table`);
    await expect(page.locator('tbody tr').filter({ hasText: tag })).toHaveCount(5, { timeout: 60_000 });
    // Con "Más nuevos" no hay segundo orden.
    await expect(page.getByTestId('deals-sort2')).toHaveCount(0);

    await page.getByRole('combobox', { name: 'Sort by' }).selectOption('amount');
    await expect(page).toHaveURL(/sort=amount/, { timeout: 60_000 });
    const thenBy = page.getByTestId('deals-sort2');
    await expect(thenBy).toBeVisible({ timeout: 60_000 });
    // El segundo no ofrece la misma columna ni la fecha de creación.
    const offered = await thenBy.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(offered).not.toContain('amount_asc');
    expect(offered).not.toContain('newest');
    expect(offered).toContain('close_date');

    await thenBy.selectOption('close_date');
    await expect(page).toHaveURL(/sort2=close_date/, { timeout: 60_000 });
    await expect.poll(() => names(page, tag), { timeout: 60_000 }).toEqual(['a', 'c', 'd', 'b', 'e']);
    await expect(page.getByTestId('deals-sort2')).toHaveValue('close_date');
    // Con un select más, la barra entera sigue dentro de la pantalla (en escritorio las acciones van en una línea si entran).
    const overflows = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.deals-filter-bar .filter-toolbar *')]
          .map((el) => el.getBoundingClientRect())
          .filter((b) => b.width > 0)
          .some((b) => b.right > window.innerWidth + 1),
      );
    expect(await overflows()).toBe(false);
    if (!phone) {
      await page.setViewportSize({ width: 1024, height: 860 });
      expect(await overflows()).toBe(false);
      await page.setViewportSize({ width: 1280, height: 860 });
    }
    if (theme === 'light') await page.screenshot({ path: test.info().outputPath(`then-by-${phone ? 390 : 1280}-${theme}.png`) });

    await thenBy.selectOption('close_date_desc');
    await expect.poll(() => names(page, tag), { timeout: 60_000 }).toEqual(['a', 'b', 'd', 'c', 'e']);

    // Se queda al recargar.
    await page.reload();
    await expect.poll(() => names(page, tag), { timeout: 60_000 }).toEqual(['a', 'b', 'd', 'c', 'e']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (theme === 'dark') await page.screenshot({ path: test.info().outputPath(`then-by-${phone ? 390 : 1280}-${theme}.png`) });

    // Volver a "Más nuevos" saca el segundo orden de la URL.
    await page.getByRole('combobox', { name: 'Sort by' }).selectOption('newest');
    await expect(page).not.toHaveURL(/sort2=/, { timeout: 60_000 });
    await expect(page.getByTestId('deals-sort2')).toHaveCount(0);
    await ctx.close();
  }

  // Los cinco aspectos a 390: los dos selects se ven y la página no corre de costado.
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const page = await ctx.newPage();
  for (const look of LOOKS) {
    await switchLook(page, look, ctx.request);
    await page.goto(`/en/app/crm/deals?pipeline=${p}&view=table&sort=amount&sort2=close_date`);
    await expect(page.locator('html')).toHaveAttribute('data-look', look);
    await expect(page.getByTestId('deals-sort2')).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => names(page, tag), { timeout: 60_000 }).toEqual(['a', 'c', 'd', 'b', 'e']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const box = await page.getByTestId('deals-sort2').boundingBox();
    expect(box && box.height).toBeGreaterThanOrEqual(40);
  }
  await ctx.close();
});
