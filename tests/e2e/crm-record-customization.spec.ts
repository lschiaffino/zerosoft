import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM: los admins ordenan las tarjetas y las propiedades de la ficha, con una
 * vista por defecto y vistas por equipo (HubSpot "Record customization"). La
 * ficha respeta la vista del equipo de cada persona, una propiedad oculta por
 * permisos no aparece aunque la vista la liste y un member no cambia nada.
 * Corre en un workspace propio (la base es compartida). Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function personContext(browser: Browser, email: string, width = 1280) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  return ctx;
}

/** Workspace nuevo con un owner, un member en el equipo "Ventas" y una propiedad de contacto oculta para members. */
async function teamWorkspace(browser: Browser) {
  const ownerEmail = `rl-owner-${uid()}@crm-rl-e2e.test`;
  const memberEmail = `rl-member-${uid()}@crm-rl-e2e.test`;
  const owner = await personContext(browser, ownerEmail);
  await ok(owner.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'RL', locale: 'en', apps: ['crm'] } }));
  await owner.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const hidden = `hid_${uid()}`;
  const f = await ok<{ id: string }>(owner.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: hidden, label: 'Margin note', type: 'text' } }));
  await ok(owner.request.put(`/api/crm/field-permissions/${f.id}`, { data: { rules: [{ subject: 'role:member', access: 'hidden' }] } }));
  await ok(owner.request.post('/api/teams/invites', { data: { emails: [memberEmail], role: 'member' } }));
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [memberEmail]))[0]?.token);
  const member = await personContext(browser, memberEmail);
  await ok(member.request.post('/api/teams/accept', { data: { token } }));
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [memberEmail]);
  await member.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const memberId = String((await sql('SELECT id FROM users WHERE email = ?', [memberEmail]))[0]?.id);
  const team = await ok<{ id: string }>(owner.request.post('/api/crm/sales-teams', { data: { name: 'Ventas', members: [memberId] } }));
  const contact = await ok<{ id: string }>(
    owner.request.post('/api/crm/contacts', { data: { firstName: 'Ada', lastName: `Rl ${uid()}`, email: `ada-${uid()}@rl-e2e.test`, custom: { [hidden]: 'm-secret' } } }),
  );
  return { owner, member, hidden, team, contact };
}

/** Ids de catálogo de las tarjetas de una columna de la ficha, en orden (data-card = `contact.<tarjeta>`). */
async function columnCards(page: Page, column: 'record-about' | 'record-right') {
  return page
    .getByTestId(column)
    .locator('[data-card]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-card')));
}

test('el admin arma la ficha por defecto y una vista para un equipo; cada persona ve la suya', async ({ browser }) => {
  test.setTimeout(420_000);
  const { owner, member, hidden, team, contact } = await teamWorkspace(browser);
  const ctxs: BrowserContext[] = [owner, member];
  try {
    const page = await owner.newPage();
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('record-layout-panel');
    await expect(panel.locator('#record-layout-entity')).toHaveValue('contacts');

    // Vista por defecto: Archivos oculta, Empresas pasa a la izquierda, "Acerca de" sin sitio web y con la oculta.
    await panel.getByTestId('record-layout-hide-files').click();
    await expect(panel.getByTestId('record-layout-show-files')).toBeVisible();
    await panel.getByTestId('record-layout-switch-companies').click();
    await expect(panel.getByTestId('record-layout-left').getByTestId('record-layout-card-companies')).toBeVisible();
    await panel.getByTestId('record-layout-about-remove-website').click();
    await expect(panel.getByTestId('record-layout-about-row-website')).toHaveCount(0);
    await panel.getByTestId('record-layout-about-add-select').selectOption(`custom.${hidden}`);
    await panel.getByTestId('record-layout-about-add').click();
    await expect(panel.getByTestId(`record-layout-about-row-custom.${hidden}`)).toBeVisible();
    // "Acerca de" no se puede ocultar.
    await expect(panel.getByTestId('record-layout-hide-about')).toHaveCount(0);

    // Vista para Ventas: arranca como copia de la de por defecto; además oculta Deals y sube Listas.
    await panel.getByTestId('record-layout-new-view').click();
    const name = panel.getByTestId('record-layout-new-name');
    await expect(name).toBeFocused();
    // Esc cancela sin crear nada.
    await name.press('Escape');
    await expect(name).toHaveCount(0);
    await panel.getByTestId('record-layout-new-view').click();
    // Sin nombre no se crea.
    await panel.getByTestId('record-layout-create').click();
    await expect(panel.getByRole('alert')).toBeVisible();
    await panel.getByTestId('record-layout-new-name').fill('Ventas');
    await panel.getByTestId('record-layout-new-name').press('Enter');
    const meta = panel.getByTestId('record-layout-view-meta');
    await expect(meta).toBeVisible();
    await expect(panel.getByTestId('record-layout-show-files')).toBeVisible();
    await meta.getByTestId(`record-layout-team-${team.id}`).check();
    await expect(meta.getByTestId(`record-layout-team-${team.id}`)).toBeChecked();
    await panel.getByTestId('record-layout-hide-deals').click();
    await expect(panel.getByTestId('record-layout-show-deals')).toBeVisible();
    await panel.getByTestId('record-layout-up-lists').click();
    await expect(panel.getByRole('status')).toBeVisible();

    // El owner (sin equipo) ve la vista por defecto.
    await page.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    const ownerLeft = await columnCards(page, 'record-about');
    const ownerRight = await columnCards(page, 'record-right');
    expect(ownerLeft).toContain('contact.companies');
    expect(ownerRight).not.toContain('contact.companies');
    expect(ownerRight).not.toContain('contact.files');
    expect(ownerRight).toContain('contact.deals');
    const about = page.getByTestId('record-about').locator('[data-card="contact.about"]');
    await expect(about.locator(`[data-prop="custom.${hidden}"]`)).toBeVisible();
    await expect(about.locator('[data-prop="website"]')).toHaveCount(0);
    // Lo que salió de "Acerca de" sigue editable en "Otras propiedades".
    await expect(page.locator('[data-card="contact.more"] [data-prop="website"]')).toHaveCount(1);

    // El member está en Ventas: sin Deals, Listas más arriba y sin la propiedad que tiene oculta.
    const mPage = await member.newPage();
    await mPage.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    const memberRight = await columnCards(mPage, 'record-right');
    expect(memberRight).not.toContain('contact.deals');
    expect(memberRight).not.toContain('contact.files');
    expect(memberRight.indexOf('contact.lists')).toBeLessThan(ownerRight.indexOf('contact.lists'));
    await expect(mPage.getByTestId('record-about').locator('[data-card="contact.companies"]')).toHaveCount(1);
    await expect(mPage.locator(`[data-prop="custom.${hidden}"]`)).toHaveCount(0);
    await expect(mPage.locator('body')).not.toContainText('m-secret');

    // El member ve la configuración pero no la cambia (sin botones; la API responde 403).
    await mPage.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    const mPanel = mPage.getByTestId('record-layout-panel');
    await expect(mPanel).toBeVisible();
    await expect(mPanel.getByTestId('record-layout-new-view')).toHaveCount(0);
    await expect(mPanel.getByTestId('record-layout-hide-ai')).toHaveCount(0);
    const put = await member.request.put('/api/crm/record-layouts', { data: { entity: 'contacts', default: { left: [], right: [], hidden: [], about: [] }, views: [] } });
    expect(put.status()).toBe(403);

    // Borrar la vista: el member vuelve a la de por defecto (con Deals).
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    await panel.locator('#record-layout-view').selectOption({ label: 'Ventas' });
    await panel.getByTestId('record-layout-delete-view').click();
    await panel.getByTestId('record-layout-delete-confirm').click();
    await expect(panel.locator('#record-layout-view')).toHaveValue('default');
    await expect(panel.getByTestId('record-layout-view-meta')).toHaveCount(0);
    await mPage.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    expect(await columnCards(mPage, 'record-right')).toContain('contact.deals');
  } finally {
    for (const c of ctxs) await c.close();
  }
});

test('390 px: la pantalla de ajustes y la ficha no se desbordan', async ({ browser }) => {
  test.setTimeout(300_000);
  const email = `rl-mobile-${uid()}@crm-rl-e2e.test`;
  const ctx = await personContext(browser, email, 390);
  try {
    await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'RL', locale: 'en', apps: ['crm'] } }));
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    await ok(ctx.request.post('/api/crm/sales-teams', { data: { name: 'Equipo con un nombre bastante largo para el teléfono' } }));
    const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Bea', lastName: `Rl ${uid()}` } }));
    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('record-layout-panel');
    await panel.locator('#record-layout-entity').selectOption('deals');
    await panel.getByTestId('record-layout-new-view').click();
    await panel.getByTestId('record-layout-new-name').fill('Mobile');
    await panel.getByTestId('record-layout-create').click();
    await expect(panel.getByTestId('record-layout-view-meta')).toBeVisible({ timeout: 60_000 });
    await panel.getByTestId('record-layout-view-meta').scrollIntoViewIfNeeded();
    const sw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sw).toBeLessThanOrEqual(0);
    await page.goto(`/en/app/crm/contacts/${contact.id}?tab=properties`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('record-about').locator('[data-card="contact.about"]')).toBeVisible();
    const sw2 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sw2).toBeLessThanOrEqual(0);
  } finally {
    await ctx.close();
  }
});

test('columna del medio: el admin ordena el Resumen, oculta tarjetas y elige la pestaña que abre la ficha', async ({ browser }) => {
  test.setTimeout(300_000);
  const email = `rl-mid-${uid()}@crm-rl-e2e.test`;
  const ctx = await personContext(browser, email);
  try {
    await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'RL', locale: 'en', apps: ['crm'] } }));
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Cleo', lastName: `Rl ${uid()}` } }));
    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('record-layout-panel');
    const middle = panel.getByTestId('record-layout-middle');
    // Las tarjetas del Resumen no pasan a los costados.
    await expect(middle.getByTestId('record-layout-card-highlights')).toBeVisible();
    await expect(middle.getByTestId('record-layout-switch-highlights')).toHaveCount(0);
    await middle.getByTestId('record-layout-hide-communications').click();
    await expect(panel.getByTestId('record-layout-show-communications')).toBeVisible();
    await middle.getByTestId('record-layout-up-summaryDeals').click();
    await expect(middle.getByTestId('record-layout-up-summaryDeals')).toBeEnabled();
    await middle.getByTestId('record-layout-tab-up-activity').click();
    await expect(middle.getByTestId('record-layout-tab-up-activity')).toBeDisabled();
    await expect(panel.getByRole('status')).toBeVisible();

    // Sin ?tab= la ficha abre Actividad, que va primera en la nav.
    await page.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('record-panel-activity')).toBeVisible();
    await expect(page.getByTestId('record-tab-activity')).toHaveAttribute('aria-current', 'page');
    const tabs = await page.locator('.rec3-tabs [data-tab]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab')));
    expect(tabs.slice(0, 2)).toEqual(['activity', 'overview']);

    // El Resumen: sin comunicaciones recientes y con deals antes que empresas.
    await page.getByTestId('record-tab-overview').click();
    await expect(page).toHaveURL(/tab=overview/);
    const overview = page.getByTestId('record-panel-overview');
    await expect(overview.getByTestId('record-highlights')).toBeVisible();
    await expect(overview.getByTestId('record-recent-communications')).toHaveCount(0);
    const order = await overview
      .locator('[data-testid^="record-summary-"], [data-testid="record-highlights"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(order).toEqual(['record-highlights', 'record-summary-deals', 'record-summary-companies']);

    // Volver a mostrarla la pone al final del Resumen.
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    await panel.getByTestId('record-layout-show-communications').click();
    await expect(middle.getByTestId('record-layout-card-communications')).toBeVisible();
    await expect(panel.getByTestId('record-layout-show-communications')).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test('pestañas propias: el admin arma una con nombre y tarjetas, la pone primera y la ficha abre en ella', async ({ browser }) => {
  test.setTimeout(300_000);
  const email = `rl-tab-${uid()}@crm-rl-e2e.test`;
  const ctx = await personContext(browser, email);
  try {
    await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'RL', locale: 'en', apps: ['crm'] } }));
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Tess', lastName: `Rl ${uid()}` } }));
    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('record-layout-panel');
    const custom = panel.getByTestId('record-layout-custom-tabs');

    // Sin nombre no se crea; Esc limpia el campo.
    await custom.getByTestId('record-layout-ctab-add').click();
    await expect(custom.getByRole('alert')).toBeVisible();
    await custom.getByTestId('record-layout-ctab-new-name').fill('Service');
    await custom.getByTestId('record-layout-ctab-add').click();
    await expect(custom.locator('[data-testid^="record-layout-ctab-tab_"]').first()).toBeVisible();
    const saved = async () =>
      (await ok<{ config: { default: { tabs: string[]; customTabs: Array<{ id: string; name: string; cards: string[] }> } } }>(ctx.request.get('/api/crm/record-layouts?entity=contacts')))
        .config.default;
    await expect.poll(async () => (await saved()).customTabs.length).toBe(1);
    const id = (await saved()).customTabs[0].id;

    // Tarjetas de la pestaña: deals y archivos, en ese orden.
    const tab = custom.getByTestId(`record-layout-ctab-${id}`);
    await tab.getByTestId(`record-layout-ctab-${id}-cards-add-select`).selectOption('deals');
    await tab.getByTestId(`record-layout-ctab-${id}-cards-add`).click();
    await expect(tab.getByTestId(`record-layout-ctab-${id}-cards-row-deals`)).toBeVisible();
    await tab.getByTestId(`record-layout-ctab-${id}-cards-add-select`).selectOption('files');
    await tab.getByTestId(`record-layout-ctab-${id}-cards-add`).click();
    await expect(tab.getByTestId(`record-layout-ctab-${id}-cards-row-files`)).toBeVisible();
    await expect.poll(async () => (await saved()).customTabs[0].cards).toEqual(['deals', 'files']);

    // La pestaña va primera: la ficha abre en ella.
    const middle = panel.getByTestId('record-layout-middle');
    await middle.getByTestId(`record-layout-tab-up-${id}`).click();
    await expect(middle.getByTestId(`record-layout-tab-up-${id}`)).toBeEnabled();
    await middle.getByTestId(`record-layout-tab-up-${id}`).click();
    await expect(middle.getByTestId(`record-layout-tab-up-${id}`)).toBeDisabled();
    await expect.poll(async () => (await saved()).tabs[0]).toBe(id);

    await page.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId(`record-tab-${id}`)).toHaveAttribute('aria-current', 'page');
    const shown = page.getByTestId(`record-panel-${id}`);
    const cards = await shown.locator('[data-card]').evaluateAll((els) => els.map((e) => e.getAttribute('data-card')));
    expect(cards).toEqual(['contact.deals', 'contact.files']);
    // Las otras pestañas siguen ahí, y la propia vuelve con ?tab=.
    await page.getByTestId('record-tab-overview').click();
    await expect(page).toHaveURL(/tab=overview/);
    await expect(page.getByTestId('record-panel-overview')).toBeVisible();
    await expect(shown).toHaveCount(0);
    await page.getByTestId(`record-tab-${id}`).click();
    await expect(shown).toBeVisible();

    // 390 px: la fila de pestañas no desborda la página.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId(`record-panel-${id}`)).toBeVisible();
    // En una sola columna, la pestaña propia muestra su panel y no las propiedades ni la columna derecha.
    await expect(page.locator('.rec3-about')).toBeHidden();
    await expect(page.locator('.rec3-right')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1280, height: 900 });

    // Borrar la pestaña (con confirmación): la ficha vuelve a abrir en el Resumen, y un link viejo también.
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    await tab.getByTestId(`record-layout-ctab-delete-${id}`).click();
    await tab.getByTestId(`record-layout-ctab-delete-confirm-${id}`).click();
    await expect(tab).toHaveCount(0);
    await expect.poll(async () => (await saved()).customTabs.length).toBe(0);
    await page.goto(`/en/app/crm/contacts/${contact.id}?tab=${id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('record-panel-overview')).toBeVisible();
    await expect(page.getByTestId(`record-tab-${id}`)).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

/** Hace algo en Ajustes y espera a que el guardado de la ficha vuelva bien (next dev puede tardar en el primero). */
async function putDone(page: Page, action: () => Promise<unknown>) {
  const res = page.waitForResponse((r) => r.url().includes('/api/crm/record-layouts') && r.request().method() === 'PUT', { timeout: 120_000 });
  await action();
  expect((await res).ok()).toBe(true);
}

/** Ajustes › Ficha: pasa al objeto Empresas y espera a que el panel lo muestre (una tarjeta que solo tienen las empresas). */
async function pickCompanies(panel: import('@playwright/test').Locator) {
  await expect(async () => {
    // Antes de hidratar, el select cambia sin avisarle al panel: se vuelve a elegir pasando por otro objeto.
    await panel.locator('#record-layout-entity').selectOption('deals');
    await panel.locator('#record-layout-entity').selectOption('companies');
    await expect(panel.getByTestId('record-layout-card-rollup')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
}

test('tarjetas armadas: una de propiedades editable y una de reporte filtrada a la empresa', async ({ browser }) => {
  test.setTimeout(420_000);
  const email = `rl-card-${uid()}@crm-rl-e2e.test`;
  const ctx = await personContext(browser, email);
  try {
    await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'RL', locale: 'en', apps: ['crm'] } }));
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const company = await ok<{ id: string }>(ctx.request.post('/api/crm/companies', { data: { name: `Card Co ${uid()}`, domain: `card-${uid()}.test`, industry: 'Retail' } }));
    const other = await ok<{ id: string }>(ctx.request.post('/api/crm/companies', { data: { name: `Other Co ${uid()}` } }));
    const p = { ...(await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Cards ${uid()}` } }))), stages: [] as Array<{ id: string }> };
    for (const name of ['Open', 'Demo', 'Won']) p.stages.push(await ok<{ id: string }>(ctx.request.post(`/api/crm/pipelines/${p.id}/stages`, { data: { name } })));
    const deal = (name: string, stageId: string, companyId: string) =>
      ok(ctx.request.post('/api/crm/deals', { data: { name, pipelineId: p.id, stageId, companyId, amount: 100 } }));
    // Dos deals de la empresa en etapas distintas y uno de otra (no cuenta en la tarjeta).
    await deal(`A ${uid()}`, p.stages[0].id, company.id);
    await deal(`B ${uid()}`, p.stages[1].id, company.id);
    await deal(`C ${uid()}`, p.stages[2].id, other.id);
    const report = await ok<{ id: string }>(
      ctx.request.post('/api/crm/custom-reports', {
        data: { name: 'Deals by stage', config: { source: 'deals', dimensions: [{ field: 'deal.stage' }], viz: 'table' } },
      }),
    );

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('record-layout-panel');
    await pickCompanies(panel);
    const cardsBox = panel.getByTestId('record-layout-custom-cards');
    const saved = async () =>
      (await ok<{ config: { default: { left: string[]; right: string[]; customCards: Array<{ id: string; type: string; properties: string[]; reportId: string | null }> } } }>(
        ctx.request.get('/api/crm/record-layouts?entity=companies'),
      )).config.default;

    // Sin nombre no se crea.
    await cardsBox.getByTestId('record-layout-ccard-add').click();
    await expect(cardsBox.getByRole('alert')).toBeVisible();
    // Tarjeta de propiedades con dominio e industria: va a la columna izquierda.
    await cardsBox.getByTestId('record-layout-ccard-new-name').fill('Billing');
    await putDone(page, () => cardsBox.getByTestId('record-layout-ccard-add').click());
    await expect.poll(async () => (await saved()).customCards.length).toBe(1);
    const propsId = (await saved()).customCards[0].id;
    const propsBox = cardsBox.getByTestId(`record-layout-ccard-${propsId}`);
    for (const key of ['domain', 'industry']) {
      await propsBox.getByTestId(`record-layout-ccard-${propsId}-props-add-select`).selectOption(key);
      await propsBox.getByTestId(`record-layout-ccard-${propsId}-props-add`).click();
      await expect(propsBox.getByTestId(`record-layout-ccard-${propsId}-props-row-${key}`)).toBeVisible();
    }
    await expect.poll(async () => (await saved()).customCards[0].properties).toEqual(['domain', 'industry']);
    expect((await saved()).left).toContain(propsId);
    await expect(panel.getByTestId('record-layout-left').getByTestId(`record-layout-card-${propsId}`)).toBeVisible();

    // Tarjeta de reporte: sin reporte elegido no se crea; con él, va a la derecha.
    await cardsBox.getByTestId('record-layout-ccard-new-name').fill('Deals by stage');
    await cardsBox.getByTestId('record-layout-ccard-new-type').selectOption('report');
    await cardsBox.getByTestId('record-layout-ccard-add').click();
    await expect(cardsBox.getByRole('alert')).toBeVisible();
    await cardsBox.getByTestId('record-layout-ccard-new-report').selectOption(report.id);
    await cardsBox.getByTestId('record-layout-ccard-add').click();
    await expect.poll(async () => (await saved()).customCards.length).toBe(2);
    const reportId = (await saved()).customCards[1].id;
    expect((await saved()).customCards[1].reportId).toBe(report.id);
    expect((await saved()).right).toContain(reportId);

    // La ficha: la de propiedades a la izquierda, editable en línea; la de reporte a la derecha, solo con los deals de esta empresa.
    await page.goto(`/en/app/crm/companies/${company.id}`, { waitUntil: 'networkidle' });
    const propsCard = page.getByTestId('record-about').getByTestId(`record-custom-card-${propsId}`);
    await expect(propsCard).toBeVisible();
    await expect(propsCard.locator('dd')).toHaveCount(2);
    await propsCard.locator('dd').nth(1).getByRole('button').click();
    const input = propsCard.locator('dd').nth(1).getByRole('textbox');
    await input.fill('Energy');
    await input.press('Enter');
    await expect
      .poll(async () => (await ok<{ company: { industry: string } }>(ctx.request.get(`/api/crm/companies/${company.id}`))).company.industry)
      .toBe('Energy');
    const reportCard = page.getByTestId('record-right').getByTestId(`record-custom-card-${reportId}`);
    await expect(reportCard.getByTestId('record-report-card-body')).toBeVisible();
    await expect(reportCard.getByTestId('rb-table').locator('tbody tr')).toHaveCount(2);
    await expect(reportCard.getByTestId('record-report-card-open')).toHaveAttribute('href', new RegExp(`/app/crm/reports/custom/${report.id}$`));

    // 390 px: sin scroll lateral, con la tarjeta de reporte en la pestaña de asociaciones.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/en/app/crm/companies/${company.id}?tab=related`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId(`record-custom-card-${reportId}`)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 1280, height: 900 });

    // Borrar la tarjeta (con confirmación): sale de la ficha.
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    await pickCompanies(panel);
    await cardsBox.getByTestId(`record-layout-ccard-delete-${reportId}`).click();
    await putDone(page, () => cardsBox.getByTestId(`record-layout-ccard-delete-confirm-${reportId}`).click());
    await expect.poll(async () => (await saved()).customCards.map((c) => c.id)).toEqual([propsId]);
    expect((await saved()).right).not.toContain(reportId);
    await page.goto(`/en/app/crm/companies/${company.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId(`record-custom-card-${reportId}`)).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test('ficha del lead en tres columnas, armada desde la misma configuración', async ({ browser }) => {
  test.setTimeout(300_000);
  const { owner, member, team } = await teamWorkspace(browser);
  try {
    // Una propiedad de lead oculta para los members.
    const hidden = `lhid_${uid()}`;
    const f = await ok<{ id: string }>(owner.request.post('/api/crm/custom-fields', { data: { entity: 'leads', name: hidden, label: 'Lead margin', type: 'text' } }));
    await ok(owner.request.put(`/api/crm/field-permissions/${f.id}`, { data: { rules: [{ subject: 'role:member', access: 'hidden' }] } }));
    const memberId = String((await sql('SELECT person_id FROM crm_sales_team_members WHERE team_id = ?', [team.id]))[0]?.person_id);
    const lead = await ok<{ id: string }>(
      owner.request.post('/api/crm/leads', { data: { name: `Lead Rl ${uid()}`, ownerId: memberId, custom: { [hidden]: 'l-secret' } } }),
    );

    const page = await owner.newPage();
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('record-layout-panel');
    await panel.locator('#record-layout-entity').selectOption('leads');
    await expect(panel.getByTestId('record-layout-card-contact')).toBeVisible();
    // Empresa oculta, Deal primero, "Acerca de" con la propiedad oculta y Actividades primero.
    await panel.getByTestId('record-layout-hide-company').click();
    await expect(panel.getByTestId('record-layout-show-company')).toBeVisible();
    await panel.getByTestId('record-layout-up-deal').click();
    await expect(panel.getByTestId('record-layout-up-deal')).toBeDisabled();
    await panel.getByTestId('record-layout-about-add-select').selectOption(`custom.${hidden}`);
    await panel.getByTestId('record-layout-about-add').click();
    await expect(panel.getByTestId(`record-layout-about-row-custom.${hidden}`)).toBeVisible();
    await panel.getByTestId('record-layout-tab-up-activity').click();
    await expect(panel.getByTestId('record-layout-tab-up-activity')).toBeDisabled();

    await page.goto(`/en/app/crm/leads/${lead.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('record-columns')).toBeVisible();
    await expect(page.getByTestId('record-panel-activity')).toBeVisible();
    await expect(page.getByTestId('lead-path-step').first()).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Lead Rl');
    expect(await columnCards(page, 'record-right')).toEqual(['lead.deal', 'lead.contact', 'lead.workflows']);
    const about = page.locator('[data-card="lead.about"]');
    await expect(about.locator(`[data-prop="custom.${hidden}"]`)).toBeVisible();

    // El member (dueño del lead) ve la misma vista sin la propiedad que tiene oculta.
    const mPage = await member.newPage();
    await mPage.goto(`/en/app/crm/leads/${lead.id}?tab=overview`, { waitUntil: 'networkidle' });
    await expect(mPage.getByTestId('record-highlights')).toBeVisible();
    expect(await columnCards(mPage, 'record-right')).toEqual(['lead.deal', 'lead.contact', 'lead.workflows']);
    await expect(mPage.locator(`[data-prop="custom.${hidden}"]`)).toHaveCount(0);
    await expect(mPage.locator('body')).not.toContainText('l-secret');

    // 390 px: una columna con pestañas y sin scroll lateral.
    await mPage.setViewportSize({ width: 390, height: 844 });
    await mPage.goto(`/en/app/crm/leads/${lead.id}?tab=properties`, { waitUntil: 'networkidle' });
    await expect(mPage.locator('[data-card="lead.about"]')).toBeVisible();
    const sw = await mPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sw).toBeLessThanOrEqual(0);
  } finally {
    await owner.close();
    await member.close();
  }
});

test('objetos propios: cada uno tiene su ficha en tres columnas, armada desde Ajustes', async ({ browser }) => {
  test.setTimeout(300_000);
  const email = `rl-obj-${uid()}@crm-rl-e2e.test`;
  const ctx = await personContext(browser, email);
  try {
    await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'RL', locale: 'en', apps: ['crm'] } }));
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const tag = uid();
    const obj = await ok<{ id: string; slug: string }>(
      ctx.request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}`, primaryLabel: 'Plate' } }),
    );
    const rec = await ok<{ id: string }>(ctx.request.post(`/api/crm/objects/${obj.id}/records`, { data: { name: `AB-${tag}` } }));

    const page = await ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=data#record-layout', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('record-layout-panel');
    await panel.locator('#record-layout-entity').selectOption(`obj:${obj.id}`);
    await expect(panel.getByTestId('record-layout-card-deals')).toBeVisible();
    await panel.getByTestId('record-layout-hide-companies').click();
    await expect(panel.getByTestId('record-layout-show-companies')).toBeVisible();
    await panel.getByTestId('record-layout-up-deals').click();
    await expect(panel.getByTestId('record-layout-up-deals')).toBeDisabled();
    // El nombre del registro lleva la etiqueta del objeto.
    await expect(panel.getByTestId('record-layout-about-row-name')).toContainText('Plate');

    await page.goto(`/en/app/crm/objects/${obj.slug}/${rec.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('record-columns')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`AB-${tag}`);
    // Deals arriba y empresas ocultas; después las asociaciones con leads, tickets y los registros de objetos propios.
    expect(await columnCards(page, 'record-right')).toEqual([
      'object.deals',
      'object.contacts',
      'object.leads',
      'object.tickets',
      `record.object.${obj.slug}`,
    ]);
    await expect(page.locator('[data-card="object.about"] [data-prop="name"]')).toBeVisible();
    await expect(page.getByTestId('record-highlights')).toBeVisible();

    // Los contactos y otros objetos siguen con su ficha de siempre.
    const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Obj', lastName: tag } }));
    await page.goto(`/en/app/crm/contacts/${contact.id}`, { waitUntil: 'networkidle' });
    expect(await columnCards(page, 'record-right')).toContain('contact.companies');
  } finally {
    await ctx.close();
  }
});

test('vista previa por equipo: el admin arma la del equipo y el member la ve en el panel lateral', async ({ browser }) => {
  test.setTimeout(300_000);
  const { owner, member, hidden, team, contact } = await teamWorkspace(browser);
  const ctxs: BrowserContext[] = [owner, member];
  try {
    // Una vista de equipo de la ficha para Ventas (copia de la de por defecto).
    const got = await ok<{ config: { default: unknown } }>(owner.request.get('/api/crm/record-layouts?entity=contacts'));
    await ok(
      owner.request.put('/api/crm/record-layouts', {
        data: { entity: 'contacts', default: got.config.default, views: [{ id: 'v-ventas', name: 'Ventas', teamIds: [team.id], layout: got.config.default }] },
      }),
    );
    const last = String((await sql('SELECT last_name FROM crm_contacts WHERE id = ?', [contact.id]))[0]?.last_name);
    const list = `/en/app/crm/contacts?q=${encodeURIComponent(last)}`;

    // Ajustes: la vista de equipo hereda la de por defecto hasta que se cambia algo.
    const page = await owner.newPage();
    await page.goto('/en/app/crm/settings?tab=data&object=contacts#preview-layout', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('preview-layout-panel');
    const view = panel.locator('#preview-layout-view');
    await view.selectOption('v-ventas');
    const state = panel.getByTestId('preview-layout-view-state');
    await expect(state).toHaveAttribute('data-own', 'false');
    await expect(panel.getByTestId('preview-layout-props-row-email')).toBeVisible();
    // Sacar el email y ocultar la actividad reciente: pasa a tener la suya.
    await panel.getByTestId('preview-layout-props-remove-email').click();
    await expect(state).toHaveAttribute('data-own', 'true');
    await expect(panel.getByTestId('preview-layout-props-row-email')).toHaveCount(0);
    await panel.getByTestId('preview-layout-hide-activity').click();
    await expect(panel.getByTestId('preview-layout-show-activity')).toBeVisible();
    // La propiedad oculta para members, por API (el admin la ve; al member no le llega).
    const own = await ok<{ layout: { properties: string[]; sections: string[] } }>(
      owner.request.get('/api/crm/layouts?kind=preview&entity=contacts&view=v-ventas'),
    );
    await ok(
      owner.request.put('/api/crm/layouts', {
        data: { kind: 'preview', entity: 'contacts', viewId: 'v-ventas', properties: [...own.layout.properties, `custom.${hidden}`], sections: own.layout.sections },
      }),
    );
    // La de por defecto no cambió.
    await view.selectOption('');
    await expect(state).toHaveCount(0);
    await expect(panel.getByTestId('preview-layout-props-row-email')).toBeVisible();

    // Member de Ventas: el panel lateral usa la del equipo, sin la propiedad que tiene oculta.
    const mPage = await member.newPage();
    await mPage.goto(list, { waitUntil: 'networkidle' });
    await mPage.getByTestId('record-name').first().click();
    const preview = mPage.getByTestId('record-preview');
    await expect(preview.locator('[data-prop="jobTitle"]')).toBeVisible();
    await expect(preview.locator('[data-prop="email"]')).toHaveCount(0);
    await expect(preview.locator('[data-preview-section="activity"]')).toHaveCount(0);
    await expect(preview.locator(`[data-prop="custom.${hidden}"]`)).toHaveCount(0);
    await expect(preview).not.toContainText('m-secret');

    // El owner no está en el equipo: la de por defecto, con el email.
    await page.goto(list, { waitUntil: 'networkidle' });
    await page.getByTestId('record-name').first().click();
    await expect(page.getByTestId('record-preview').locator('[data-prop="email"]')).toBeVisible();

    // "Usar la de por defecto" en la vista de equipo: el member vuelve a ver el email.
    await page.goto('/en/app/crm/settings?tab=data&object=contacts#preview-layout', { waitUntil: 'networkidle' });
    await view.selectOption('v-ventas');
    await expect(state).toHaveAttribute('data-own', 'true');
    await panel.getByTestId('preview-layout-reset').click();
    await expect(state).toHaveAttribute('data-own', 'false');
    await mPage.goto(list, { waitUntil: 'networkidle' });
    await mPage.getByTestId('record-name').first().click();
    await expect(mPage.getByTestId('record-preview').locator('[data-prop="email"]')).toBeVisible();

    // A 390: el selector de vista no desborda.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/app/crm/settings?tab=data&object=contacts#preview-layout', { waitUntil: 'networkidle' });
    await expect(view).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  } finally {
    for (const c of ctxs) await c.close();
  }
});

test('objetos propios: vista previa lateral editable, con permisos por campo, Personalizar y vista por equipo', async ({ browser }) => {
  test.setTimeout(300_000);
  const { owner, member, team } = await teamWorkspace(browser);
  const ctxs: BrowserContext[] = [owner, member];
  try {
    const tag = uid();
    const obj = await ok<{ id: string; slug: string }>(
      owner.request.post('/api/crm/objects', { data: { singular: `Vessel ${tag}`, plural: `Vessels ${tag}`, primaryLabel: 'Hull' } }),
    );
    const entity = `obj:${obj.id}`;
    const [model, cost, ref] = [`model_${uid()}`, `cost_${uid()}`, `ref_${uid()}`];
    await ok(owner.request.post('/api/crm/custom-fields', { data: { entity, name: model, label: 'Model', type: 'text' } }));
    const fCost = await ok<{ id: string }>(owner.request.post('/api/crm/custom-fields', { data: { entity, name: cost, label: 'Cost basis', type: 'text' } }));
    const fRef = await ok<{ id: string }>(owner.request.post('/api/crm/custom-fields', { data: { entity, name: ref, label: 'Reference', type: 'text' } }));
    await ok(owner.request.put(`/api/crm/field-permissions/${fCost.id}`, { data: { rules: [{ subject: 'role:member', access: 'hidden' }] } }));
    await ok(owner.request.put(`/api/crm/field-permissions/${fRef.id}`, { data: { rules: [{ subject: 'role:member', access: 'read' }] } }));
    const rec = await ok<{ id: string }>(
      owner.request.post(`/api/crm/objects/${obj.id}/records`, { data: { name: `H-${tag}`, custom: { [model]: 'M1', [cost]: 'c-secret', [ref]: 'R-1' } } }),
    );
    const last = `Crew${uid()}`;
    const contact = await ok<{ id: string }>(owner.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: last } }));

    // Ajustes › Vista previa: el objeto propio está en el selector, con la etiqueta de su nombre.
    const page = await owner.newPage();
    await page.goto(`/en/app/crm/settings?tab=data&object=${encodeURIComponent(entity)}#preview-layout`, { waitUntil: 'networkidle' });
    const panel = page.getByTestId('preview-layout-panel');
    await expect(panel.locator('#preview-layout-entity')).toHaveValue(entity);
    await expect(panel.getByTestId('preview-layout-props-row-name')).toContainText('Hull');
    await panel.getByTestId('preview-layout-props-add-select').selectOption(`custom.${model}`);
    await panel.getByTestId('preview-layout-props-add').click();
    await expect(panel.getByTestId(`preview-layout-props-row-custom.${model}`)).toBeVisible();
    await panel.getByTestId('preview-layout-hide-companies').click();
    await expect(panel.getByTestId('preview-layout-show-companies')).toBeVisible();

    // Tabla del objeto: el nombre abre el panel lateral.
    const list = `/en/app/crm/objects/${obj.slug}`;
    await page.goto(list, { waitUntil: 'networkidle' });
    await page.getByTestId('record-name').first().click();
    const preview = page.getByTestId('record-preview');
    await expect(preview.getByTestId('preview-open-record')).toHaveAttribute('href', new RegExp(`/app/crm/objects/${obj.slug}/${rec.id}$`));
    await expect(preview.getByTestId('preview-customize')).toHaveAttribute('href', new RegExp(`object=${encodeURIComponent(entity)}`));
    await expect(preview.locator('[data-preview-section="companies"]')).toHaveCount(0);
    await expect(preview.locator(`[data-preview-section="about"] [data-prop="custom.${model}"]`)).toContainText('M1');

    // Editar el nombre en línea.
    const nameProp = preview.locator('[data-preview-section="about"] [data-prop="name"]');
    await nameProp.getByRole('button', { name: `H-${tag}` }).click();
    await nameProp.locator('input').fill(`H2-${tag}`);
    await nameProp.locator('input').press('Enter');
    await expect(nameProp).toContainText(`H2-${tag}`);
    await expect.poll(async () => (await ok<{ name: string }>(owner.request.get(`/api/crm/records/${rec.id}`))).name).toBe(`H2-${tag}`);

    // Vincular un contacto desde su tarjeta.
    const card = preview.locator('[data-preview-section="contacts"]');
    await expect(card.locator('.preview-sec-count')).toHaveText('0');
    await card.getByTestId('preview-assoc-contacts-add').click();
    await card.getByRole('combobox').fill(last);
    await card.getByRole('option', { name: new RegExp(last) }).click();
    await expect(card.locator('.preview-sec-count')).toHaveText('1');
    await expect
      .poll(async () => (await ok<{ contacts: Array<{ id: string }> }>(owner.request.get(`/api/crm/records/${rec.id}/links`))).contacts.map((c) => c.id))
      .toContain(contact.id);

    // Acciones rápidas sin email (un registro de objeto propio no manda emails, como su timeline).
    await expect(preview.getByTestId('preview-quick-note')).toBeVisible();
    await expect(preview.getByTestId('preview-quick-email')).toHaveCount(0);

    // Esc cierra y la tabla toma el nombre nuevo.
    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await expect(page.getByTestId('object-records')).toContainText(`H2-${tag}`);

    // Vista de equipo de la ficha para Ventas, con su vista previa: sin actividad reciente.
    const got = await ok<{ config: { default: unknown } }>(owner.request.get(`/api/crm/record-layouts?entity=${encodeURIComponent(entity)}`));
    await ok(
      owner.request.put('/api/crm/record-layouts', {
        data: { entity, default: got.config.default, views: [{ id: 'v-obj', name: 'Ventas', teamIds: [team.id], layout: got.config.default }] },
      }),
    );
    await ok(
      owner.request.put('/api/crm/layouts', {
        data: { kind: 'preview', entity, viewId: 'v-obj', properties: ['ownerId', `custom.${ref}`, `custom.${cost}`], sections: ['contacts', 'custom'] },
      }),
    );
    // Un objeto que no es del workspace: 404.
    expect((await member.request.get('/api/crm/layouts?kind=preview&entity=obj:nope')).status()).toBe(404);

    // Member de Ventas: la vista de su equipo, la propiedad oculta no llega y la de solo lectura no se edita.
    const mPage = await member.newPage();
    await mPage.goto(list, { waitUntil: 'networkidle' });
    await mPage.getByTestId('record-name').first().click();
    const mPreview = mPage.getByTestId('record-preview');
    await expect(mPreview.locator('[data-preview-section="contacts"]')).toBeVisible();
    await expect(mPreview.locator('[data-preview-section="activity"]')).toHaveCount(0);
    const roProp = mPreview.locator(`[data-prop="custom.${ref}"]`);
    await expect(roProp.getByTestId('prop-readonly')).toContainText('R-1');
    await expect(mPreview.locator(`[data-prop="custom.${cost}"]`)).toHaveCount(0);
    await expect(mPreview).not.toContainText('c-secret');
    await expect(mPreview.getByTestId('preview-customize')).toHaveCount(0);
    await mPage.keyboard.press('Escape');

    // 390 px: sin scroll lateral (en el teléfono el nombre abre la ficha).
    await mPage.setViewportSize({ width: 390, height: 844 });
    await mPage.goto(list, { waitUntil: 'networkidle' });
    expect(await mPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  } finally {
    for (const c of ctxs) await c.close();
  }
});
