import fs from 'fs';
import path from 'path';
import { expect as baseExpect, test, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM: listas de objetos propios (como los segmentos de HubSpot de un custom
 * object). Crear una lista estática de un objeto propio desde la página de
 * Listas eligiéndolo en el selector de objeto, buscar un registro y
 * agregarlo, sacarlo, y una lista dinámica del mismo objeto con Editar filtro
 * (las propiedades son las del objeto). El índice muestra el objeto de cada
 * lista. A 1280 y 390 sin scroll lateral, y en oscuro a 390. Cada prueba usa
 * una cuenta propia. Se busca por rol, testid o atributo; los nombres son
 * datos de la prueba. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
test.describe.configure({ timeout: 240_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function shot(page: Page, info: TestInfo, name: string, el?: Locator) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const body = el ? await el.screenshot() : await page.screenshot({ fullPage: true });
  await info.attach(name, { body, contentType: 'image/png' });
  const dir = process.env.E2E_SHOT_DIR;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function ok<T>(p: Promise<import('@playwright/test').APIResponse>, status = 200): Promise<T> {
  const res = await p;
  expect(res.status(), await res.text()).toBe(status);
  return (await res.json()) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Cuenta nueva, ya onboardeada y sin tours: su propio workspace. */
async function person(browser: Browser, opts: { width?: number } = {}) {
  const baseURL = test.info().project.use.baseURL as string;
  const email = `obj-lists-${uid()}@crm-custom-object-lists-e2e.io`;
  const ctx: BrowserContext = await browser.newContext({ baseURL, viewport: { width: opts.width ?? 1280, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.request.get('/api/notes');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'List Owner' WHERE id = ?", [id]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page, request: ctx.request, errors };
}

/** Espera la respuesta de la API que dispara la acción. */
async function waitApi(page: Page, action: () => Promise<unknown>, url: RegExp, method: string) {
  const done = page.waitForResponse((r) => url.test(r.url()) && r.request().method() === method);
  await action();
  const res = await done;
  expect(res.ok(), `${method} ${res.url()} → ${res.status()}`).toBe(true);
  return res;
}

const listRow = (page: Page, id: string) => page.locator(`[data-testid="list-row"][data-list-id="${id}"]`);
const memberRow = (page: Page, id: string) => page.locator(`[data-testid="list-member-row"][data-record-id="${id}"]`);

for (const width of [1280, 390] as const) {
  test(`listas de un objeto propio: crear, agregar, sacar, filtro (${width})`, async ({ browser }, info) => {
    test.setTimeout(480_000);
    const { ctx, page, request, errors } = await person(browser, { width });
    try {
      const tag = uid();
      const object = await ok<{ id: string; slug: string }>(
        request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}` } }),
        201,
      );
      const key = `obj:${object.id}`;
      const truck = await ok<{ id: string }>(request.post(`/api/crm/objects/${object.id}/records`, { data: { name: `Red truck ${tag}` } }), 201);
      const van = await ok<{ id: string }>(request.post(`/api/crm/objects/${object.id}/records`, { data: { name: `Blue van ${tag}` } }), 201);

      // Lista nueva del objeto desde la página de Listas: el objeto propio está en el selector de objeto.
      await page.goto('/en/app/crm/lists', { waitUntil: 'networkidle' });
      await page.keyboard.press('c');
      await page.getByRole('textbox', { name: 'Name' }).fill(`Fleet ${tag}`);
      await expect(page.getByTestId('list-form-object').locator(`option[value="${key}"]`)).toHaveCount(1);
      await page.getByTestId('list-form-object').selectOption(key);
      await page.getByTestId('list-form-kind').selectOption('static');
      await waitApi(page, () => page.getByTestId('list-form-save').click(), /\/api\/crm\/lists$/, 'POST');
      await page.waitForURL(/\/app\/crm\/lists\/[^/?]+$/);
      const listId = page.url().split('/').pop() as string;
      await expect(page.getByTestId('list-detail-object')).toHaveAttribute('data-entity', 'records');
      await expect(page.getByTestId('list-detail-object')).toHaveText(`Vehicles ${tag}`);
      await expect(page.getByTestId('list-members')).toHaveAttribute('data-entity', 'records');
      await expect(page.getByTestId('list-member-row')).toHaveCount(0);

      // Buscar el registro y agregarlo; la fila lleva a su ficha; sacarlo con el botón de la fila.
      await page.getByTestId('list-member-search').fill(`Red truck ${tag}`);
      const result = page.getByTestId('list-member-result').first();
      await expect(result).toBeVisible();
      await waitApi(page, () => result.getByTestId('list-member-add').click(), /\/api\/crm\/lists\/[^/]+\/members$/, 'POST');
      await expect(memberRow(page, truck.id)).toBeVisible();
      await expect(memberRow(page, truck.id).getByRole('link')).toHaveAttribute('href', new RegExp(`/app/crm/objects/${object.slug}/${truck.id}$`));
      await expect(memberRow(page, van.id)).toHaveCount(0);
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `object-lists-static-${width}`);
      await waitApi(page, () => memberRow(page, truck.id).getByTestId('list-member-remove').click(), /\/api\/crm\/lists\/[^/]+\/members$/, 'DELETE');
      await expect(memberRow(page, truck.id)).toHaveCount(0);

      // Lista dinámica del objeto: entra el que coincide con la búsqueda; el filtro ofrece las propiedades del objeto.
      const dyn = await ok<{ id: string }>(
        request.post('/api/crm/lists', { data: { name: `Blue ones ${tag}`, entity: key, kind: 'dynamic', filter: { q: `Blue van ${tag}` } } }),
        201,
      );
      await page.goto(`/en/app/crm/lists/${dyn.id}`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('list-detail-object')).toHaveAttribute('data-entity', 'records');
      await expect(memberRow(page, van.id)).toBeVisible();
      await expect(memberRow(page, truck.id)).toHaveCount(0);
      await expect(page.getByTestId('list-member-search')).toHaveCount(0);
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `object-lists-dynamic-${width}`);
      await page.getByTestId('list-filter-summary').getByRole('button').click();
      // El filtro es solo la búsqueda: sin reglas no hay selector de propiedad; se agrega una.
      await page.getByTestId('list-add-rule').click();
      const props = page.getByTestId('list-rules').getByRole('combobox', { name: 'Property' }).first();
      await expect(props.locator('option[value="owner"]')).toHaveCount(1);
      await expect(props.locator('option[value="updated"]')).toHaveCount(1);
      await expect(props.locator('option[value="stage"]')).toHaveCount(0);
      await expect(props.locator('option[value="lifecycle"]')).toHaveCount(0);

      // El índice muestra el objeto de cada lista, con el nombre del objeto propio.
      await page.goto('/en/app/crm/lists', { waitUntil: 'networkidle' });
      const cell = listRow(page, listId).getByTestId('list-row-object');
      await expect(cell).toHaveAttribute('data-entity', 'records');
      await expect(cell).toHaveText(`Vehicles ${tag}`);
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `object-lists-index-${width}`);
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('lista de un objeto propio en oscuro a 390', async ({ browser }, info) => {
  const { ctx, page, request, errors } = await person(browser, { width: 390 });
  try {
    const tag = uid();
    const object = await ok<{ id: string }>(request.post('/api/crm/objects', { data: { singular: `Property ${tag}`, plural: `Properties ${tag}` } }), 201);
    const ids: string[] = [];
    for (const name of [`Three bedroom apartment with a long description on the river side ${tag}`, `Studio ${tag}`]) {
      ids.push((await ok<{ id: string }>(request.post(`/api/crm/objects/${object.id}/records`, { data: { name } }), 201)).id);
    }
    const list = await ok<{ id: string }>(
      request.post('/api/crm/lists', { data: { name: `Listings ${tag}`, entity: `obj:${object.id}`, kind: 'static' } }),
      201,
    );
    await ok(request.post(`/api/crm/lists/${list.id}/members`, { data: { recordIds: ids } }));
    const baseURL = test.info().project.use.baseURL as string;
    await ctx.addCookies([{ name: 'zs_theme', value: 'dark', url: baseURL }]);
    await page.goto(`/en/app/crm/lists/${list.id}`, { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('list-member-row')).toHaveCount(2);
    expect(await sideScroll(page)).toBeLessThanOrEqual(0);
    await shot(page, info, 'object-lists-dark-390');
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
