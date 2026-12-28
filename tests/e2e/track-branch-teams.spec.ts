import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * "Your teams" en el sidebar del Resumen de Track (1280): con teams activos la
 * sección nunca queda con el título solo.
 * - Lista el team (y no los archivados).
 * - Mientras llega la primera página de teams muestra que está cargando.
 * - Si el pedido falla, lo dice y "Reintentar" los trae.
 * - Si el sidebar rehace el hueco #side-branch (otro nodo), los teams vuelven a
 *   colgarse del nodo nuevo (antes el portal quedaba en el nodo viejo, fuera de la página).
 *
 * Workspace propio: la lista de teams es solo la de este archivo.
 */

ownWorkspace('track-branch-teams');
test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);

/** El pedido del sidebar: primera página de /api/track/projects (fetchAllTrackTeams). */
const firstTeamsPage = (url: URL) =>
  url.pathname === '/api/track/projects' && url.searchParams.get('page') === '1' && url.searchParams.get('pageSize') === '100';

async function newTeam(page: Page) {
  const r = await page.request.post('/api/track/projects', { data: { name: `Branch ${uid()}` } });
  expect(r.ok(), await r.text()).toBeTruthy();
  return ((await r.json()) as { id: string }).id;
}

const teamRow = (page: Page, id: string) => page.locator(`#side-branch [data-testid="track-branch-team"][data-team-id="${id}"]`);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
});

test('Resumen: "Your teams" lista los teams activos y no los archivados', async ({ page }) => {
  const id = await newTeam(page);
  const archived = await newTeam(page);
  const arch = await page.request.patch(`/api/track/projects/${archived}`, { data: { status: 'archived' } });
  expect(arch.ok(), await arch.text()).toBeTruthy();
  await page.goto('/en/app/track', { waitUntil: 'networkidle' });
  await expect(page.locator('#side-branch').getByTestId('track-branch')).toBeVisible();
  await expect(teamRow(page, id)).toBeVisible();
  await expect(teamRow(page, archived)).toHaveCount(0);
  // El team abre desde el sidebar.
  await teamRow(page, id).getByRole('link').click();
  await expect(page).toHaveURL(/\/app\/track\/team\//);
  await expect(teamRow(page, id).getByRole('link')).toHaveAttribute('aria-current', 'page');
});

test('mientras llegan los teams dice que está cargando (el título no queda solo)', async ({ page }) => {
  const id = await newTeam(page);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route(firstTeamsPage, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto('/en/app/track');
  const branch = page.locator('#side-branch').getByTestId('track-branch');
  await expect(branch.getByTestId('track-branch-loading')).toBeVisible();
  await expect(branch).toHaveAttribute('aria-busy', 'true');
  release();
  await expect(teamRow(page, id)).toBeVisible();
  await expect(branch.getByTestId('track-branch-loading')).toHaveCount(0);
  await page.unroute(firstTeamsPage);
});

test('si el pedido de teams falla lo dice, y Reintentar los trae', async ({ page }) => {
  const id = await newTeam(page);
  let fail = true;
  await page.route(firstTeamsPage, async (route) => {
    if (fail) await route.fulfill({ status: 500, body: '{"error":"boom"}', contentType: 'application/json' });
    else await route.continue();
  });
  await page.goto('/en/app/track');
  const error = page.locator('#side-branch').getByTestId('track-branch-error');
  await expect(error).toBeVisible();
  await expect(error).toHaveAttribute('role', 'alert');
  fail = false;
  await error.getByTestId('track-branch-retry').click();
  await expect(teamRow(page, id)).toBeVisible();
  await expect(error).toHaveCount(0);
  await page.unroute(firstTeamsPage);
});

test('si el sidebar rehace el hueco, los teams se cuelgan del nodo nuevo', async ({ page }) => {
  const id = await newTeam(page);
  await page.goto('/en/app/track', { waitUntil: 'networkidle' });
  await expect(teamRow(page, id)).toBeVisible();
  // Lo que pasa cuando React rehace el sidebar (p. ej. al recuperarse de un error de hidratación).
  await page.evaluate(() => {
    const old = document.getElementById('side-branch')!;
    old.replaceWith(old.cloneNode(false));
  });
  await expect(teamRow(page, id)).toBeVisible();
  expect(await page.evaluate(() => document.querySelectorAll('[data-testid="track-branch"]').length)).toBe(1);
});
