import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM workflows: un criterio de inscripción por actividad (como los de HubSpot: "tuvo una
 * llamada en los últimos 7 días"). En el editor se cambia un criterio a "Actividad", se
 * elige el tipo y los días, se guarda y vuelve igual; sin días válidos no deja guardar. Por
 * la API, el contacto al que se le registra una llamada se inscribe y el que solo tiene una
 * nota no. Después el editor con el criterio de actividad en los cinco aspectos, claro y
 * oscuro, a 1280 y 390. Workspace propio; datos inventados; todo por testid y rol.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-activity-shots' : '');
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

type Filters = Array<{ entity: string; field: string; op: string; value?: string }>;

test('criterio "tuvo una llamada en los últimos días": editor, guardado e inscripción; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfact-${tag}@crm-wfact-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Activity', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `Activity ${tag}`,
        enabled: true,
        triggers: [{ type: 'criteria_met', config: { entity: 'contact' } }],
        settings: { reenroll: false, filters: [{ entity: 'contact', field: 'city', op: 'equals', value: `Rosario${tag}` }] },
        actions: [{ type: 'create_task', config: { subject: `Follow up ${tag}` } }],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  // Editor: el criterio pasa a "Actividad"; sin días válidos no se guarda.
  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const enroll = page.getByTestId('workflow-enrollment').first();
  const row = enroll.getByTestId('workflow-filter').first();
  await expect(row).toBeVisible(NAV);
  await row.getByTestId('workflow-filter-kind').selectOption('activity');
  const days = row.getByTestId('workflow-filter-activity-days');
  await expect(days).toBeVisible();
  await expect(row.getByTestId('workflow-filter-activity-op')).toHaveValue('equals');
  await row.getByTestId('workflow-filter-activity-type').selectOption('call');
  await days.fill('');
  await page.getByTestId('workflow-save').click();
  await expect(days).toHaveAttribute('aria-invalid', 'true');
  await days.fill('7');
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);
  const filtersNow = async () => (await ok<{ settings: { filters: Filters } }>(ctx.request.get(`/api/crm/workflows/${wf.id}`))).settings.filters;
  expect(await filtersNow()).toEqual([{ entity: 'contact', field: '@activity', op: 'equals', value: 'call:7' }]);
  await page.reload();
  const saved = page.getByTestId('workflow-enrollment').first().getByTestId('workflow-filter').first();
  await expect(saved.getByTestId('workflow-filter-kind')).toHaveValue('activity', NAV);
  await expect(saved.getByTestId('workflow-filter-activity-type')).toHaveValue('call');
  await expect(saved.getByTestId('workflow-filter-activity-days')).toHaveValue('7');

  // Inscripción: al que se le registra una llamada entra; al que solo tiene una nota, no.
  const gia = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: `Gia${tag}`, email: `gia-${tag}@activity.test` } }));
  const noa = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: `Noa${tag}`, email: `noa-${tag}@activity.test` } }));
  await ok(ctx.request.post('/api/crm/activities', { data: { type: 'call', subject: `Intro ${tag}`, contactId: gia.id } }));
  await ok(ctx.request.post('/api/crm/activities', { data: { type: 'note', subject: `Note ${tag}`, contactId: noa.id } }));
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
        const label = `wf-activity ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-enrollment').first();
        const daysField = box.getByTestId('workflow-filter-activity-days').first();
        await expect(daysField).toHaveValue('7', NAV);
        await daysField.evaluate((el) => el.scrollIntoView({ block: 'center' }));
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
