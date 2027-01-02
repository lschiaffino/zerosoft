import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: la lista de propiedades de Ajustes › Datos como la de HubSpot. Se busca
 * (Esc limpia), se filtra por tipo y grupo, se ve en cuántos registros se usa
 * cada una, se exporta a CSV, y una propiedad se archiva (sale de la lista,
 * sus valores quedan), se restaura y se borra del archivo. A 1280 y a 390.
 * Después, la lista con el archivo abierto pasa la auditoría en los cinco
 * aspectos, en claro y oscuro. Un workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}), acceptDownloads: true });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

async function seed(ctx: import('@playwright/test').BrowserContext) {
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Props', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'plan', label: 'Plan', type: 'select', options: ['Free', 'Pro'], group: 'Billing' } }));
  await ok(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'seats', label: 'Seats', type: 'number' } }));
  await ok(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'deals', name: 'vat_id', label: 'VAT number', type: 'text', group: 'Billing' } }));
  await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', custom: { plan: 'Pro', seats: 12 } } }));
}

const item = (page: Page, name: string) => page.locator(`[data-testid="cf-item"][data-field="${name}"]`);

/** Abre Propiedades archivadas (en dev, un clic antes de hidratar se pierde: se reintenta si sigue cerrado). */
async function openArchive(page: Page) {
  const toggle = page.getByTestId('cf-archived-toggle');
  await expect(async () => {
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true', { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
}

for (const phone of [false, true]) {
  test(`Ajustes › Datos: buscar, filtrar, exportar y archivar propiedades (${phone ? 390 : 1280})`, async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const email = `props-${uid()}@crm-props-e2e.test`;
    const ctx = await contextFor(browser, baseURL!, email, phone, 'light');
    try {
      await seed(ctx);
      const page = await ctx.newPage();
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      const items = page.getByTestId('cf-item');
      await expect(items).toHaveCount(3);

      // Uso: el plan y los asientos están en un contacto; el VAT en ninguno.
      await expect(item(page, 'plan').getByTestId('cf-usage')).toHaveAttribute('data-count', '1');
      await expect(item(page, 'vat_id').getByTestId('cf-usage')).toHaveAttribute('data-count', '0');

      // Búsqueda por nombre interno; Esc la limpia.
      const search = page.getByTestId('cf-search');
      await search.fill('vat_');
      await expect(items).toHaveCount(1);
      await expect(item(page, 'vat_id')).toBeVisible();
      await search.press('Escape');
      await expect(search).toHaveValue('');
      await expect(items).toHaveCount(3);

      // Filtros por tipo y grupo; sin resultados, un botón los limpia.
      await page.getByTestId('cf-filter-type').selectOption('number');
      await expect(items).toHaveCount(1);
      await expect(item(page, 'seats')).toBeVisible();
      await page.getByTestId('cf-filter-group').selectOption('Billing');
      await expect(items).toHaveCount(0);
      await expect(page.getByTestId('cf-no-match')).toBeVisible();
      await page.getByTestId('cf-no-match').getByRole('button').click();
      await expect(items).toHaveCount(3);
      await page.getByTestId('cf-filter-group').selectOption('Billing');
      await expect(items).toHaveCount(2);

      // Export de lo que se ve.
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('cf-export').click()]);
      const csv = readFileSync((await download.path())!, 'utf8');
      expect(csv).toContain('plan');
      expect(csv).toContain('vat_id');
      expect(csv).not.toContain('seats');
      await page.getByTestId('cf-filter-group').selectOption('');

      // Archivar: pide confirmación, sale de la lista y aparece en el archivo.
      await item(page, 'seats').getByTestId('cf-archive').click();
      const archived = page.waitForResponse((r) => r.url().includes('/archive') && r.request().method() === 'POST');
      await item(page, 'seats').getByTestId('cf-archive-yes').click();
      expect((await archived).ok()).toBe(true);
      await expect(item(page, 'seats')).toHaveCount(0);
      await expect(page.getByTestId('cf-archived-toggle')).toHaveAttribute('aria-expanded', 'false');
      await openArchive(page);
      const row = page.locator('[data-testid="cf-archived-item"][data-field="seats"]');
      await expect(row).toBeVisible();

      // Sigue archivada al recargar; restaurar la devuelve con su valor.
      await page.reload({ waitUntil: 'networkidle' });
      await expect(item(page, 'seats')).toHaveCount(0);
      await openArchive(page);
      // El archivo dice cuándo se borra para siempre: a los 90 días de archivarla.
      const purgeAt = Date.parse((await row.getByTestId('cf-archived-purge').getAttribute('data-purge-at')) ?? '');
      expect(Math.round((purgeAt - Date.now()) / 86_400_000)).toBe(90);
      await row.getByTestId('cf-restore').click();
      await expect(item(page, 'seats')).toHaveCount(1);
      await expect(item(page, 'seats').getByTestId('cf-usage')).toHaveAttribute('data-count', '1');
      await expect(page.getByTestId('cf-archived')).toHaveCount(0);

      // Archivar otra vez y borrar del archivo.
      await item(page, 'seats').getByTestId('cf-archive').click();
      await item(page, 'seats').getByTestId('cf-archive-yes').click();
      await expect(item(page, 'seats')).toHaveCount(0);
      await openArchive(page);
      await row.getByTestId('cf-purge').click();
      await row.getByTestId('cf-purge-yes').click();
      await expect(page.getByTestId('cf-archived')).toHaveCount(0);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
    } finally {
      await ctx.close();
    }
  });
}

test('Ajustes › Datos: la lista de propiedades con el archivo abierto en los cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  const email = `props-looks-${uid()}@crm-props-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  const errors: string[] = [];
  try {
    await seed(ctx);
    const fields = await ok<{ rows: Array<{ id: string; name: string }> }>(ctx.request.get('/api/crm/custom-fields?entity=contacts'));
    const seats = fields.rows.find((f) => f.name === 'seats')!;
    await ok(ctx.request.post(`/api/crm/custom-fields/${seats.id}/archive`));
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        for (const phone of [false, true]) {
          const c = await contextFor(browser, baseURL!, email, phone, theme);
          try {
            await ok(c.request.put('/api/profile/look', { data: { look } }));
            const p = await c.newPage();
            p.on('pageerror', (e) => errors.push(`${p.url()} pageerror ${e.message}`));
            p.on('response', (r) => {
              if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
            });
            await p.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
            await expect(p.locator('html')).toHaveAttribute('data-look', look);
            await openArchive(p);
            await settle(p);
            const label = `crm props ${look} ${theme} ${phone ? 390 : 1280}`;
            await p.getByTestId('cf-toolbar').scrollIntoViewIfNeeded();
            if (process.env.E2E_SHOTS) {
              await p.locator('[data-testid="cf-toolbar"]').locator('xpath=..').screenshot({ path: test.info().outputPath(`${label.replace(/ /g, '-')}.png`) });
            }
            await check(p, label, { tap: phone });
          } finally {
            await c.close();
          }
        }
      }
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
