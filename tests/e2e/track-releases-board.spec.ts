import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Releases, segunda tanda: las columnas y los grupos de release reciben issues
 * arrastrados (⌘Z vuelve), la barra de selección tiene "Release" y la lista
 * de releases se pone al día sola cuando otro crea uno. A 390 sin scroll
 * lateral; capturas en los cinco aspectos.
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

type Issue = { id: string; identifier: string; release_id?: string | null };

/** Un team con un release que ya tiene un issue y dos issues sin release. */
async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `RelB ${tag}` } }));
  const mk = (title: string) => ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${title} ${tag}` } }));
  const inside = await mk('Already in');
  const a = await mk('Loose one');
  const b = await mk('Loose two');
  const release = await ok<{ id: string }>(request.post('/api/track/releases', { data: { projectId: team.id, name: `Spring ${tag}`, version: '1.0' } }));
  await ok(request.post(`/api/track/releases/${release.id}/issues`, { data: { issueIds: [inside.id] } }));
  return { tag, team: team.id, release: release.id, inside, a, b };
}

const releaseOf = async (request: APIRequestContext, id: string) => ((await (await request.get(`/api/track/issues/${id}`)).json()) as Issue).release_id ?? null;

test.beforeEach(() => {
  test.slow();
});

test('tablero por release: arrastrar una tarjeta a la columna del release, ⌘Z la devuelve', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.team}?group=release&view=board`, { waitUntil: 'networkidle' });
  const column = page.locator(`[data-track-drop="release:${s.release}"]`);
  await expect(column).toBeVisible();
  await page.locator(`.track-board-card[data-issue-key="${s.a.id}"]`).dragTo(column);
  await expect.poll(() => releaseOf(request, s.a.id)).toBe(s.release);
  await expect(column.locator(`.track-board-card[data-issue-key="${s.a.id}"]`)).toBeVisible();
  await shot(page, 'track-releases-board-1280');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => releaseOf(request, s.a.id)).toBeNull();
});

test('Issues de dos teams: al release solo entra el de su team; "No release" lo saca y ⌘Z lo devuelve', async ({ page, request }) => {
  const s = await seed(request);
  const other = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `RelC ${s.tag}` } }));
  const c = await ok<Issue>(request.post(`/api/track/projects/${other.id}/issues`, { data: { title: `Other team ${s.tag}` } }));
  // Una vista de Issues (todo el workspace) con solo los de esta prueba, en tablero por release.
  const view = await ok<{ id: string }>(
    request.post('/api/track/list-views', {
      data: { key: 'workspace-issues', name: `Releases ${s.tag}`, viewType: 'board', sort: 'newest', filters: { q: s.tag, groupBy: 'release' } },
    }),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/issues?savedView=${view.id}`, { waitUntil: 'networkidle' });
  const card = (id: string) => page.locator(`.track-board-card[data-issue-key="${id}"]`);
  const column = page.locator(`[data-track-drop="release:${s.release}"]`);
  await expect(column).toBeVisible();
  await expect(card(c.id)).toBeVisible();

  // Selección de los dos teams, soltada en el release: entra el del team, el otro queda (con un aviso).
  await card(s.a.id).click({ modifiers: ['ControlOrMeta'] });
  await card(c.id).click({ modifiers: ['ControlOrMeta'] });
  await expect(page.locator('.track-board-card.is-selected')).toHaveCount(2);
  await card(s.a.id).dragTo(column);
  await expect.poll(() => releaseOf(request, s.a.id)).toBe(s.release);
  expect(await releaseOf(request, c.id)).toBeNull();
  await shot(page, 'track-releases-board-two-teams-1280');

  // "No release" lo saca; ⌘Z lo devuelve.
  await page.keyboard.press('Escape');
  await expect(page.locator('.track-board-card.is-selected')).toHaveCount(0);
  await card(s.inside.id).dragTo(page.locator('[data-track-drop="release:none"]'));
  await expect.poll(() => releaseOf(request, s.inside.id)).toBeNull();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => releaseOf(request, s.inside.id)).toBe(s.release);
});

test('tablero por release: un release sin issues es una columna y recibe una tarjeta; "No release" está aunque todos tengan uno', async ({ page, request }) => {
  const s = await seed(request);
  const empty = await ok<{ id: string }>(request.post('/api/track/releases', { data: { projectId: s.team, name: `Autumn ${s.tag}`, status: 'in_progress' } }));
  const shipped = await ok<{ id: string }>(request.post('/api/track/releases', { data: { projectId: s.team, name: `Old ${s.tag}`, status: 'released' } }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.team}?group=release&view=board`, { waitUntil: 'networkidle' });
  const column = page.locator(`[data-track-drop="release:${empty.id}"]`);
  await expect(column).toBeVisible();
  await expect(column.locator('.track-board-card')).toHaveCount(0);
  // Uno publicado sin issues no ocupa una columna.
  await expect(page.locator(`[data-track-drop="release:${shipped.id}"]`)).toHaveCount(0);
  await page.locator(`.track-board-card[data-issue-key="${s.a.id}"]`).dragTo(column);
  await expect.poll(() => releaseOf(request, s.a.id)).toBe(empty.id);
  await expect(column.locator(`.track-board-card[data-issue-key="${s.a.id}"]`)).toBeVisible();
  await shot(page, 'track-releases-board-empty-column-1280');

  // Con todos en un release, "No release" sigue ahí para sacarlos.
  for (const id of [s.b.id]) await ok(request.post(`/api/track/releases/${s.release}/issues`, { data: { issueIds: [id] } }));
  await page.reload({ waitUntil: 'networkidle' });
  const none = page.locator('[data-track-drop="release:none"]');
  await expect(none).toBeVisible();
  await page.locator(`.track-board-card[data-issue-key="${s.b.id}"]`).dragTo(none);
  await expect.poll(() => releaseOf(request, s.b.id)).toBeNull();
});

test('lista: la barra de selección tiene Release y suma los seleccionados', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.team}`, { waitUntil: 'networkidle' });
  for (const issue of [s.a, s.b]) {
    await page.locator(`[data-issue-row][data-issue-key="${issue.id}"]`).first().hover();
    await page.keyboard.press('x');
  }
  const bar = page.getByTestId('track-bulk-bar');
  await expect(bar).toBeVisible();
  await bar.getByTestId('track-bulk-release').click();
  await page.locator('.cmdk').getByRole('option', { name: new RegExp(`Spring ${s.tag}`) }).click();
  await expect.poll(() => releaseOf(request, s.a.id)).toBe(s.release);
  await expect.poll(() => releaseOf(request, s.b.id)).toBe(s.release);
});

test('la lista de releases se pone al día sola cuando otro crea uno', async ({ page, request }) => {
  const s = await seed(request);
  await page.setViewportSize({ width: 1280, height: 800 });
  const firstPoll = page.waitForResponse((r) => r.url().endsWith('/api/track/live'));
  await page.goto('/en/app/track/releases', { waitUntil: 'networkidle' });
  await firstPoll;
  await expect(page.getByTestId('track-release-row').filter({ hasText: `Spring ${s.tag}` })).toHaveCount(1);
  // Otro crea uno (la API, sin tocar la página): aparece sin recargar.
  await ok(request.post('/api/track/releases', { data: { projectId: s.team, name: `Summer ${s.tag}` } }));
  await expect(page.getByTestId('track-release-row').filter({ hasText: `Summer ${s.tag}` })).toHaveCount(1, { timeout: 20_000 });
});

test('390: tablero por release sin scroll lateral, en los cinco aspectos', async ({ browser, request, baseURL }) => {
  const s = await seed(request);
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    await page.goto(`/en/app/track/team/${s.team}?group=release&view=board`, { waitUntil: 'networkidle' });
    await expect(page.locator(`[data-track-drop="release:${s.release}"]`)).toBeAttached();
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await shot(page, `track-releases-board-390-${look}-${scheme}`);
      }
    }
  } finally {
    await ctx.close();
  }
});
