import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * CRM: labels de asociación deal ↔ empresa (HubSpot "association labels").
 * El admin crea dos labels; en la ficha del deal se eligen los dos en la
 * tarjeta Empresas (varias etiquetas por vínculo), se guardan y se ven igual
 * desde la ficha de la empresa. Borrar uno deja el otro. Datos inventados; ids
 * propios para no depender de lo que dejaron otros tests.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

/**
 * Marca exactamente `values` en el panel de etiquetas del botón y espera a que
 * el servidor lo guarde. Si la página todavía no hidrató, el clic no abre el
 * panel: se reintenta.
 */
async function pickLabels(page: Page, button: Locator, values: string[], saved: () => Promise<string[]>) {
  await expect(async () => {
    if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click();
    const pop = page.getByTestId('assoc-labels-pop');
    await expect(pop).toBeVisible({ timeout: 3_000 });
    for (const box of await pop.getByTestId('assoc-label-option').all()) {
      const want = values.includes((await box.getAttribute('data-value')) ?? '');
      if ((await box.isChecked()) === want) continue;
      await box.setChecked(want);
      await expect(box).toBeEnabled();
    }
    await expect.poll(async () => (await saved()).slice().sort(), { timeout: 5_000 }).toEqual(values.slice().sort());
  }).toPass({ timeout: 60_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('assoc-labels-pop')).toHaveCount(0);
}

test('elegir dos labels en la tarjeta Empresas del deal y verlos desde la empresa', async ({ page, request }) => {
  test.slow();
  const tag = uid();
  const created: Array<{ id: string }> = [];
  for (const name of [`Reseller ${tag}`, `Partner ${tag}`]) {
    const res = await request.post('/api/crm/association-labels', { data: { pair: 'deal_company', name } });
    expect(res.status(), await res.text()).toBe(201);
    created.push((await res.json()) as { id: string });
  }
  const [reseller, partner] = created.map((l) => `custom:${l.id}`);
  const company = (await (await request.post('/api/crm/companies', { data: { name: `Dcl Co ${tag}` } })).json()) as { id: string; name: string };
  const pipelines = (await (await request.get('/api/crm/pipelines')).json()) as { rows: Array<{ id: string; stages: Array<{ id: string }> }> };
  const pipeline = pipelines.rows[0];
  const dealRes = await request.post('/api/crm/deals', {
    data: { name: `Dcl deal ${tag}`, pipelineId: pipeline.id, stageId: pipeline.stages[0].id, amount: 100, companyId: company.id },
  });
  expect(dealRes.ok(), await dealRes.text()).toBe(true);
  const dealId = ((await dealRes.json()) as { id: string }).id;
  const savedLabels = async () => {
    const list = (await (await request.get(`/api/crm/associations?type=deal&id=${dealId}`)).json()) as {
      companies?: Array<{ id: string; label?: string; labels?: string[] }>;
    };
    return list.companies?.find((c) => c.id === company.id)?.labels ?? [];
  };

  await page.goto(`/en/app/crm/deals/${dealId}`, { waitUntil: 'networkidle' });
  const button = page.locator('[data-card="deal.companies"]').getByRole('button', { name: `Label ${company.name}` });
  await expect(button).toHaveAttribute('data-labels', '');
  await pickLabels(page, button, [reseller, partner], savedLabels);
  // El foco vuelve al botón al cerrar con Esc.
  await expect(button).toBeFocused();

  await page.reload({ waitUntil: 'networkidle' });
  const after = page.locator('[data-card="deal.companies"]').getByRole('button', { name: `Label ${company.name}` });
  await expect(after).toHaveAttribute('data-labels', `${reseller} ${partner}`);
  await expect(after).toContainText(`Reseller ${tag}`);
  await expect(after).toContainText(`Partner ${tag}`);

  await page.goto(`/en/app/crm/companies/${company.id}`, { waitUntil: 'networkidle' });
  const fromCompany = page.locator('[data-card="company.deals"]').getByTestId('assoc-labels-btn');
  await expect(fromCompany).toHaveAttribute('data-labels', `${reseller} ${partner}`);

  // Borrar un label lo saca del vínculo y deja el otro.
  expect((await request.delete(`/api/crm/association-labels?id=${created[0].id}`)).status()).toBe(204);
  expect(await savedLabels()).toEqual([partner]);
  expect((await request.delete(`/api/crm/association-labels?id=${created[1].id}`)).status()).toBe(204);
  expect(await savedLabels()).toEqual([]);
});
