import fs from 'fs';
import path from 'path';
import { expect as baseExpect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';

/**
 * CRM: "Elegir los N de esta vista" en las tablas de Tickets y de Leads, como
 * en HubSpot. Con toda la página elegida, un aviso ofrece elegir todos los que
 * coinciden con la vista (más allá de las 25 filas); Agregar a lista los suma
 * todos, el server vuelve a evaluar la vista. Cambiar el filtro suelta esa
 * selección. A 1280 y 390, claro y oscuro y en los cinco aspectos, sin scroll
 * lateral. Cada prueba usa una cuenta propia. Se busca por rol, testid o
 * atributo; los nombres son datos de la prueba. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
test.describe.configure({ timeout: 360_000 });
const expect = baseExpect.configure({ timeout: 20_000 });
// Capturas: E2E_SHOTS_DIR local; en CI quedan en e2e-results/shots (artefacto e2e-results del job).
const SHOTS = process.env.E2E_SHOTS_DIR || (process.env.CI ? 'e2e-results/shots/crm-ticket-lead-select-matching' : '');
const PAGE = 25;
const MORE = PAGE + 2;

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function shot(page: Page, name: string, el?: Locator) {
  if (!SHOTS) return;
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  fs.mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, `${name}.png`);
  if (el) await el.screenshot({ path: file });
  else await page.screenshot({ path: file, fullPage: true });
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
async function person(browser: Browser, width: number) {
  const baseURL = test.info().project.use.baseURL as string;
  const email = `tl-all-${uid()}@crm-ticket-lead-select-matching-e2e.io`;
  const ctx: BrowserContext = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.request.get('/api/notes');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'View Owner' WHERE id = ?", [id]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page, request: ctx.request, errors, baseURL };
}

async function createMany(request: APIRequestContext, kind: 'tickets' | 'leads', names: string[]): Promise<string[]> {
  const ids: string[] = [];
  // De a pocos: el server de CI es uno solo.
  for (let i = 0; i < names.length; i += 5) {
    const batch = await Promise.all(
      names.slice(i, i + 5).map(async (name) => {
        const res = await request.post(`/api/crm/${kind}`, { data: { name } });
        expect(res.status(), await res.text()).toBe(201);
        return ((await res.json()) as { id: string }).id;
      }),
    );
    ids.push(...batch);
  }
  return ids;
}

/** Más tickets y leads que una página, y una lista estática vacía de cada objeto. */
async function seed(page: Page, request: APIRequestContext, withLeads = true) {
  const tag = uid();
  // Abrir Tickets y Leads siembra sus pipelines y etapas.
  await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
  await page.goto('/en/app/crm/leads', { waitUntil: 'networkidle' });
  const names = Array.from({ length: MORE }, (_, i) => `Case ${tag} ${String(i).padStart(2, '0')}`);
  const tickets = await createMany(request, 'tickets', names);
  const leads = withLeads ? await createMany(request, 'leads', names) : [];
  const list = async (entity: string) => {
    const res = await request.post('/api/crm/lists', { data: { name: `Everyone ${tag} ${entity}`, entity, kind: 'static' } });
    expect(res.status(), await res.text()).toBe(201);
    return ((await res.json()) as { id: string }).id;
  };
  return { tag, tickets, leads, ticketList: await list('tickets'), leadList: await list('leads') };
}

async function members(listId: string): Promise<number> {
  return Number((await sql('SELECT COUNT(*) AS n FROM crm_list_records WHERE list_id = ?', [listId]))[0].n);
}

/** Elige toda la página con la casilla de la cabecera (o la de arriba de las tarjetas en el teléfono). */
async function selectPage(page: Page, width: number) {
  await page.getByTestId(width === 390 ? 'record-select-all-mobile' : 'record-select-all').check();
  await expect(page.getByTestId('crm-bulk-bar').getByTestId('bulk-count')).toContainText(String(PAGE));
}

async function inViewport(el: Locator, width: number) {
  const box = (await el.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
}

for (const width of [1280, 390] as const) {
  test(`tickets y leads: elegir todos los de la vista y agregarlos a una lista (${width})`, async ({ browser }) => {
    const { ctx, page, request, errors } = await person(browser, width);
    try {
      const s = await seed(page, request);

      for (const [kind, listId] of [
        ['tickets', s.ticketList],
        ['leads', s.leadList],
      ] as const) {
        await page.goto(`/en/app/crm/${kind}?q=${encodeURIComponent(s.tag)}`, { waitUntil: 'networkidle' });
        // Sin elegir nada, no hay aviso.
        await expect(page.getByTestId('select-all-banner')).toHaveCount(0);
        await selectPage(page, width);
        const banner = page.getByTestId('select-all-banner');
        await expect(banner).toBeVisible();
        await inViewport(banner, width);
        await shot(page, `${kind}-page-selected-${width}`);

        await banner.getByTestId('select-all-matching').click();
        await expect(page.getByTestId('select-all-clear')).toBeVisible();
        const bar = page.getByTestId('crm-bulk-bar');
        await expect(bar.getByTestId('bulk-count')).toContainText(String(MORE));
        expect(await sideScroll(page)).toBeLessThanOrEqual(0);

        await bar.getByTestId('bulk-list').click();
        await bar.getByTestId('bulk-list-select').selectOption(listId);
        await inViewport(bar, width);
        await shot(page, `${kind}-view-selected-${width}`);
        const added = page.waitForResponse((r) => r.url().includes(`/api/crm/lists/${listId}/members`) && r.request().method() === 'POST');
        await bar.getByTestId('bulk-list-add').click();
        const res = await added;
        expect(res.status()).toBe(200);
        // La barra mandó la vista, no los ids de la página.
        expect(JSON.parse(res.request().postData() ?? '{}')).toHaveProperty('matching');
        await expect(page.getByTestId('bulk-notice')).toBeVisible();
        await expect(page.getByTestId('crm-bulk-bar')).toHaveCount(0);
        await expect(page.getByTestId('select-all-banner')).toHaveCount(0);
        expect(await members(listId)).toBe(MORE);

        // "Quitar la selección" suelta todo.
        await selectPage(page, width);
        await page.getByTestId('select-all-matching').click();
        await page.getByTestId('select-all-clear').click();
        await expect(page.getByTestId('crm-bulk-bar')).toHaveCount(0);
        await expect(page.getByTestId('select-all-banner')).toHaveCount(0);
      }
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('con una sola página no se ofrece elegir más, y soltar una fila vuelve a la página', async ({ browser }) => {
  const { ctx, page, request, errors } = await person(browser, 1280);
  try {
    const s = await seed(page, request, false);
    // Un solo ticket en la vista: toda la página es toda la vista.
    await page.goto(`/en/app/crm/tickets?q=${encodeURIComponent(`${s.tag} 00`)}`, { waitUntil: 'networkidle' });
    await page.getByTestId('record-select-all').check();
    await expect(page.getByTestId('crm-bulk-bar')).toBeVisible();
    await expect(page.getByTestId('select-all-banner')).toHaveCount(0);

    // Con la vista entera elegida, soltar una fila deja solo las de la página.
    await page.goto(`/en/app/crm/tickets?q=${encodeURIComponent(s.tag)}`, { waitUntil: 'networkidle' });
    await selectPage(page, 1280);
    await page.getByTestId('select-all-matching').click();
    await expect(page.getByTestId('bulk-count')).toContainText(String(MORE));
    await page.getByTestId('record-select').first().uncheck();
    await expect(page.getByTestId('bulk-count')).toContainText(String(PAGE - 1));
    await expect(page.getByTestId('select-all-banner')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('el aviso de elegir toda la vista en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser }) => {
  const { ctx, page, request, errors, baseURL } = await person(browser, 1280);
  try {
    const s = await seed(page, request, false);
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      await switchLook(page, look, request);
      for (const theme of ['light', 'dark'] as const) {
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        for (const width of [1280, 390] as const) {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(`/en/app/crm/tickets?q=${encodeURIComponent(s.tag)}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          await selectPage(page, width);
          await page.getByTestId('select-all-matching').click();
          const banner = page.getByTestId('select-all-banner');
          await expect(banner.getByTestId('select-all-clear')).toBeVisible();
          await inViewport(banner, width);
          await inViewport(page.getByTestId('crm-bulk-bar'), width);
          expect(await sideScroll(page)).toBeLessThanOrEqual(0);
          await shot(page, `tickets-view-selected-${look}-${theme}-${width}`);
        }
      }
    }
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
