import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * El cycle como vista de trabajo (como en Linear): al abrir un cycle se ven sus issues con la lista de siempre
 * (teclado, alta con el cycle puesto, filtros y display), el avance arriba, y los números en la pestaña Progress.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

/** La página en los cinco aspectos, claro y oscuro: sin scroll lateral, y una captura de cada uno. */
async function looks(page: Page, name: string, check?: (label: string) => Promise<void>) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${look} ${scheme}`).toBeLessThanOrEqual(1);
      await check?.(`${look} ${scheme}`);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Status = { id: string; category: string };
type Issue = { id: string; identifier: string; cycle_id: string | null };

async function seed(request: APIRequestContext) {
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Cycle view ${uid()}` } }));
  const statuses = ((await (await request.get(`/api/track/projects/${team.id}/statuses`)).json()) as { rows: Status[] }).rows;
  const status = (c: string) => statuses.find((s) => s.category === c)!.id;
  const past = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/cycles`, { data: { name: 'Sprint uno', startAt: day(-20), endAt: day(-7) } }));
  const cycle = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/cycles`, { data: { name: 'Sprint dos', startAt: day(-3), endAt: day(10) } }));
  const issue = (title: string, extra: Record<string, unknown>) => ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title, ...extra } }));
  const done = await issue('Hecho en el cycle', { cycleId: cycle.id, statusId: status('done') });
  const doing = await issue('En curso en el cycle', { cycleId: cycle.id, statusId: status('in_progress') });
  const todo = await issue('Por hacer en el cycle', { cycleId: cycle.id, statusId: status('todo') });
  const outside = await issue('Fuera del cycle', { statusId: status('todo') });
  return { team, cycle, past, done, doing, todo, outside };
}

test.describe('Track: el cycle es una vista de trabajo', () => {
  test('muestra los issues del cycle, el avance, y lo creado ahí queda en el cycle', async ({ page, request }) => {
    const s = await seed(request);
    await page.goto(`/en/app/track/cycles/${s.cycle.id}`);
    const list = page.getByTestId('tp-cycle-issues');
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(3);
    await expect(page.locator(`[data-issue-key="${s.todo.id}"]`).first()).toBeVisible();
    await expect(page.locator(`[data-issue-key="${s.outside.id}"]`)).toHaveCount(0);
    // Arriba: estado en texto, cuánto falta y el avance (1 de 3).
    await expect(page.getByTestId('tp-cycle-state')).toBeVisible();
    await expect(page.getByTestId('tp-cycle-summary').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33');
    await expect(page.getByTestId('tp-cycle-summary-done')).toContainText('1');
    await expect(page.getByTestId('tp-cycle-tab-issues')).toHaveAttribute('aria-selected', 'true');
    // En el sidebar se marca "Cycles" del team, no también el "Cycles" general de More (eran dos marcados a la vez).
    await expect(page.locator('a[href$="/app/track/cycles"][aria-current="page"]')).toHaveCount(0);
    await expect(page.getByTestId('tp-cycle-tab-issues')).toContainText('3');
    await shot(page, 'cycle-view-issues');

    // Alta al pie de un grupo: el issue nuevo queda en este cycle sin elegirlo.
    const group = page.getByTestId('track-group').filter({ has: page.locator(`[data-issue-key="${s.todo.id}"]`) });
    await group.locator('.track-quick-add-btn').click();
    const input = group.locator('.track-quick-add input');
    const title = `Nuevo en el cycle ${uid()}`;
    await input.fill(title);
    const created = page.waitForResponse((r) => r.url().includes(`/api/track/projects/${s.team.id}/issues`) && r.request().method() === 'POST');
    await input.press('Enter');
    const body = (await (await created).json()) as Issue;
    expect(body.cycle_id).toBe(s.cycle.id);
    await expect(list.locator('tr[data-issue-row]')).toHaveCount(4);
    // El resumen sigue a la lista: ahora 1 de 4.
    await expect(page.getByTestId('tp-cycle-summary').getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');
    await input.press('Escape');

    // El teclado de las listas anda acá: J marca una fila.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(2, 2);
    await page.keyboard.press('j');
    await expect(page.locator('tr[data-issue-row].is-kb-active')).toHaveCount(1);
  });

  test('Progress: cifras, burn-up y lo que tiene cada persona; la pestaña queda en la URL', async ({ page, request }) => {
    const s = await seed(request);
    await page.goto(`/en/app/track/cycles/${s.cycle.id}`);
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(3);
    await page.getByTestId('tp-cycle-tab-progress').click();
    await expect(page).toHaveURL(/tab=progress/);
    await expect(page.getByTestId('tp-cycle-progress')).toBeVisible();
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(0);
    await expect(page.getByTestId('tp-stat-completed')).toContainText('1');
    await expect(page.getByRole('img', { name: 'Burn-up' })).toBeVisible();
    // Tres issues sin asignar: una fila, 1 de 3 hechos.
    const people = page.getByTestId('tp-cycle-assignees');
    await expect(people.getByRole('listitem')).toHaveCount(1);
    await expect(people.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33');
    await shot(page, 'cycle-view-progress');
    // Un link a Progress abre Progress.
    await page.reload();
    await expect(page.getByTestId('tp-cycle-progress')).toBeVisible();
    await page.getByTestId('tp-cycle-tab-issues').click();
    await expect(page).not.toHaveURL(/tab=progress/);
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(3);
  });

  test('la lista filtrada por un team (?team=) marca en el sidebar solo lo de ese team, no también la lista general', async ({ page, request }) => {
    const s = await seed(request);
    await page.setViewportSize({ width: 1280, height: 800 });
    const marked = page.locator('#app-side a[aria-current="page"]');
    // Cycles de un team: antes quedaban marcados los dos "Cycles" (el del team y el de More).
    await page.goto(`/en/app/track/cycles?team=${s.team.id}`);
    await expect(page.getByTestId('tp-cycle-row').first()).toBeVisible();
    await expect(page.getByTestId('track-branch').locator('a[aria-current="page"]')).toHaveAttribute('href', /\/app\/track\/cycles\?team=/);
    await expect(marked).toHaveCount(1);
    await shot(page, 'cycles-team-sidebar');
    // Sin team es la lista del workspace: se marca "Cycles" de More y ningún team.
    await page.goto('/en/app/track/cycles');
    await expect(page.getByTestId('tp-cycle-row').first()).toBeVisible();
    await expect(marked).toHaveAttribute('href', /\/app\/track\/cycles$/);
    await expect(marked).toHaveCount(1);
    // Projects de un team: lo mismo.
    await page.goto(`/en/app/track/projects?team=${s.team.id}`);
    await expect(page.getByTestId('track-branch').locator('a[aria-current="page"]')).toHaveAttribute('href', /\/app\/track\/projects\?team=/);
    await expect(marked).toHaveCount(1);
    await page.goto('/en/app/track/projects');
    await expect(marked).toHaveAttribute('href', /\/app\/track\/projects$/);
    await expect(marked).toHaveCount(1);
  });

  test('anterior y siguiente pasan de un cycle a otro, y el team abre su cycle en curso', async ({ page, request }) => {
    const s = await seed(request);
    await page.goto(`/en/app/track/cycles/${s.cycle.id}`);
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(3);
    await expect(page.getByTestId('tp-cycle-next')).toHaveCount(0);
    // El sidebar marca Cycles del team del cycle.
    await expect(page.getByTestId('track-branch').locator('a[aria-current="page"]')).toHaveAttribute('href', /\/app\/track\/cycles\?team=/);
    await page.getByTestId('tp-cycle-previous').click();
    await expect(page).toHaveURL(new RegExp(`/app/track/cycles/${s.past.id}`));
    await expect(page.getByTestId('tp-cycle-detail')).toContainText('Sprint uno');
    await expect(page.getByTestId('tp-cycle-issues')).toBeVisible();
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(0);
    await page.getByTestId('tp-cycle-next').click();
    await expect(page).toHaveURL(new RegExp(`/app/track/cycles/${s.cycle.id}`));

    await page.goto(`/en/app/track/team/${s.team.id}`);
    await page.getByTestId('track-active-cycle').click();
    await expect(page).toHaveURL(new RegExp(`/app/track/cycles/${s.cycle.id}`));
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(3);

    // G C desde el team: su cycle en curso. Un team sin cycle en curso va a su lista de cycles.
    // (C sola abre el composer de la lista: en la secuencia G C tiene que ganar la navegación.)
    await page.goto(`/en/app/track/team/${s.team.id}`, { waitUntil: 'networkidle' });
    await expect(page.locator('tr[data-issue-row]').first()).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(2, 2);
    await page.keyboard.press('g');
    await page.keyboard.press('c');
    await expect(page.getByRole('dialog', { name: /New issue/ })).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/app/track/cycles/${s.cycle.id}`));
    const empty = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Sin cycles ${uid()}` } }));
    await page.goto(`/en/app/track/team/${empty.id}/cycles/current`);
    await expect(page).toHaveURL(/\/app\/track\/cycles\?team=/);
  });

  test('C: desde un cycle el issue queda en ese cycle; desde el team, en ninguno', async ({ page, request }) => {
    const s = await seed(request);
    const upcoming = await ok<{ id: string }>(request.post(`/api/track/projects/${s.team.id}/cycles`, { data: { name: 'Sprint tres', startAt: day(11), endAt: day(24) } }));
    const composer = page.getByRole('dialog', { name: /New issue/ });
    const create = async (title: string) => {
      await expect(async () => {
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press('c');
        await expect(composer).toBeVisible({ timeout: 1500 });
      }).toPass({ timeout: 15_000 });
      await page.keyboard.type(title);
      const created = page.waitForResponse((r) => r.url().includes(`/api/track/projects/${s.team.id}/issues`) && r.request().method() === 'POST');
      await page.keyboard.press('ControlOrMeta+Enter');
      return (await (await created).json()) as Issue;
    };

    // Un cycle que todavía no empezó: el composer lo trae puesto (no el cycle en curso).
    await page.goto(`/en/app/track/cycles/${upcoming.id}`);
    await expect(page.getByTestId('tp-cycle-issues')).toBeVisible();
    await expect(page.getByTestId('tp-cycle-state')).toBeVisible();
    const inCycle = await create(`Planeado ${uid()}`);
    expect(inCycle.cycle_id).toBe(upcoming.id);
    const row = page.locator(`tr[data-issue-row][data-issue-key="${inCycle.id}"]`);
    await expect(row).toBeVisible();

    // ⇧C desde la vista del cycle pasa el issue a otro cycle del team, y sale de esta lista en el momento.
    await row.hover();
    await expect(async () => {
      if (!(await page.locator('.cmdk').isVisible())) await page.keyboard.press('Shift+C');
      await expect(page.locator('.cmdk')).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await page.locator('.cmdk').getByRole('option', { name: /Sprint dos/ }).click();
    await expect.poll(async () => ((await (await request.get(`/api/track/issues/${inCycle.id}`)).json()) as Issue).cycle_id).toBe(s.cycle.id);
    await expect(row).toHaveCount(0);

    // Desde la lista del team, con un cycle en curso: el issue nuevo no entra solo a ningún cycle.
    await page.goto(`/en/app/track/team/${s.team.id}`);
    await expect(page.locator(`[data-issue-key="${s.todo.id}"]`).first()).toBeVisible();
    const loose = await create(`Suelto ${uid()}`);
    expect(loose.cycle_id).toBeNull();
  });

  test('a 390 px: sin scroll lateral, pestañas de 40 px y oscuro', async ({ browser, request, baseURL }) => {
    const s = await seed(request);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark', baseURL });
    const page = await ctx.newPage();
    for (const tab of ['', '?tab=progress']) {
      await page.goto(`/en/app/track/cycles/${s.cycle.id}${tab}`);
      await expect(page.getByTestId('tp-cycle-summary')).toBeVisible();
      if (tab) await expect(page.getByTestId('tp-cycle-progress')).toBeVisible();
      else await expect(page.locator(`[data-issue-key="${s.todo.id}"]`).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      for (const id of ['tp-cycle-tab-issues', 'tp-cycle-tab-progress', 'tp-cycle-previous']) {
        const box = await page.getByTestId(id).boundingBox();
        expect(box!.height, id).toBeGreaterThanOrEqual(40);
        expect(box!.width, id).toBeGreaterThanOrEqual(40);
      }
      await shot(page, `cycle-view-390-dark${tab ? '-progress' : ''}`);
    }
    await ctx.close();
  });
  test('pantalla ancha: el avance queda al lado de la lista, se puede cerrar y se recuerda', async ({ page, request }) => {
    const s = await seed(request);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/en/app/track/cycles/${s.cycle.id}`);
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(3);
    const panel = page.getByTestId('tp-cycle-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId('tp-cycle-panel-scope')).toContainText('3');
    await expect(panel.getByTestId('tp-cycle-panel-completed')).toContainText('33%');
    await expect(panel.getByTestId('tp-cycle-panel-assignees')).toBeVisible();
    // La lista y el panel entran sin scroll lateral, y la lista conserva la mayor parte del ancho.
    const list = await page.getByTestId('tp-cycle-issues').boundingBox();
    const side = await panel.boundingBox();
    expect(list!.width).toBeGreaterThan(700);
    expect(side!.x).toBeGreaterThanOrEqual(list!.x + list!.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await shot(page, 'cycle-view-panel');
    await page.emulateMedia({ colorScheme: 'dark' });
    await shot(page, 'cycle-view-panel-dark');
    await page.emulateMedia({ colorScheme: 'light' });

    // El panel dice lo que tiene el cycle hoy: al sacarle un issue baja el alcance.
    await ok(request.patch(`/api/track/issues/${s.todo.id}`, { data: { cycleId: null } }));
    await page.reload();
    await expect(panel.getByTestId('tp-cycle-panel-scope')).toContainText('2');

    // Cerrarlo le devuelve el ancho a la lista, y al volver sigue cerrado.
    const toggle = page.getByTestId('tp-cycle-panel-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(panel).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await page.reload();
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(2);
    await expect(page.getByTestId('tp-cycle-panel')).toHaveCount(0);
    await page.getByTestId('tp-cycle-panel-toggle').click();
    await expect(panel).toBeVisible();

    // "See all progress" abre la pestaña Progress (y ahí no hay panel ni botón).
    await panel.getByTestId('tp-cycle-panel-more').click();
    await expect(page.getByTestId('tp-cycle-progress')).toBeVisible();
    await expect(page.getByTestId('tp-cycle-panel')).toHaveCount(0);
    await expect(page.getByTestId('tp-cycle-panel-toggle')).toHaveCount(0);
  });

  test('los cinco aspectos, claro y oscuro: el panel al lado de la lista, sin scroll lateral', async ({ page, request }) => {
    test.setTimeout(180_000);
    const s = await seed(request);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/en/app/track/cycles/${s.cycle.id}`);
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(3);
    const panel = page.getByTestId('tp-cycle-panel');
    await expect(panel).toBeVisible();
    await looks(page, 'cycle-panel', async (label) => {
      // El panel sigue al lado de la lista y entero adentro de la pantalla.
      const list = await page.getByTestId('tp-cycle-issues').boundingBox();
      const side = await panel.boundingBox();
      expect(side!.x, label).toBeGreaterThanOrEqual(list!.x + list!.width);
      expect(side!.x + side!.width, label).toBeLessThanOrEqual(1440);
      expect(list!.width, label).toBeGreaterThan(640);
    });
  });

  test('pantalla angosta: sin panel ni botón, el avance sigue en la pestaña Progress', async ({ page, request }) => {
    const s = await seed(request);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/en/app/track/cycles/${s.cycle.id}`);
    await expect(page.locator('tr[data-issue-row]')).toHaveCount(3);
    await expect(page.getByTestId('tp-cycle-panel')).toBeHidden();
    await expect(page.getByTestId('tp-cycle-panel-toggle')).toBeHidden();
    await expect(page.getByTestId('tp-cycle-tab-progress')).toBeVisible();
  });
});
