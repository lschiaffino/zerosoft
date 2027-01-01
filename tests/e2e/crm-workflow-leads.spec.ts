import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: workflows de leads (como los "Lead-based workflows" de HubSpot). En el editor se
 * elige "Etapa del lead cambiada" hacia la etapa calificada (el selector ofrece las
 * etapas de leads), un filtro sobre el origen del lead (la entidad Lead aparece primero
 * y ofrece sus listas) y una acción que cambia el nombre del lead; se guarda y vuelve
 * igual. Por la API, un lead de ads que pasa a calificado corre el workflow, el
 * historial del workflow lo nombra con un link al lead y la ficha del lead lista el
 * workflow; uno orgánico no entra. Después el editor en los cinco aspectos, claro y
 * oscuro, a 1280 y 390, sin scroll lateral. Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-leads-shots' : '');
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

test('workflow de leads: etapa calificada, filtro y acción sobre el lead; corre y se ve en el historial y la ficha; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfleads-${tag}@crm-wfleads-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Sales', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const { rows: stages } = await ok<{ rows: Array<{ id: string; kind: string }> }>(ctx.request.get('/api/crm/lead-stages'));
  const qualified = stages.find((s) => s.kind === 'qualified')!;
  expect(qualified).toBeTruthy();
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `Handoff ${tag}`,
        enabled: true,
        triggers: [{ type: 'contact_created' }],
        actions: [{ type: 'update_field', config: { entity: 'contact', field: 'x', value: 'y' } }],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const trigger = page.getByTestId('workflow-trigger-step').first();
  await trigger.getByTestId('workflow-trigger').selectOption('lead_stage_changed', NAV);
  // El selector de etapa ofrece las de leads (no las de deals).
  await expect(trigger.getByTestId('workflow-trigger-toStageId').locator(`option[value="${qualified.id}"]`)).toHaveCount(1);
  await trigger.getByTestId('workflow-trigger-toStageId').selectOption(qualified.id);

  // Filtro: en un workflow de leads la entidad arranca en Lead y ofrece sus listas.
  await page.getByTestId('workflow-add-filter').first().click();
  const filter = page.getByTestId('workflow-filter').first();
  await expect(filter.getByTestId('workflow-filter-entity')).toHaveValue('lead');
  await expect(filter.getByTestId('workflow-filter-kind').locator('option[value="list"]')).toHaveCount(1);
  await filter.getByTestId('workflow-filter-field').fill('source');
  await filter.getByTestId('workflow-filter-value').fill('ads');

  const action = page.getByTestId('workflow-action').first();
  await action.getByTestId('workflow-action-entity').selectOption('lead');
  await action.getByTestId('workflow-update-field').fill('name');
  await action.getByTestId('workflow-update-value').fill(`Qualified ${tag}`);
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);

  const saved = await ok<{
    triggers: Array<{ type: string; config: Record<string, unknown> }>;
    actions: Array<{ type: string; config: Record<string, unknown> }>;
    settings: { filters: Array<Record<string, unknown>> };
  }>(ctx.request.get(`/api/crm/workflows/${wf.id}`));
  expect(saved.triggers[0]).toMatchObject({ type: 'lead_stage_changed', config: { toStageId: qualified.id } });
  expect(saved.settings.filters[0]).toMatchObject({ entity: 'lead', field: 'source', op: 'equals', value: 'ads' });
  expect(saved.actions[0]).toMatchObject({ type: 'update_field', config: { entity: 'lead', field: 'name', value: `Qualified ${tag}` } });
  await page.reload();
  const again = page.getByTestId('workflow-trigger-step').first();
  await expect(again.getByTestId('workflow-trigger')).toHaveValue('lead_stage_changed', NAV);
  await expect(again.getByTestId('workflow-trigger-toStageId')).toHaveValue(qualified.id);
  await expect(page.getByTestId('workflow-action').first().getByTestId('workflow-action-entity')).toHaveValue('lead');

  // Corre: el lead de ads que pasa a calificado cambia de nombre; el orgánico no entra.
  const fromAds = await ok<{ id: string }>(ctx.request.post('/api/crm/leads', { data: { name: `Ads lead ${tag}`, source: 'ads' } }));
  const organic = await ok<{ id: string }>(ctx.request.post('/api/crm/leads', { data: { name: `Organic lead ${tag}`, source: 'organic' } }));
  await ok(ctx.request.patch(`/api/crm/leads/${fromAds.id}`, { data: { stageId: qualified.id } }));
  await ok(ctx.request.patch(`/api/crm/leads/${organic.id}`, { data: { stageId: qualified.id } }));
  await expect.poll(async () => (await ok<{ name: string }>(ctx.request.get(`/api/crm/leads/${fromAds.id}`))).name, NAV).toBe(`Qualified ${tag}`);
  expect((await ok<{ name: string }>(ctx.request.get(`/api/crm/leads/${organic.id}`))).name).toBe(`Organic lead ${tag}`);

  // El historial del workflow nombra el lead con su link.
  await page.reload();
  const runs = page.getByTestId('workflow-runs');
  await expect(runs.locator(`a[href$="/app/crm/leads/${fromAds.id}"]`)).toBeVisible(NAV);
  await expect(runs.locator(`a[href$="/app/crm/leads/${organic.id}"]`)).toHaveCount(0);

  // La ficha del lead lista el workflow en el que entró; la del otro, ninguno.
  await page.goto(`/en/app/crm/leads/${fromAds.id}`);
  await expect(page.getByTestId('record-workflows').locator(`a[href$="/app/crm/workflows/${wf.id}"]`)).toBeVisible(NAV);
  await page.goto(`/en/app/crm/leads/${organic.id}`);
  await expect(page.getByTestId('record-highlights')).toBeVisible(NAV);
  await expect(page.locator(`a[href$="/app/crm/workflows/${wf.id}"]`)).toHaveCount(0);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-leads ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-trigger-step').first();
        await expect(box.getByTestId('workflow-trigger-toStageId')).toHaveValue(qualified.id, NAV);
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [dsw, dcw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(dsw, `${label} page`).toBeLessThanOrEqual(dcw + 1);
        for (const el of await p.locator('.wf-config select, .wf-config input').all()) {
          const b = await el.boundingBox();
          if (b) expect(b.x + b.width, label).toBeLessThanOrEqual((phone ? PHONE.width : 1280) + 1);
        }
        if (SHOTS) await (phone ? p : box).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
