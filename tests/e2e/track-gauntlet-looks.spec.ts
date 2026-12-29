import { expect, test, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Gauntlet de Track en los cinco aspectos, a 1280 y 390 (claro y oscuro
 * alternados entre aspectos): lo que antes era un recorrido de capturas, como
 * aserciones de comportamiento.
 *
 * - Cada vista carga (Resumen, issues del team, cycles, un cycle, projects, un
 *   project, un issue, My issues, roadmap, Search, triage): su contenido
 *   aparece, sin la página de error, sin errores de JS y sin scroll lateral.
 *   Con E2E_SHOTS_DIR (en CI, e2e-results/shots) deja una captura de cada vista
 *   y del tablero, para mirar en el artefacto de CI la pasada visual.
 * - En el Resumen a 1280 el project favorito está en Favoritos del sidebar.
 * - En el Resumen a 1280 el team está en "Your teams" del sidebar.
 * - Menús del team: Filter y Display cierran con Esc (el foco vuelve al botón)
 *   y con un clic afuera; abiertos con el teclado, el foco se ve.
 * - Display cambia a tablero y vuelve a lista.
 * - Teclado (1280): J marca una fila, Enter abre el issue, Esc vuelve a la
 *   lista con la misma fila marcada, C abre el composer y Esc lo cierra.
 *
 * El aspecto es de la cuenta (users.ui_look manda sobre la cookie): se guarda
 * con la API en un workspace propio, sin tocar la cuenta demo compartida. Los
 * tests van en serie porque comparten ese usuario.
 */

ownWorkspace('track-gauntlet');
test.describe.configure({ mode: 'serial' });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const WIDTHS = [1280, 390] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-gauntlet-${name}.png` });
}

const uid = () => Math.random().toString(36).slice(2, 8);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

type Seed = { team: string; key: string; cycle: string; plan: string; issues: string[] };
let seed: Seed | null = null;

async function ok<T>(page: Page, res: ReturnType<Page['request']['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

/** Un team con un cycle en curso, un project con fechas y seis issues en los dos. */
async function seedOnce(page: Page): Promise<Seed> {
  if (seed) return seed;
  const t = await ok<{ id: string; slug: string }>(page, page.request.post('/api/track/projects', { data: { name: `Gauntlet ${uid()}` } }));
  const cycle = await ok<{ id: string }>(
    page,
    page.request.post(`/api/track/projects/${t.id}/cycles`, { data: { name: `Sprint ${uid()}`, startAt: day(-3), endAt: day(10) } }),
  );
  const plan = await ok<{ id: string }>(
    page,
    page.request.post('/api/track/plans', {
      data: { name: `Relaunch with a long project name ${uid()}`, teamIds: [t.id], status: 'in_progress', startDate: day(-2), targetDate: day(14) },
    }),
  );
  const issues: string[] = [];
  const priorities = ['urgent', 'high', 'medium', 'low', 'none', 'high'];
  for (let i = 0; i < priorities.length; i++) {
    const is = await ok<{ id: string }>(
      page,
      page.request.post(`/api/track/projects/${t.id}/issues`, {
        data: {
          title: `Gauntlet issue ${i} with a reasonably long title to test truncation ${uid()}`,
          priority: priorities[i],
          cycleId: cycle.id,
          planId: plan.id,
          labels: [{ name: `Bug ${uid()}`, color: '#ef4444' }],
        },
      }),
    );
    issues.push(is.id);
  }
  // Favoritos del sidebar y la pestaña de triage (vacía) del team.
  await ok(page, page.request.post('/api/track/favorites', { data: { kind: 'plan', id: plan.id, favorite: true } }));
  await ok(page, page.request.patch(`/api/track/projects/${t.id}`, { data: { triageEnabled: true } }));
  seed = { team: t.id, key: t.slug.toUpperCase(), cycle: cycle.id, plan: plan.id, issues };
  return seed;
}

type View = { name: string; url: string; ready: (page: Page) => Locator; phoneAttachedOnly?: boolean };

function views(s: Seed): View[] {
  return [
    { name: 'overview', url: '/en/app/track', ready: (p) => p.locator('[data-tour="track-overview"]').getByRole('table') },
    { name: 'team', url: `/en/app/track/team/${s.key}`, ready: (p) => p.locator(`[data-issue-key="${s.issues[0]}"]`).first() },
    { name: 'cycles', url: `/en/app/track/cycles?team=${s.key}`, ready: (p) => p.getByTestId('tp-cycles') },
    { name: 'cycle', url: `/en/app/track/cycles/${s.cycle}`, ready: (p) => p.getByTestId('tp-cycle-detail') },
    { name: 'projects', url: '/en/app/track/projects', ready: (p) => p.getByTestId('tp-plans-list') },
    { name: 'project', url: `/en/app/track/projects/${s.plan}`, ready: (p) => p.getByTestId('tp-chips') },
    { name: 'issue', url: `/en/app/track/issues/${s.issues[0]}`, ready: (p) => p.locator(`[data-track-issue-id="${s.issues[0]}"]`) },
    { name: 'my-issues', url: '/en/app/track/my-tasks', ready: (p) => p.getByTestId('track-my-tabs'), phoneAttachedOnly: true },
    { name: 'roadmap', url: '/en/app/track/roadmap', ready: (p) => p.getByTestId('tp-bar').first(), phoneAttachedOnly: true },
    { name: 'search', url: `/en/app/track/search?q=${encodeURIComponent('Gauntlet issue')}`, ready: (p) => p.getByTestId('track-search-hit').first() },
    { name: 'triage', url: `/en/app/track/team/${s.key}?tab=triage`, ready: (p) => p.getByTestId('track-triage') },
  ];
}

async function sideScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

/** El elemento con foco se ve: :focus-visible con un contorno o un anillo (box-shadow). */
async function focusRing(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { ok: false, what: 'nada con foco' };
    const cs = getComputedStyle(el);
    const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
    const ring = cs.boxShadow !== 'none' && cs.boxShadow !== '';
    return {
      ok: el.matches(':focus-visible') && (outline || ring),
      what: `${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/).slice(0, 3).join('.')} outline=${cs.outline} shadow=${cs.boxShadow}`,
    };
  });
}

const mousedownOutside = (page: Page) => page.evaluate(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));

async function blur(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

/** Filter y Display del team: Esc y clic afuera cierran, foco visible con teclado, tablero y vuelta a lista. */
async function teamMenus(page: Page, label: string) {
  const filter = page.getByTestId('track-filter-add');
  const quick = page.getByTestId('track-filter-quick');
  // Un clic antes de hidratar se pierde: se repite hasta que el menú abre.
  await expect(async () => {
    if ((await filter.getAttribute('aria-expanded')) !== 'true') await filter.click();
    await expect(quick).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  expect(await sideScroll(page), `${label}: scroll lateral con Filter abierto`).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(quick, `${label}: Esc no cerró Filter`).toHaveCount(0);
  await expect(filter).toHaveAttribute('aria-expanded', 'false');
  await expect(filter, `${label}: el foco no volvió a Filter`).toBeFocused();
  await filter.click();
  await expect(quick).toBeVisible();
  await mousedownOutside(page);
  await expect(quick, `${label}: el clic afuera no cerró Filter`).toHaveCount(0);

  const display = page.getByTestId('track-display');
  const panel = page.getByTestId('track-display-panel');
  // Con el teclado: Enter abre, el foco entra al panel y se ve.
  await display.focus();
  await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="track-display-panel"]'))), { message: `${label}: el foco no entró a Display` })
    .toBe(true);
  const inPanel = await focusRing(page);
  expect(inPanel.ok, `${label}: foco sin marca en Display (${inPanel.what})`).toBe(true);
  expect(await sideScroll(page), `${label}: scroll lateral con Display abierto`).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(panel, `${label}: Esc no cerró Display`).toHaveCount(0);
  await expect(display).toBeFocused();
  const onButton = await focusRing(page);
  expect(onButton.ok, `${label}: foco sin marca en el botón Display (${onButton.what})`).toBe(true);
  await display.click();
  await expect(panel).toBeVisible();
  await mousedownOutside(page);
  await expect(panel, `${label}: el clic afuera no cerró Display`).toHaveCount(0);

  // Vistas: tablero y de vuelta a lista.
  await display.click();
  await page.getByTestId('track-view-board').click();
  await expect(page.getByTestId('track-board-column').first(), `${label}: el tablero no cargó`).toBeVisible();
  expect(await sideScroll(page), `${label}: scroll lateral en el tablero`).toBeLessThanOrEqual(1);
  if (SHOTS) {
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await shot(page, `${label.replace(/ /g, '-')}-board`);
  }
  if (!(await panel.isVisible())) await display.click();
  await page.getByTestId('track-view-list').click();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.locator('[data-issue-row]').first(), `${label}: la lista no volvió`).toBeVisible();
}

/** J marca una fila, Enter abre el issue, Esc vuelve con la fila marcada; C abre el composer y Esc lo cierra. */
async function teamKeyboard(page: Page, s: Seed, label: string) {
  const active = page.locator('[data-issue-row].is-kb-active');
  await expect(async () => {
    await blur(page);
    await page.mouse.move(2, 2);
    await page.keyboard.press('j');
    await expect(active).toHaveCount(1, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  const key = await active.getAttribute('data-issue-key');
  expect(s.issues).toContain(key);
  await blur(page);
  await page.keyboard.press('Enter');
  const detail = page.locator(`[data-track-issue-id="${key}"]`);
  await expect(detail, `${label}: Enter no abrió el issue`).toBeVisible();
  await blur(page);
  await page.keyboard.press('Escape');
  await expect(page, `${label}: Esc no volvió a la lista`).toHaveURL(new RegExp(`/app/track/team/${s.key}`));
  await expect(page.locator(`[data-issue-row][data-issue-key="${key}"].is-kb-active`), `${label}: la fila marcada no volvió`).toHaveCount(1);

  const chips = page.getByTestId('track-qc-chips');
  await expect(async () => {
    await blur(page);
    await page.keyboard.press('c');
    await expect(chips).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  expect(await sideScroll(page), `${label}: scroll lateral con el composer`).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(chips, `${label}: Esc no cerró el composer`).toHaveCount(0);
}

LOOKS.forEach((look, i) => {
  test(`Track gauntlet en ${look}: vistas, menús y teclado a 1280 y 390`, async ({ page, baseURL }) => {
    test.setTimeout(420_000);
    const s = await seedOnce(page);
    const errors: string[] = [];
    page.on('pageerror', (e) => {
      // El aviso de ResizeObserver no es un error de la app.
      if (!/ResizeObserver loop/.test(e.message)) errors.push(`${page.url()}: ${e.message}`);
    });
    const set = await page.request.put('/api/profile/look', { data: { look } });
    expect(set.ok(), await set.text()).toBeTruthy();
    try {
      for (const width of WIDTHS) {
        // Claro y oscuro alternados: cada aspecto pasa por los dos, uno en cada ancho.
        const theme = (i + (width === 1280 ? 0 : 1)) % 2 === 0 ? 'light' : 'dark';
        const label = `${look} ${theme} ${width}`;
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await page.setViewportSize(width === 1280 ? { width: 1280, height: 860 } : { width: 390, height: 844 });
        for (const v of views(s)) {
          const where = `${label} ${v.name}`;
          const res = await page.goto(v.url, { waitUntil: 'networkidle' });
          expect(res?.status() ?? 0, `${where}: respuesta`).toBeLessThan(400);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          const ready = v.ready(page);
          if (width === 390 && v.phoneAttachedOnly) await expect(ready, `${where}: no cargó`).toBeAttached();
          else await expect(ready, `${where}: no cargó`).toBeVisible();
          await expect(page.locator('.app-page[role="alert"]'), `${where}: página de error`).toHaveCount(0);
          expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
          if (v.name === 'overview' && width === 1280) {
            await expect(page.locator(`#side-branch [data-track-drop="team:${s.team}"]`), `${where}: el team no está en "Your teams"`).toBeVisible();
            await expect(page.locator('#side-branch-favorites'), `${where}: Favoritos no está en el sidebar`).toBeVisible();
          }
          await shot(page, `${look}-${theme}-${width}-${v.name}`);
        }
        await page.goto(`/en/app/track/team/${s.key}`, { waitUntil: 'networkidle' });
        await expect(page.locator(`[data-issue-key="${s.issues[0]}"]`).first()).toBeVisible();
        await teamMenus(page, label);
        if (width === 1280) await teamKeyboard(page, s, label);
      }
      expect(errors, `errores de JS en ${look}`).toEqual([]);
    } finally {
      await page.request.put('/api/profile/look', { data: { look: 'current' } });
    }
  });
});
