import fs from 'fs';
import path from 'path';
import { expect as baseExpect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM: "Agregar a lista" desde las tablas de Tickets y de Leads, como en
 * HubSpot. Se eligen filas con su casilla (o todas con la de la cabecera), la
 * barra de abajo ofrece las listas estáticas del objeto y agregar deja a los
 * elegidos en la lista (el filtro "Miembro de la lista" los muestra). Sin
 * listas del objeto no hay casillas. A 1280 y 390, claro y oscuro y en los
 * cinco aspectos, sin scroll lateral. Cada prueba usa una cuenta propia. Se
 * busca por rol, testid o atributo; los nombres son datos de la prueba. Datos
 * inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
test.describe.configure({ timeout: 300_000 });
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
async function person(browser: Browser, width: number) {
  const baseURL = test.info().project.use.baseURL as string;
  const email = `tl-add-${uid()}@crm-ticket-lead-add-to-list-e2e.io`;
  const ctx: BrowserContext = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.request.get('/api/notes');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'List Owner' WHERE id = ?", [id]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page, request: ctx.request, errors, baseURL };
}

/** Dos tickets y dos leads; con `lists`, una lista estática vacía de cada objeto. */
async function seed(page: Page, request: APIRequestContext, lists = true) {
  const tag = uid();
  // Abrir Tickets y Leads siembra sus pipelines y etapas.
  await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
  await page.goto('/en/app/crm/leads', { waitUntil: 'networkidle' });
  const tickets = [
    await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Refund request ${tag}` } }), 201),
    await ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name: `Password reset ${tag}` } }), 201),
  ];
  const leads = [
    await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name: `Trade show ${tag}` } }), 201),
    await ok<{ id: string }>(request.post('/api/crm/leads', { data: { name: `Webinar ${tag}` } }), 201),
  ];
  if (!lists) return { tickets, leads, ticketList: null, leadList: null };
  const ticketList = await ok<{ id: string }>(request.post('/api/crm/lists', { data: { name: `Follow up ${tag}`, entity: 'tickets', kind: 'static' } }), 201);
  const leadList = await ok<{ id: string }>(request.post('/api/crm/lists', { data: { name: `Hot leads ${tag}`, entity: 'leads', kind: 'static' } }), 201);
  return { tickets, leads, ticketList, leadList };
}

const row = (page: Page, kind: 'ticket' | 'lead', id: string) => page.locator(`[data-testid="${kind}-row"][data-record-id="${id}"]`);

async function members(listId: string): Promise<string[]> {
  return (await sql('SELECT record_id FROM crm_list_records WHERE list_id = ? ORDER BY record_id', [listId])).map((r) => String(r.record_id));
}

for (const width of [1280, 390] as const) {
  test(`tickets y leads: elegir filas y agregarlas a una lista (${width})`, async ({ browser }, info) => {
    const { ctx, page, request, errors } = await person(browser, width);
    try {
      const s = await seed(page, request);
      const ticketList = s.ticketList!.id;
      // En el teléfono la cabecera de la tabla no se ve: la casilla de elegir todas va arriba de las tarjetas.
      const selectAll = width === 390 ? 'record-select-all-mobile' : 'record-select-all';
      const leadList = s.leadList!.id;

      // Tickets: elegir uno abre la barra con su cuenta; la lista de leads no se ofrece.
      await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
      const t0 = row(page, 'ticket', s.tickets[0].id);
      await expect(t0).toBeVisible();
      await expect(page.getByTestId('crm-bulk-bar')).toHaveCount(0);
      await t0.getByTestId('record-select').check();
      await expect(t0).toHaveClass(/is-selected/);
      const bar = page.getByTestId('crm-bulk-bar');
      await expect(bar).toBeVisible();
      await expect(bar.getByTestId('bulk-count')).toContainText('1');
      await bar.getByTestId('bulk-list').click();
      const pick = bar.getByTestId('bulk-list-select');
      await expect(pick).toBeFocused();
      await expect(pick.locator(`option[value="${leadList}"]`)).toHaveCount(0);
      await pick.selectOption(ticketList);
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      const box = (await bar.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await shot(page, info, `tickets-add-to-list-${width}`);
      const added = page.waitForResponse((r) => r.url().includes(`/api/crm/lists/${ticketList}/members`) && r.request().method() === 'POST');
      await bar.getByTestId('bulk-list-add').click();
      expect((await added).status()).toBe(200);
      await expect(page.getByTestId('bulk-notice')).toBeVisible();
      await expect(page.getByTestId('crm-bulk-bar')).toHaveCount(0);
      expect(await members(ticketList)).toEqual([s.tickets[0].id]);

      // El filtro "Miembro de la lista" lo muestra solo a él.
      await page.goto(`/en/app/crm/tickets?list=${ticketList}`, { waitUntil: 'networkidle' });
      await expect(row(page, 'ticket', s.tickets[0].id)).toBeVisible();
      await expect(row(page, 'ticket', s.tickets[1].id)).toHaveCount(0);

      // Esc cierra el panel y deja el foco en su botón; la cruz suelta la selección.
      await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
      await page.getByTestId(selectAll).check();
      await expect(row(page, 'ticket', s.tickets[1].id).getByTestId('record-select')).toBeChecked();
      await page.getByTestId('bulk-list').click();
      await expect(page.getByTestId('bulk-list-select')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('bulk-list-select')).toHaveCount(0);
      await expect(page.getByTestId('bulk-list')).toBeFocused();
      await page.getByTestId('bulk-clear').click();
      await expect(page.getByTestId('crm-bulk-bar')).toHaveCount(0);
      await expect(row(page, 'ticket', s.tickets[1].id).getByTestId('record-select')).not.toBeChecked();

      // Leads: todos con la casilla de la cabecera, a la lista de leads.
      await page.goto('/en/app/crm/leads', { waitUntil: 'networkidle' });
      await expect(row(page, 'lead', s.leads[0].id)).toBeVisible();
      await page.getByTestId(selectAll).check();
      await expect(row(page, 'lead', s.leads[0].id).getByTestId('record-select')).toBeChecked();
      await expect(row(page, 'lead', s.leads[1].id).getByTestId('record-select')).toBeChecked();
      await page.getByTestId('bulk-list').click();
      await expect(page.getByTestId('bulk-list-select').locator(`option[value="${ticketList}"]`)).toHaveCount(0);
      await page.getByTestId('bulk-list-select').selectOption(leadList);
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `leads-add-to-list-${width}`);
      const addedLeads = page.waitForResponse((r) => r.url().includes(`/api/crm/lists/${leadList}/members`) && r.request().method() === 'POST');
      await page.getByTestId('bulk-list-add').click();
      expect((await addedLeads).status()).toBe(200);
      await expect(page.getByTestId('bulk-notice')).toBeVisible();
      expect(await members(leadList)).toEqual([s.leads[0].id, s.leads[1].id].sort());
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('sin listas estáticas del objeto, las tablas no muestran casillas', async ({ browser }) => {
  const { ctx, page, request, errors } = await person(browser, 1280);
  try {
    const s = await seed(page, request, false);
    await page.goto('/en/app/crm/tickets', { waitUntil: 'networkidle' });
    await expect(row(page, 'ticket', s.tickets[0].id)).toBeVisible();
    await expect(page.getByTestId('record-select')).toHaveCount(0);
    await expect(page.getByTestId('record-select-all')).toHaveCount(0);
    await page.goto('/en/app/crm/leads', { waitUntil: 'networkidle' });
    await expect(row(page, 'lead', s.leads[0].id)).toBeVisible();
    await expect(page.getByTestId('record-select')).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('la barra de Agregar a lista en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser }, info) => {
  const { ctx, page, request, errors, baseURL } = await person(browser, 1280);
  try {
    const s = await seed(page, request);
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        for (const width of [1280, 390] as const) {
          await page.setViewportSize({ width, height: 900 });
          for (const [kind, id] of [
            ['tickets', s.tickets[0].id],
            ['leads', s.leads[0].id],
          ] as const) {
            await page.goto(`/en/app/crm/${kind}`, { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
            const r = row(page, kind === 'tickets' ? 'ticket' : 'lead', id);
            const check = r.getByTestId('record-select');
            await check.check();
            // La casilla entra en la pantalla y, en el teléfono, tiene un área de toque de 44px.
            const cell = (await check.locator('xpath=..').boundingBox())!;
            expect(cell.x + cell.width).toBeLessThanOrEqual(width);
            if (width === 390) expect(cell.height).toBeGreaterThanOrEqual(40);
            const bar = page.getByTestId('crm-bulk-bar');
            await bar.getByTestId('bulk-list').click();
            await expect(bar.getByTestId('bulk-list-select')).toBeVisible();
            const box = (await bar.boundingBox())!;
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(width);
            expect(await sideScroll(page)).toBeLessThanOrEqual(0);
            await shot(page, info, `${kind}-add-to-list-${look}-${theme}-${width}`);
          }
        }
      }
    }
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
