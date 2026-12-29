import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

/**
 * CRM: "+ Agregar" en la ficha del lead y de la tarea busca en el servidor
 * entre todos los registros que la persona ve (como contactos, empresas y
 * deals), no solo entre los primeros que la página trae precargados.
 * Cada test crea sus registros con una marca propia; se busca por testid y rol.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const PHONE = { width: 390, height: 844 };

test.describe.configure({ timeout: 150_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<{ ok(): boolean; text(): Promise<string>; json(): Promise<unknown> }>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function seed(request: APIRequestContext, tag: string) {
  const company = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Assoc Co ${tag}` } }));
  const contact = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Assoc', lastName: `Person ${tag}`, email: `assoc-${tag}@search.example` } }));
  return { company: company.id, contact: contact.id };
}

/** Abre el selector del panel, tipea y espera la respuesta de la búsqueda de asociaciones. */
async function searchAndPick(page: Page, panel: Locator, type: 'contact' | 'company' | 'deal', text: string) {
  await panel.getByTestId('assoc-add').click();
  const input = panel.getByTestId('assoc-picker-search');
  await expect(input).toBeFocused();
  const searched = page.waitForResponse((r) => r.url().includes('/api/crm/associations/search') && r.url().includes(`type=${type}`));
  await input.fill(text);
  expect((await searched).ok()).toBe(true);
  await panel.getByTestId('assoc-picker-option').first().click();
}

async function noSideScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${client}`).toBeLessThanOrEqual(client);
}

test('lead record: contact and company pickers search the server', async ({ page, request }) => {
  const tag = uid();
  const s = await seed(request, tag);
  const lead = await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name: `Assoc lead ${tag}` } }));
  await page.goto(`/en/app/crm/leads/${lead.id}?tab=related`, { waitUntil: 'networkidle' });

  // La ficha del lead en columnas: contacto y empresa son tarjetas de la derecha.
  const contactCard = page.locator('[data-card="lead.contact"]');
  const companyCard = page.locator('[data-card="lead.company"]');
  await searchAndPick(page, contactCard, 'contact', `Person ${tag}`);
  await expect(contactCard.locator(`a[href$="/app/crm/contacts/${s.contact}"]`)).toBeVisible();
  // Con el contacto puesto se pueden sumar más (un lead lleva varios, como en HubSpot).
  await expect(contactCard.getByTestId('assoc-add')).toBeVisible();

  await searchAndPick(page, companyCard, 'company', `Assoc Co ${tag}`);
  await expect(companyCard.locator(`a[href$="/app/crm/companies/${s.company}"]`)).toBeVisible();
});

test('task record: pickers search the server, Esc closes, 390 has no side scroll', async ({ page, request }) => {
  const tag = uid();
  const s = await seed(request, tag);
  const created = await ok<{ id?: string; activity?: { id: string } }>(request.post('/api/crm/activities', { data: { type: 'task', subject: `Assoc task ${tag}` } }));
  const taskId = created.id ?? created.activity!.id;
  await page.setViewportSize(PHONE);
  await page.goto(`/en/app/crm/tasks/${taskId}`, { waitUntil: 'networkidle' });

  const panels = page.locator('.record-summary-block').filter({ has: page.getByTestId('assoc-add') });
  const contactPanel = panels.first();
  // Esc cierra el selector sin elegir.
  await contactPanel.getByTestId('assoc-add').click();
  await expect(contactPanel.getByTestId('assoc-picker')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(contactPanel.getByTestId('assoc-picker')).toHaveCount(0);

  await searchAndPick(page, contactPanel, 'contact', `Person ${tag}`);
  await expect(page.locator(`a[href$="/app/crm/contacts/${s.contact}"]`).first()).toBeVisible();
  await noSideScroll(page);
});
