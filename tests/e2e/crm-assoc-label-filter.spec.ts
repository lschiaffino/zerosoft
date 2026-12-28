import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';
import { switchLook } from './helpers/look';

/**
 * Filtrar y exportar por etiqueta de asociación (`assoc.<objeto>.label`), como
 * en HubSpot: los contactos que son "Billing contact" de su empresa, los deals
 * cuyo contacto lleva una etiqueta propia. Datos propios con un tag único, en
 * un workspace propio.
 */
ownWorkspace('crm-assoc-label');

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

/** Una empresa con dos contactos (uno de facturación, otro empleado) y un deal con un contacto "Champion <tag>". */
async function seed(request: APIRequestContext, tag: string) {
  const company = await ok<{ id: string }>(request.post('/api/crm/companies', { data: { name: `Label Co ${tag}` } }), 201);
  const ana = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Label${tag}`, companyId: company.id } }), 201);
  const beto = await ok<{ id: string }>(request.post('/api/crm/contacts', { data: { firstName: 'Beto', lastName: `Label${tag}`, companyId: company.id } }), 201);
  const assoc = (data: Record<string, unknown>) => ok(request.post('/api/crm/associations', { data }));
  await assoc({ fromType: 'contact', fromId: ana.id, toType: 'company', toId: company.id, labels: ['billing'] });
  await assoc({ fromType: 'contact', fromId: beto.id, toType: 'company', toId: company.id, labels: ['employee'] });
  const champion = await ok<{ id: string }>(request.post('/api/crm/association-labels', { data: { pair: 'deal_contact', name: `Champion ${tag}` } }), 201);
  const pipeline = await ok<{ id: string }>(request.post('/api/crm/pipelines', { data: { name: `Labels ${tag}` } }), 201);
  const stage = await ok<{ id: string }>(request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Intro' } }), 201);
  const deal = await ok<{ id: string }>(
    request.post('/api/crm/deals', { data: { name: `Labeled deal ${tag}`, pipelineId: pipeline.id, stageId: stage.id, contactIds: [ana.id, beto.id] } }),
    201,
  );
  await assoc({ fromType: 'deal', fromId: deal.id, toType: 'contact', toId: beto.id, labels: [`custom:${champion.id}`] });
  return { company, ana, beto, champion, pipelineId: pipeline.id };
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
  test.describe(`etiquetas de asociación a ${name}px`, () => {
    test.use({ viewport, ...(name === '390' ? { hasTouch: true, isMobile: true } : {}) });

    test('contactos por la etiqueta con su empresa, desde el panel, y el export', async ({ page, request }) => {
      test.setTimeout(150_000);
      const tag = uid();
      const s = await seed(request, tag);
      const contact = (first: string) => page.getByRole('link', { name: `${first} Label${tag}`, exact: true });

      await page.goto(filtersUrl('/en/app/crm/contacts', [{ f: 'lastName', o: 'contains', v: [`Label${tag}`] }]));
      await expect(contact('Ana')).toBeVisible(NAV);
      await expect(contact('Beto')).toBeVisible();

      await page.getByTestId('adv-filters-open').click();
      const panel = panelOf(page);
      await expect(panel).toBeVisible();
      await panel.getByTestId('adv-filters-group').nth(0).getByTestId('adv-filters-add-rule').click();
      const rule = panel.getByTestId('adv-filters-rule').nth(1);
      await pickProperty(rule, 'association label', 'assoc.company.label');
      await rule.getByTestId('adv-filters-options').getByRole('checkbox', { name: 'Billing contact' }).check();
      await noHorizontalScroll(page);
      await panel.getByTestId('adv-filters-apply').click();
      await expect(panel).toBeHidden();
      await expect(page).toHaveURL(/assoc\.company\.label/, NAV);

      await expect(contact('Beto')).toHaveCount(0, NAV);
      await expect(contact('Ana')).toBeVisible();
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
      await expect(page.getByTestId('crm-total')).toHaveAttribute('data-total', '1');
      await noHorizontalScroll(page);

      // "No es": los que no tienen esa etiqueta con ninguna empresa.
      await page.goto(
        filtersUrl('/en/app/crm/contacts', [
          { f: 'lastName', o: 'contains', v: [`Label${tag}`] },
          { f: 'assoc.company.label', o: 'isnot', v: ['billing'] },
        ]),
      );
      await expect(contact('Beto')).toBeVisible(NAV);
      await expect(contact('Ana')).toHaveCount(0);

      // Deals por la etiqueta propia de su contacto, y la API con la misma regla.
      await page.goto(filtersUrl('/en/app/crm/deals', [{ f: 'assoc.contact.label', o: 'is', v: [`custom:${s.champion.id}`] }], `&pipeline=${s.pipelineId}&view=table`));
      await expect(page.getByRole('link', { name: `Labeled deal ${tag}`, exact: true })).toBeVisible(NAV);
      await expect(page.getByTestId('adv-filters-chip')).toHaveCount(1);
      await noHorizontalScroll(page);
      const api = await ok<{ rows: Array<{ id: string }> }>(
        request.get(filtersUrl('/api/crm/companies', [{ f: 'assoc.contact.label', o: 'is', v: ['employee'] }, { f: 'name', o: 'contains', v: [tag] }])),
      );
      expect(api.rows.map((r) => r.id)).toEqual([s.company.id]);

      // El export para leer lleva una columna con las etiquetas de cada asociado.
      const csv = await request.get('/api/crm/export?entity=contacts&format=csv&layout=readable');
      expect(csv.status()).toBe(200);
      const text = await csv.text();
      expect(text).toContain('Company association labels');
      const anaLine = text.split('\r\n').find((l) => l.startsWith(s.ana.id));
      expect(anaLine).toContain(`Label Co ${tag} (Billing contact)`);
    });
  });
}

test('el filtro por etiqueta se lee en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, context }) => {
  test.setTimeout(420_000);
  const tag = uid();
  await seed(request, tag);
  const baseURL = test.info().project.use.baseURL as string;
  const url = filtersUrl('/en/app/crm/contacts', [
    { f: 'lastName', o: 'contains', v: [`Label${tag}`] },
    { f: 'assoc.company.label', o: 'is', v: ['billing'] },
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
          await expect(page.getByRole('link', { name: `Ana Label${tag}`, exact: true })).toBeVisible(NAV);
          await expect(page.getByTestId('adv-filters-chip')).toHaveCount(2);
          await noHorizontalScroll(page);
          await page.getByTestId('adv-filters-open').click();
          const panel = panelOf(page);
          await expect(panel).toBeVisible();
          const options = panel.getByTestId('adv-filters-options');
          await expect(options.getByRole('checkbox', { name: 'Billing contact' })).toBeChecked();
          const colors = await options.evaluate((el) => {
            let node: Element | null = el;
            let bg = 'rgba(0, 0, 0, 0)';
            while (node && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
              bg = getComputedStyle(node).backgroundColor;
              node = node.parentElement;
            }
            return { ink: getComputedStyle(el).color, bg };
          });
          expect(colors.ink, `${look} ${theme} ${vw}`).not.toBe(colors.bg);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`assoc-label-${look}-${theme}-${vw}.png`) });
          // Esc cierra el panel.
          await page.keyboard.press('Escape');
          await expect(panel).toBeHidden();
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
