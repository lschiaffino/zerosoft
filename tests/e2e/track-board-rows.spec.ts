import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Tablero con filas (swimlanes, el sub-agrupado del board de Linear): Display › Rows cruza las columnas con
 * una fila por prioridad (o asignado, cycle, project, team, estado). Los encabezados de columna van una vez,
 * las columnas de todas las filas quedan alineadas, cada fila se pliega, soltar una tarjeta en la celda de
 * otra fila cambia la columna y la fila (⌘Z deshace las dos) y crear en una celda toma los dos valores.
 * A 390 sin scroll lateral de la página; capturas en los cinco aspectos, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Status = { id: string; name: string; category: string };
type Issue = { id: string; identifier: string; title: string; priority: string; status_id: string | null };

/** Un team con dos issues de prioridad alta (por hacer y en curso) y uno de baja (por hacer). */
async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Filas ${tag}` } }));
  const statuses = (await ok<{ rows: Status[] }>(request.get(`/api/track/projects/${team.id}/statuses`))).rows;
  const todo = statuses.find((s) => s.category === 'todo')!;
  const doing = statuses.find((s) => s.category === 'in_progress')!;
  const mk = (title: string, statusId: string, priority: string) =>
    ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${title} ${tag}`, statusId, priority } }));
  const a = await mk('Export invoices', todo.id, 'high');
  const b = await mk('Retry webhooks', doing.id, 'high');
  const c = await mk('Rename a setting', todo.id, 'low');
  return { tag, team: team.id, todo, doing, statuses, a, b, c };
}

const issueOf = async (request: APIRequestContext, id: string) => (await (await request.get(`/api/track/issues/${id}`)).json()) as Issue;
const lane = (page: Page, key: string) => page.locator(`[data-testid="track-board-lane"][data-lane-key="${key}"]`);
const cell = (page: Page, laneKey: string, colKey: string) => lane(page, laneKey).locator(`[data-testid="track-board-column"][data-group-key="${colKey}"]`);
const card = (page: Page, id: string) => page.locator(`.track-board-card[data-issue-key="${id}"]`);

async function openWithRows(page: Page, team: string) {
  await page.goto(`/en/app/track/team/${team}?view=board`, { waitUntil: 'networkidle' });
  await expect(page.locator('[data-testid="track-board-column"]').first()).toBeVisible();
  await page.getByRole('button', { name: /^Display/ }).first().click();
  await page.getByTestId('track-subgroup-by').click();
  await page.getByTestId('track-subgroup-by-priority').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('track-board-lanes')).toBeVisible();
}

test.beforeEach(() => {
  test.slow();
});

test('Display › Rows: una fila por prioridad, columnas alineadas, soltar en otra fila cambia las dos cosas y ⌘Z las devuelve', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWithRows(page, s.team);

  // Dos filas (High y Low) con su cuenta; los encabezados de columna, una sola vez.
  await expect(page.getByTestId('track-board-lane')).toHaveCount(2);
  await expect(lane(page, 'high')).toContainText('High');
  await expect(lane(page, 'high').getByTestId('track-board-lane-count')).toHaveText('2');
  await expect(lane(page, 'low').getByTestId('track-board-lane-count')).toHaveText('1');
  await expect(page.getByTestId('track-board-head')).toHaveCount(s.statuses.length);
  await expect(page.locator('.track-board-header')).toHaveCount(s.statuses.length);
  await expect(cell(page, 'high', s.todo.id).locator(card(page, s.a.id))).toBeVisible();
  await expect(cell(page, 'high', s.doing.id).locator(card(page, s.b.id))).toBeVisible();
  await expect(cell(page, 'low', s.todo.id).locator(card(page, s.c.id))).toBeVisible();
  // El encabezado cuenta los de todo el tablero.
  await expect(page.locator(`[data-testid="track-board-head"][data-group-key="${s.todo.id}"]`).getByTestId('track-board-count')).toHaveText('2');
  // Las columnas de cada fila quedan debajo de su encabezado.
  const x = async (loc: ReturnType<typeof cell>) => Math.round((await loc.boundingBox())!.x);
  const headX = await x(page.locator(`[data-testid="track-board-head"][data-group-key="${s.doing.id}"]`));
  expect(await x(cell(page, 'high', s.doing.id))).toBe(headX);
  expect(await x(cell(page, 'low', s.doing.id))).toBe(headX);
  await shot(page, 'track-board-rows-1280');

  // Soltar el de prioridad baja en la celda "en curso" de la fila High: cambia el estado y la prioridad.
  await card(page, s.c.id).dragTo(cell(page, 'high', s.doing.id));
  await expect.poll(async () => (await issueOf(request, s.c.id)).priority).toBe('high');
  expect((await issueOf(request, s.c.id)).status_id).toBe(s.doing.id);
  await expect(cell(page, 'high', s.doing.id).locator(card(page, s.c.id))).toBeVisible();
  // La fila Low quedó vacía: se va.
  await expect(page.getByTestId('track-board-lane')).toHaveCount(1);
  // ⌘Z devuelve las dos cosas.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await issueOf(request, s.c.id)).priority).toBe('low');
  expect((await issueOf(request, s.c.id)).status_id).toBe(s.todo.id);
  await expect(cell(page, 'low', s.todo.id).locator(card(page, s.c.id))).toBeVisible();

  // Dentro de la misma fila, a otra columna: solo cambia el estado.
  await card(page, s.a.id).dragTo(cell(page, 'high', s.doing.id));
  await expect.poll(async () => (await issueOf(request, s.a.id)).status_id).toBe(s.doing.id);
  expect((await issueOf(request, s.a.id)).priority).toBe('high');
});

test('las filas se pliegan, crear en una celda toma columna y fila, y la elección queda al recargar', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWithRows(page, s.team);

  // Plegar la fila High esconde sus tarjetas; la otra sigue.
  const toggle = lane(page, 'high').locator('.track-board-lane-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(card(page, s.a.id)).toHaveCount(0);
  await expect(card(page, s.c.id)).toBeVisible();
  await toggle.press('Enter');
  await expect(card(page, s.a.id)).toBeVisible();

  // Crear al pie de la celda Low / en curso: prioridad baja y en curso.
  const target = cell(page, 'low', s.doing.id);
  await target.locator('.track-quick-add-btn').click();
  const title = `Tidy the logs ${s.tag}`;
  await target.getByRole('textbox').first().fill(title);
  await target.getByRole('textbox').first().press('Enter');
  const created = target.locator('.track-board-card[data-issue-key]');
  await expect(created).toHaveCount(1);
  const createdId = (await created.getAttribute('data-issue-key'))!;
  await expect.poll(async () => (await issueOf(request, createdId)).priority).toBe('low');
  expect((await issueOf(request, createdId)).status_id).toBe(s.doing.id);
  await expect(lane(page, 'low').getByTestId('track-board-lane-count')).toHaveText('2');

  // Recargar: el tablero sigue con filas. Sacarlas vuelve al tablero de siempre.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-board-lanes')).toBeVisible();
  await page.getByRole('button', { name: /^Display/ }).first().click();
  await page.getByTestId('track-subgroup-by').click();
  await page.getByTestId('track-subgroup-by-none').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('track-board-lanes')).toHaveCount(0);
  await expect(page.locator('[data-testid="track-board-column"]')).toHaveCount(s.statuses.length);
});

test('con páginas por cargar, cada fila dice su total real y el pie de la lista trae el resto', async ({ page, request }) => {
  const s = await seed(request);
  // Dos más de prioridad baja: High 2, Low 3.
  for (const title of ['Tidy the logs', 'Archive old exports']) {
    await ok(request.post(`/api/track/projects/${s.team}/issues`, { data: { title: `${title} ${s.tag}`, statusId: s.todo.id, priority: 'low' } }));
  }
  // Páginas de 2 (en la app son de 100): el tablero carga una parte y el resto queda en el servidor.
  await page.route('**/api/track/issues?*', (route) => route.continue({ url: route.request().url().replace('pageSize=100', 'pageSize=2') }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWithRows(page, s.team);

  const totals: Record<string, string> = { high: '2', low: '3' };
  // El pie de la lista ("Showing 2 of 5 · Load more"), el mismo del tablero sin filas.
  const more = page.getByRole('button', { name: 'Load more' });
  await expect(more).toBeVisible();
  await expect(page.locator('.track-board-lanes .track-board-card')).toHaveCount(2);
  // Las filas a la vista ya muestran el total del servidor, no lo cargado.
  const shown = await page.getByTestId('track-board-lane').evaluateAll((els) => els.map((el) => el.getAttribute('data-lane-key') ?? ''));
  expect(shown.length).toBeGreaterThan(0);
  for (const key of shown) await expect(lane(page, key).getByTestId('track-board-lane-count')).toHaveText(totals[key]);
  await shot(page, 'track-board-rows-partial-1280');

  // Traer el resto: las cinco tarjetas, las dos filas con su cuenta y sin botón.
  for (let i = 0; i < 4 && (await more.count()) > 0; i += 1) {
    const before = await page.locator('.track-board-lanes .track-board-card').count();
    await more.click();
    await expect.poll(() => page.locator('.track-board-lanes .track-board-card').count()).toBeGreaterThan(before);
  }
  await expect(more).toHaveCount(0);
  await expect(page.locator('.track-board-lanes .track-board-card')).toHaveCount(5);
  await expect(lane(page, 'high').getByTestId('track-board-lane-count')).toHaveText('2');
  await expect(lane(page, 'low').getByTestId('track-board-lane-count')).toHaveText('3');
});

test('tablero con filas a 390 sin scroll lateral de la página y en los cinco aspectos', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openWithRows(page, s.team);
  for (const [size, label] of [
    [PHONE, '390'],
    [{ width: 1280, height: 800 }, '1280'],
  ] as const) {
    await page.setViewportSize(size);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('track-board-lanes')).toBeVisible();
    await settle(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    // El botón que pliega la fila mide 40px y queda a la vista aunque el tablero se corra de costado.
    const toggle = lane(page, 'high').locator('.track-board-lane-toggle');
    expect((await toggle.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    if (label === '390') {
      await page.getByTestId('track-board-lanes').evaluate((el) => (el.scrollLeft = 300));
      await settle(page);
      const box = (await toggle.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x).toBeLessThan(200);
    }
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        await shot(page, `track-board-rows-${label}-${look}-${scheme}`);
      }
    }
    await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
    await page.emulateMedia({ colorScheme: 'light' });
  }
});
