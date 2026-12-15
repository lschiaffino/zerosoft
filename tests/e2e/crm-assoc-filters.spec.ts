import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Filtrar por propiedades de registros asociados (filtro avanzado,
 * `assoc.<objeto>.<propiedad>`): contactos por la industria de su empresa,
 * empresas por el monto de sus deals, deals por el cargo de sus contactos.
 * Datos propios con un tag único, en un workspace propio.
 */
ownWorkspace('crm-assoc');

const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>, status = 200): Promise<T> {
  const r = await res;
  expect(r.status(), `${r.url()} → ${await r.text()}`).toBe(status);
  return (await r.json()) as T;
}

async function noHorizontalScroll(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll).toBeLessThanOrEqual(client);
}

/** Dos empresas (Logistics y Biotech), un contacto en cada una y un deal por empresa con su contacto. */
async function seed(request: APIRequestContext, tag: string) {
  const industryA = `Logistics${tag}`;
  const industryB = `Biotech${tag}`;
  const freight = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Andes Freight ${tag}`, industry: industryA } }), 201);
  const labs = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Bahia Labs ${tag}`, industry: industryB } }), 201);
  const ana = await ok<{ id: string }>(
    request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Assoc${tag}`, jobTitle: 'CFO', companyId: freight.id } }),
    201,
  );
  const beto = await ok<{ id: string }>(
    request.post('/api/crm/contacts', { data: { firstName: 'Beto', lastName: `Assoc${tag}`, jobTitle: 'Founder', companyId: labs.id } }),
    201,
  );
  const pipeline = await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `Assoc ${tag}` } }), 201);
  const stage = await ok<{ id: string }>(request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Intro' } }), 201);
  for (const [name, amount, companyId, contactId] of [
    [`Big renewal ${tag}`, 25000, freight.id, ana.id],
    [`Small upsell ${tag}`, 300, labs.id, beto.id],
  ] as const) {
    await ok(request.post('/api/crm/deals', { data: { name, amount, pipelineId: pipeline.id, stageId: stage.id, companyId, contactIds: [contactId] } }), 201);
  }
  return { industryA, industryB, pipelineId: pipeline.id };
}

const panelOf = (page: Page) => page.getByTestId('adv-filters-panel');

/** Busca la propiedad y la elige con Enter (el foco está en el buscador). */
async function pickProperty(rule: Locator, search: string, key: string) {
  const input = rule.getByTestId('adv-filters-prop-search');
  await expect(input).toBeFocused();
  await input.fill(search);
  const option = rule.locator(`[data-key="${key}"]`);
  await expect(option).toBeVisible();
  for (let i = 0; i < 20 && (await option.getAttribute('aria-selected')) !== 'true'; i += 1) await input.press('ArrowDown');
  await input.press('Enter');
  await expect(rule.getByTestId('adv-filters-op')).toBeFocused();
}

const filtersUrl = (path: string, rules: Array<Record<string, unknown>>, extra = '') =>
  `${path}?filters=${encodeURIComponent(JSON.stringify({ v: 1, groups: [{ rules }] }))}${extra}`;

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`asociados a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('contactos por la industria de su empresa, desde el panel', async ({ page, request }) => {
      test.setTimeout(150_000);
      const tag = uid();
      const s = await seed(request, tag);
      const contact = (first: string) => page.getByRole('link', { name: `${first} Assoc${tag}`, exact: true });

      await page.goto(filtersUrl('/en/app/crm/contacts', [{ f: 'lastName', o: 'contains', v: [`Assoc${tag}`] }]));
      await expect(contact('Ana')).toBeVisible(NAV);
      await expect(contact('Beto')).toBeVisible();

      await page.getByTestId('adv-filters-open').click();
      const panel = panelOf(page);
      await expect(panel).toBeVisible();
      await panel.getByTestId('adv-filters-group').nth(0).getByTestId('adv-filters-add-rule').click();
      const rule = panel.getByTestId('adv-filters-rule').nth(1);
      // El grupo de la empresa asociada aparece en el buscador de propiedades.
      await pickProperty(rule, 'industry', 'assoc.company.industry');
      await rule.getByTestId('adv-filters-options').getByRole('checkbox', { name: s.industryA }).check();
      await noHorizontalScroll(page);
      await panel.getByTestId('adv-filters-apply').click();
      await expect(panel).toBeHidden();
      // El filtro queda en la URL (y es lo que el server aplica).
      await expect(page).toHaveURL(/assoc\.company\.industry/, NAV);

      await expect(contact('Beto')).toHaveCount(0, NAV);
      await expect(contact('Ana')).toBeVisible();
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
      await expect(page.getByTestId('crm-total')).toHaveAttribute('data-total', '1');
      await noHorizontalScroll(page);

      // La URL es el filtro: recargar lo conserva.
      await page.reload();
      await expect(contact('Ana')).toBeVisible(NAV);
      await expect(contact('Beto')).toHaveCount(0);
    });

    test('empresas por sus deals y deals por sus contactos', async ({ page, request }) => {
      test.setTimeout(150_000);
      const tag = uid();
      const s = await seed(request, tag);

      await page.goto(
        filtersUrl('/en/app/crm/companies', [
          { f: 'name', o: 'contains', v: [tag] },
          { f: 'assoc.deal.amount', o: 'gt', v: '1000' },
        ]),
      );
      await expect(page.getByRole('link', { name: `Andes Freight ${tag}`, exact: true })).toBeVisible(NAV);
      await expect(page.getByRole('link', { name: `Bahia Labs ${tag}`, exact: true })).toHaveCount(0);
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
      await noHorizontalScroll(page);

      await page.goto(
        filtersUrl('/en/app/crm/deals', [{ f: 'assoc.contact.jobTitle', o: 'equals', v: ['founder'] }], `&pipeline=${s.pipelineId}&view=table`),
      );
      await expect(page.getByRole('link', { name: `Small upsell ${tag}`, exact: true })).toBeVisible(NAV);
      await expect(page.getByRole('link', { name: `Big renewal ${tag}`, exact: true })).toHaveCount(0);
      await expect(page.getByTestId('crm-total')).toHaveAttribute('data-total', '1');
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(1);
      await noHorizontalScroll(page);

      // La API aplica la misma regla y rechaza una propiedad de asociado que no existe.
      const api = await ok<{ rows: Array<{ name: string }> }>(
        request.get(filtersUrl('/api/crm/companies', [{ f: 'assoc.contact.jobTitle', o: 'equals', v: ['cfo'] }, { f: 'name', o: 'contains', v: [tag] }])),
      );
      expect(api.rows.map((r) => r.name)).toEqual([`Andes Freight ${tag}`]);
      const bad = await request.get(filtersUrl('/api/crm/companies', [{ f: 'assoc.contact.secret', o: 'known' }]));
      expect(bad.status()).toBe(400);
    });
  });
}
