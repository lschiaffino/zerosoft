import { expect, test, type Page } from '@playwright/test';

/**
 * Pulse: la lista de insights guardados se busca por nombre y se filtra por tipo
 * y por autor, como la de PostHog. Todo con un proyecto propio para no depender
 * de lo que dejaron otros specs.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.ANALYTICS_SHOTS_DIR;

test.describe.configure({ mode: 'serial' });

let projectId = '';
const tag = uid();
const names = { trend: `Signups ${tag}`, funnel: `Checkout ${tag}`, retention: `Weekly return ${tag}` };

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test.beforeAll(async ({ request }) => {
  const res = await request.post('/api/analytics/projects', { data: { name: `Library ${tag}` } });
  projectId = ((await res.json()) as { project: { id: string } }).project.id;
  const add = async (name: string, query: Record<string, unknown>) => {
    const r = await request.post('/api/analytics/insights', { data: { projectId, name, query } });
    expect(r.ok()).toBe(true);
  };
  await add(names.trend, { kind: 'trends', series: [{ event: '$pageview' }] });
  await add(names.funnel, { kind: 'funnel', steps: [{ event: '$pageview' }, { event: 'purchase' }] });
  await add(names.retention, { kind: 'retention', period: 'week', periods: 4 });
});

const list = (page: Page) => page.getByTestId('an-list-insights');
const rows = (page: Page) => list(page).locator('tbody tr');

test('buscar, filtrar por tipo y autor, sin resultados y limpiar', async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  await page.goto('/en/app/pulse/insights', { waitUntil: 'networkidle' });
  await expect(rows(page)).toHaveCount(3, { timeout: 60_000 });
  await expect(page.getByTestId('an-insights-clear')).toHaveCount(0);

  // Buscar por nombre, sin importar mayúsculas.
  const search = page.getByTestId('an-insights-search');
  await search.fill(`checkout ${tag}`.toUpperCase());
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first().getByRole('link')).toHaveAttribute('href', /\/app\/pulse\/insights\/ai_/);
  // Esc borra la búsqueda.
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(rows(page)).toHaveCount(3);

  // Tipo: solo los presentes; retención deja uno.
  const type = page.getByTestId('an-insights-type');
  await expect(type.locator('option')).toHaveCount(4);
  await type.selectOption('retention');
  await expect(rows(page)).toHaveCount(1);
  await shot(page, 'library-type');

  // Autor: quien mira está en la lista y sus insights siguen.
  const creator = page.getByTestId('an-insights-creator');
  await expect(creator.locator('option')).toHaveCount(2);
  const me = await creator.locator('option').nth(1).getAttribute('value');
  await creator.selectOption(me!);
  await expect(rows(page)).toHaveCount(1);

  // Combinado con una búsqueda que no coincide: el aviso de sin resultados, no el estado vacío.
  await search.fill(`zz-${tag}`);
  await expect(page.getByTestId('an-insights-nomatch')).toBeVisible();
  await expect(list(page)).toHaveCount(0);

  await page.getByTestId('an-insights-clear').click();
  await expect(rows(page)).toHaveCount(3);
  await expect(type).toHaveValue('');
  await expect(creator).toHaveValue('');
  await expect(search).toHaveValue('');
});

test('renombrar con un filtro puesto mantiene el filtro y muestra el nombre nuevo', async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: 'zs_analytics_project', value: projectId, url: baseURL! }]);
  await page.goto('/en/app/pulse/insights', { waitUntil: 'networkidle' });
  await expect(rows(page)).toHaveCount(3, { timeout: 60_000 });
  await page.getByTestId('an-insights-type').selectOption('trends');
  await expect(rows(page)).toHaveCount(1);
  await rows(page).first().getByRole('button').first().click();
  const dialog = page.getByRole('dialog');
  const renamed = `Signups daily ${tag}`;
  await dialog.getByRole('textbox').fill(renamed);
  await dialog.getByRole('textbox').press('Enter');
  await expect(dialog).toHaveCount(0, { timeout: 90_000 });
  await expect(rows(page).first().getByRole('link')).toHaveText(renamed);
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByTestId('an-insights-type')).toHaveValue('trends');
});
