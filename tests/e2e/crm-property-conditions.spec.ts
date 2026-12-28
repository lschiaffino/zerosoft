import fs from 'fs';
import path from 'path';
import { expect as baseExpect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM: lógica condicional de propiedades (HubSpot "conditional property
 * logic"). Un admin crea en Ajustes › Datos la regla "Seats solo si Plan es
 * Pro"; la ficha la muestra u oculta al cambiar Plan, y el alta rápida
 * también, en vivo. Cada prueba usa una cuenta propia (las reglas son del
 * workspace). A 1280 y 390, en los cinco aspectos en claro y oscuro. Datos
 * inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const ALL_LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** E2E_LOOKS=retro,liquid recorre solo esos (para repetir uno a mano); por defecto, los cinco. */
const LOOKS = ALL_LOOKS.filter((l) => !process.env.E2E_LOOKS || process.env.E2E_LOOKS.split(',').includes(l));
test.describe.configure({ timeout: 240_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Captura de la pantalla (o de un bloque, si se pasa). */
async function shot(page: Page, info: TestInfo, name: string, el?: Locator) {
  const body = el ? await el.screenshot() : await page.screenshot();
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

/** Cuenta nueva, ya onboardeada y sin tours: su propio workspace, owner de él. */
async function person(browser: Browser, opts: { width?: number; theme?: 'light' | 'dark' } = {}) {
  const baseURL = test.info().project.use.baseURL as string;
  const email = `prop-cond-${uid()}@crm-prop-cond-e2e.io`;
  const ctx: BrowserContext = await browser.newContext({ baseURL, viewport: { width: opts.width ?? 1280, height: 900 } });
  const cookies = [{ name: 'zs_e2e_as', value: email, url: baseURL }];
  if (opts.theme) cookies.push({ name: 'zs_theme', value: opts.theme, url: baseURL });
  await ctx.addCookies(cookies);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.request.get('/api/notes');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'Cond Owner' WHERE id = ?", [id]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page, request: ctx.request, errors };
}

/** Plan (desplegable), Seats (número, en su grupo) y Region; el alta de contactos pide Plan y Seats; un contacto en Free. */
async function seed(request: APIRequestContext): Promise<{ contactId: string }> {
  await ok(
    request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'plan', label: 'Plan', type: 'select', options: ['Free', 'Pro', 'Enterprise'] } }),
    201,
  );
  await ok(request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'seats', label: 'Seats', type: 'number', group: 'Billing' } }), 201);
  await ok(
    request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'region', label: 'Region', type: 'select', options: ['East', 'West', 'North'] } }),
    201,
  );
  await ok(
    request.put('/api/crm/create-form', {
      data: { entity: 'contacts', fields: [{ key: 'custom.plan' }, { key: 'custom.seats', required: true }, { key: 'custom.region' }] },
    }),
  );
  const contact = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: 'Demo', custom: { plan: 'Free' } } }), 201);
  return { contactId: contact.id };
}

/** Elige un valor de Plan en la ficha (clic en el valor → select) y espera el guardado. */
async function setPlan(page: Page, value: string) {
  const row = page.locator('[data-prop="custom.plan"]');
  await row.locator('button.prop-btn').click();
  const select = row.locator('select');
  await expect(select).toBeVisible();
  await Promise.all([
    page.waitForResponse((r) => /\/api\/crm\/contacts\/[^/?]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    select.selectOption(value),
  ]);
}

for (const width of [1280, 390] as const) {
  test(`regla condicional: Ajustes, ficha y alta rápida (${width})`, async ({ browser }, info) => {
    // Recorre tres páginas (Ajustes, ficha, lista con alta rápida): con next dev, cada una compila la primera vez.
    test.setTimeout(480_000);
    const { ctx, page, request, errors } = await person(browser, { width });
    try {
      const { contactId } = await seed(request);
      // Una regla vieja (Region solo con Enterprise) que se borra desde Ajustes.
      await ok(request.post('/api/crm/property-conditions', { data: { entity: 'contacts', controller: 'plan', values: ['Enterprise'], dependent: 'region' } }), 201);

      // Ajustes › Datos: crear la regla desde la UI.
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      const panel = page.getByTestId('prop-conditions-panel');
      await panel.scrollIntoViewIfNeeded();
      // Borrar la regla vieja (con confirmación).
      await expect(panel.getByTestId('prop-cond-row')).toHaveCount(1);
      await expect(async () => {
        if (!(await panel.getByTestId('prop-cond-confirm-delete').isVisible())) await panel.getByTestId('prop-cond-delete').click();
        await expect(panel.getByTestId('prop-cond-confirm-delete')).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 60_000 });
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/crm/property-conditions') && r.request().method() === 'DELETE' && r.status() === 204),
        panel.getByTestId('prop-cond-confirm-delete').click(),
      ]);
      await expect(panel.getByTestId('prop-cond-row')).toHaveCount(0);

      await expect(async () => {
        if (!(await panel.getByTestId('prop-cond-editor').isVisible())) await panel.getByTestId('prop-cond-new').click();
        await expect(panel.getByTestId('prop-cond-editor')).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 60_000 });
      const editor = panel.getByTestId('prop-cond-editor');
      await editor.getByTestId('prop-cond-controller').selectOption('plan');
      await editor.getByTestId('prop-cond-values').getByRole('checkbox', { name: 'Pro' }).check();
      await editor.getByTestId('prop-cond-dependent').selectOption('seats');
      expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `prop-cond-editor-${width}`, panel);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/crm/property-conditions') && r.request().method() === 'POST' && r.status() === 201),
        editor.getByTestId('prop-cond-save').click(),
      ]);
      await expect(panel.getByTestId('prop-cond-row')).toHaveCount(1);
      await expect(panel.getByTestId('prop-cond-row')).toHaveAttribute('data-dependent', 'seats');
      // Esc cierra el editor sin guardar.
      await panel.getByTestId('prop-cond-edit').click();
      await expect(panel.getByTestId('prop-cond-editor')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel.getByTestId('prop-cond-editor')).toBeHidden();
      await shot(page, info, `prop-cond-settings-${width}`, panel);

      // Ficha (pestaña Propiedades, la que se ve a 390): con Plan = Free, Seats no está; con Pro aparece; con Free se va.
      await page.goto(`/en/app/crm/contacts/${contactId}?tab=properties`, { waitUntil: 'networkidle' });
      await expect(page.locator('[data-prop="custom.plan"]')).toBeVisible();
      await expect(page.locator('[data-prop="custom.seats"]')).toHaveCount(0);
      await setPlan(page, 'Pro');
      await expect(page.locator('[data-prop="custom.seats"]')).toBeVisible();
      expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `prop-cond-record-pro-${width}`);
      await setPlan(page, 'Free');
      await expect(page.locator('[data-prop="custom.seats"]')).toHaveCount(0);

      // Alta rápida: Seats (obligatoria) aparece solo con Pro, en vivo; con Free no se pide.
      await page.goto('/en/app/crm/contacts', { waitUntil: 'networkidle' });
      // Con next dev la página puede no haber hidratado: si el modal quedó sin campos, se cierra y se vuelve a abrir.
      await expect(async () => {
        if (await page.getByRole('dialog').isVisible()) await page.keyboard.press('Escape');
        await page.getByTestId('crm-quick-contact').first().click();
        await expect(page.getByRole('dialog').getByTestId('create-field-custom.plan')).toBeVisible({ timeout: 8_000 });
      }).toPass({ timeout: 90_000 });
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByTestId('create-field-custom.region')).toBeVisible();
      await expect(dialog.getByTestId('create-field-custom.seats')).toHaveCount(0);
      await dialog.getByTestId('create-field-custom.plan').locator('select').selectOption('Pro');
      await expect(dialog.getByTestId('create-field-custom.seats')).toBeVisible();
      expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
      await shot(page, info, `prop-cond-quick-pro-${width}`);
      await dialog.getByTestId('create-field-custom.plan').locator('select').selectOption('Free');
      await expect(dialog.getByTestId('create-field-custom.seats')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('lógica condicional en los cinco aspectos, claro a 1280 y oscuro a 390', async ({ browser }, info) => {
  test.setTimeout(500_000);
  // Una sola cuenta: cambia de aspecto (API), de tema (cookie) y de ancho entre vueltas.
  const { ctx, page, request, errors } = await person(browser);
  try {
    const { contactId } = await seed(request);
    await ok(
      request.post('/api/crm/property-conditions', {
        data: { entity: 'contacts', controller: 'plan', values: ['Pro', 'Enterprise'], dependent: 'region', options: ['East', 'West'] },
      }),
      201,
    );
    await sql(`UPDATE crm_contacts SET custom = json_set(custom, '$.plan', 'Pro') WHERE id = ?`, [contactId]);
    const baseURL = test.info().project.use.baseURL as string;
    for (const look of LOOKS) {
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        await ok(request.put('/api/profile/look', { data: { look } }));
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: 900 });

        await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const panel = page.getByTestId('prop-conditions-panel');
        await panel.scrollIntoViewIfNeeded();
        await expect(panel.getByTestId('prop-cond-row')).toHaveCount(1);
        await expect(async () => {
          if (!(await panel.getByTestId('prop-cond-editor').isVisible())) await panel.getByTestId('prop-cond-edit').click();
          await expect(panel.getByTestId('prop-cond-options')).toBeVisible({ timeout: 3_000 });
        }).toPass({ timeout: 60_000 });
        expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
        await shot(page, info, `prop-cond-panel-${look}-${theme}-${width}`, panel);

        // Ficha con Pro: Region aparece y ofrece solo East y West.
        await page.goto(`/en/app/crm/contacts/${contactId}?tab=properties`, { waitUntil: 'networkidle' });
        const region = page.locator('[data-prop="custom.region"]');
        await expect(region).toBeVisible();
        await expect(async () => {
          if (!(await region.locator('select').isVisible())) await region.locator('button.prop-btn').click();
          await expect(region.locator('select option')).toHaveText(['—', 'East', 'West'], { timeout: 3_000 });
        }).toPass({ timeout: 60_000 });
        await region.scrollIntoViewIfNeeded();
        expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
        await shot(page, info, `prop-cond-record-${look}-${theme}-${width}`);
      }
    }
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
