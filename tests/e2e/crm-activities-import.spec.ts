import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';

/**
 * CRM: importar actividades (notas, llamadas, reuniones, tareas) desde un CSV en Ajustes › Importar y
 * exportar. Se elige Actividades, se pega el CSV, el mapeo sale solo, se importa, las actividades aparecen
 * en el timeline del contacto con su tipo, y el historial las deshace. Workspace propio (la base es
 * compartida). Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser, width: number) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `acimp-owner-${uid()}@crm-acimp-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'AcImp', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

for (const width of [1280, 390]) {
  test(`importar actividades desde CSV, verlas en el timeline y deshacer (${width})`, async ({ browser }) => {
    test.setTimeout(150_000);
    const ctx = await ownWorkspace(browser, width);
    const tag = `acimp${uid()}`;
    try {
      const email = `ana.${tag}@example.com`;
      const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: tag, email } }));
      const page = await ctx.newPage();
      await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('crm-import-history')).toHaveAttribute('data-state', 'ready');

      await page.getByTestId('imp-entity').selectOption('activities');
      const csv = [
        'Type,Subject,Notes,Date,Direction,Outcome,Duration,Email',
        `Note,,Note ${tag},2026-03-04 14:30,,,,${email}`,
        `Call,Call ${tag},Talked about pricing,2026-03-05 10:00,Outbound,Connected,00:12:00,${email}`,
        `Note,,Orphan ${tag},2026-03-06,,,,nobody.${tag}@example.com`,
      ].join('\n');
      await page.getByTestId('imp-textarea').fill(csv);
      await page.getByTestId('imp-parse').click();
      await page.getByTestId('imp-next').click();
      // El mapeo sugerido: cada columna a su campo.
      const selects = page.getByTestId('imp-map-select');
      await expect(selects).toHaveCount(8);
      const mapped = await selects.evaluateAll((els) => els.map((e) => (e as HTMLSelectElement).value));
      expect(mapped).toEqual(['activityType', 'subject', 'body', 'activityDate', 'direction', 'outcome', 'duration', 'contactEmail']);
      await noSideScroll(page);
      await page.getByTestId('imp-run').click();
      await expect(page.getByTestId('imp-result')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId('imp-created')).toHaveText('2');
      await noSideScroll(page);

      const row = page.getByTestId('crm-import-row');
      await expect(row).toHaveCount(1);
      await expect(row.getByTestId('crm-import-created')).toHaveText('2');

      // En el timeline del contacto: la nota y la llamada, con su tipo.
      await page.goto(`/en/app/crm/contacts/${contact.id}?tab=activity`, { waitUntil: 'networkidle' });
      const items = page.getByTestId('record-panel-activity').getByTestId('crm-timeline-item');
      await expect(items.filter({ hasText: `Note ${tag}` })).toHaveAttribute('data-type', 'note');
      await expect(items.filter({ hasText: `Call ${tag}` })).toHaveAttribute('data-type', 'call');
      await noSideScroll(page);

      // Deshacer desde el historial: el timeline queda sin ellas.
      await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
      await page.getByTestId('crm-import-row').getByTestId('crm-import-undo').click();
      await page.getByRole('alertdialog').getByTestId('confirm-dialog-confirm').click();
      await expect(page.getByTestId('crm-import-row')).toHaveAttribute('data-undone', 'true');
      await page.goto(`/en/app/crm/contacts/${contact.id}?tab=activity`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('record-panel-activity')).toBeVisible();
      await expect(items.filter({ hasText: tag })).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });
}
