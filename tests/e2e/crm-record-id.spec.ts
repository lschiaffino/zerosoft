import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * CRM: Record ID como en HubSpot. La ficha del contacto lo muestra en sus
 * propiedades, Editar columnas lo suma a la tabla, y un import con la columna
 * Record ID actualiza ese contacto. Workspace propio (la base es compartida).
 * Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `rid-owner-${uid()}@crm-rid-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'RID', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

test('Record ID en la ficha, como columna y para actualizar desde un import', async ({ browser }) => {
  const ctx = await ownWorkspace(browser);
  try {
    const contact = await ok<{ id: string }>(
      ctx.request.post('/api/crm/contacts', { data: { firstName: 'Rid', lastName: uid(), email: `rid-${uid()}@norte.test` } }),
    );
    const page = await ctx.newPage();

    // Ficha: propiedad de solo lectura con el id.
    await page.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    const prop = page.locator('[data-prop="recordId"]').filter({ visible: true }).first();
    await expect(prop.getByTestId('prop-readonly')).toContainText(contact.id);

    // Tabla: Editar columnas suma la columna Record ID.
    await page.goto('/en/app/crm/contacts', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('record-id-cell')).toHaveCount(0);
    await page.getByTestId('edit-columns-btn').click();
    await page.getByTestId('edit-columns-option-recordId').check();
    await page.getByTestId('edit-columns-apply').click();
    await expect(page.getByTestId('record-id-cell').filter({ hasText: contact.id })).toBeVisible();

    // Import: la columna Record ID actualiza ese contacto.
    const out = await ok<{ updated: number; created: number; errors: string[] }>(
      ctx.request.post('/api/crm/import', { data: { entity: 'contacts', mode: 'update', rows: [{ recordId: contact.id, jobTitle: 'Imported' }] } }),
    );
    expect(out).toMatchObject({ updated: 1, created: 0, errors: [] });
    const missing = await ok<{ errors: string[] }>(
      ctx.request.post('/api/crm/import', { data: { entity: 'contacts', mode: 'update', rows: [{ recordId: 'not-a-record', jobTitle: 'X' }] } }),
    );
    expect(missing.errors).toHaveLength(1);
    await page.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    await expect(page.locator('[data-prop="jobTitle"]').filter({ visible: true }).first()).toContainText('Imported');
  } finally {
    await ctx.close();
  }
});
