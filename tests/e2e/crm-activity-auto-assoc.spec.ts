import { expect, test, type APIRequestContext, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: lo que se registra en un contacto también queda en su empresa principal y en su deal abierto más
 * reciente, como en HubSpot. El composer muestra "Asociar también a" con los dos tildados; destildar uno lo deja
 * afuera. A 1280 y 390, y el composer en los cinco aspectos, claro y oscuro. Datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// Capturas: LOOKS_SHOTS local; en CI quedan en test-results (artefacto del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/auto-assoc-shots' : '');
const DESKTOP = { width: 1280, height: 900 };
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

type Stage = { id: string; is_won: number; is_lost: number };

/** Una empresa, un contacto con esa empresa principal, un deal abierto y uno ganado más nuevo (que no cuenta). */
async function seed(request: APIRequestContext, tag: string, long = '') {
  // Un pipeline propio con una etapa abierta y una ganada.
  const pipeline = await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `Auto ${tag}`.slice(0, 120) } }));
  const open = await ok<Stage>(request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Open' } }));
  const won = await ok<Stage>(request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Won' } }));
  await ok(request.patch(`/api/crm/stages/${won.id}`, { data: { isWon: true } }));
  const company = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Auto Co ${tag}${long}` } }));
  const contact = await ok<{ id: string }>(
    request.post('/api/crm/contacts', { data: { firstName: 'Ada', lastName: `Assoc ${tag}`, email: `aa-${tag}@auto-assoc-e2e.io`, companyId: company.id } }),
  );
  const openDeal = await ok<{ id: string }>(
    request.post('/api/crm/deals', { data: { name: `Open deal ${tag}${long}`, pipelineId: pipeline.id, stageId: open.id, contactIds: [contact.id], amount: 10 } }),
  );
  await ok(request.post('/api/crm/deals', { data: { name: `Won deal ${tag}`, pipelineId: pipeline.id, stageId: won.id, contactIds: [contact.id], amount: 10 } }));
  return { company, contact, openDeal };
}

const panel = (page: import('@playwright/test').Page) => page.getByTestId('record-panel-activity');
const items = (page: import('@playwright/test').Page) => panel(page).getByTestId('crm-timeline-item');

async function noSideScroll(page: import('@playwright/test').Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

for (const [name, viewport] of [
  ['1280', DESKTOP],
  ['390', PHONE],
] as const) {
  test(`nota en un contacto: queda en su empresa y su deal abierto, y destildar deja afuera (${name})`, async ({ page, request }) => {
    test.setTimeout(150_000);
    await page.setViewportSize(viewport);
    const tag = uid();
    const s = await seed(request, tag);
    await page.goto(`/en/app/crm/contacts/${s.contact.id}?tab=activity`, { waitUntil: 'networkidle' });
    await panel(page).getByTestId('timeline-tab-note').click();
    await panel(page).getByTestId('timeline-create-note').click();
    const composer = panel(page).getByTestId('timeline-composer');
    const auto = composer.getByTestId('timeline-auto-assoc');
    await expect(auto).toBeVisible();
    // La empresa principal y el deal abierto (no el ganado, aunque sea más nuevo), tildados.
    await expect(auto.getByTestId('timeline-auto-assoc-company')).toBeChecked();
    await expect(auto.getByTestId('timeline-auto-assoc-deal')).toBeChecked();
    await expect(auto).toContainText(`Open deal ${tag}`);
    await expect(auto).not.toContainText(`Won deal ${tag}`);
    await noSideScroll(page);

    const both = `Both ${tag}`;
    await composer.getByTestId('timeline-note-editor').fill(both);
    await composer.getByRole('button', { name: 'Save note' }).click();
    await expect(items(page).filter({ hasText: both })).toBeVisible();

    // Otra nota, sin el deal.
    await panel(page).getByTestId('timeline-create-note').click();
    await composer.getByTestId('timeline-auto-assoc-deal').uncheck();
    await expect(composer.getByTestId('timeline-auto-assoc-company')).toBeChecked();
    const onlyCompany = `Company only ${tag}`;
    await composer.getByTestId('timeline-note-editor').fill(onlyCompany);
    await composer.getByRole('button', { name: 'Save note' }).click();
    await expect(items(page).filter({ hasText: onlyCompany })).toBeVisible();
    // El composer siguiente vuelve a tener los dos tildados.
    await panel(page).getByTestId('timeline-create-note').click();
    await expect(composer.getByTestId('timeline-auto-assoc-deal')).toBeChecked();
    await page.keyboard.press('Escape');

    // En el deal, la primera es propia (no "de un asociado"); la segunda llega solo como actividad del contacto.
    await page.goto(`/en/app/crm/deals/${s.openDeal.id}?tab=activity`, { waitUntil: 'networkidle' });
    const onDeal = items(page).filter({ hasText: both });
    await expect(onDeal).toBeVisible();
    await expect(onDeal).not.toHaveAttribute('data-rollup', 'true');
    await expect(items(page).filter({ hasText: onlyCompany })).toHaveAttribute('data-rollup', 'true');
    // En la empresa, las dos son propias.
    await page.goto(`/en/app/crm/companies/${s.company.id}?tab=activity`, { waitUntil: 'networkidle' });
    for (const text of [both, onlyCompany]) {
      await expect(items(page).filter({ hasText: text })).toBeVisible();
      await expect(items(page).filter({ hasText: text })).not.toHaveAttribute('data-rollup', 'true');
    }
    await noSideScroll(page);
  });
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : DESKTOP, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

test('el composer con "Asociar también a" en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `aalooks-${tag}@auto-assoc-looks-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Looks', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  // Nombres largos: tienen que cortarse con puntos suspensivos, sin empujar el composer.
  const s = await seed(setup.request, tag, ' with a very long name for the regional enterprise expansion');
  await setup.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        const label = `auto-assoc ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/contacts/${s.contact.id}?tab=activity&compose=call`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const composer = p.getByTestId('timeline-composer');
        await expect(composer.getByTestId('timeline-auto-assoc')).toBeVisible({ timeout: 90_000 });
        await composer.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await composer.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        if (SHOTS) await (phone ? p : composer).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
});
