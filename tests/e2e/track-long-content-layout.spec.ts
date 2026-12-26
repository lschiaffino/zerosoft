import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Track con contenido largo (pasada de QA del 19/12): lo que se veía roto.
 *
 * - Ficha del issue a 390: el chip del project con un nombre largo se corta
 *   con puntos dentro de la pantalla (la página se iba ~120px de costado).
 * - Lista a 1280: las etiquetas que no entran se van enteras (ninguna queda
 *   cortada por la mitad) y el cycle no se encoge ni se corta.
 * - Tablero a 1280: un título con una palabra larga sin espacios no se sale de
 *   la tarjeta, y el "…" del encabezado de la columna no tapa el conteo.
 */

ownWorkspace('track-long-content');
test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
type Seed = { key: string; issues: string[]; long: string };
let seed: Seed | null = null;

async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const r = await page.request.post(url, { data });
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function seedOnce(page: Page): Promise<Seed> {
  if (seed) return seed;
  const t = await post<{ id: string; slug: string }>(page, '/api/track/projects', { name: `Long ${uid()}` });
  const cycle = await post<{ id: string }>(page, `/api/track/projects/${t.id}/cycles`, {
    name: `Sprint ${uid()}`,
    startAt: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10),
    endAt: new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10),
  });
  const plan = await post<{ id: string }>(page, '/api/track/plans', {
    name: `Checkout redesign and payment provider migration for the enterprise plan ${uid()}`,
    teamIds: [t.id],
  });
  const labels = [
    { name: `Frontend ${uid()}`, color: '#3b82f6' },
    { name: `Customer request ${uid()}`, color: '#ef4444' },
    { name: `Needs design ${uid()}`, color: '#10b981' },
  ];
  const long = await post<{ id: string }>(page, `/api/track/projects/${t.id}/issues`, {
    title: `Migrate session storage to the new database cluster before the end of the quarter and keep sessions alive ${uid()}`,
    cycleId: cycle.id,
    planId: plan.id,
    labels,
  });
  const word = await post<{ id: string }>(page, `/api/track/projects/${t.id}/issues`, {
    title: `Supercalifragilisticexpialidociouslylongidentifierwithoutanyspaces_${uid()}`,
    cycleId: cycle.id,
    labels: labels.slice(0, 1),
  });
  seed = { key: t.slug.toUpperCase(), issues: [long.id, word.id], long: long.id };
  return seed;
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('ficha del issue a 390: el project largo no empuja la página de costado', async ({ page }) => {
  const s = await seedOnce(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/app/track/issues/${s.long}`);
  await expect(page.locator(`[data-track-issue-id="${s.long}"]`)).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.track-issue-page .track-side')).toBeVisible();
  expect(await sideScroll(page)).toBeLessThanOrEqual(1);
  // Ningún chip de propiedad pasa el borde derecho de la pantalla.
  const over = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.track-issue-page .track-side .track-prop-chip')).filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length,
  );
  expect(over).toBe(0);
});

test('ficha del issue: el título largo se ve entero en los dos anchos', async ({ page }) => {
  const s = await seedOnce(page);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto(`/en/app/track/issues/${s.long}`);
    const title = page.getByTestId('track-issue-title');
    await expect(title).toBeVisible({ timeout: 90_000 });
    // Medido después de las fuentes y con el ancho final: nada queda escondido debajo.
    await expect.poll(() => title.evaluate((el) => el.scrollHeight - el.clientHeight), { message: `${width}: el título quedó cortado` }).toBeLessThanOrEqual(1);
  }
});

test('lista a 1280: etiquetas enteras y el cycle sin cortar', async ({ page }) => {
  const s = await seedOnce(page);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/track/team/${s.key}`);
  const row = page.locator(`tr[data-issue-key="${s.long}"]`);
  await expect(row).toBeVisible({ timeout: 90_000 });
  const res = await row.evaluate((tr) => {
    const box = tr.querySelector('.track-title-labels');
    const cut: string[] = [];
    if (box) {
      const b = box.getBoundingClientRect();
      for (const chip of Array.from(box.querySelectorAll<HTMLElement>('.track-label-tag'))) {
        const r = chip.getBoundingClientRect();
        // En el primer renglón (visible) y cortada a la derecha.
        if (r.top < b.bottom - 1 && r.left < b.right - 1 && r.right > b.right + 1) cut.push(chip.textContent ?? '');
      }
    }
    const cycle = tr.querySelector<HTMLElement>('.track-col-cycle');
    return { cut: cut.length, cycleClipped: cycle ? cycle.scrollWidth > cycle.clientWidth + 1 : false };
  });
  expect(res.cut, 'una etiqueta quedó cortada por la mitad').toBe(0);
  expect(res.cycleClipped, 'el cycle quedó cortado').toBe(false);
  expect(await sideScroll(page)).toBeLessThanOrEqual(1);
});

test('tablero a 1280: el título largo queda en la tarjeta y el "…" no tapa el conteo', async ({ page }) => {
  const s = await seedOnce(page);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/track/team/${s.key}`);
  await expect(page.locator(`[data-issue-key="${s.long}"]`).first()).toBeVisible({ timeout: 90_000 });
  const display = page.getByTestId('track-display');
  await expect(async () => {
    if ((await display.getAttribute('aria-expanded')) !== 'true') await display.click();
    await expect(page.getByTestId('track-display-panel')).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await page.getByTestId('track-view-board').click();
  await page.keyboard.press('Escape');
  const card = page.locator(`.track-board-card[data-issue-key="${s.issues[1]}"]`);
  await expect(card).toBeVisible();
  const overflow = await card.evaluate((el) => {
    const c = el.getBoundingClientRect();
    const t = el.querySelector('.track-board-card-title')?.getBoundingClientRect();
    return t ? t.right - c.right : 0;
  });
  expect(overflow, 'el título se sale de la tarjeta').toBeLessThanOrEqual(1);

  const header = page.locator('.track-board-header').first();
  await header.hover();
  const gap = await header.evaluate((h) => {
    const count = h.querySelector('.track-board-count')?.getBoundingClientRect();
    const menu = h.querySelector('.track-group-menu')?.getBoundingClientRect();
    return count && menu ? menu.left - count.right : 0;
  });
  expect(gap, 'el "…" tapa el conteo').toBeGreaterThanOrEqual(0);
  // Volver a lista para no dejarle el tablero a otro test.
  await display.click();
  await page.getByTestId('track-view-list').click();
});
