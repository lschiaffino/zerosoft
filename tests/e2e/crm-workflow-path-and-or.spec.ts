import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM workflows: varias condiciones dentro de un camino de la rama "cada una con su
 * propiedad" (la rama de filtro Y/O de HubSpot). En el editor el primer camino suma una
 * condición sobre la empresa (vacía no se guarda), se pasa de Y a O, se agrega y se quita
 * otra; se guarda y vuelve igual. Por la API, un contacto que cumple solo la condición de
 * la empresa sigue por ese camino (O) y uno que no cumple ninguna, por "ninguno". Después
 * el editor en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll lateral.
 * Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-and-or-shots' : '');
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

/** Resultado de cada paso del registro por acción de la inscripción de este contacto. */
async function stepOutcomes(page: Page, workflowId: string, contactName: string): Promise<string[]> {
  await page.goto(`/en/app/crm/workflows/${workflowId}`);
  const runs = page.getByTestId('workflow-runs');
  const row = runs.getByRole('row').filter({ has: page.getByRole('link', { name: contactName }) });
  await expect(row).toHaveCount(1, NAV);
  await row.getByTestId('workflow-run-toggle').click();
  const log = runs.getByTestId('workflow-run-log');
  await expect(log).toBeVisible();
  return log.locator('.wf-run-step').evaluateAll((els) => els.map((el) => el.getAttribute('data-outcome') ?? ''));
}

type PathCfg = { id: string; field?: string; join?: string; more?: Array<{ entity: string; field: string; op: string; value?: string }> };

test('condiciones Y/O dentro de un camino: editor, guardado y qué corre cada contacto; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfandor-${tag}@crm-wfandor-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'AndOr', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `AndOr ${tag}`,
        enabled: true,
        triggers: [{ type: 'contact_created' }],
        actions: [
          { type: 'branch', config: { mode: 'criteria', paths: [{ id: 'p1', entity: 'contact', field: 'city', op: 'equals', value: `Rosario${tag}` }] } },
          { type: 'create_task', config: { subject: `First ${tag}`, when: 'path:p1' } },
          { type: 'create_task', config: { subject: `None ${tag}`, when: 'none' } },
        ],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const branch = page.getByTestId('workflow-action').nth(0);
  const path = branch.getByTestId('workflow-branch-path').first();
  await expect(path.getByTestId('workflow-branch-path-field')).toHaveValue('city', NAV);
  // Con una sola condición no hay cómo unirlas.
  await expect(path.getByTestId('workflow-branch-path-join')).toHaveCount(0);
  await path.getByTestId('workflow-branch-path-add-cond').click();
  const conds = path.getByTestId('workflow-branch-path-cond');
  await expect(conds).toHaveCount(1);
  await expect(path.getByTestId('workflow-branch-path-join')).toHaveValue('and');
  // Vacía no se guarda: la propiedad queda marcada.
  await page.getByTestId('workflow-save').click();
  await expect(conds.first().getByTestId('workflow-branch-path-cond-field')).toHaveAttribute('aria-invalid', 'true');
  await conds.first().getByTestId('workflow-branch-path-cond-entity').selectOption('company');
  await conds.first().getByTestId('workflow-branch-path-cond-field').fill('industry');
  await conds.first().getByTestId('workflow-branch-path-cond-value').fill(`Soft${tag}`);
  await path.getByTestId('workflow-branch-path-join').selectOption('or');
  // Una tercera se agrega y se quita.
  await path.getByTestId('workflow-branch-path-add-cond').click();
  await expect(conds).toHaveCount(2);
  await conds.nth(1).getByTestId('workflow-branch-path-cond-remove').click();
  await expect(conds).toHaveCount(1);
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);

  const saved = await ok<{ actions: Array<{ config: Record<string, unknown> }> }>(ctx.request.get(`/api/crm/workflows/${wf.id}`));
  const [p1] = (saved.actions[0].config as { paths: PathCfg[] }).paths;
  expect(p1.join).toBe('or');
  expect(p1.more?.map((c) => [c.entity, c.field, c.op, c.value])).toEqual([['company', 'industry', 'equals', `Soft${tag}`]]);
  await page.reload();
  const again = page.getByTestId('workflow-action').nth(0).getByTestId('workflow-branch-path').first();
  await expect(again.getByTestId('workflow-branch-path-join')).toHaveValue('or', NAV);
  await expect(again.getByTestId('workflow-branch-path-cond-field')).toHaveValue('industry');

  // Corre: otra ciudad pero empresa del rubro → camino 1 por el O; nada → "ninguno".
  const company = await ok<{ id: string }>(ctx.request.post('/api/crm/companies', { data: { name: `Soft ${tag}`, industry: `Soft${tag}` } }));
  await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: `Or${tag}`, email: `or-${tag}@andor.test`, city: 'Quito', companyId: company.id } }));
  await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: `Ne${tag}`, email: `ne-${tag}@andor.test`, city: 'Quito' } }));
  expect(await stepOutcomes(page, wf.id, `Or${tag}`)).toEqual(['ok', 'ok', 'skipped']);
  expect(await stepOutcomes(page, wf.id, `Ne${tag}`)).toEqual(['ok', 'skipped', 'ok']);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-and-or ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-action').first();
        const cond = box.getByTestId('workflow-branch-path-cond').first();
        await expect(cond.getByTestId('workflow-branch-path-cond-field')).toHaveValue('industry', NAV);
        await cond.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await box.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        const [dsw, dcw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(dsw, `${label} page`).toBeLessThanOrEqual(dcw + 1);
        for (const el of await box.locator('.wf-path select, .wf-path input, .wf-path button').all()) {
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
