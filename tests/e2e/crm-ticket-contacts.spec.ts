import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * CRM: varios contactos por ticket, como en HubSpot. La tarjeta Contacto de la ficha del ticket suma contactos, marca
 * el principal, deja cambiarlo y quitar cualquiera; el ticket aparece en la ficha de cada uno de sus contactos.
 * Cada test crea sus registros con una marca propia; nombres y direcciones inventados.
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

async function seed(request: APIRequestContext, tag: string) {
  const mk = (first: string) => ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: first, lastName: `Tc ${tag}`, email: `${first.toLowerCase()}-${tag}@tickets.example` } }));
  const [ana, beto, caro] = [await mk('Ana'), await mk('Beto'), await mk('Caro')];
  const ticket = await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Several contacts ${tag}` } }));
  return { ana: ana.id, beto: beto.id, caro: caro.id, ticket: ticket.id };
}

async function searchAndPick(page: Page, panel: Locator, text: string) {
  await panel.getByTestId('assoc-add').click();
  const input = panel.getByTestId('assoc-picker-search');
  await expect(input).toBeFocused();
  const searched = page.waitForResponse((r) => r.url().includes('/api/crm/associations/search') && r.url().includes('type=contact'));
  await input.fill(text);
  expect((await searched).ok()).toBe(true);
  await panel.getByTestId('assoc-picker-option').first().click();
}

const row = (card: Locator, contactId: string) => card.locator('.assoc-row').filter({ has: card.page().locator(`a[href$="/app/crm/contacts/${contactId}"]`) });

test('la ficha del ticket suma contactos, cambia el principal y quita uno; el ticket aparece en cada contacto', async ({ page, request }) => {
  const tag = uid();
  const s = await seed(request, tag);
  await page.goto(`/en/app/crm/tickets/${s.ticket}?tab=related`, { waitUntil: 'networkidle' });
  const card = page.locator('[data-card="ticket.contact"]');

  // El primero queda como contacto del ticket; con uno solo no hace falta decir cuál es el principal.
  await searchAndPick(page, card, `Ana Tc ${tag}`);
  await expect(row(card, s.ana)).toBeVisible();
  await expect(card).not.toContainText('Primary');
  // Se puede seguir agregando (antes el ticket llevaba un solo contacto).
  await searchAndPick(page, card, `Beto Tc ${tag}`);
  await expect(row(card, s.beto)).toBeVisible();
  await searchAndPick(page, card, `Caro Tc ${tag}`);
  await expect(row(card, s.caro)).toBeVisible();
  await expect(card.locator('.assoc-row')).toHaveCount(3);
  await expect(row(card, s.ana)).toContainText('Primary');
  await expect(row(card, s.beto).getByRole('button', { name: 'Make primary' })).toBeVisible();
  // El que ya está no se ofrece de nuevo.
  await card.getByTestId('assoc-add').click();
  await card.getByTestId('assoc-picker-search').fill(`Tc ${tag}`);
  await expect(card.getByTestId('assoc-picker-option')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(card.getByTestId('assoc-picker')).toHaveCount(0);

  let list = await ok<Contacts>(request.get(`/api/crm/tickets/${s.ticket}/contacts`));
  expect(list.contacts.map((c) => [c.id, c.primary])).toEqual([
    [s.ana, true],
    [s.beto, false],
    [s.caro, false],
  ]);
  expect(((await (await request.get(`/api/crm/tickets/${s.ticket}`)).json()) as { contact_id: string }).contact_id).toBe(s.ana);

  // Cambiar el principal: la columna Contacto del ticket pasa a ser ese.
  await row(card, s.caro).getByRole('button', { name: 'Make primary' }).click();
  await expect(row(card, s.caro)).toContainText('Primary');
  await expect(row(card, s.ana).getByRole('button', { name: 'Make primary' })).toBeVisible();
  await expect.poll(async () => ((await (await request.get(`/api/crm/tickets/${s.ticket}`)).json()) as { contact_id: string }).contact_id).toBe(s.caro);

  // Quitar el principal asciende al más antiguo de los demás.
  await row(card, s.caro).getByRole('button', { name: /^Remove / }).click();
  await expect(row(card, s.caro)).toHaveCount(0);
  await expect(card.locator('.assoc-row')).toHaveCount(2);
  list = await ok<Contacts>(request.get(`/api/crm/tickets/${s.ticket}/contacts`));
  expect(list.contacts.filter((c) => c.primary)).toHaveLength(1);
  expect(list.contacts.map((c) => c.id).sort()).toEqual([s.ana, s.beto].sort());

  // El ticket está en la ficha de los dos contactos que quedan, y ya no en la del que se quitó.
  for (const [id, has] of [[s.ana, true], [s.beto, true], [s.caro, false]] as const) {
    const tickets = await ok<{ rows: Array<{ id: string }> }>(request.get(`/api/crm/tickets?contactId=${id}`));
    expect(tickets.rows.some((t) => t.id === s.ticket), `contacto ${id}`).toBe(has);
  }
  await page.goto(`/en/app/crm/contacts/${s.beto}?tab=related`, { waitUntil: 'networkidle' });
  await expect(page.locator(`a[href$="/app/crm/tickets/${s.ticket}"]`).first()).toBeVisible();
});

test('la API de contactos del ticket: agregar, principal, quitar, y lo que no existe', async ({ request, browser, baseURL }) => {
  const tag = uid();
  const s = await seed(request, tag);
  const url = `/api/crm/tickets/${s.ticket}/contacts`;
  expect((await request.post(url, { data: { contactId: s.ana } })).status()).toBe(201);
  expect((await request.post(url, { data: { contactId: s.ana } })).status()).toBe(200);
  const withBeto = await ok<Contacts>(request.post(url, { data: { contactId: s.beto, primary: true } }));
  expect(withBeto.contacts.map((c) => [c.id, c.primary])).toEqual([
    [s.beto, true],
    [s.ana, false],
  ]);
  // Un contacto que no existe es una referencia inválida, como en el resto del CRM.
  const missing = await request.post(url, { data: { contactId: 'does-not-exist' } });
  expect(missing.status()).toBe(400);
  expect(await missing.json()).toMatchObject({ error: 'invalid_contact' });
  expect((await request.post(url, { data: {} })).status()).toBe(400);
  expect((await request.post('/api/crm/tickets/does-not-exist/contacts', { data: { contactId: s.ana } })).status()).toBe(404);
  expect((await request.delete(`${url}?contactId=${s.caro}`)).status()).toBe(404);
  const after = await ok<Contacts>(request.delete(`${url}?contactId=${s.beto}`));
  expect(after.contacts.map((c) => [c.id, c.primary])).toEqual([[s.ana, true]]);
  // Otro workspace no ve ni toca los contactos de este ticket.
  const other = await browser.newContext({ baseURL: baseURL! });
  await other.addCookies([{ name: 'zs_e2e_as', value: `other-${tag}@crm-ticket-contacts-e2e.test`, url: baseURL! }]);
  try {
    await ok(other.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Other ${tag}`, locale: 'en', apps: ['crm'] } }));
    expect((await other.request.get(url)).status()).toBe(404);
    expect((await other.request.post(url, { data: { contactId: s.ana } })).status()).toBe(404);
    expect((await other.request.delete(`${url}?contactId=${s.ana}`)).status()).toBe(404);
  } finally {
    await other.close();
  }
  expect((await ok<Contacts>(request.get(url))).contacts.map((c) => c.id)).toEqual([s.ana]);
});

test('la tarjeta con varios contactos en los cinco aspectos a 390: nada se sale y lo que se toca mide 40px', async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  const tag = uid();
  // Un workspace propio: cambiar el aspecto no toca a los demás tests.
  const email = `looks-${tag}@crm-ticket-contacts-e2e.test`;
  const ctx = await browser.newContext({ baseURL: baseURL!, viewport: PHONE, hasTouch: true, isMobile: true });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  try {
    await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Ticket contacts ${tag}`, locale: 'en', apps: ['crm'] } }));
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const s = await seed(ctx.request, tag);
    for (const id of [s.ana, s.beto, s.caro]) await ok(ctx.request.post(`/api/crm/tickets/${s.ticket}/contacts`, { data: { contactId: id } }));
    const page = await ctx.newPage();
    for (const look of LOOKS) {
      await switchLook(page, look, ctx.request);
      await page.goto(`/en/app/crm/tickets/${s.ticket}?tab=related`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const card = page.locator('[data-card="ticket.contact"]');
      await expect(card.locator('.assoc-row')).toHaveCount(3);
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll, `${look}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
      const r = row(card, s.beto);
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
