import { expect, test } from '@playwright/test';

/**
 * CRM: labels de asociación deal ↔ empresa (HubSpot "association labels").
 * El admin crea el label; en la ficha del deal se elige en la tarjeta
 * Empresas, se guarda y se ve igual desde la ficha de la empresa. Datos
 * inventados; ids propios para no depender de lo que dejaron otros tests.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

test('elegir un label en la tarjeta Empresas del deal y verlo desde la empresa', async ({ page, request }) => {
  test.slow();
  const labelName = `Reseller ${uid()}`;
  const labelRes = await request.post('/api/crm/association-labels', { data: { pair: 'deal_company', name: labelName } });
  expect(labelRes.status(), await labelRes.text()).toBe(201);
  const label = (await labelRes.json()) as { id: string };
  const company = (await (await request.post('/api/crm/companies', { data: { name: `Dcl Co ${uid()}` } })).json()) as { id: string; name: string };
  const pipelines = (await (await request.get('/api/crm/pipelines')).json()) as { rows: Array<{ id: string; stages: Array<{ id: string }> }> };
  const pipeline = pipelines.rows[0];
  const dealRes = await request.post('/api/crm/deals', {
    data: { name: `Dcl deal ${uid()}`, pipelineId: pipeline.id, stageId: pipeline.stages[0].id, amount: 100, companyId: company.id },
  });
  expect(dealRes.ok(), await dealRes.text()).toBe(true);
  const dealId = ((await dealRes.json()) as { id: string }).id;

  await page.goto(`/en/app/crm/deals/${dealId}`, { waitUntil: 'networkidle' });
  const card = page.locator('[data-card="deal.companies"]');
  const select = card.getByRole('combobox', { name: `Label ${company.name}` });
  await expect(select).toHaveValue('');
  await expect(async () => {
    await select.selectOption(`custom:${label.id}`);
    await expect
      .poll(async () => {
        const list = (await (await request.get(`/api/crm/associations?type=deal&id=${dealId}`)).json()) as {
          companies?: Array<{ id: string; label?: string }>;
        };
        return list.companies?.find((c) => c.id === company.id)?.label ?? '';
      }, { timeout: 5000 })
      .toBe(`custom:${label.id}`);
  }).toPass({ timeout: 60_000 });

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('[data-card="deal.companies"]').getByRole('combobox', { name: `Label ${company.name}` })).toHaveValue(`custom:${label.id}`);

  await page.goto(`/en/app/crm/companies/${company.id}`, { waitUntil: 'networkidle' });
  const dealSelect = page.locator('[data-card="company.deals"]').getByRole('combobox');
  await expect(dealSelect).toHaveValue(`custom:${label.id}`);

  // Borrar el label lo saca del vínculo.
  expect((await request.delete(`/api/crm/association-labels?id=${label.id}`)).status()).toBe(204);
  const after = (await (await request.get(`/api/crm/associations?type=deal&id=${dealId}`)).json()) as {
    companies?: Array<{ id: string; label?: string }>;
  };
  expect(after.companies?.find((c) => c.id === company.id)?.label).toBe('');
});
