import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * CRM: varios contactos y varias empresas por lead, como en HubSpot. Las tarjetas Contactos y Empresas de la ficha
 * y de la vista previa del lead suman registros, marcan el principal, dejan cambiarlo y quitar cualquiera; el lead
 * aparece en la ficha de cada uno. Cada test crea sus registros con una marca propia; nombres inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const PHONE = { width: 390, height: 844 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

test.describe.configure({ timeout: 180_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<{ ok(): boolean; text(): Promise<string>; json(): Promise<unknown> }>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

type Contacts = { contacts: Array<{ id: string; name: string; primary: boolean }>; hidden: number };
type Companies = { companies: Array<{ id: string; name: string; primary: boolean }>; hidden: number };

async function seed(request: APIRequestContext, tag: string) {
  const person = (first: string) =>
    ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: first, lastName: `Lco ${tag}`, email: `${first.toLowerCase()}-${tag}@lead-assoc.example` } }));
  const company = (name: string) => ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `${name} Lco ${tag}` } }));
  const [ana, beto, caro] = [await person('Ana'), await person('Beto'), await person('Caro')];
  const [acme, bolt] = [await company('Acme'), await company('Bolt')];
  const lead = await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name: `Several people ${tag}` } }));
  return { ana: ana.id, beto: beto.id, caro: caro.id, acme: acme.id, bolt: bolt.id, lead: lead.id };
}

async function searchAndPick(page: Page, panel: Locator, type: 'contact' | 'company', text: string) {
  await panel.getByTestId('assoc-add').click();
  const input = panel.getByTestId('assoc-picker-search');
  await expect(input).toBeFocused();
  const searched = page.waitForResponse((r) => r.url().includes('/api/crm/associations/search') && r.url().includes(`type=${type}`));
  await input.fill(text);
  expect((await searched).ok()).toBe(true);
  await panel.getByTestId('assoc-picker-option').first().click();
}

const row = (card: Locator, kind: 'contacts' | 'companies', id: string) =>
  card.locator('.assoc-row').filter({ has: card.page().locator(`a[href$="/app/crm/${kind}/${id}"]`) });
const leadRow = async (request: APIRequestContext, id: string) => ok<{ contact_id: string | null; company_id: string | null }>(request.get(`/api/crm/leads/${id}`));

test('la ficha del lead suma contactos y empresas, cambia el principal y quita uno; el lead aparece en cada uno', async ({ page, request }) => {
  const tag = uid();
  const s = await seed(request, tag);
  await page.goto(`/en/app/crm/leads/${s.lead}?tab=related`, { waitUntil: 'networkidle' });
  const card = page.locator('[data-card="lead.contact"]');

  await searchAndPick(page, card, 'contact', `Ana Lco ${tag}`);
  await expect(row(card, 'contacts', s.ana)).toBeVisible();
  // Con uno solo no se marca el principal.
  await expect(row(card, 'contacts', s.ana).getByRole('button', { name: 'Make primary' })).toHaveCount(0);
  // Se puede seguir agregando (antes el lead llevaba un solo contacto).
  await searchAndPick(page, card, 'contact', `Beto Lco ${tag}`);
  await expect(row(card, 'contacts', s.beto)).toBeVisible();
  await searchAndPick(page, card, 'contact', `Caro Lco ${tag}`);
  await expect(card.locator('.assoc-row')).toHaveCount(3);
  await expect(row(card, 'contacts', s.beto).getByRole('button', { name: 'Make primary' })).toBeVisible();
  await expect(row(card, 'contacts', s.ana).getByRole('button', { name: 'Make primary' })).toHaveCount(0);
  // El que ya está no se ofrece de nuevo; Esc cierra el buscador.
  await card.getByTestId('assoc-add').click();
  await card.getByTestId('assoc-picker-search').fill(`Lco ${tag}`);
  await expect(card.getByTestId('assoc-picker-option')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(card.getByTestId('assoc-picker')).toHaveCount(0);
  // Arriba, junto al principal, cuántos más tiene.
  await expect(page.getByTestId('lead-contacts-more').first()).toBeVisible();

  let list = await ok<Contacts>(request.get(`/api/crm/leads/${s.lead}/contacts`));
  expect(list.contacts.map((c) => [c.id, c.primary])).toEqual([
    [s.ana, true],
    [s.beto, false],
    [s.caro, false],
  ]);
  expect((await leadRow(request, s.lead)).contact_id).toBe(s.ana);

  // Cambiar el principal: la columna Contacto del lead pasa a ser ese.
  await row(card, 'contacts', s.caro).getByRole('button', { name: 'Make primary' }).click();
  await expect(row(card, 'contacts', s.ana).getByRole('button', { name: 'Make primary' })).toBeVisible();
  await expect.poll(async () => (await leadRow(request, s.lead)).contact_id).toBe(s.caro);

  // Quitar el principal asciende al más antiguo de los demás.
  await row(card, 'contacts', s.caro).getByRole('button', { name: /^Remove / }).click();
  await expect(row(card, 'contacts', s.caro)).toHaveCount(0);
  await expect(card.locator('.assoc-row')).toHaveCount(2);
  list = await ok<Contacts>(request.get(`/api/crm/leads/${s.lead}/contacts`));
  expect(list.contacts.filter((c) => c.primary)).toHaveLength(1);
  expect(list.contacts.map((c) => c.id).sort()).toEqual([s.ana, s.beto].sort());

  // Empresas: dos, la segunda no es principal.
  const companies = page.locator('[data-card="lead.company"]');
  await searchAndPick(page, companies, 'company', `Acme Lco ${tag}`);
  await searchAndPick(page, companies, 'company', `Bolt Lco ${tag}`);
  await expect(companies.locator('.assoc-row')).toHaveCount(2);
  expect((await ok<Companies>(request.get(`/api/crm/leads/${s.lead}/companies`))).companies.map((c) => [c.id, c.primary])).toEqual([
    [s.acme, true],
    [s.bolt, false],
  ]);

  // El lead está en la ficha de cada contacto que quedó y en la de la empresa que no es la principal.
  for (const [id, has] of [[s.ana, true], [s.beto, true], [s.caro, false]] as const) {
    const leads = await ok<{ rows: Array<{ id: string }> }>(request.get(`/api/crm/leads?contactId=${id}`));
    expect(leads.rows.some((l) => l.id === s.lead), `contacto ${id}`).toBe(has);
  }
  await page.goto(`/en/app/crm/companies/${s.bolt}?tab=related`, { waitUntil: 'networkidle' });
  await expect(page.locator(`a[href$="/app/crm/leads/${s.lead}"]`).first()).toBeVisible();
});

test('la vista previa del lead suma un segundo contacto y deja cambiar el principal', async ({ page, request }) => {
  const tag = uid();
  const s = await seed(request, tag);
  await ok(request.post(`/api/crm/leads/${s.lead}/contacts`, { data: { contactId: s.ana } }));
  await page.goto(`/en/app/crm/leads?q=${encodeURIComponent(`Several people ${tag}`)}`, { waitUntil: 'networkidle' });
  await page.getByTestId('leads-table').getByTestId('record-name').first().click();
  const preview = page.getByTestId('record-preview');
  const card = preview.locator('[data-preview-section="contacts"]');
  await expect(card.locator('.preview-sec-count')).toHaveText('1');
  // Con un contacto puesto, "Agregar" sigue ahí.
  await card.getByTestId('preview-assoc-contacts-add').click();
  const input = card.getByRole('combobox');
  await expect(input).toBeFocused();
  await input.fill(`Beto Lco ${tag}`);
  await card.getByRole('option', { name: new RegExp(`Beto Lco ${tag}`) }).click();
  await expect(card.locator('.preview-sec-count')).toHaveText('2');
  await expect.poll(async () => (await ok<Contacts>(request.get(`/api/crm/leads/${s.lead}/contacts`))).contacts.map((c) => c.id)).toEqual([s.ana, s.beto]);
  await row(card, 'contacts', s.beto).getByRole('button', { name: 'Make primary' }).click();
  await expect.poll(async () => (await leadRow(request, s.lead)).contact_id).toBe(s.beto);
  await expect(row(card, 'contacts', s.ana).getByRole('button', { name: 'Make primary' })).toBeVisible();
  // Esc cierra la vista previa.
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
});

test('la API de contactos y empresas del lead: agregar, principal, quitar, y lo que no existe', async ({ request, browser, baseURL }) => {
  const tag = uid();
  const s = await seed(request, tag);
  const url = `/api/crm/leads/${s.lead}/contacts`;
  expect((await request.post(url, { data: { contactId: s.ana } })).status()).toBe(201);
  expect((await request.post(url, { data: { contactId: s.ana } })).status()).toBe(200);
  const withBeto = await ok<Contacts>(request.post(url, { data: { contactId: s.beto, primary: true } }));
  expect(withBeto.contacts.map((c) => [c.id, c.primary])).toEqual([
    [s.beto, true],
    [s.ana, false],
  ]);
  const missing = await request.post(url, { data: { contactId: 'does-not-exist' } });
  expect(missing.status()).toBe(400);
  expect(await missing.json()).toMatchObject({ error: 'invalid_contact' });
  expect((await request.post(url, { data: {} })).status()).toBe(400);
  expect((await request.post('/api/crm/leads/does-not-exist/contacts', { data: { contactId: s.ana } })).status()).toBe(404);
  expect((await request.delete(`${url}?contactId=${s.caro}`)).status()).toBe(404);
  const after = await ok<Contacts>(request.delete(`${url}?contactId=${s.beto}`));
  expect(after.contacts.map((c) => [c.id, c.primary])).toEqual([[s.ana, true]]);

  const curl = `/api/crm/leads/${s.lead}/companies`;
  expect((await request.post(curl, { data: { companyId: s.acme } })).status()).toBe(201);
  const both = await ok<Companies>(request.post(curl, { data: { companyId: s.bolt } }));
  expect(both.companies.map((c) => [c.id, c.primary])).toEqual([
    [s.acme, true],
    [s.bolt, false],
  ]);
  // La lectura del lead trae todos sus asociados (lo que usa la vista previa).
  const lead = await ok<{ associations: { contacts: { records: unknown[] }; companies: { records: unknown[] } } }>(request.get(`/api/crm/leads/${s.lead}`));
  expect(lead.associations.contacts.records).toHaveLength(1);
  expect(lead.associations.companies.records).toHaveLength(2);

  // Otro workspace no ve ni toca los asociados de este lead.
  const other = await browser.newContext({ baseURL: baseURL! });
  await other.addCookies([{ name: 'zs_e2e_as', value: `other-${tag}@crm-lead-assoc-e2e.test`, url: baseURL! }]);
  try {
    await ok(other.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Other ${tag}`, locale: 'en', apps: ['crm'] } }));
    expect((await other.request.get(url)).status()).toBe(404);
    expect((await other.request.post(url, { data: { contactId: s.ana } })).status()).toBe(404);
    expect((await other.request.delete(`${curl}?companyId=${s.acme}`)).status()).toBe(404);
  } finally {
    await other.close();
  }
  expect((await ok<Contacts>(request.get(url))).contacts.map((c) => c.id)).toEqual([s.ana]);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`las tarjetas con varios contactos en los cinco aspectos a 390 (${scheme}): nada se sale y lo que se toca mide 40px`, async ({ browser, baseURL }) => {
    test.setTimeout(400_000);
    const tag = uid();
    // Un workspace propio: cambiar el aspecto no toca a los demás tests.
    const email = `looks-${scheme}-${tag}@crm-lead-assoc-e2e.test`;
    const ctx = await browser.newContext({ baseURL: baseURL!, viewport: PHONE, hasTouch: true, isMobile: true, colorScheme: scheme });
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
    try {
      await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Lead assoc ${tag}`, locale: 'en', apps: ['crm'] } }));
      await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
      const s = await seed(ctx.request, `${tag}-with-a-rather-long-surname-to-wrap`);
      for (const id of [s.ana, s.beto, s.caro]) await ok(ctx.request.post(`/api/crm/leads/${s.lead}/contacts`, { data: { contactId: id } }));
      const page = await ctx.newPage();
      for (const look of LOOKS) {
        await switchLook(page, look, ctx.request);
        await page.goto(`/en/app/crm/leads/${s.lead}?tab=related`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const card = page.locator('[data-card="lead.contact"]');
        await expect(card.locator('.assoc-row')).toHaveCount(3);
        const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
        expect(view.scroll, `${look}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
        const r = row(card, 'contacts', s.beto);
        await r.scrollIntoViewIfNeeded();
        const box = (await r.boundingBox())!;
        expect(box.x + box.width, `${look}: la fila se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
        for (const [name, control] of Object.entries({ remove: r.getByRole('button', { name: /^Remove / }), primary: r.getByRole('button', { name: 'Make primary' }) })) {
          const b = (await control.boundingBox())!;
          expect(b.x + b.width, `${look}: ${name} se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
          expect(b.height, `${look}: ${name} mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
        }
      }
    } finally {
      await ctx.close();
    }
  });
}
