import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM workflows: un criterio de inscripción por pertenencia a una lista (como "List
 * membership" de HubSpot). En el editor se cambia un criterio a "Pertenencia a una lista",
 * se elige la lista, se guarda y vuelve igual; sin lista no deja guardar. Por la API, el
 * contacto que entra a la lista estática se inscribe y el que entra a otra no. Después el
 * editor con el criterio de lista en los cinco aspectos, claro y oscuro, a 1280 y 390.
 * Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-list-shots' : '');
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

type Filters = Array<{ field: string; op: string; value?: string }>;

test('criterio "es miembro de la lista": editor, guardado e inscripción; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wflist-${tag}@crm-wflist-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'List', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const vip = await ok<{ id: string }>(ctx.request.post('/api/crm/lists', { data: { name: `VIP ${tag}` } }));
  const other = await ok<{ id: string }>(ctx.request.post('/api/crm/lists', { data: { name: `Other ${tag}` } }));
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `List ${tag}`,
        enabled: true,
        triggers: [{ type: 'criteria_met', config: { entity: 'contact' } }],
        settings: { reenroll: false, filters: [{ entity: 'contact', field: 'city', op: 'equals', value: `Rosario${tag}` }] },
        actions: [{ type: 'create_task', config: { subject: `Call ${tag}` } }],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  // Editor: el criterio pasa a "pertenencia a una lista"; sin lista no se guarda.
  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const enroll = page.getByTestId('workflow-enrollment').first();
  const row = enroll.getByTestId('workflow-filter').first();
  await expect(row).toBeVisible(NAV);
  await row.getByTestId('workflow-filter-kind').selectOption('list');
  await expect(row.getByTestId('workflow-filter-list')).toBeVisible();
  await expect(row.getByTestId('workflow-filter-list').locator(`option[value="${vip.id}"]`)).toHaveCount(1);
  await expect(row.getByTestId('workflow-filter-list').locator(`option[value="${other.id}"]`)).toHaveCount(1);
  await page.getByTestId('workflow-save').click();
  await expect(row.getByTestId('workflow-filter-list')).toHaveAttribute('aria-invalid', 'true');
  await row.getByTestId('workflow-filter-list').selectOption(vip.id);
  await expect(row.getByTestId('workflow-filter-list-op')).toHaveValue('equals');
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);
  const filtersNow = async () => (await ok<{ settings: { filters: Filters } }>(ctx.request.get(`/api/crm/workflows/${wf.id}`))).settings.filters;
  expect(await filtersNow()).toEqual([{ entity: 'contact', field: '@list', op: 'equals', value: vip.id }]);
  await page.reload();
  await expect(page.getByTestId('workflow-enrollment').first().getByTestId('workflow-filter-list').first()).toHaveValue(vip.id, NAV);

  // Inscripción: el que entra a la lista elegida se inscribe; el que entra a otra, no.
  const gia = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: `Gia${tag}`, email: `gia-${tag}@list.test` } }));
  const noa = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: `Noa${tag}`, email: `noa-${tag}@list.test` } }));
  await ok(ctx.request.post(`/api/crm/lists/${vip.id}/members`, { data: { contactIds: [gia.id] } }));
  await ok(ctx.request.post(`/api/crm/lists/${other.id}/members`, { data: { contactIds: [noa.id] } }));
  await page.reload();
  const runs = page.getByTestId('workflow-runs');
  await expect(runs.getByRole('link', { name: `Gia${tag}` })).toBeVisible(NAV);
  await expect(runs.getByRole('link', { name: `Noa${tag}` })).toHaveCount(0);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-list ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-enrollment').first();
        const list = box.getByTestId('workflow-filter-list').first();
        await expect(list).toHaveValue(vip.id, NAV);
        await list.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await box.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        if (SHOTS) await (phone ? p : box).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
