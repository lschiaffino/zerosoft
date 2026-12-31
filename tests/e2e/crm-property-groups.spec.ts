import { expect, test, type Browser, type BrowserContext } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: grupos de propiedades en un solo lugar (HubSpot "Property groups"). En Ajustes del
 * CRM › Datos el admin renombra un grupo, lo sube, y borra otro pasando sus propiedades a
 * un tercero; queda al recargar y la API lo confirma. Esc deshace un nombre a medio
 * escribir. Después la sección en los cinco aspectos, claro y oscuro, a 1280 y 390, sin
 * scroll lateral. Workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/property-groups-shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function personContext(browser: Browser, email: string, phone = false, theme: 'light' | 'dark' = 'light'): Promise<BrowserContext> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

type Groups = { groups: Array<{ name: string; count: number }> };

test.slow();

test('grupos de propiedades: renombrar, ordenar y borrar en Ajustes › Datos; cinco aspectos', async ({ browser }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const ownerEmail = `pg-owner-${tag}@crm-pg-e2e.test`;
  const owner = await personContext(browser, ownerEmail);
  await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'PG', locale: 'en', apps: ['crm'] } }));
  await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const field = (name: string, group: string, position: number) =>
    ok(owner.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: `${name}_${tag}`, label: `${name} ${tag}`, type: 'text', group, position } }));
  await field('bill', 'Billing', 0);
  await field('support', 'Support', 1);
  await field('success', 'Success', 2);

  const errors: string[] = [];
  const page = await owner.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  await page.goto('/en/app/crm/settings?tab=data');
  const panel = page.getByTestId('property-groups');
  const row = (name: string) => panel.locator(`[data-testid="pg-row"][data-group="${name}"]`);
  await expect(row('Billing')).toBeVisible(NAV);
  await expect(panel.getByTestId('pg-row')).toHaveCount(3);

  // Esc deshace lo escrito sin guardar.
  const billing = row('Billing').getByTestId('pg-name');
  await billing.fill('Nope');
  await billing.press('Escape');
  await expect(billing).toHaveValue('Billing');

  // Renombrar.
  const renamed = page.waitForResponse((r) => r.url().includes('/api/crm/property-groups') && r.request().method() === 'PATCH');
  await billing.fill('Invoices');
  await billing.press('Enter');
  expect((await renamed).ok()).toBe(true);
  await expect(row('Invoices')).toBeVisible();

  // Subir Success un lugar: Invoices, Success, Support.
  const moved = page.waitForResponse((r) => r.url().includes('/api/crm/property-groups') && r.request().method() === 'PATCH');
  await row('Success').getByTestId('pg-up').click();
  expect((await moved).ok()).toBe(true);
  await expect(panel.getByTestId('pg-row').nth(1)).toHaveAttribute('data-group', 'Success');
  // La primera no sube.
  await expect(panel.getByTestId('pg-row').first().getByTestId('pg-up')).toBeDisabled();

  // Borrar Support pasando su propiedad a Invoices.
  await row('Support').getByTestId('pg-delete').click();
  const confirm = row('Support').getByTestId('pg-confirm');
  await expect(confirm).toBeVisible();
  await confirm.getByTestId('pg-move-to').selectOption('Invoices');
  const deleted = page.waitForResponse((r) => r.url().includes('/api/crm/property-groups') && r.request().method() === 'DELETE');
  await confirm.getByTestId('pg-confirm-delete').click();
  expect((await deleted).ok()).toBe(true);
  await expect(panel.getByTestId('pg-row')).toHaveCount(2);

  const api = await ok<Groups>(owner.request.get('/api/crm/property-groups?entity=contacts'));
  expect(api.groups).toEqual([
    { name: 'Invoices', count: 2 },
    { name: 'Success', count: 1 },
  ]);
  await page.reload();
  await expect(page.getByTestId('property-groups').getByTestId('pg-row').first()).toHaveAttribute('data-group', 'Invoices', NAV);
  // Otro objeto sin grupos: el estado vacío.
  await page.getByTestId('property-groups').getByTestId('pg-entity').selectOption('deals');
  await expect(page.getByTestId('pg-empty')).toBeVisible();
  await owner.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await personContext(browser, ownerEmail, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `property-groups ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto('/en/app/crm/settings?tab=data', { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('property-groups');
        await expect(box.getByTestId('pg-row').first()).toBeVisible(NAV);
        // Con la confirmación de borrar abierta: la fila más ancha.
        await box.getByTestId('pg-row').first().getByTestId('pg-delete').click();
        await expect(box.getByTestId('pg-confirm')).toBeVisible();
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, label).toBeLessThanOrEqual(0);
        if (SHOTS) await (phone ? p : box).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
