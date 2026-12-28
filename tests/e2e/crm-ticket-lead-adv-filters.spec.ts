import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Filtros avanzados en los índices de tickets y de leads, como en contactos,
 * empresas y deals (y en HubSpot): el mismo panel, por sus propiedades y las
 * de sus registros asociados, con chips, vistas guardadas y "Exportar la
 * vista". Datos propios con un tag único, en un workspace propio.
 */
ownWorkspace('crm-ticket-lead-adv-filters');
test.describe.configure({ timeout: 200_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
// Bajo `next dev` (E2E_DEV) cada ruta compila en la primera visita.
const NAV = { timeout: process.env.E2E_DEV ? 90_000 : 30_000 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>, status = 200): Promise<T> {
  const r = await res;
  expect(r.status(), `${r.url()} → ${await r.text()}`).toBe(status);
  return (await r.json()) as T;
}

async function noHorizontalScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
}

/** Acme con un ticket y un lead; Beta con otro ticket y otro lead; un ticket y un lead sin empresa. */
async function seed(request: APIRequestContext, tag: string) {
  const acme = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Acme ${tag}` } }), 201);
  const beta = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Beta ${tag}` } }), 201);
  const ana = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Tl${tag}`, jobTitle: 'CTO' } }), 201);
  const ticket = (name: string, data: Record<string, unknown>) => ok<{ id: string }>(request.post('/api/crm/tickets', { data: { name, ...data } }), 201);
  const lead = (name: string, data: Record<string, unknown>) => ok<{ id: string }>(request.post('/api/crm/leads', { data: { name, ...data } }), 201);
  await ticket(`Login ${tag}`, { companyId: acme.id, contactId: ana.id, priority: 'high' });
  await ticket(`Invoice ${tag}`, { companyId: beta.id, priority: 'low' });
  await ticket(`Loose ${tag}`, { priority: 'high' });
  await lead(`Acme lead ${tag}`, { companyId: acme.id });
  await lead(`Beta lead ${tag}`, { companyId: beta.id });
  await lead(`Ana lead ${tag}`, { contactId: ana.id });
  return { acme, beta, ana };
}

const panelOf = (page: Page) => page.getByTestId('adv-filters-panel');

async function pickProperty(rule: Locator, search: string, key: string) {
  const input = rule.getByTestId('adv-filters-prop-search');
  await expect(input).toBeFocused();
  await input.fill(search);
  const option = rule.locator(`[data-key="${key}"]`);
  await expect(option).toBeVisible();
  for (let i = 0; i < 40 && (await option.getAttribute('aria-selected')) !== 'true'; i += 1) await input.press('ArrowDown');
  await input.press('Enter');
  await expect(rule.getByTestId('adv-filters-op')).toBeFocused();
}

const filtersParam = (rules: Array<Record<string, unknown>>) => encodeURIComponent(JSON.stringify({ v: 1, groups: [{ rules }] }));

async function ticketNames(page: Page): Promise<string[]> {
  const table = page.getByRole('main').getByTestId('tickets-table');
  await expect(table).toBeVisible(NAV);
  return (await table.getByTestId('ticket-row').getByTestId('record-name').allInnerTexts()).map((s) => s.trim()).sort();
}

async function leadNames(page: Page): Promise<string[]> {
  const table = page.getByRole('main').getByTestId('leads-table');
  await expect(table).toBeVisible(NAV);
  return (await table.getByTestId('lead-row').getByTestId('record-name').allInnerTexts()).map((s) => s.trim()).sort();
}

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`filtros avanzados de tickets y leads a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('tickets: por la empresa asociada desde el panel, con chips, Esc y vista guardada', async ({ page, request }) => {
      const tag = uid();
      await seed(request, tag);
      const base = `/en/app/crm/tickets?filters=${filtersParam([{ f: 'name', o: 'contains', v: [tag] }])}`;
      await page.goto(base);
      await expect.poll(() => ticketNames(page), NAV).toEqual([`Invoice ${tag}`, `Login ${tag}`, `Loose ${tag}`]);
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(1);

      // Esc cierra el panel sin aplicar nada.
      await page.getByTestId('adv-filters-open').click();
      await expect(panelOf(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panelOf(page)).toBeHidden();

      await page.getByTestId('adv-filters-open').click();
      const panel = panelOf(page);
      await panel.getByTestId('adv-filters-group').nth(0).getByTestId('adv-filters-add-rule').click();
      const rule = panel.getByTestId('adv-filters-rule').nth(1);
      await pickProperty(rule, 'Associated company', 'assoc.company.name');
      await rule.getByTestId('adv-filters-op').selectOption('contains');
      await rule.getByTestId('adv-filters-value').fill(`Acme ${tag}`);
      await rule.getByTestId('adv-filters-value').press('Enter');
      await noHorizontalScroll(page);
      await panel.getByTestId('adv-filters-apply').click();
      await expect(panel).toBeHidden();
      await expect(page).toHaveURL(/assoc\.company\.name/, NAV);
      await expect.poll(() => ticketNames(page), NAV).toEqual([`Login ${tag}`]);
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
      await noHorizontalScroll(page);

      // Se guarda como vista y se reabre de cero con el mismo filtro.
      await expect(page.getByTestId('view-modified')).toBeVisible();
      await page.getByTestId('view-save-as').click();
      const dialog = page.getByTestId('save-view-dialog');
      await dialog.getByTestId('save-view-name').fill(`Acme tickets ${tag}`);
      await dialog.getByTestId('save-view-submit').click();
      await expect(dialog).toBeHidden(NAV);
      await expect(page).toHaveURL(/sv=[0-9a-f-]{36}/, NAV);
      const sv = new URL(page.url()).searchParams.get('sv');
      await page.goto(`/en/app/crm/tickets?sv=${sv}`);
      await expect.poll(() => ticketNames(page), NAV).toEqual([`Login ${tag}`]);
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);

      // Quitar un chip vuelve a traer los demás.
      await page.getByTestId('adv-filters-chip').nth(1).getByRole('button').last().click();
      await expect.poll(() => ticketNames(page), NAV).toEqual([`Invoice ${tag}`, `Login ${tag}`, `Loose ${tag}`]);
    });

    test('leads: por el contacto asociado, con vistas por defecto y guardadas', async ({ page, request }) => {
      const tag = uid();
      await seed(request, tag);
      await page.goto(`/en/app/crm/leads?filters=${filtersParam([{ f: 'name', o: 'contains', v: [tag] }])}`);
      await expect.poll(() => leadNames(page), NAV).toEqual([`Acme lead ${tag}`, `Ana lead ${tag}`, `Beta lead ${tag}`]);
      await expect(page.getByTestId('view-tab-all')).toBeVisible();
      await expect(page.getByTestId('view-tab-mine')).toBeVisible();

      await page.getByTestId('adv-filters-open').click();
      const panel = panelOf(page);
      await panel.getByTestId('adv-filters-group').nth(0).getByTestId('adv-filters-add-rule').click();
      const rule = panel.getByTestId('adv-filters-rule').nth(1);
      await pickProperty(rule, 'Associated contact', 'assoc.contact.jobTitle');
      await rule.getByTestId('adv-filters-op').selectOption('equals');
      await rule.getByTestId('adv-filters-value').fill('CTO');
      await rule.getByTestId('adv-filters-value').press('Enter');
      await panel.getByTestId('adv-filters-apply').click();
      await expect(panel).toBeHidden();
      await expect(page).toHaveURL(/assoc\.contact\.jobTitle/, NAV);
      await expect.poll(() => leadNames(page), NAV).toEqual([`Ana lead ${tag}`]);
      await noHorizontalScroll(page);

      await page.getByTestId('view-save-as').click();
      const dialog = page.getByTestId('save-view-dialog');
      await dialog.getByTestId('save-view-name').fill(`CTO leads ${tag}`);
      await dialog.getByTestId('save-view-submit').click();
      await expect(dialog).toBeHidden(NAV);
      await expect(page).toHaveURL(/sv=[0-9a-f-]{36}/, NAV);
      const sv = new URL(page.url()).searchParams.get('sv');
      await page.goto(`/en/app/crm/leads?sv=${sv}`);
      await expect.poll(() => leadNames(page), NAV).toEqual([`Ana lead ${tag}`]);
      // Todas las vistas tiene la pestaña de leads.
      await page.goto('/en/app/crm/views?entity=leads');
      await expect(page.getByTestId('all-views-leads')).toHaveAttribute('aria-current', 'page', NAV);
      await expect(page.locator(`a[href*="sv=${sv}"]`).first()).toBeVisible();
    });
  });
}

test('export de la vista: tickets y leads traen solo lo que filtra el panel', async ({ request }) => {
  const tag = uid();
  await seed(request, tag);
  const rules = [{ f: 'name', o: 'contains', v: [tag] }, { f: 'assoc.company.name', o: 'contains', v: [`Acme ${tag}`] }];
  const list = `filters=${filtersParam(rules)}`;
  const tickets = await request.get(`/api/crm/tickets/export?format=csv&list=${encodeURIComponent(list)}`);
  expect(tickets.status()).toBe(200);
  const tcsv = await tickets.text();
  expect(tcsv).toContain(`Login ${tag}`);
  expect(tcsv).not.toContain(`Invoice ${tag}`);
  const leads = await request.get(`/api/crm/export?entity=leads&format=csv&list=${encodeURIComponent(list)}`);
  expect(leads.status()).toBe(200);
  const lcsv = await leads.text();
  expect(lcsv).toContain(`Acme lead ${tag}`);
  expect(lcsv).not.toContain(`Beta lead ${tag}`);
});

test('panel y chips de tickets y leads en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(600_000);
  const tag = uid();
  await seed(request, tag);
  const rules = [{ f: 'name', o: 'contains', v: [tag] }, { f: 'assoc.company.name', o: 'contains', v: [`Acme ${tag}`] }];
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, request);
        await setTheme(context, baseURL, theme);
        for (const vw of [1280, 390]) {
          await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
          for (const entity of ['tickets', 'leads'] as const) {
            await page.goto(`/en/app/crm/${entity}?filters=${filtersParam(rules)}`);
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            if (entity === 'tickets') await expect.poll(() => ticketNames(page), NAV).toEqual([`Login ${tag}`]);
            else await expect.poll(() => leadNames(page), NAV).toEqual([`Acme lead ${tag}`]);
            await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
            await noHorizontalScroll(page);
            await page.screenshot({ path: test.info().outputPath(`${entity}-chips-${look}-${theme}-${vw}.png`) });
            if (look === 'current' || vw === 390) {
              await page.getByTestId('adv-filters-open').click();
              await expect(panelOf(page)).toBeVisible();
              await page.screenshot({ path: test.info().outputPath(`${entity}-panel-${look}-${theme}-${vw}.png`) });
              await page.keyboard.press('Escape');
              await expect(panelOf(page)).toBeHidden();
            }
          }
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
