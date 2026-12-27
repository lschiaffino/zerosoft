import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track: projects, initiatives y cycles favoritos, como la estrella de Linear. La
 * estrella del header de un project, una initiative o un cycle los suma a Favoritos
 * en el sidebar (con link a su página, marcado cuando está abierto); volver a
 * apretarla los saca. Un project archivado sale de Favoritos y su página no
 * muestra la estrella. A 1280 y a 390 sin scroll lateral, con capturas en los
 * cinco aspectos, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

async function shots(page: Page, name: string, star: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      await noHorizontalScroll(page);
      await expect(page.getByTestId(star)).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-favorite-projects-${name}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test('estrella en project e initiative: aparecen en Favoritos del sidebar, se sacan y el archivado sale', async ({ page, request }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const tag = uid();
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Fav project ${tag}` } }));
  const ini = await ok<{ id: string }>(request.post('/api/track/initiatives', { data: { name: `Fav initiative ${tag}` } }));
  const favPlan = page.locator(`[data-testid="track-branch-favorite-plan"][data-id="${plan.id}"]`);
  const favIni = page.locator(`[data-testid="track-branch-favorite-initiative"][data-id="${ini.id}"]`);

  // Project: la estrella arranca apagada y al apretarla aparece en Favoritos, marcado como abierto.
  await page.goto(`/en/app/track/projects/${plan.id}`);
  const planStar = page.getByTestId('tp-plan-favorite');
  await expect(planStar).toHaveAttribute('aria-pressed', 'false');
  await expect(favPlan).toHaveCount(0);
  await planStar.click();
  await expect(planStar).toHaveAttribute('aria-pressed', 'true');
  await expect(favPlan).toBeVisible();
  await expect(favPlan).toHaveAttribute('aria-current', 'page');
  await shots(page, 'project-1280', 'tp-plan-favorite');

  // Initiative: lo mismo; el project sigue en Favoritos.
  await page.goto(`/en/app/track/initiatives/${ini.id}`);
  const iniStar = page.getByTestId('tp-initiative-favorite');
  await expect(iniStar).toHaveAttribute('aria-pressed', 'false');
  await iniStar.press('Enter');
  await expect(iniStar).toHaveAttribute('aria-pressed', 'true');
  await expect(favIni).toBeVisible();
  await expect(favPlan).toBeVisible();
  await shots(page, 'initiative-1280', 'tp-initiative-favorite');

  // El link del sidebar lleva al project; la estrella sigue prendida al volver.
  await favPlan.click();
  await expect(page).toHaveURL(new RegExp(`/app/track/projects/${plan.id}`));
  await expect(page.getByTestId('tp-plan-favorite')).toHaveAttribute('aria-pressed', 'true');

  // Sacar la initiative de favoritos: sale del sidebar sin recargar.
  await page.goto(`/en/app/track/initiatives/${ini.id}`);
  await expect(page.getByTestId('tp-initiative-favorite')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('tp-initiative-favorite').click();
  await expect(page.getByTestId('tp-initiative-favorite')).toHaveAttribute('aria-pressed', 'false');
  await expect(favIni).toHaveCount(0);

  // Archivar el project lo saca de Favoritos y su página no ofrece la estrella.
  const archived = await request.patch(`/api/track/plans/${plan.id}`, { data: { archived: true } });
  expect(archived.ok()).toBeTruthy();
  await page.goto(`/en/app/track/projects/${plan.id}`);
  await expect(page.getByTestId('tp-archived-note')).toBeVisible();
  await expect(page.getByTestId('tp-plan-favorite')).toHaveCount(0);
  await expect(favPlan).toHaveCount(0);
  const rows = ((await (await request.get('/api/track/favorites')).json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id);
  expect(rows).not.toContain(plan.id);
  expect(rows).not.toContain(ini.id);
});

test('favoritos a 390px: la estrella entra en la barra sin scroll lateral', async ({ page, request }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const tag = uid();
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `A project with a rather long name to fill the bar ${tag}` } }));
  const ini = await ok<{ id: string }>(request.post('/api/track/initiatives', { data: { name: `An initiative with a rather long name too ${tag}` } }));

  for (const [href, star, name] of [
    [`/en/app/track/projects/${plan.id}`, 'tp-plan-favorite', 'project-390'],
    [`/en/app/track/initiatives/${ini.id}`, 'tp-initiative-favorite', 'initiative-390'],
  ] as const) {
    await page.goto(href);
    const button = page.getByTestId(star);
    await expect(button).toBeVisible();
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    // La miga de pan queda en una línea y la estrella dentro de la pantalla.
    const box = await button.boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(390);
    const crumbs = await page.evaluate(() => {
      const el = document.querySelector('.tp-plan-topbar .tp-crumbs')!;
      return { h: el.getBoundingClientRect().height, line: parseFloat(getComputedStyle(el).fontSize) * 2 };
    });
    expect(crumbs.h).toBeLessThan(crumbs.line);
    await shots(page, name, star);
  }
});

test('cycle favorito: con el nombre del team en el sidebar, a 1280 y a 390', async ({ page, request }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Fav team ${tag}` } }));
  const cycle = await ok<{ id: string }>(
    request.post(`/api/track/projects/${team.id}/cycles`, { data: { name: `Sprint ${tag}`, startAt: '2030-01-07', endAt: '2030-01-20' } }),
  );
  const fav = page.locator(`[data-testid="track-branch-favorite-cycle"][data-id="${cycle.id}"]`);

  await page.goto(`/en/app/track/cycles/${cycle.id}`);
  const star = page.getByTestId('tp-cycle-favorite');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(fav).toBeVisible();
  await expect(fav).toContainText(`Fav team ${tag}`);
  await expect(fav).toHaveAttribute('aria-current', 'page');
  await shots(page, 'cycle-1280', 'tp-cycle-favorite');

  // A 390 la estrella entra junto a las flechas de cycle anterior y siguiente.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/app/track/cycles/${cycle.id}`);
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  const box = await star.boundingBox();
  expect(box && box.x + box.width).toBeLessThanOrEqual(390);
  await shots(page, 'cycle-390', 'tp-cycle-favorite');

  // Otro clic lo saca.
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  const rows = ((await (await request.get('/api/track/favorites')).json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id);
  expect(rows).not.toContain(cycle.id);
});
