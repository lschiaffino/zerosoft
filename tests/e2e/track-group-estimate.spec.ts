import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Display › Group totals (como Linear): el número de cada grupo de la lista, de cada columna y de cada fila del
 * tablero pasa de cantidad de issues a suma de estimaciones, con el ícono de estimación. Queda recordado por vista;
 * "Issues" lo devuelve. Los issues sin estimación suman 0. A 390 sin scroll lateral; capturas claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Status = { id: string; name: string; category: string };

/** Por hacer: 3 (alta), 2 (baja) y uno sin estimación (baja). En curso: 5 (alta). */
async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Estimates ${tag}` } }));
  const statuses = (await ok<{ rows: Status[] }>(request.get(`/api/track/projects/${team.id}/statuses`))).rows;
  const todo = statuses.find((s) => s.category === 'todo')!;
  const doing = statuses.find((s) => s.category === 'in_progress')!;
  const mk = (title: string, statusId: string, priority: string, estimate: number | null) =>
    ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${title} ${tag}`, statusId, priority, estimate } }));
  await mk('Export invoices', todo.id, 'high', 3);
  await mk('Rename a setting', todo.id, 'low', 2);
  await mk('Write the docs', todo.id, 'low', null);
  await mk('Retry webhooks', doing.id, 'high', 5);
  return { team: team.id, todo, doing };
}

/**
 * Cierra el panel Display. Esc cierra primero el menú de una opción si quedó abierto y recién el segundo el
 * panel: si el panel sigue en pantalla, el próximo clic en Display lo cerraría en vez de abrirlo.
 */
async function closeDisplay(page: Page) {
  const panel = page.getByTestId('track-sort-by');
  await page.keyboard.press('Escape');
  if (await panel.isVisible()) await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}

async function chooseTotal(page: Page, value: 'count' | 'estimate') {
  await page.getByRole('button', { name: /^Display/ }).first().click();
  await page.getByTestId('track-group-total').click();
  await page.getByTestId(`track-group-total-${value}`).click();
  await closeDisplay(page);
}

const group = (page: Page, key: string) => page.locator(`[data-testid="track-group"][data-group-key="${key}"]`).getByTestId('track-group-count');
const head = (page: Page, key: string) => page.locator(`[data-testid="track-board-head"][data-group-key="${key}"], [data-testid="track-board-column"][data-group-key="${key}"]`).first().getByTestId('track-board-count');

async function sideScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test.beforeEach(() => {
  test.slow();
});

test('Display › Group totals › Estimate: grupos, columnas y filas suman estimaciones; Issues lo devuelve', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.team}?view=list`, { waitUntil: 'networkidle' });
  await expect(group(page, s.todo.id)).toHaveText('3');
  await expect(group(page, s.todo.id).getByTestId('track-estimate-total')).toHaveCount(0);

  // Lista: Por hacer suma 3 + 2 + 0, En curso 5, con el ícono.
  await chooseTotal(page, 'estimate');
  await expect(group(page, s.todo.id).getByTestId('track-estimate-total')).toHaveAttribute('data-value', '5');
  await expect(group(page, s.doing.id).getByTestId('track-estimate-total')).toHaveAttribute('data-value', '5');
  await expect(group(page, s.todo.id).locator('svg')).toHaveCount(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-group-estimate-list-light-1280.png` });

  // Queda recordado al volver a la vista.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(group(page, s.todo.id).getByTestId('track-estimate-total')).toHaveAttribute('data-value', '5');

  // Tablero: las columnas suman igual; con filas por prioridad, Alta 8 y Baja 2.
  await page.goto(`/en/app/track/team/${s.team}?view=board`, { waitUntil: 'networkidle' });
  await expect(head(page, s.todo.id).getByTestId('track-estimate-total')).toHaveAttribute('data-value', '5');
  await page.getByRole('button', { name: /^Display/ }).first().click();
  await page.getByTestId('track-subgroup-by').click();
  await page.getByTestId('track-subgroup-by-priority').click();
  await closeDisplay(page);
  const lane = (key: string) => page.locator(`[data-testid="track-board-lane"][data-lane-key="${key}"]`).getByTestId('track-board-lane-count');
  await expect(lane('high').getByTestId('track-estimate-total')).toHaveAttribute('data-value', '8');
  await expect(lane('low').getByTestId('track-estimate-total')).toHaveAttribute('data-value', '2');
  await expect(head(page, s.todo.id).getByTestId('track-estimate-total')).toHaveAttribute('data-value', '5');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-group-estimate-board-light-1280.png` });

  // Issues: vuelven las cantidades.
  await chooseTotal(page, 'count');
  await expect(lane('low')).toHaveText('2');
  await expect(lane('high')).toHaveText('2');
  await expect(head(page, s.todo.id)).toHaveText('3');
  await expect(page.getByTestId('track-estimate-total')).toHaveCount(0);
});

test('Group totals en los cinco aspectos, claro y oscuro, a 390 y 1280, sin scroll lateral', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.team}?view=list`, { waitUntil: 'networkidle' });
  await chooseTotal(page, 'estimate');
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await page.goto(`/en/app/track/team/${s.team}?view=list`, { waitUntil: 'networkidle' });
    const total = group(page, s.todo.id).getByTestId('track-estimate-total');
    await expect(total).toHaveAttribute('data-value', '5');
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        const where = `${look} ${scheme} ${size.width}`;
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await expect(total, where).toBeVisible();
        expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-group-estimate-${look}-${scheme}-${size.width}.png` });
      }
    }
    await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
    await page.emulateMedia({ colorScheme: 'light' });
  }
});
