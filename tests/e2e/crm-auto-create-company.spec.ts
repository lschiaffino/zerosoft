import { expect, test, type APIResponse, type Browser } from '@playwright/test';

/**
 * CRM: "Crear y asociar empresas con los contactos" (como HubSpot). Apagado,
 * un contacto con email de trabajo queda sin empresa; un admin lo prende en
 * Ajustes › Datos y el contacto siguiente crea la empresa con ese dominio y
 * la muestra en su ficha. Workspace propio (la base es compartida). Datos
 * inventados.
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
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `autoco-owner-${uid()}@crm-autoco-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'AutoCo', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

test('un admin prende la creación de empresas y el contacto nuevo queda asociado', async ({ browser }) => {
  const ctx = await ownWorkspace(browser);
  try {
    const before = await ok<{ id: string; company_id: string | null }>(
      ctx.request.post('/api/crm/contacts', { data: { firstName: 'Off', email: `off@before-${uid()}.com` } }),
    );
    expect(before.company_id).toBeNull();

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
    const section = page.locator('[data-setting="crm-auto-company"]');
    const toggle = section.getByTestId('auto-create-company');
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await section.locator('button[type="submit"]').click();
    await expect(section.locator('[role="status"][data-tone="ok"]')).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('auto-create-company')).toBeChecked();

    const domain = `norte-${uid()}.com`;
    const contact = await ok<{ id: string; company_id: string | null }>(
      ctx.request.post('/api/crm/contacts', { data: { firstName: 'On', email: `ana@${domain}` } }),
    );
    expect(contact.company_id).toBeTruthy();
    const detail = await ok<{ company: { domain: string }; contacts: Array<{ id: string }> }>(ctx.request.get(`/api/crm/companies/${contact.company_id}`));
    expect(detail.company.domain).toBe(domain);
    expect(detail.contacts.map((c) => c.id)).toContain(contact.id);

    await page.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    await expect(page.locator(`a[href$="/app/crm/companies/${contact.company_id}"]`).filter({ visible: true }).first()).toBeVisible();
  } finally {
    await ctx.close();
  }
});
