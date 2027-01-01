import { expect, test, type APIResponse } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * "Time in stage" en las tarjetas del board (Ajustes › Editar tarjetas) y en
 * la tabla de deals (Editar columnas): días en la etapa actual, contados
 * mientras el deal sigue ahí (HubSpot solo cuenta cuando sale). Un deal movido
 * hoy dice "Today". Workspace propio, datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const ago = (days: number) => new Date(Date.now() - days * 86_400_000 - 3_600_000).toISOString().slice(0, 19).replace('T', ' ');

test('deals: tiempo en la etapa en la tarjeta y en la tabla', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const tag = uid();
  const email = `stage-time-${tag}@crm-stage-time-e2e.test`;
  const setup = await browser.newContext({ baseURL });
  await setup.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = setup.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Stage time', locale: 'en', apps: ['crm'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  const p = (await ok<{ id: string }>(r.post('/api/crm/pipelines', { data: { name: `Stage ${tag}` } }))).id;
  const qualify = await ok<{ id: string }>(r.post(`/api/crm/pipelines/${p}/stages`, { data: { name: 'Qualify' } }));
  const proposal = await ok<{ id: string }>(r.post(`/api/crm/pipelines/${p}/stages`, { data: { name: 'Proposal' } }));

  const stuck = await ok<{ id: string }>(r.post('/api/crm/deals', { data: { name: `Stuck ${tag}`, pipelineId: p, stageId: qualify.id, amount: 400 } }));
  const fresh = await ok<{ id: string }>(r.post('/api/crm/deals', { data: { name: `Fresh ${tag}`, pipelineId: p, stageId: qualify.id, amount: 300 } }));
  // Stuck lleva 12 días en Qualify; Fresh entró hace 20 días pero hoy pasó a Proposal.
  await sql('UPDATE crm_deal_stage_history SET entered_at = ? WHERE deal_id = ?', [ago(12), stuck.id]);
  await sql('UPDATE crm_deal_stage_history SET entered_at = ? WHERE deal_id = ?', [ago(20), fresh.id]);
  await ok(r.post(`/api/crm/deals/${fresh.id}/move`, { data: { stageId: proposal.id } }));
  await setup.close();

  for (const [phone, theme] of [[false, 'light'], [true, 'dark']] as const) {
    const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    await setTheme(ctx, baseURL!, theme);
    const page = await ctx.newPage();

    if (!phone) {
      // Editar tarjetas: la opción tiene nombre y la muestra la refleja.
      await page.goto(`/en/app/crm/settings?tab=sales&pipeline=${p}#board-cards`, { waitUntil: 'networkidle' });
      const cards = page.getByTestId('card-layout-panel');
      const add = cards.getByTestId('card-layout-props-add-select');
      await expect(add.locator('option[value="timeInStage"]')).toHaveText('Time in stage');
      await add.selectOption('timeInStage');
      const saved = page.waitForResponse((res) => res.url().includes('/api/crm/layouts') && res.request().method() === 'PUT');
      await cards.getByTestId('card-layout-props-add').click();
      expect((await saved).ok()).toBe(true);
      await expect(cards.getByTestId('card-layout-props-row-timeInStage')).toContainText('Time in stage');
      await expect(cards.getByTestId('card-layout-sample').locator('[data-card-prop="timeInStage"]')).toContainText('5 days');
    }

    // Board: días en Qualify, "Today" para el que se movió hoy, nada en el ganado.
    await page.goto(`/en/app/crm/deals?pipeline=${p}&view=board`);
    const card = (name: string) => page.locator('.kb-card', { hasText: name });
    await expect(card(`Stuck ${tag}`).locator('[data-card-prop="timeInStage"]')).toContainText('12 days', { timeout: 60_000 });
    await expect(card(`Fresh ${tag}`).locator('[data-card-prop="timeInStage"]')).toContainText('Today');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`board-${phone ? 390 : 1280}-${theme}.png`) });

    // Tabla con la columna: el encabezado y los días.
    await page.goto(`/en/app/crm/deals?pipeline=${p}&view=table&cols=name,stage,timeInStage,amount`);
    const row = (name: string) => page.locator('tbody tr').filter({ hasText: name });
    await expect(row(`Stuck ${tag}`).getByTestId('deal-time-in-stage')).toHaveText('12d', { timeout: 60_000 });
    await expect(row(`Fresh ${tag}`).getByTestId('deal-time-in-stage')).toHaveText('0d');
    if (!phone) {
      await expect(page.locator('thead')).toContainText('Time in stage');
      // Exportar la vista: la columna sale en el archivo, con su nombre y los mismos días.
      await page.getByTestId('export-view').click();
      const csvHref = (await page.getByTestId('export-view-csv').getAttribute('href'))!;
      expect(new URL(csvHref, baseURL).searchParams.get('columns')?.split(',')).toContain('timeInStage');
      await page.keyboard.press('Escape');
      const csv = await ctx.request.get(csvHref);
      expect(csv.ok()).toBe(true);
      const [header, ...lines] = (await csv.text()).replace(/^\uFEFF/, '').trim().split('\r\n').map((l) => l.split(','));
      const at = header.indexOf('Time in stage');
      expect(at, header.join(',')).toBeGreaterThan(0);
      const days = new Map(lines.map((l) => [l[0], l[at]]));
      expect(days.get(stuck.id)).toBe('12');
      expect(days.get(fresh.id)).toBe('0');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`table-${phone ? 390 : 1280}-${theme}.png`) });
    await ctx.close();
  }

  // Los cinco aspectos a 390: la tarjeta muestra el tiempo y la página no corre de costado.
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const page = await ctx.newPage();
  for (const look of LOOKS) {
    await switchLook(page, look, ctx.request);
    await page.goto(`/en/app/crm/deals?pipeline=${p}&view=board`);
    await expect(page.locator('html')).toHaveAttribute('data-look', look);
    const prop = page.locator('.kb-card', { hasText: `Stuck ${tag}` }).locator('[data-card-prop="timeInStage"]');
    await expect(prop).toContainText('12 days', { timeout: 60_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
  await ctx.close();

  // Otra persona, en su propio workspace, no ve estos deals.
  const other = await browser.newContext({ baseURL });
  await other.addCookies([{ name: 'zs_e2e_as', value: `stage-time-other-${tag}@crm-stage-time-e2e.test`, url: baseURL! }]);
  await ok(other.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Other', locale: 'en', apps: ['crm'] } }));
  const opage = await other.newPage();
  await opage.goto(`/en/app/crm/deals?pipeline=${p}&view=table&cols=name,timeInStage`);
  await expect(opage.locator('body')).not.toContainText(`Stuck ${tag}`);
  await other.close();
});
