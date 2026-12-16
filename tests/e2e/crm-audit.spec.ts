import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * CRM › Registro de auditoría (lib/crm-audit.ts): un admin llega desde Ajustes › Acceso, ve el pipeline
 * que creó y el export que bajó, filtra por categoría, persona y fechas, pagina y baja el CSV. A 1280 en
 * claro y a 390 en oscuro, sin scroll lateral. Datos inventados; la base es compartida, así que cada
 * prueba busca lo suyo por el nombre único que creó.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

async function seed(request: APIRequestContext) {
  const tag = uid();
  const pipeline = `Audit ${tag}`;
  const res = await request.post('/api/crm/pipelines', { data: { name: pipeline } });
  expect(res.ok(), await res.text()).toBeTruthy();
  const exp = await request.get('/api/crm/export?entity=deals&format=csv');
  expect(exp.ok()).toBeTruthy();
  return { tag, pipeline };
}

async function noSideScroll(page: Page) {
  const { over, offenders } = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > w + 0.5)
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} [${(el as HTMLElement).dataset.testid ?? ''}] ${Math.round(el.getBoundingClientRect().right)}`);
    return { over: document.documentElement.scrollWidth - w, offenders };
  });
  expect(over, `sin scroll lateral: ${offenders.join(' | ')}`).toBeLessThanOrEqual(0);
}

for (const [name, viewport, colorScheme] of [
  ['1280 claro', DESKTOP, 'light'],
  ['390 oscuro', PHONE, 'dark'],
] as const) {
  test.describe(`registro de auditoría a ${name}`, () => {
    test.use({ viewport, colorScheme });

    test('desde Ajustes › Acceso: el pipeline creado y el export, filtros, CSV y vacío', async ({ page, request }) => {
      test.setTimeout(180_000);
      const { pipeline } = await seed(request);

      await page.goto('/en/app/crm/settings?tab=access', { waitUntil: 'networkidle' });
      await page.getByTestId('crm-audit-link').click();
      // La primera vez la página se compila (next dev) o se carga en frío: más margen que el de un expect.
      await expect(page).toHaveURL(/\/app\/crm\/audit/, { timeout: 60_000 });
      const table = page.getByTestId('crm-audit');
      await expect(table).toBeVisible();
      await expect(table.locator('[data-testid="crm-audit-row"][data-action="export.file"]').first()).toBeVisible();
      await noSideScroll(page);

      // Pestaña Ajustes: solo eventos de ajustes, y entre ellos el pipeline que se creó.
      await page.getByTestId('crm-audit-tab-settings').click();
      await expect(page.getByTestId('crm-audit-tab-settings')).toHaveAttribute('aria-current', 'page');
      const rows = page.getByTestId('crm-audit-row');
      await expect(rows.first()).toBeVisible();
      const categories = await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-category')));
      expect(new Set(categories)).toEqual(new Set(['settings']));
      await expect(rows.filter({ hasText: pipeline }).first()).toHaveAttribute('data-action', 'settings.pipeline_created');

      // Persona: la que está logueada (la primera opción con valor); conserva la pestaña.
      const actor = page.getByTestId('crm-audit-actor');
      const value = await actor.locator('option').nth(1).getAttribute('value');
      await actor.selectOption(value!);
      await page.getByTestId('crm-audit-apply').click();
      await expect(page).toHaveURL(new RegExp(`actor=${value}`));
      await expect(page).toHaveURL(/category=settings/);
      await expect(rows.filter({ hasText: pipeline }).first()).toBeVisible();

      // CSV de lo filtrado: trae el pipeline.
      const href = (await page.getByTestId('crm-audit-csv').getAttribute('href'))!;
      expect(href).toContain('action=settings');
      const csv = await request.get(href);
      expect(csv.ok()).toBeTruthy();
      expect(csv.headers()['content-type']).toContain('text/csv');
      expect((await csv.text()).includes(pipeline)).toBe(true);

      // Fechas sin eventos: vacío con su texto, y Sacar filtros vuelve a todo.
      await page.getByTestId('crm-audit-from').fill('2099-01-01');
      await page.getByTestId('crm-audit-apply').click();
      await expect(page).toHaveURL(/from=2099-01-01/);
      await expect(page.getByTestId('crm-audit')).toHaveCount(0);
      await expect(page.getByTestId('crm-audit-empty')).toHaveAttribute('data-filtered', 'true');
      await noSideScroll(page);
      await page.getByTestId('crm-audit-clear').click();
      await expect(page).toHaveURL(/\/app\/crm\/audit$/);
      await expect(page.getByTestId('crm-audit-tab-all')).toHaveAttribute('aria-current', 'page');
      await expect(table).toBeVisible();
      await noSideScroll(page);
    });
  });
}

