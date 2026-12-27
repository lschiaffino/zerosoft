import { expect, test, type Page } from '@playwright/test';

// API v1 del CRM para quien migra desde HubSpot: lotes, propiedades, owners y listas.
const uid = () => Math.random().toString(36).slice(2, 8);

const createdKeys: string[] = [];
const cleanup: Array<() => Promise<unknown>> = [];

test.afterEach(async ({ page }) => {
  for (const fn of cleanup.splice(0).reverse()) await fn().catch(() => null);
  for (const id of createdKeys.splice(0)) await page.request.delete(`/api/keys/${id}`).catch(() => null);
});

async function noHorizontalScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > innerWidth ${inner}`).toBeLessThanOrEqual(inner + 1);
}

type Batch = { succeeded: number; failed: number; results: Array<{ status: number; id?: string }> };

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`CRM API: lote de contactos, propiedades, owners y una lista (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const keyRes = await page.request.post('/api/keys', { data: { name: `e2e crm batch ${uid()}`, scopes: ['crm:read', 'crm:write'] } });
    expect(keyRes.ok(), await keyRes.text()).toBeTruthy();
    const key = (await keyRes.json()) as { id: string; key: string };
    createdKeys.push(key.id);
    const headers = { authorization: `Bearer ${key.key}` };
    const tag = uid();

    // Alta por lote: dos contactos en una llamada.
    const created = await page.request.post('/api/v1/crm/contacts/batch', {
      headers,
      data: { action: 'create', inputs: [{ firstName: `Batch A ${tag}`, email: `a-${tag}@batch.test` }, { firstName: `Batch B ${tag}`, email: `b-${tag}@batch.test` }] },
    });
    expect(created.status(), await created.text()).toBe(200);
    const batch = (await created.json()) as Batch;
    expect(batch).toMatchObject({ succeeded: 2, failed: 0 });
    const ids = batch.results.map((r) => r.id!);
    cleanup.push(() => page.request.post('/api/v1/crm/contacts/batch', { headers, data: { action: 'delete', inputs: ids.map((id) => ({ id })) } }));

    // Edición por lote con una entrada que no existe: 207 y cada una con su status.
    const updated = await page.request.post('/api/v1/crm/contacts/batch', {
      headers,
      data: { action: 'update', inputs: [{ id: ids[0], jobTitle: 'CTO' }, { id: 'missing-id', jobTitle: 'x' }] },
    });
    expect(updated.status()).toBe(207);
    expect(((await updated.json()) as Batch).results.map((r) => r.status)).toEqual([200, 404]);

    // Definiciones y owners para mapear un import.
    const props = (await (await page.request.get('/api/v1/crm/properties?object=contacts', { headers })).json()) as { properties: Array<{ field: string }> };
    expect(props.properties.map((p) => p.field)).toEqual(expect.arrayContaining(['firstName', 'email', 'ownerId']));
    const owners = (await (await page.request.get('/api/v1/crm/owners', { headers })).json()) as { owners: Array<{ id: string }> };
    expect(owners.owners.length).toBeGreaterThan(0);

    // Una lista estática con los dos contactos, armada por la API.
    const listRes = await page.request.post('/api/v1/crm/lists', { headers, data: { name: `API list ${tag}`, kind: 'static' } });
    expect(listRes.status()).toBe(201);
    const list = (await listRes.json()) as { id: string };
    cleanup.push(() => page.request.delete(`/api/v1/crm/lists/${list.id}`, { headers }));
    const added = await page.request.post(`/api/v1/crm/lists/${list.id}/members`, { headers, data: { contactIds: ids } });
    expect(await added.json()).toEqual({ changed: 2 });

    // La lista se ve en la app con sus dos contactos.
    await page.goto(`/en/app/crm/lists/${list.id}`, { waitUntil: 'networkidle' });
    for (const id of ids) await expect(page.locator(`a[href$="/app/crm/contacts/${id}"]`).first()).toBeVisible();
    await noHorizontalScroll(page);

    // Y está documentada en /docs.
    await page.goto('/en/docs#section-crm-lists');
    await expect(page.locator('#section-crm-lists')).toBeVisible();
    await expect(page.locator('#contacts-batch')).toBeAttached();
    await expect(page.locator('#properties-list')).toBeAttached();
    await noHorizontalScroll(page);
  });
}
