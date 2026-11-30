import { expect as baseExpect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * CRM: el constructor de reportes propios, como el visor de HubSpot: la tabla
 * de datos debajo del gráfico y, con un clic en una barra o una fila, los
 * registros que la forman, con el selector para pasar a un objeto asociado
 * que el reporte usa. Cada test crea su pipeline y sus registros con una marca
 * propia y filtra el reporte por ese pipeline. Se busca por testid y rol.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const PHONE = { width: 390, height: 844 };

test.describe.configure({ timeout: 150_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function seed(request: APIRequestContext, tag: string) {
  const p = (await (await request.post('/api/crm/pipelines', { data: { name: `Drill ${tag}` } })).json()) as { id: string };
  const stage = (await (await request.post(`/api/crm/pipelines/${p.id}/stages`, { data: { name: 'Demo', probability: 40 } })).json()) as { id: string };
  const company = (await (await request.post('/api/crm/companies', { data: { name: `Drill Co ${tag}`, industry: `Ind${tag}` } })).json()) as { id: string };
  const deal = await request.post('/api/crm/deals', { data: { pipelineId: p.id, stageId: stage.id, name: `Drill deal ${tag}`, amount: 700, companyId: company.id } });
  expect(deal.ok(), await deal.text()).toBe(true);
  const rep = await request.post('/api/crm/custom-reports', {
    data: { name: `Drill by industry ${tag}`, config: { source: 'deals', dimensions: [{ field: 'company.industry' }], metric: { agg: 'count' }, viz: 'bar', filters: [{ f: 'deal.pipeline', o: 'is', v: p.id }] } },
  });
  expect(rep.ok(), await rep.text()).toBe(true);
  return (await rep.json()) as { id: string };
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

test('report builder: data table, drill into a bar and switch to the associated object', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const report = await seed(request, tag);
  await page.goto(`/en/app/crm/reports/custom/${report.id}`, { waitUntil: 'networkidle' });
  const result = page.locator('.rb-result');
  await expect(result.getByTestId('rb-drill').first()).toBeVisible();

  // La tabla de datos debajo del gráfico, y se vuelve a ocultar.
  const toggle = page.getByTestId('rb-view-table');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('rb-data-table').getByTestId('rb-table')).toBeVisible();

  // Drill desde la barra: el deal; el selector pasa a su empresa.
  const drilled = page.waitForResponse((r) => r.url().includes('/api/crm/custom-reports/drill'));
  await result.locator('.rb-bar-row[data-testid="rb-drill"]').first().click();
  expect((await drilled).ok()).toBe(true);
  const drill = page.getByTestId('cdb-drill');
  await expect(drill.getByRole('button', { name: `Drill deal ${tag}` })).toBeVisible();
  const objects = drill.getByTestId('cdb-drill-objects');
  await expect(objects.getByTestId('cdb-drill-object-deal')).toHaveAttribute('aria-pressed', 'true');
  await objects.getByTestId('cdb-drill-object-company').click();
  await expect(drill.getByRole('button', { name: `Drill Co ${tag}` })).toBeVisible();
  await expect(objects.getByTestId('cdb-drill-object-company')).toHaveAttribute('aria-pressed', 'true');

  // El registro se abre en la vista previa; Esc la cierra a ella sola y después el panel.
  await drill.getByRole('button', { name: `Drill Co ${tag}` }).click();
  await expect(page.getByTestId('record-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('record-preview')).toHaveCount(0);
  await expect(drill).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drill).toBeHidden();

  // Desde la tabla de datos también.
  await page.getByTestId('rb-data-table').getByTestId('rb-drill').first().click();
  await expect(drill.getByRole('button', { name: `Drill deal ${tag}` })).toBeVisible();
  await drill.getByRole('button', { name: 'Close' }).click();
  await expect(drill).toBeHidden();

  await toggle.click();
  await expect(page.getByTestId('rb-data-table')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('report builder drill at 390: panel fits without side scroll', async ({ page, request }) => {
  const tag = uid();
  const report = await seed(request, tag);
  await page.setViewportSize(PHONE);
  await page.goto(`/en/app/crm/reports/custom/${report.id}`, { waitUntil: 'networkidle' });
  await page.locator('.rb-result').getByTestId('rb-drill').first().click();
  const drill = page.getByTestId('cdb-drill');
  await expect(drill.getByRole('button', { name: `Drill deal ${tag}` })).toBeVisible();
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);
  await page.keyboard.press('Escape');
  await expect(drill).toBeHidden();
});
