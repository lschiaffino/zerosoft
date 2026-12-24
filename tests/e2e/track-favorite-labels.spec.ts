import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { settle } from './responsive-audit';

/**
 * Track: la página de un label y los labels favoritos, como en Linear.
 * - En Ajustes, el número de issues de un label abre su página, que lista solo
 *   los issues con ese label (en un grupo, los de cualquier label del grupo).
 * - La estrella lo suma a Favoritos en el sidebar (marcado al estar abierto) y
 *   otro clic lo saca.
 * - C desde la página abre el composer con el label puesto.
 * - Un label que no existe responde 404.
 * A 1280 y 390 sin scroll lateral, con capturas en los cinco aspectos, claro y oscuro.
 *
 * Workspace propio: los labels y favoritos son solo los de este archivo.
 */

ownWorkspace('track-fav-labels');
test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; labels: string };

async function seed(request: APIRequestContext) {
  const u = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Labels ${u}` } }));
  const bug = await ok<{ id: string }>(request.post('/api/track/labels', { data: { name: `Bug ${u}`, color: '#eb5757' } }));
  const group = await ok<{ id: string }>(request.post('/api/track/labels', { data: { name: `Type ${u}` } }));
  const feature = await ok<{ id: string }>(request.post('/api/track/labels', { data: { name: `Feature ${u}`, parentId: group.id } }));
  const issue = (title: string, labels: Array<{ id: string }>) =>
    ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title, labels } }));
  const withBug = await issue(`Has bug ${u}`, [{ id: bug.id }]);
  const withFeature = await issue(`Has feature ${u}`, [{ id: feature.id }]);
  const plain = await issue(`No label ${u}`, []);
  return { u, team, bug, group, feature, withBug, withFeature, plain };
}

const row = (page: Page, id: string) => page.locator(`[data-issue-key="${id}"]`).first();

async function shots(page: Page, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      await expect(page.getByTestId('tp-label-favorite')).toBeVisible();
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-favorite-labels-${name}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test('página del label desde Ajustes, estrella a Favoritos y grupos', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const s = await seed(page.request);

  // Ajustes › Labels: el número de issues del label abre su página.
  await page.goto('/en/app/track/settings');
  const bugRow = page.locator(`[data-testid="track-label-row"][data-label-id="${s.bug.id}"]`);
  await bugRow.getByTestId('track-label-issues').click();
  await expect(page).toHaveURL(new RegExp(`/app/track/labels/${s.bug.id}`));
  await expect(page.getByTestId('track-label-page')).toBeVisible();
  await expect(row(page, s.withBug.id)).toBeVisible();
  await expect(row(page, s.withFeature.id)).toHaveCount(0);
  await expect(row(page, s.plain.id)).toHaveCount(0);

  // La estrella lo suma a Favoritos, marcado como abierto.
  const star = page.getByTestId('tp-label-favorite');
  const fav = page.locator(`#side-branch-favorites [data-testid="track-branch-favorite-label"][data-id="${s.bug.id}"]`);
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(fav).toBeVisible();
  await expect(fav).toHaveAttribute('aria-current', 'page');
  await shots(page, 'label-1280');

  // C abre el composer con el label puesto; el issue nuevo queda en la página.
  const composer = page.getByRole('dialog', { name: /New issue/ });
  await expect(async () => {
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('c');
    await expect(composer).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await page.keyboard.type(`Made here ${s.u}`);
  const created = page.waitForResponse((r) => r.url().includes(`/api/track/projects/${s.team.id}/issues`) && r.request().method() === 'POST');
  await page.keyboard.press('ControlOrMeta+Enter');
  const made = (await (await created).json()) as Issue;
  expect((JSON.parse(made.labels || '[]') as Array<{ id: string }>).map((l) => l.id)).toEqual([s.bug.id]);
  await expect(row(page, made.id)).toBeVisible();

  // Un grupo: los issues de cualquiera de sus labels.
  await page.goto(`/en/app/track/labels/${s.group.id}`);
  await expect(row(page, s.withFeature.id)).toBeVisible();
  await expect(row(page, s.withBug.id)).toHaveCount(0);
  // Desde otra página el favorito lleva de vuelta al label.
  await fav.click();
  await expect(page).toHaveURL(new RegExp(`/app/track/labels/${s.bug.id}`));
  await expect(page.getByTestId('tp-label-favorite')).toHaveAttribute('aria-pressed', 'true');

  // Otro clic lo saca de Favoritos.
  await page.getByTestId('tp-label-favorite').click();
  await expect(page.getByTestId('tp-label-favorite')).toHaveAttribute('aria-pressed', 'false');
  await expect(fav).toHaveCount(0);

  // Un label que no existe: 404.
  const res = await page.goto('/en/app/track/labels/does-not-exist');
  expect(res?.status()).toBe(404);
});

test('a 390 la cabecera del label entra en una línea sin scroll lateral', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const u = uid();
  const long = await ok<{ id: string }>(page.request.post('/api/track/labels', { data: { name: `A label with a long name ${u}` } }));
  await page.goto(`/en/app/track/labels/${long.id}`);
  const star = page.getByTestId('tp-label-favorite');
  await expect(star).toBeVisible();
  const box = await star.boundingBox();
  expect(box && box.x + box.width).toBeLessThanOrEqual(390);
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await shots(page, 'label-390');
});

test('la banda de arriba nombra la página del label, no la portada de Track', async ({ page, request }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const label = await ok<{ id: string }>(request.post('/api/track/labels', { data: { name: `Band ${uid()}` } }));
  const band = page.locator('.band-section-name');
  await page.goto('/en/app/track');
  await expect(band).toBeVisible();
  const overview = (await band.textContent())?.trim();
  expect(overview).toBeTruthy();
  await page.goto(`/en/app/track/labels/${label.id}`);
  await expect(page.getByTestId('tp-label-favorite')).toBeVisible();
  await expect(band).toBeVisible();
  await expect(band).not.toHaveText(overview!);
});
