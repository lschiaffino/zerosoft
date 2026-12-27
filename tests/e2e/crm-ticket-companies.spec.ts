import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * CRM: varias empresas por ticket, como en HubSpot. La tarjeta Empresa de la ficha del ticket suma empresas, marca
 * la principal, deja cambiarla y quitar cualquiera; el ticket aparece en la ficha de cada una de sus empresas.
 * Cada test crea sus registros con una marca propia; nombres inventados.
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

type Companies = { companies: Array<{ id: string; name: string; primary: boolean }>; hidden: number };

async function seed(request: APIRequestContext, tag: string) {
  const mk = (name: string) => ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `${name} Tco ${tag}` } }));
  const [acme, bolt, coda] = [await mk('Acme'), await mk('Bolt'), await mk('Coda')];
  const ticket = await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Several companies ${tag}` } }));
  return { acme: acme.id, bolt: bolt.id, coda: coda.id, ticket: ticket.id };
}

async function searchAndPick(page: Page, panel: Locator, text: string) {
  await panel.getByTestId('assoc-add').click();
  const input = panel.getByTestId('assoc-picker-search');
  await expect(input).toBeFocused();
  const searched = page.waitForResponse((r) => r.url().includes('/api/crm/associations/search') && r.url().includes('type=company'));
  await input.fill(text);
  expect((await searched).ok()).toBe(true);
  await panel.getByTestId('assoc-picker-option').first().click();
}

const row = (card: Locator, companyId: string) => card.locator('.assoc-row').filter({ has: card.page().locator(`a[href$="/app/crm/companies/${companyId}"]`) });

test('la ficha del ticket suma empresas, cambia la principal y quita una; el ticket aparece en cada empresa', async ({ page, request }) => {
  const tag = uid();
  const s = await seed(request, tag);
  await page.goto(`/en/app/crm/tickets/${s.ticket}?tab=related`, { waitUntil: 'networkidle' });
  const card = page.locator('[data-card="ticket.company"]');

  // La primera queda como empresa del ticket; con una sola no hace falta decir cuál es la principal.
  await searchAndPick(page, card, `Acme Tco ${tag}`);
  await expect(row(card, s.acme)).toBeVisible();
  await expect(card).not.toContainText('Primary');
  // Se puede seguir agregando (antes el ticket llevaba una sola empresa).
  await searchAndPick(page, card, `Bolt Tco ${tag}`);
  await expect(row(card, s.bolt)).toBeVisible();
  await searchAndPick(page, card, `Coda Tco ${tag}`);
  await expect(row(card, s.coda)).toBeVisible();
  await expect(card.locator('.assoc-row')).toHaveCount(3);
  await expect(row(card, s.acme)).toContainText('Primary');
  await expect(row(card, s.bolt).getByRole('button', { name: 'Make primary' })).toBeVisible();
  // La que ya está no se ofrece de nuevo.
  await card.getByTestId('assoc-add').click();
  await card.getByTestId('assoc-picker-search').fill(`Tco ${tag}`);
  await expect(card.getByTestId('assoc-picker-option')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(card.getByTestId('assoc-picker')).toHaveCount(0);

  let list = await ok<Companies>(request.get(`/api/crm/tickets/${s.ticket}/companies`));
  expect(list.companies.map((c) => [c.id, c.primary])).toEqual([
    [s.acme, true],
    [s.bolt, false],
    [s.coda, false],
  ]);
  expect(((await (await request.get(`/api/crm/tickets/${s.ticket}`)).json()) as { company_id: string }).company_id).toBe(s.acme);

  // Cambiar la principal: la columna Empresa del ticket pasa a ser esa.
  await row(card, s.coda).getByRole('button', { name: 'Make primary' }).click();
  await expect(row(card, s.coda)).toContainText('Primary');
  await expect(row(card, s.acme).getByRole('button', { name: 'Make primary' })).toBeVisible();
  await expect.poll(async () => ((await (await request.get(`/api/crm/tickets/${s.ticket}`)).json()) as { company_id: string }).company_id).toBe(s.coda);

  // Quitar la principal asciende a la más antigua de las demás.
  await row(card, s.coda).getByRole('button', { name: /^Remove / }).click();
  await expect(row(card, s.coda)).toHaveCount(0);
  await expect(card.locator('.assoc-row')).toHaveCount(2);
  list = await ok<Companies>(request.get(`/api/crm/tickets/${s.ticket}/companies`));
  expect(list.companies.filter((c) => c.primary)).toHaveLength(1);
  expect(list.companies.map((c) => c.id).sort()).toEqual([s.acme, s.bolt].sort());

  // El ticket está en la ficha de las dos empresas que quedan, y ya no en la de la que se quitó.
  for (const [id, has] of [[s.acme, true], [s.bolt, true], [s.coda, false]] as const) {
    const tickets = await ok<{ rows: Array<{ id: string }> }>(request.get(`/api/crm/tickets?companyId=${id}`));
    expect(tickets.rows.some((t) => t.id === s.ticket), `empresa ${id}`).toBe(has);
  }
  await page.goto(`/en/app/crm/companies/${s.bolt}?tab=related`, { waitUntil: 'networkidle' });
  await expect(page.locator(`a[href$="/app/crm/tickets/${s.ticket}"]`).first()).toBeVisible();
});

test('la API de empresas del ticket: agregar, principal, quitar, y lo que no existe', async ({ request, browser, baseURL }) => {
  const tag = uid();
  const s = await seed(request, tag);
  const url = `/api/crm/tickets/${s.ticket}/companies`;
  expect((await request.post(url, { data: { companyId: s.acme } })).status()).toBe(201);
  expect((await request.post(url, { data: { companyId: s.acme } })).status()).toBe(200);
  const withBolt = await ok<Companies>(request.post(url, { data: { companyId: s.bolt, primary: true } }));
  expect(withBolt.companies.map((c) => [c.id, c.primary])).toEqual([
    [s.bolt, true],
    [s.acme, false],
  ]);
  // Una empresa que no existe es una referencia inválida, como en el resto del CRM.
  const missing = await request.post(url, { data: { companyId: 'does-not-exist' } });
  expect(missing.status()).toBe(400);
  expect(await missing.json()).toMatchObject({ error: 'invalid_company' });
  expect((await request.post(url, { data: {} })).status()).toBe(400);
  expect((await request.post('/api/crm/tickets/does-not-exist/companies', { data: { companyId: s.acme } })).status()).toBe(404);
  expect((await request.delete(`${url}?companyId=${s.coda}`)).status()).toBe(404);
  const after = await ok<Companies>(request.delete(`${url}?companyId=${s.bolt}`));
  expect(after.companies.map((c) => [c.id, c.primary])).toEqual([[s.acme, true]]);
  // Otro workspace no ve ni toca las empresas de este ticket.
  const other = await browser.newContext({ baseURL: baseURL! });
  await other.addCookies([{ name: 'zs_e2e_as', value: `other-${tag}@crm-ticket-companies-e2e.test`, url: baseURL! }]);
  try {
    await ok(other.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Other ${tag}`, locale: 'en', apps: ['crm'] } }));
    expect((await other.request.get(url)).status()).toBe(404);
    expect((await other.request.post(url, { data: { companyId: s.acme } })).status()).toBe(404);
    expect((await other.request.delete(`${url}?companyId=${s.acme}`)).status()).toBe(404);
  } finally {
    await other.close();
  }
  expect((await ok<Companies>(request.get(url))).companies.map((c) => c.id)).toEqual([s.acme]);
});

test('la tarjeta con varias empresas en los cinco aspectos a 390: nada se sale y lo que se toca mide 40px', async ({ browser, baseURL }) => {
  test.setTimeout(400_000);
  const tag = uid();
  // Un workspace propio: cambiar el aspecto no toca a los demás tests.
  const email = `looks-${tag}@crm-ticket-companies-e2e.test`;
  const ctx = await browser.newContext({ baseURL: baseURL!, viewport: PHONE, hasTouch: true, isMobile: true });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  try {
    await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Ticket companies ${tag}`, locale: 'en', apps: ['crm'] } }));
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const s = await seed(ctx.request, tag);
    for (const id of [s.acme, s.bolt, s.coda]) await ok(ctx.request.post(`/api/crm/tickets/${s.ticket}/companies`, { data: { companyId: id } }));
    const page = await ctx.newPage();
    for (const look of LOOKS) {
      await switchLook(page, look, ctx.request);
      await page.goto(`/en/app/crm/tickets/${s.ticket}?tab=related`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const card = page.locator('[data-card="ticket.company"]');
      await expect(card.locator('.assoc-row')).toHaveCount(3);
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll, `${look}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
      const r = row(card, s.bolt);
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
