import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM workflows: la acción "Copiar valor de propiedad" (Copy property value de HubSpot). En el
 * asistente se arma un workflow de empresa que copia su ciudad a todos sus contactos; sin las
 * propiedades no deja seguir. Al cambiar la industria de la empresa, sus contactos quedan con su
 * ciudad y el de otra empresa no. Después el editor en los cinco aspectos, claro y oscuro, a 1280
 * y 390, sin scroll lateral. Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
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

test('copiar valor de propiedad: de la empresa a sus contactos; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfcopy-${tag}@crm-wfcopy-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Copy', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });

  await page.goto('/en/app/crm/workflows/new');
  const trigger = page.getByTestId('workflow-trigger').first();
  await expect(trigger).toBeVisible(NAV);
  await trigger.selectOption('company_updated');
  await page.getByTestId('workflow-trigger-field').fill('industry');
  await page.getByTestId('workflow-wizard-next').click();
  const action = page.getByTestId('workflow-action').first();
  await action.getByRole('combobox', { name: 'Action 1' }).selectOption('copy_property');
  // Sin las propiedades no deja seguir.
  await page.getByTestId('workflow-wizard-next').click();
  await expect(page.getByTestId('workflow-create')).toHaveCount(0);
  await expect(page.getByTestId('workflow-copy-from-field')).toHaveAttribute('aria-invalid', 'true');
  await page.getByTestId('workflow-copy-from-entity').selectOption('company');
  await page.getByTestId('workflow-copy-from-field').fill('city');
  await page.getByTestId('workflow-copy-to-entity').selectOption('contact');
  await page.getByTestId('workflow-copy-to-field').fill('city');
  await page.getByTestId('workflow-wizard-next').click();
  await page.getByLabel('Workflow name').fill(`Copy city ${tag}`);
  await page.getByTestId('workflow-create').click();
  await expect(page).toHaveURL(/\/app\/crm\/workflows\/[0-9a-f-]{36}/, NAV);
  const workflowUrl = new URL(page.url()).pathname;
  await expect(page.getByTestId('workflow-copy-to-field')).toHaveValue('city', NAV);

  // La empresa cambia de industria: sus contactos reciben su ciudad; el de otra empresa no.
  const company = await ok<{ id: string }>(ctx.request.post('/api/crm/companies', { data: { name: `Acme ${tag}`, city: 'Rosario' } }));
  const other = await ok<{ id: string }>(ctx.request.post('/api/crm/companies', { data: { name: `Other ${tag}`, city: 'Lima' } }));
  const mine = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', email: `ana-${tag}@copy.test`, companyId: company.id } }));
  const theirs = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Bo', email: `bo-${tag}@copy.test`, companyId: other.id } }));
  await ok(ctx.request.patch(`/api/crm/companies/${company.id}`, { data: { industry: 'Software' } }));
  const cityOf = async (id: string) => (await ok<{ city?: string; contact?: { city?: string } }>(ctx.request.get(`/api/crm/contacts/${id}`)));
  await expect.poll(async () => {
    const c = await cityOf(mine.id);
    return c.city ?? c.contact?.city;
  }, { timeout: 30_000 }).toBe('Rosario');
  const t = await cityOf(theirs.id);
  expect(t.city ?? t.contact?.city ?? '').toBe('');
  await ctx.close();

  // El editor con la acción en los cinco aspectos, claro y oscuro, 1280 y 390.
  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-copy ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(workflowUrl, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const field = p.getByTestId('workflow-copy-to-field');
        await expect(field).toHaveValue('city', NAV);
        await field.scrollIntoViewIfNeeded();
        await settle(p);
        await check(p, label, { tap: phone });
        const step = p.getByTestId('workflow-action').first();
        const [sw, cw] = await step.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        const shots = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-copy-shots' : '');
        if (shots) await step.screenshot({ path: `${shots}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
