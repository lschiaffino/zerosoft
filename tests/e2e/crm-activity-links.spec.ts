import { expect, test, type APIRequestContext, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: una actividad asociada a varios contactos, empresas y deals, como en HubSpot. Lo que se registra en un contacto
 * queda en sus deals abiertos (hasta cinco); desde la tarjeta, Asociaciones suma o quita registros de cada tipo y la
 * actividad aparece como propia en cada uno. A 1280 y 390, y el editor en los cinco aspectos, claro y oscuro.
 * Datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// Capturas: LOOKS_SHOTS local; en CI quedan en e2e-results/shots (artefacto e2e-results del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'e2e-results/shots' : '');
const DESKTOP = { width: 1280, height: 900 };
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

/** Un contacto con dos deals abiertos, otro contacto y una empresa suelta. */
async function seed(request: APIRequestContext, tag: string, long = '') {
  const pipeline = await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `Links ${tag}`.slice(0, 120) } }));
  const open = await ok<{ id: string }>(request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Open' } }));
  const ada = await ok<{ id: string }>(
    request.post('/api/crm/contacts', { data: { firstName: 'Ada', lastName: `Links ${tag}${long}`, email: `ada-${tag}@activity-links-e2e.io` } }),
  );
  const bea = await ok<{ id: string }>(
    request.post('/api/crm/contacts', { data: { firstName: 'Bea', lastName: `Links ${tag}${long}`, email: `bea-${tag}@activity-links-e2e.io` } }),
  );
  const company = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Links Co ${tag}${long}` } }));
  const deal = (name: string) =>
    ok<{ id: string }>(request.post('/api/crm/deals', { data: { name, pipelineId: pipeline.id, stageId: open.id, contactIds: [ada.id], amount: 10 } }));
  const older = await deal(`Older deal ${tag}${long}`);
  const newer = await deal(`Newer deal ${tag}${long}`);
  return { ada, bea, company, older, newer };
}

const panel = (page: Page) => page.getByTestId('record-panel-activity');
const items = (page: Page) => panel(page).getByTestId('crm-timeline-item');

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

async function openEditor(page: Page, text: string) {
  const card = items(page).filter({ hasText: text });
  await card.getByTestId('timeline-item-menu').click();
  await page.getByTestId('timeline-item-associations').click();
  const editor = card.getByTestId('timeline-assoc-edit');
  await expect(editor).toBeVisible();
  return { card, editor };
}

async function addRecord(page: Page, group: import('@playwright/test').Locator, query: string) {
  const input = group.getByRole('combobox');
  await input.fill(query);
  const option = group.getByRole('option').filter({ hasText: query }).first();
  await expect(option).toBeVisible({ timeout: 15_000 });
  await option.click();
  await expect(group.getByTestId('timeline-assoc-record').filter({ hasText: query })).toBeVisible();
}

for (const [name, viewport] of [
  ['1280', DESKTOP],
  ['390', PHONE],
] as const) {
  test(`una nota en varios contactos, empresas y deals (${name})`, async ({ page, request }) => {
    test.setTimeout(180_000);
    await page.setViewportSize(viewport);
    const tag = uid();
    const s = await seed(request, tag);

    // En el contacto: los dos deals abiertos tildados en "Asociar también a".
    await page.goto(`/en/app/crm/contacts/${s.ada.id}?tab=activity`, { waitUntil: 'networkidle' });
    await panel(page).getByTestId('timeline-tab-note').click();
    await panel(page).getByTestId('timeline-create-note').click();
    const composer = panel(page).getByTestId('timeline-composer');
    const autoDeals = composer.getByTestId('timeline-auto-assoc-deal');
    await expect(autoDeals).toHaveCount(2);
    for (const box of await autoDeals.all()) await expect(box).toBeChecked();
    await noSideScroll(page);
    const note = `Shared note ${tag}`;
    await composer.getByTestId('timeline-note-editor').fill(note);
    await composer.getByRole('button', { name: 'Save note' }).click();
    await expect(items(page).filter({ hasText: note })).toBeVisible();

    // La nota es propia de los dos deals.
    for (const d of [s.newer, s.older]) {
      await page.goto(`/en/app/crm/deals/${d.id}?tab=activity`, { waitUntil: 'networkidle' });
      await expect(items(page).filter({ hasText: note })).toBeVisible();
      await expect(items(page).filter({ hasText: note })).not.toHaveAttribute('data-rollup', 'true');
    }

    // Desde el contacto: sumar a Bea y a la empresa, y sacar el deal más viejo.
    await page.goto(`/en/app/crm/contacts/${s.ada.id}?tab=activity`, { waitUntil: 'networkidle' });
    const { card, editor } = await openEditor(page, note);
    await expect(editor.getByTestId('timeline-assoc-deal').getByTestId('timeline-assoc-record')).toHaveCount(2);
    await addRecord(page, editor.getByTestId('timeline-assoc-contact'), `Bea Links ${tag}`);
    await addRecord(page, editor.getByTestId('timeline-assoc-company'), `Links Co ${tag}`);
    await editor
      .getByTestId('timeline-assoc-deal')
      .getByTestId('timeline-assoc-record')
      .filter({ hasText: `Older deal ${tag}` })
      .getByTestId('timeline-assoc-remove')
      .click();
    await noSideScroll(page);
    await editor.getByRole('button', { name: 'Save associations' }).click();
    await expect(card.getByTestId('timeline-assoc-edit')).toHaveCount(0);
    const links = card.getByTestId('timeline-item-assoc');
    await expect(links).toContainText(`Bea Links ${tag}`);
    await expect(links).toContainText(`Links Co ${tag}`);
    await expect(links).not.toContainText(`Older deal ${tag}`);

    // Bea y la empresa la ven como propia; el deal más viejo ya no la tiene como propia: le llega
    // como asociada por Ada, que sigue siendo contacto del deal (rollup).
    for (const path of [`contacts/${s.bea.id}`, `companies/${s.company.id}`]) {
      await page.goto(`/en/app/crm/${path}?tab=activity`, { waitUntil: 'networkidle' });
      await expect(items(page).filter({ hasText: note })).toBeVisible();
      await expect(items(page).filter({ hasText: note })).not.toHaveAttribute('data-rollup', 'true');
      await noSideScroll(page);
    }
    await page.goto(`/en/app/crm/deals/${s.older.id}?tab=activity`, { waitUntil: 'networkidle' });
    await expect(items(page).filter({ hasText: note })).toHaveAttribute('data-rollup', 'true');

    // Desde Bea, el editor muestra a Ada como principal y a Bea; Esc en la búsqueda no cierra nada más.
    await page.goto(`/en/app/crm/contacts/${s.bea.id}?tab=activity`, { waitUntil: 'networkidle' });
    const again = await openEditor(page, note);
    const contacts = again.editor.getByTestId('timeline-assoc-contact').getByTestId('timeline-assoc-record');
    await expect(contacts).toHaveCount(2);
    await expect(contacts.first()).toHaveAttribute('data-id', s.ada.id);
    const input = again.editor.getByTestId('timeline-assoc-deal').getByRole('combobox');
    await input.fill('zz');
    await expect(again.editor.getByTestId('timeline-assoc-deal').getByRole('listbox')).toBeVisible();
    await input.press('Escape');
    await expect(again.editor.getByTestId('timeline-assoc-deal').getByRole('listbox')).toHaveCount(0);
    await expect(again.editor).toBeVisible();
  });
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : DESKTOP, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

test('el editor de asociaciones en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `allooks-${tag}@activity-links-looks-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Looks', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  // Nombres largos: se cortan con puntos suspensivos, sin empujar la tarjeta.
  const s = await seed(setup.request, tag, ' with a very long name for the regional enterprise expansion');
  await ok(
    setup.request.post('/api/crm/activities', {
      data: {
        type: 'note',
        body: `Looks note ${tag}`,
        contactId: s.ada.id,
        extraContactIds: [s.bea.id],
        companyId: s.company.id,
        dealId: s.newer.id,
        extraDealIds: [s.older.id],
      },
    }),
  );
  await setup.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        const label = `activity-links ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/contacts/${s.ada.id}?tab=activity`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        // La ficha llega por streaming y se navega con 'domcontentloaded': mientras React termina de hidratar el
        // timeline puede tener por un instante la tarjeta del HTML del servidor y la ya montada a la vez. Se espera
        // a que el timeline esté montado (el título de grupo solo existe ahí) y quede una sola tarjeta antes de tocarla: un locator estricto sobre las
        // dos fallaba sin reintentar.
        await expect(p.getByTestId('timeline-group-title').first()).toBeVisible({ timeout: 90_000 });
        await expect(items(p).filter({ hasText: `Looks note ${tag}` })).toHaveCount(1, { timeout: 90_000 });
        await expect(items(p).filter({ hasText: `Looks note ${tag}` })).toBeVisible({ timeout: 90_000 });
        const { card, editor } = await openEditor(p, `Looks note ${tag}`);
        await editor.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await card.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        if (SHOTS) await (phone ? p : card).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
});
