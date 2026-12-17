import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM workflows: criterios de inscripción en grupos unidos por O (como los grupos de
 * HubSpot). En el editor se agrega un grupo O, se guarda y vuelve igual; por la API, un
 * contacto que cumple solo el segundo grupo entra y uno que no cumple ninguno no. Después
 * el editor con dos grupos en los cinco aspectos, claro y oscuro, a 1280 y 390.
 * Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-or-shots' : '');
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

type Filters = Array<{ field: string; value?: string; group?: number }>;

test('grupos O en los criterios: editor, guardado e inscripción; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfor-${tag}@crm-wfor-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Or', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `Or ${tag}`,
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

  // Editor: un grupo, sin separador; "Agregar grupo O" suma el segundo con su criterio.
  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const enroll = page.getByTestId('workflow-enrollment').first();
  await expect(enroll.getByTestId('workflow-filter-group')).toHaveCount(1, NAV);
  await expect(enroll.getByTestId('workflow-filter-or')).toHaveCount(0);
  await enroll.getByTestId('workflow-add-filter-group').click();
  const groups = enroll.getByTestId('workflow-filter-group');
  await expect(groups).toHaveCount(2);
  await expect(groups.nth(1).getByTestId('workflow-filter-or')).toBeVisible();
  const second = groups.nth(1).getByTestId('workflow-filter').first();
  await second.getByLabel('Field').fill('job_title');
  await second.getByLabel('Condition').selectOption('contains');
  await second.getByLabel('Value').fill(`gold${tag}`);
  // Un criterio más en el primer grupo, y se quita (el grupo sigue).
  await groups.first().getByTestId('workflow-add-filter').click();
  await expect(groups.first().getByTestId('workflow-filter')).toHaveCount(2);
  await groups.first().getByTestId('workflow-filter').nth(1).getByRole('button').click();
  await expect(groups.first().getByTestId('workflow-filter')).toHaveCount(1);
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);
  const filtersNow = async () =>
    (await ok<{ settings: { filters: Filters } }>(ctx.request.get(`/api/crm/workflows/${wf.id}`))).settings.filters.map((f) => `${f.field}:${f.group ?? 0}`).join(',');
  expect(await filtersNow()).toBe('city:0,job_title:1');
  await page.reload();
  await expect(page.getByTestId('workflow-enrollment').first().getByTestId('workflow-filter-group')).toHaveCount(2, NAV);

  // Inscripción: cumple solo el segundo grupo, entra; no cumple ninguno, no.
  await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: `Gia${tag}`, email: `gia-${tag}@or.test`, jobTitle: `gold${tag} lead` } }));
  await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: `Noa${tag}`, email: `noa-${tag}@or.test`, city: 'Lima' } }));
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
        const label = `wf-or ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-enrollment').first();
        await expect(box.getByTestId('workflow-filter-group')).toHaveCount(2, NAV);
        await box.getByTestId('workflow-filter-or').evaluate((el) => el.scrollIntoView({ block: 'center' }));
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
