import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM en vivo también en tickets y objetos propios: con la pestaña abierta,
 * un cambio hecho desde otro lado (la API, como lo haría un compañero o una
 * integración) se ve sin recargar en la tabla y el board de tickets, la ficha
 * de un ticket, el listado de un objeto propio y la ficha de uno de sus
 * registros. Lo que la persona no ve nunca dispara nada (eso lo cubre
 * tests/unit/crm-ticket-object-live.test.ts). A 1280 y a 390. Cada caso usa un
 * workspace propio. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

test.describe.configure({ timeout: 120_000 });

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>, status?: number): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  if (status) expect(r.status()).toBe(status);
  return (await r.json()) as T;
}

async function setup(browser: Browser, baseURL: string, width: number) {
  const email = `live-to-${uid()}@crm-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width <= 390 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Live', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 500) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return { ctx, page, errors };
}

/** El título de la ficha: el nombre, con el botón "Rename" adentro desde que se renombra en el lugar. */
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( Rename)?$`) });

for (const width of [1280, 390]) {
  test(`tickets en vivo: tabla, board y ficha (${width})`, async ({ browser, baseURL }) => {
    const { ctx, page, errors } = await setup(browser, baseURL!, width);
    const tag = uid();
    const tk = await ok<{ id: string; stage_id: string }>(ctx.request.post('/api/crm/tickets', { data: { name: `Tk ${tag}`, priority: 'low' } }), 201);

    // Tabla: un ticket nuevo y un nombre cambiado aparecen solos.
    await page.goto(`/en/app/crm/tickets?q=${tag}`, { waitUntil: 'networkidle' });
    const table = page.getByTestId('tickets-table');
    await expect(table.getByRole('link', { name: `Tk ${tag}`, exact: true })).toBeVisible();
    await ok(ctx.request.patch(`/api/crm/tickets/${tk.id}`, { data: { name: `Tk ${tag} renamed` } }));
    await ok(ctx.request.post('/api/crm/tickets', { data: { name: `Tk ${tag} new`, priority: 'high' } }), 201);
    await expect(table.getByRole('link', { name: `Tk ${tag} renamed`, exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(table.getByRole('link', { name: `Tk ${tag} new`, exact: true })).toBeVisible({ timeout: 20_000 });

    // Board: el ticket pasa de columna cuando otro lo mueve.
    await page.goto('/en/app/crm/tickets?view=board', { waitUntil: 'networkidle' });
    const board = page.getByTestId('tickets-board');
    const open = board.locator('[data-testid="tickets-board-col"][data-kind="open"]');
    const secondId = (await open.nth(1).getAttribute('data-stage'))!;
    const second = board.locator(`[data-testid="tickets-board-col"][data-stage="${secondId}"]`);
    await expect(second.getByTestId('ticket-card-name').filter({ hasText: `Tk ${tag} renamed` })).toHaveCount(0);
    await ok(ctx.request.patch(`/api/crm/tickets/${tk.id}`, { data: { stageId: secondId } }));
    await expect(second.getByTestId('ticket-card-name').filter({ hasText: `Tk ${tag} renamed` })).toHaveCount(1, { timeout: 20_000 });

    // Ficha: el nombre cambia solo.
    await page.goto(`/en/app/crm/tickets/${tk.id}`, { waitUntil: 'networkidle' });
    await expect(title(page, `Tk ${tag} renamed`)).toBeVisible();
    await ok(ctx.request.patch(`/api/crm/tickets/${tk.id}`, { data: { name: `Tk ${tag} again` } }));
    await expect(title(page, `Tk ${tag} again`)).toBeVisible({ timeout: 20_000 });

    const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
    expect(scroll).toBeLessThanOrEqual(inner + 1);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test(`objetos propios en vivo: listado y ficha (${width})`, async ({ browser, baseURL }) => {
    const { ctx, page, errors } = await setup(browser, baseURL!, width);
    const tag = uid();
    const obj = await ok<{ id: string; slug: string }>(ctx.request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}`, primaryLabel: 'Plate' } }), 201);
    const truck = await ok<{ id: string }>(ctx.request.post(`/api/crm/objects/${obj.id}/records`, { data: { name: `Truck ${tag}` } }), 201);

    // Listado: un registro nuevo (también con la lista ya cargada) y un nombre cambiado aparecen solos.
    await page.goto(`/en/app/crm/objects/${obj.slug}`, { waitUntil: 'networkidle' });
    const table = page.getByTestId('object-records');
    await expect(table.getByRole('link', { name: `Truck ${tag}`, exact: true })).toBeVisible();
    await ok(ctx.request.post(`/api/crm/objects/${obj.id}/records`, { data: { name: `Van ${tag}` } }), 201);
    await ok(ctx.request.patch(`/api/crm/records/${truck.id}`, { data: { name: `Truck ${tag} renamed` } }));
    await expect(table.getByRole('link', { name: `Van ${tag}`, exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(table.getByRole('link', { name: `Truck ${tag} renamed`, exact: true })).toBeVisible({ timeout: 20_000 });

    // Ficha: el nombre cambia solo.
    await page.goto(`/en/app/crm/objects/${obj.slug}/${truck.id}`, { waitUntil: 'networkidle' });
    await expect(title(page, `Truck ${tag} renamed`)).toBeVisible();
    await ok(ctx.request.patch(`/api/crm/records/${truck.id}`, { data: { name: `Truck ${tag} again` } }));
    await expect(title(page, `Truck ${tag} again`)).toBeVisible({ timeout: 20_000 });

    // Borrado por otro: la ficha avisa y ofrece volver en vez de un 404.
    expect((await ctx.request.delete(`/api/crm/records/${truck.id}`)).status()).toBe(204);
    await expect(page.getByTestId('record-gone')).toBeVisible({ timeout: 20_000 });

    const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
    expect(scroll).toBeLessThanOrEqual(inner + 1);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
