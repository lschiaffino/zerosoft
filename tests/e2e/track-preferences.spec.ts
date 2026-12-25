import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { settle } from './responsive-audit';

/**
 * Track › Ajustes › Preferencias, como Preferences › Automations and workflows
 * de Linear (por persona):
 * - las casillas se guardan y siguen marcadas al recargar;
 * - "Asignarme los issues nuevos": un issue creado con C sale asignado a la persona;
 * - copiar la rama de git desde el menú del issue lo pasa a en curso y se lo asigna;
 * - pasar a en curso un issue sin nadie (desde su página) se lo asigna.
 * A 1280 y 390, claro y oscuro, en los cinco aspectos, sin scroll lateral.
 *
 * Workspace propio: las preferencias son de la persona y no deben tocar a otros archivos.
 */

ownWorkspace('track-prefs');
test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const BOXES = ['track-pref-assign-new', 'track-pref-start-assigns', 'track-pref-branch-start', 'track-pref-branch-assign'];

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; assignee_id: string | null; status_id: string; status_category?: string | null };
type Status = { id: string; category: string };

async function shots(page: Page, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      const box = await page.getByTestId('track-prefs-settings').boundingBox();
      expect(box && box.x + box.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-preferences-${name}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

async function saveAll(page: Page, on: boolean) {
  await page.goto('/en/app/track/settings?tab=preferences');
  const form = page.getByTestId('track-prefs-settings');
  for (const id of BOXES) {
    await expect(page.getByTestId(id)).toBeEnabled({ timeout: 60_000 });
    await page.getByTestId(id).setChecked(on);
  }
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/track/preferences') && r.request().method() === 'PUT');
  await form.locator('button[type="submit"]').click();
  expect((await saved).ok()).toBeTruthy();
}

test('las preferencias se guardan y cambian lo que hacen el composer, copiar la rama y empezar', async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const u = uid();
  const me = ((await (await page.request.get('/api/track/preferences')).json()) as { meId: string }).meId;
  const team = await ok<{ id: string }>(page.request.post('/api/track/projects', { data: { name: `Prefs ${u}` } }));
  const statuses = (await (await page.request.get(`/api/track/projects/${team.id}/statuses`)).json()) as Status[] | { rows: Status[] };
  const list = Array.isArray(statuses) ? statuses : statuses.rows;
  const started = list.find((s) => s.category === 'in_progress')!;
  const todo = list.find((s) => s.category === 'todo')!;

  // Todas apagadas al empezar; se prenden, se guardan y siguen así al recargar.
  await page.goto('/en/app/track/settings?tab=preferences');
  for (const id of BOXES) await expect(page.getByTestId(id)).not.toBeChecked({ timeout: 60_000 });
  await saveAll(page, true);
  await page.reload();
  for (const id of BOXES) await expect(page.getByTestId(id)).toBeChecked({ timeout: 60_000 });
  await shots(page, '1280');

  // C desde el team: el issue nuevo sale asignado a la persona.
  // El composer pide las preferencias al abrir: se espera a que lleguen antes de crear, para que
  // la prueba no le gane a ese pedido.
  const prefsLoaded = page.waitForResponse((r) => r.url().endsWith('/api/track/preferences') && r.request().method() === 'GET');
  await page.goto(`/en/app/track/team/${team.id}`);
  const composer = page.getByRole('dialog', { name: /New issue/ });
  await expect(async () => {
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('c');
    await expect(composer).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 30_000 });
  await prefsLoaded;
  await settle(page);
  await page.keyboard.type(`Mine ${u}`);
  const created = page.waitForResponse((r) => r.url().includes(`/api/track/projects/${team.id}/issues`) && r.request().method() === 'POST');
  await page.keyboard.press('ControlOrMeta+Enter');
  const made = (await (await created).json()) as Issue;
  expect(made.assignee_id).toBe(me);

  // Copiar la rama desde el menú del issue: pasa a en curso y queda asignado.
  const free = await ok<Issue>(page.request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Branch ${u}`, statusId: todo.id } }));
  expect(free.assignee_id).toBeNull();
  await page.goto(`/en/app/track/issues/${free.id}`);
  await page.getByRole('button', { name: 'More actions' }).click();
  const copied = page.waitForResponse((r) => r.url().endsWith('/api/track/issues/branch-copy'));
  await page.getByTestId('track-copy-branch').click();
  expect((await copied).ok()).toBeTruthy();
  await expect(async () => {
    const now = (await (await page.request.get(`/api/track/issues/${free.id}`)).json()) as Issue;
    expect(now.status_id).toBe(started.id);
    expect(now.assignee_id).toBe(me);
  }).toPass({ timeout: 15_000 });

  // Pasar a en curso un issue sin nadie: queda asignado (la ruta del PATCH, la misma que usa la página).
  const other = await ok<Issue>(page.request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Start ${u}`, statusId: todo.id } }));
  const moved = (await (await page.request.patch(`/api/track/issues/${other.id}`, { data: { statusId: started.id } })).json()) as Issue;
  expect(moved.assignee_id).toBe(me);

  // Apagadas otra vez: copiar la rama no cambia nada.
  await saveAll(page, false);
  const quiet = await ok<Issue>(page.request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Quiet ${u}`, statusId: todo.id } }));
  const res = await page.request.post('/api/track/issues/branch-copy', { data: { issueId: quiet.id } });
  expect(await res.json()).toEqual({ issue: null });
});

test('a 390 la pestaña de preferencias entra sin scroll lateral', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/track/settings?tab=preferences');
  await expect(page.getByTestId('track-pref-assign-new')).toBeEnabled({ timeout: 60_000 });
  await shots(page, '390');
});

test('vista de inicio: Track abre en la vista elegida y el resumen sigue en el sidebar', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await ok(page.request.post('/api/track/projects', { data: { name: `Home ${uid()}` } }));
  const pick = async (view: string) => {
    await page.goto('/en/app/track/settings?tab=preferences');
    const select = page.getByTestId('track-pref-home');
    await expect(select).toBeEnabled({ timeout: 60_000 });
    await select.selectOption(view);
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/track/preferences') && r.request().method() === 'PUT');
    await page.getByTestId('track-prefs-settings').locator('button[type="submit"]').click();
    expect((await saved).ok()).toBeTruthy();
  };

  // Sin elegir: el resumen, en /app/track como siempre.
  await page.goto('/en/app/track');
  await expect(page.locator('[data-tour="track-overview"]')).toBeVisible();
  await expect(page).toHaveURL(/\/en\/app\/track$/);

  // My issues: entrar a Track lleva ahí, y la elección sigue marcada al recargar los ajustes.
  await pick('my-issues');
  await page.reload();
  await expect(page.getByTestId('track-pref-home')).toHaveValue('my-issues', { timeout: 60_000 });
  await page.goto('/en/app/track');
  await expect(page).toHaveURL(/\/en\/app\/track\/my-tasks$/);
  await expect(page.getByTestId('track-my-tabs')).toBeVisible();

  // El resumen no se pierde: tiene su dirección y su lugar en el sidebar.
  await page.goto('/en/app/track/overview');
  await expect(page.locator('[data-tour="track-overview"]')).toBeVisible();
  await expect(page).toHaveURL(/\/en\/app\/track\/overview$/);
  await expect(page.locator('a[href$="/app/track/overview"]').first()).toBeAttached();

  // Inbox y todos los issues.
  await pick('inbox');
  await page.goto('/en/app/track');
  await expect(page).toHaveURL(/\/en\/app\/track\/inbox$/);
  await pick('issues');
  await page.goto('/es/app/track');
  await expect(page).toHaveURL(/\/es\/app\/track\/issues$/);

  // De vuelta al resumen: /app/track ya no redirige.
  await pick('overview');
  await page.goto('/en/app/track');
  await expect(page.locator('[data-tour="track-overview"]')).toBeVisible();
  await expect(page).toHaveURL(/\/en\/app\/track$/);
});

test('vista de inicio: el cycle en curso de un team y una vista favorita; si la vista se borra, el resumen', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const team = await ok<{ id: string }>(page.request.post('/api/track/projects', { data: { name: `Ciclos ${uid()}` } }));
  const cycle = await ok<{ id: string }>(page.request.post(`/api/track/projects/${team.id}/cycles`, { data: { name: 'Sprint actual', startAt: day(-3), endAt: day(10) } }));
  const viewName = `Mis urgentes ${uid()}`;
  const view = await ok<{ id: string }>(
    page.request.post('/api/track/list-views', { data: { key: 'workspace-issues', name: viewName, filters: { priority: ['urgent'] }, viewType: 'list', sort: 'manual', shared: false } }),
  );
  const select = page.getByTestId('track-pref-home');
  const pick = async (value: string) => {
    await page.goto('/en/app/track/settings?tab=preferences');
    await expect(select).toBeEnabled({ timeout: 60_000 });
    await select.selectOption(value);
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/track/preferences') && r.request().method() === 'PUT');
    await page.getByTestId('track-prefs-settings').locator('button[type="submit"]').click();
    expect((await saved).ok()).toBeTruthy();
  };

  // El cycle en curso del team: entrar a Track abre ese cycle, y la elección sigue al recargar.
  await pick(`current-cycle|${team.id}`);
  await page.reload();
  await expect(select).toHaveValue(`current-cycle|${team.id}`, { timeout: 60_000 });
  await expect(page.getByTestId('track-pref-home-cycles')).toBeAttached();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-preferences-home-cycle.png` });
  await page.goto('/en/app/track');
  await expect(page).toHaveURL(new RegExp(`/en/app/track/cycles/${cycle.id}$`));
  await expect(page.getByRole('heading', { name: 'Sprint actual' })).toBeVisible();

  // Una vista personal (sale en Favoritos del sidebar): Track abre en su lista con la vista puesta.
  await pick(`favorite|pview:${view.id}`);
  await expect(select.locator('option:checked')).toHaveText(viewName);
  await page.goto('/en/app/track');
  await expect(page).toHaveURL(new RegExp(`/en/app/track/issues\\?savedView=${view.id}$`));

  // La vista se borra: Track vuelve a abrir en el resumen y los ajustes lo dicen.
  expect((await page.request.delete(`/api/track/list-views?id=${view.id}`)).ok()).toBeTruthy();
  await page.goto('/en/app/track');
  await expect(page.locator('[data-tour="track-overview"]')).toBeVisible();
  await expect(page).toHaveURL(/\/en\/app\/track$/);
  await page.goto('/en/app/track/settings?tab=preferences');
  await expect(page.getByTestId('track-pref-home-orphan')).toHaveText(/No longer available/, { timeout: 60_000 });
  await expect(page.getByTestId('track-pref-home-favorites')).toHaveCount(0);

  // De vuelta al resumen, para no dejar la preferencia puesta.
  await pick('overview');
  await page.goto('/en/app/track');
  await expect(page).toHaveURL(/\/en\/app\/track$/);
});
