import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Filtrar por asociados más allá de sus propiedades de fábrica, como en
 * HubSpot: "todos los asociados", la cantidad de asociados, las propiedades
 * propias del asociado y los leads asociados. Datos propios con un tag único,
 * en un workspace propio.
 */
ownWorkspace('crm-assoc-more');

const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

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

/** Gold (un deal grande y uno chico, tier Gold, con un lead) y Silver (dos deals grandes, tier Silver). */
async function seed(request: APIRequestContext, tag: string) {
  const field = `tier_${tag}`;
  await ok(request.post('/api/crm/custom-fields', { data: { entity: 'companies', name: field, label: `Tier ${tag}`, type: 'select', options: ['Gold', 'Silver'] } }), 201);
  const gold = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Gold ${tag}`, custom: { [field]: 'Gold' } } }), 201);
  const silver = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Silver ${tag}`, custom: { [field]: 'Silver' } } }), 201);
  const ana = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `More${tag}`, companyId: gold.id } }), 201);
  const beto = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Beto', lastName: `More${tag}`, companyId: silver.id } }), 201);
  const pipeline = await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `More ${tag}` } }), 201);
  const stage = await ok<{ id: string }>(request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Intro' } }), 201);
  for (const [name, amount, companyId, contactId] of [
    [`Big ${tag}`, 25000, gold.id, ana.id],
    [`Small ${tag}`, 300, gold.id, ana.id],
    [`S1 ${tag}`, 5000, silver.id, beto.id],
    [`S2 ${tag}`, 8000, silver.id, beto.id],
  ] as const) {
    await ok(request.post('/api/crm/deals', { data: { name, amount, pipelineId: pipeline.id, stageId: stage.id, companyId, contactIds: [contactId] } }), 201);
  }
  await ok(request.post('/api/crm/leads', { data: { name: `Inbound ${tag}`, contactId: ana.id, companyId: gold.id } }), 201);
  return { field, gold, silver };
}

const panelOf = (page: Page) => page.getByTestId('adv-filters-panel');

async function pickProperty(rule: Locator, search: string, key: string) {
  const input = rule.getByTestId('adv-filters-prop-search');
  await expect(input).toBeFocused();
  await input.fill(search);
  const option = rule.locator(`[data-key="${key}"]`);
  await expect(option).toBeVisible();
  for (let i = 0; i < 30 && (await option.getAttribute('aria-selected')) !== 'true'; i += 1) await input.press('ArrowDown');
  await input.press('Enter');
  await expect(rule.getByTestId('adv-filters-op')).toBeFocused();
}

const filtersUrl = (path: string, rules: Array<Record<string, unknown>>, extra = '') =>
  `${path}?filters=${encodeURIComponent(JSON.stringify({ v: 1, groups: [{ rules }] }))}${extra}`;

for (const [name, viewport] of [
  ['1280', { width: 1280, height: 800 }],
  ['390', { width: 390, height: 844 }],
] as const) {
  test.describe(`asociados, más a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('empresas cuyos deals superan un monto: algún deal y todos', async ({ page, request }) => {
      test.setTimeout(150_000);
      const tag = uid();
      await seed(request, tag);
      const company = (n: string) => page.getByRole('link', { name: `${n} ${tag}`, exact: true });

      await page.goto(filtersUrl('/en/app/crm/companies', [{ f: 'name', o: 'contains', v: [tag] }]));
      await expect(company('Gold')).toBeVisible(NAV);
      await expect(company('Silver')).toBeVisible();

      await page.getByTestId('adv-filters-open').click();
      const panel = panelOf(page);
      await expect(panel).toBeVisible();
      await panel.getByTestId('adv-filters-group').nth(0).getByTestId('adv-filters-add-rule').click();
      const rule = panel.getByTestId('adv-filters-rule').nth(1);
      await pickProperty(rule, 'amount', 'assoc.deal.amount');
      await rule.getByTestId('adv-filters-op').selectOption('gt');
      await rule.getByTestId('adv-filters-value').fill('1000');
      // Todos los deals asociados, no alcanza con uno.
      await rule.getByTestId('adv-filters-quantifier').selectOption('all');
      await noHorizontalScroll(page);
      await panel.getByTestId('adv-filters-apply').click();
      await expect(panel).toBeHidden();
      await expect(page).toHaveURL(/%22q%22%3A%22all%22|"q":"all"/, NAV);

      await expect(company('Gold')).toHaveCount(0, NAV);
      await expect(company('Silver')).toBeVisible();
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
      await noHorizontalScroll(page);

      // El panel vuelve a abrir con "todos" elegido; Esc lo cierra sin cambiar nada.
      await page.getByTestId('adv-filters-open').click();
      await expect(panel.getByTestId('adv-filters-quantifier')).toHaveValue('all');
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    });

    test('propiedad propia de la empresa, cantidad de deals y leads asociados', async ({ page, request }) => {
      test.setTimeout(150_000);
      const tag = uid();
      const s = await seed(request, tag);
      const contact = (first: string) => page.getByRole('link', { name: `${first} More${tag}`, exact: true });
      const mine = { f: 'lastName', o: 'contains', v: [`More${tag}`] };

      await page.goto(filtersUrl('/en/app/crm/contacts', [mine, { f: `assoc.company.custom:${s.field}`, o: 'is', v: ['Silver'] }]));
      await expect(contact('Beto')).toBeVisible(NAV);
      await expect(contact('Ana')).toHaveCount(0);
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
      await noHorizontalScroll(page);

      await page.goto(filtersUrl('/en/app/crm/contacts', [mine, { f: 'assoc.lead.count', o: 'gte', v: '1' }]));
      await expect(contact('Ana')).toBeVisible(NAV);
      await expect(contact('Beto')).toHaveCount(0);

      await page.goto(filtersUrl('/en/app/crm/companies', [{ f: 'name', o: 'contains', v: [tag] }, { f: 'assoc.deal.count', o: 'eq', v: '2' }]));
      await expect(page.getByTestId('crm-total')).toHaveAttribute('data-total', '2', NAV);

      // La API aplica lo mismo; una propiedad propia que no existe es 400.
      const api = await ok<{ rows: Array<{ id: string }> }>(
        request.get(filtersUrl('/api/crm/companies', [{ f: 'name', o: 'contains', v: [tag] }, { f: 'assoc.lead.name', o: 'contains', v: ['inbound'] }])),
      );
      expect(api.rows.map((r) => r.id)).toEqual([s.gold.id]);
      expect((await request.get(filtersUrl('/api/crm/contacts', [{ f: 'assoc.company.custom:nope', o: 'known' }]))).status()).toBe(400);
    });
  });
}

test('"todos los asociados" se lee en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(420_000);
  const tag = uid();
  await seed(request, tag);
  const baseURL = test.info().project.use.baseURL as string;
  const url = filtersUrl('/en/app/crm/companies', [
    { f: 'name', o: 'contains', v: [tag] },
    { f: 'assoc.deal.amount', o: 'gt', v: '1000', q: 'all' },
  ]);
  try {
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        await switchLook(page, look, request);
        await setTheme(context, baseURL, theme);
        for (const vw of [1280, 390]) {
          await page.setViewportSize({ width: vw, height: vw === 390 ? 844 : 800 });
          await page.goto(url);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.getByRole('link', { name: `Silver ${tag}`, exact: true })).toBeVisible(NAV);
          await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
          await noHorizontalScroll(page);
          await page.getByTestId('adv-filters-open').click();
          const panel = panelOf(page);
          await expect(panel).toBeVisible();
          const quant = panel.getByTestId('adv-filters-quantifier');
          await expect(quant).toHaveValue('all');
          const box = await quant.boundingBox();
          expect(box?.width ?? 0, `${look} ${theme} ${vw}`).toBeGreaterThan(120);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`assoc-more-${look}-${theme}-${vw}.png`) });
          await page.keyboard.press('Escape');
          await expect(panel).toBeHidden();
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
