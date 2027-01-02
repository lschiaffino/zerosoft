import { expect, test, type APIResponse, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waitForHydrated } from './helpers/hydration';
import { PHONE, setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Ordenar y filtrar deals por "Time in stage" (HubSpot Ideas "Time in Deal
 * Stage"): el menú de la columna ordena del más parado al más nuevo, el
 * "Sort by" tiene las dos direcciones y el filtro avanzado "Time in stage
 * (days)" trae los que llevan más de N días. Los cerrados no cuentan.
 * Workspace propio, datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 60_000 };

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    await db.execute({ sql: statement, args });
  } finally {
    db.close();
  }
}

const ago = (days: number) => new Date(Date.now() - days * 86_400_000 - 3_600_000).toISOString().slice(0, 19).replace('T', ' ');

/** Los nombres de las filas de la tabla, en orden. */
async function rowNames(page: Page, tag: string): Promise<string[]> {
  const names = await page.locator('tbody tr').allInnerTexts();
  return names.map((t) => /(Stuck|Middle|Fresh|Won) /.exec(t)?.[1] ?? '').filter((n, i) => n && names[i].includes(tag));
}

async function pickProperty(rule: Locator, search: string, key: string) {
  const input = rule.getByTestId('adv-filters-prop-search');
  await expect(input).toBeFocused();
  await input.fill(search);
  const option = rule.locator(`[data-key="${key}"]`);
  await expect(option).toBeVisible();
  for (let i = 0; i < 20 && (await option.getAttribute('aria-selected')) !== 'true'; i += 1) await input.press('ArrowDown');
  await input.press('Enter');
  await expect(rule.getByTestId('adv-filters-op')).toBeFocused();
}

test('deals: ordenar y filtrar por tiempo en la etapa', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const tag = uid();
  const email = `tis-sort-${tag}@crm-tis-sort-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Stage sort', locale: 'en', apps: ['crm'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  const p = (await ok<{ id: string }>(r.post('/api/crm/pipelines', { data: { name: `Stage ${tag}` } }))).id;
  const qualify = await ok<{ id: string }>(r.post(`/api/crm/pipelines/${p}/stages`, { data: { name: 'Qualify' } }));
  for (const [name, days] of [['Fresh', 1], ['Stuck', 30], ['Middle', 9], ['Won', 60]] as const) {
    const d = await ok<{ id: string }>(r.post('/api/crm/deals', { data: { name: `${name} ${tag}`, pipelineId: p, stageId: qualify.id, amount: 100 } }));
    await sql('UPDATE crm_deal_stage_history SET entered_at = ? WHERE deal_id = ?', [ago(days), d.id]);
    if (name === 'Won') await sql("UPDATE crm_deals SET closed_at = datetime('now') WHERE id = ?", [d.id]);
  }
  await setup.close();

  const base = `/en/app/crm/deals?pipeline=${p}&view=table&cols=name,stage,timeInStage,amount`;

  // Los cinco aspectos a 390: el orden por tiempo en la etapa carga y no corre de costado.
  const lctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await lctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const lpage = await lctx.newPage();
  for (const look of LOOKS) {
    await switchLook(lpage, look, lctx.request);
    await lpage.goto(`${base}&sort=time_in_stage`);
    await expect(lpage.locator('html')).toHaveAttribute('data-look', look);
    await expect.poll(() => rowNames(lpage, tag), NAV).toEqual(['Stuck', 'Middle', 'Fresh', 'Won']);
    expect(await lpage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
  await lctx.close();

  for (const [phone, theme] of [[false, 'light'], [true, 'dark']] as const) {
    const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    await setTheme(ctx, baseURL!, theme);
    const page = await ctx.newPage();

    await page.goto(base, { waitUntil: 'networkidle' });
    await expect(page.locator('tbody tr').filter({ hasText: `Stuck ${tag}` })).toBeVisible(NAV);
    const sortBy = page.getByRole('combobox', { name: 'Sort by' });
    if (phone) {
      // A 390 la tabla pasa a tarjetas y los encabezados no se ven: se ordena con el "Sort by".
      await waitForHydrated(sortBy);
      await sortBy.selectOption('time_in_stage_asc');
    } else {
      // El encabezado de la columna ordena (como Amount): primero el más nuevo; el cerrado va al final.
      const headLink = page.locator('.crm-table thead th[data-col="timeInStage"]').getByRole('link');
      await expect(headLink).toHaveAttribute('href', /sort=time_in_stage_asc/);
      await waitForHydrated(headLink);
      await headLink.click();
    }
    await expect(page).toHaveURL(/sort=time_in_stage_asc/, NAV);
    await expect.poll(() => rowNames(page, tag), NAV).toEqual(['Fresh', 'Middle', 'Stuck', 'Won']);

    if (!phone) {
      // El "Sort by" tiene las dos direcciones con nombre.
      await waitForHydrated(sortBy);
      await expect(sortBy.locator('option[value="time_in_stage"]')).toHaveText('Time in stage (longest)');
      await sortBy.selectOption('time_in_stage');
      await expect(page).toHaveURL(/sort=time_in_stage(&|$)/, NAV);
      await expect.poll(() => rowNames(page, tag), NAV).toEqual(['Stuck', 'Middle', 'Fresh', 'Won']);
    }

    // Filtro avanzado: más de 7 días en la etapa.
    await page.getByTestId('adv-filters-open').click();
    const panel = page.getByTestId('adv-filters-panel');
    await expect(panel).toBeVisible();
    const rule = panel.getByTestId('adv-filters-group').nth(0).getByTestId('adv-filters-rule').nth(0);
    await pickProperty(rule, 'time in stage', 'timeInStage');
    await rule.getByTestId('adv-filters-op').selectOption('gt');
    await rule.getByTestId('adv-filters-value').fill('7');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`panel-${phone ? 390 : 1280}-${theme}.png`) });
    await panel.getByTestId('adv-filters-apply').click();
    await expect(panel).toBeHidden();
    await expect(page).toHaveURL(/timeInStage/, NAV);
    // El filtro conserva el orden: en 1280 quedó "más parado primero" (Sort by); en 390, el del encabezado.
    await expect.poll(() => rowNames(page, tag), NAV).toEqual(phone ? ['Middle', 'Stuck'] : ['Stuck', 'Middle']);
    await expect(page.getByTestId('crm-total')).toHaveAttribute('data-total', '2');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`table-${phone ? 390 : 1280}-${theme}.png`) });
    await ctx.close();
  }

  // Otra persona, en su propio workspace, no ve estos deals ni ordenando ni filtrando.
  const other = await browser.newContext({ baseURL });
  await other.addCookies([{ name: 'zs_e2e_as', value: `tis-sort-other-${tag}@crm-tis-sort-e2e.test`, url: baseURL! }]);
  await ok(other.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Other', locale: 'en', apps: ['crm'] } }));
  const filters = encodeURIComponent(JSON.stringify({ v: 1, groups: [{ rules: [{ f: 'timeInStage', o: 'gt', v: ['0'] }] }] }));
  const opage = await other.newPage();
  await opage.goto(`${base}&sort=time_in_stage&filters=${filters}`);
  await expect(opage.locator('body')).not.toContainText(`Stuck ${tag}`);
  await other.close();
});
