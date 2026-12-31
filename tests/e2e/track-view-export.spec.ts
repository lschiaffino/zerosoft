import { readFile } from 'node:fs/promises';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * ⌘K › Export view as CSV, como Linear: baja la vista abierta (sus filtros, toda la consulta y no
 * solo lo cargado) con las columnas del export del workspace, en el orden en que se ve, incluido el
 * orden propio de los grupos. Lo de otro team no entra. A 1280 claro y 390 oscuro; la paleta en los
 * cinco aspectos a 390, sin scroll lateral.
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

type Issue = { id: string; identifier: string };

/** Un team con un issue urgente, uno alto y uno bajo (más otro team con un issue que no debe salir). */
async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Export ${tag}` } }));
  const other = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Other ${tag}` } }));
  const mk = (pid: string, title: string, priority: string) =>
    ok<Issue>(request.post(`/api/track/projects/${pid}/issues`, { data: { title: `${title} ${tag}`, priority } }));
  const urgent = await mk(team.id, 'Urgent one', 'urgent');
  const high = await mk(team.id, '=High, "quoted"', 'high');
  const low = await mk(team.id, 'Low one', 'low');
  const foreign = await mk(other.id, 'Other team', 'high');
  return { tag, team: team.id, urgent, high, low, foreign };
}

const order = (page: Page) =>
  page.locator('[data-testid="track-group"]').evaluateAll((els) => els.map((el) => el.getAttribute('data-group-key') ?? ''));

async function exportFromPalette(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.cmdk-input').fill('export view');
  const option = page.locator('.cmdk').getByRole('option', { name: /Export view as CSV/ });
  await expect(option).toBeVisible();
  const download = page.waitForEvent('download');
  await option.click();
  const file = await download;
  const text = await readFile((await file.path())!, 'utf8');
  return { name: file.suggestedFilename(), text };
}

/** Columna ID de cada fila del CSV (la primera; los títulos con coma van entre comillas). */
const idsOf = (csv: string) =>
  csv
    .replace(/^\uFEFF/, '')
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split(',')[0]);

test.beforeEach(() => {
  test.slow();
});

for (const vp of [
  { name: 'desktop-light', width: 1280, height: 800, scheme: 'light' as const },
  { name: 'mobile-dark', width: 390, height: 844, scheme: 'dark' as const },
]) {
  test(`exporta la vista a CSV en el orden en que se ve (${vp.name})`, async ({ page, request }) => {
    const s = await seed(request);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.emulateMedia({ colorScheme: vp.scheme });
    await page.goto(`/en/app/track/team/${s.team}?group=priority`, { waitUntil: 'networkidle' });
    await expect.poll(() => order(page)).toEqual(['urgent', 'high', 'low']);

    const first = await exportFromPalette(page);
    expect(first.name).toMatch(/^track-export-[a-z0-9]+-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(first.text.startsWith('\uFEFFID,Title,Description,Status,Priority,Assignee')).toBeTruthy();
    expect(idsOf(first.text)).toEqual([s.urgent.identifier, s.high.identifier, s.low.identifier]);
    // Otro team no entra; una fórmula en el título queda neutralizada y las comillas escapadas.
    expect(first.text).not.toContain(s.foreign.identifier);
    expect(first.text).toContain(`"'=High, ""quoted"" ${s.tag}"`);
    await expect(page.getByText('Exported 3 issues to CSV').last()).toBeVisible();
    await shot(page, `track-view-export-toast-${vp.name}`);

    if (vp.width >= 1000) {
      // Orden propio de los grupos (menú del grupo › Move to top): el CSV lo sigue, como en Linear.
      const low = page.locator('[data-testid="track-group"][data-group-key="low"]');
      await low.hover();
      await low.locator('.track-group-menu').click();
      await page.getByTestId('track-group-move-first').click();
      await expect.poll(() => order(page)).toEqual(['low', 'urgent', 'high']);
      const moved = await exportFromPalette(page);
      expect(idsOf(moved.text)).toEqual([s.low.identifier, s.urgent.identifier, s.high.identifier]);
    }

    // Filtro de la vista: solo lo que se ve.
    await page.goto(`/en/app/track/team/${s.team}?group=priority`, { waitUntil: 'networkidle' });
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('f');
    await page.getByTestId('track-filter-quick').fill('urgent');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-issue-row]')).toHaveCount(1);
    const filtered = await exportFromPalette(page);
    expect(idsOf(filtered.text)).toEqual([s.urgent.identifier]);
    await expect(page.getByText('Exported 1 issue to CSV').last()).toBeVisible();
  });
}

/** Saved views › Export view as CSV: el menú se cierra, el foco vuelve al botón y baja la vista abierta. */
async function exportFromMenu(page: Page) {
  const trigger = page.getByTestId('track-saved-views');
  await trigger.click();
  const item = page.getByTestId('track-view-export');
  await expect(item).toBeVisible();
  const download = page.waitForEvent('download');
  await item.click();
  const file = await download;
  await expect(item).toHaveCount(0);
  await expect(trigger).toBeFocused();
  return readFile((await file.path())!, 'utf8');
}

test('Saved views › Export view as CSV baja la vista abierta, con vistas guardadas o sin ninguna', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.team}?group=priority`, { waitUntil: 'networkidle' });
  await expect.poll(() => order(page)).toEqual(['urgent', 'high', 'low']);

  // Sin vistas guardadas todavía: el menú dice que no hay y la opción igual está.
  await page.getByTestId('track-saved-views').click();
  await expect(page.locator('.track-saved-views-empty')).toBeVisible();
  await page.keyboard.press('Escape');
  const all = await exportFromMenu(page);
  expect(idsOf(all)).toEqual([s.urgent.identifier, s.high.identifier, s.low.identifier]);
  expect(all).not.toContain(s.foreign.identifier);
  await expect(page.getByText('Exported 3 issues to CSV').last()).toBeVisible();

  // Con un filtro, solo lo filtrado (lo que se ve, aunque no esté guardado).
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('f');
  await page.getByTestId('track-filter-quick').fill('low');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-issue-row]')).toHaveCount(1);
  expect(idsOf(await exportFromMenu(page))).toEqual([s.low.identifier]);
});

test('la opción del menú de vistas entra en los cinco aspectos a 390, claro y oscuro', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    for (const look of LOOKS) {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await switchLook(page, look);
        await page.goto(`/en/app/track/team/${s.team}`, { waitUntil: 'networkidle' });
        await expect(page.locator('[data-issue-row]').first()).toBeVisible();
        await page.getByTestId('track-saved-views').click();
        const item = page.getByTestId('track-view-export');
        await expect(item).toBeVisible();
        const m = await item.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const menu = el.closest('.track-saved-views-menu')!;
          return { left: r.left, right: r.right, bottom: r.bottom, h: r.height, vw: innerWidth, vh: innerHeight, menu: menu.scrollWidth - menu.clientWidth, page: document.documentElement.scrollWidth - innerWidth };
        });
        expect(m.left, JSON.stringify(m)).toBeGreaterThanOrEqual(0);
        expect(m.right, JSON.stringify(m)).toBeLessThanOrEqual(m.vw);
        expect(m.bottom, JSON.stringify(m)).toBeLessThanOrEqual(m.vh);
        expect(m.menu, JSON.stringify(m)).toBeLessThanOrEqual(0);
        expect(m.page, JSON.stringify(m)).toBeLessThanOrEqual(0);
        await shot(page, `track-view-export-menu-390-${look}-${scheme}`);
        await page.keyboard.press('Escape');
        await expect(item).toHaveCount(0);
      }
    }
  } finally {
    await switchLook(page, 'current');
  }
});

test('la paleta con la opción de exportar entra en los cinco aspectos a 390', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    for (const look of LOOKS) {
      await switchLook(page, look);
      await page.goto(`/en/app/track/team/${s.team}`, { waitUntil: 'networkidle' });
      await expect(page.locator('[data-issue-row]').first()).toBeVisible();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('ControlOrMeta+k');
      // Sin tipear, la paleta de siempre: la opción aparece recién al buscarla.
      await expect(page.locator('.cmdk-input')).toBeVisible();
      await expect(page.locator('.cmdk').getByRole('option', { name: /Export view as CSV/ })).toHaveCount(0);
      await page.locator('.cmdk-input').fill('export');
      const option = page.locator('.cmdk').getByRole('option', { name: /Export view as CSV/ });
      await expect(option).toBeVisible();
      const m = await option.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { right: r.right, vw: window.innerWidth, page: document.documentElement.scrollWidth - window.innerWidth };
      });
      expect(m.right, JSON.stringify(m)).toBeLessThanOrEqual(m.vw);
      expect(m.page, JSON.stringify(m)).toBeLessThanOrEqual(0);
      await shot(page, `track-view-export-cmdk-390-${look}`);
      await page.keyboard.press('Escape');
      await expect(page.locator('.cmdk')).toHaveCount(0);
    }
  } finally {
    await switchLook(page, 'current');
  }
});
