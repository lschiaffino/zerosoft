import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track: como Linear, los issues sin cycle que pasan a empezado o a terminado
 * entran al cycle en curso. En los ajustes del team › Cycles, quien es dueño
 * tilda "empezado" (se guarda al tildar, sin prender los automáticos): un
 * issue que pasa a empezado entra al cycle en curso; uno que pasa a terminado
 * no, hasta tildar "terminado". Al recargar las casillas siguen. A 1280 y a
 * 390 sin scroll lateral, con las casillas de 40px dentro de la pantalla, en
 * los cinco aspectos, claro y oscuro. El cycle en curso se arma alrededor de
 * hoy (de -3 a +10 días): el resultado no depende del día en que corre.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function openCycleSettings(page: Page, teamId: string) {
  await expect(async () => {
    await page.goto(`/en/app/track/team/${teamId}`, { waitUntil: 'networkidle' });
    await page.getByTestId('track-project-settings').click({ timeout: 10_000 });
    await page.getByTestId('track-settings-tab-cycles').click({ timeout: 10_000 });
    await expect(page.getByTestId('track-auto-cycles')).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 120_000 });
}

async function looks(page: Page, width: number, controls: Locator[]) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      for (const c of controls) {
        await c.scrollIntoViewIfNeeded();
        const box = await c.boundingBox();
        expect(box, 'visible').not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(32);
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
      }
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-cycle-auto-add-${width}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test('Cycles: los issues que pasan a empezado o terminado entran al cycle en curso, según el team (1280 y 390)', async ({ page, request }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Auto-add ${uid()}` } }));
  const cycle = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/cycles`, { data: { name: `Sprint ${uid()}`, startAt: day(-3), endAt: day(10) } }));
  const { rows: statuses } = await ok<{ rows: Array<{ id: string; category: string }> }>(request.get(`/api/track/projects/${team.id}/statuses`));
  const started = statuses.find((s) => s.category === 'in_progress')!;
  const done = statuses.find((s) => s.category === 'done')!;
  const issue = async (title: string) => ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title } }));
  const cycleOf = async (id: string) => (await sql('SELECT cycle_id FROM track_issues WHERE id = ?', [id]))[0]?.cycle_id ?? null;
  const patch = () =>
    page.waitForResponse((r) => new URL(r.url()).pathname === `/api/track/projects/${team.id}` && r.request().method() === 'PATCH');

  await page.setViewportSize({ width: 1280, height: 800 });
  await openCycleSettings(page, team.id);
  // Se ven sin prender los automáticos.
  await expect(page.getByTestId('track-auto-cycles-toggle')).not.toBeChecked();
  const saved = patch();
  await page.getByTestId('track-auto-cycles-add-started').check();
  expect((await saved).status()).toBe(200);
  const row = (await sql('SELECT cycle_auto, cycle_add_started, cycle_add_completed FROM track_projects WHERE id = ?', [team.id]))[0];
  expect([row?.cycle_auto, row?.cycle_add_started, row?.cycle_add_completed]).toEqual([0, 1, 0]);

  const a = await issue('Empieza');
  await ok(request.patch(`/api/track/issues/${a.id}`, { data: { statusId: started.id } }));
  expect(await cycleOf(a.id)).toBe(cycle.id);
  const b = await issue('Termina');
  await ok(request.patch(`/api/track/issues/${b.id}`, { data: { statusId: done.id } }));
  expect(await cycleOf(b.id)).toBeNull();

  const saved2 = patch();
  await page.getByTestId('track-auto-cycles-add-completed').check();
  expect((await saved2).status()).toBe(200);
  const c = await issue('Termina después');
  await ok(request.patch(`/api/track/issues/${c.id}`, { data: { statusId: done.id } }));
  expect(await cycleOf(c.id)).toBe(cycle.id);

  const controls = () => [
    page.getByTestId('track-auto-cycles-add-started').locator('xpath=..'),
    page.getByTestId('track-auto-cycles-add-completed').locator('xpath=..'),
  ];
  await looks(page, 1280, controls());

  // 390: recargado, las dos siguen tildadas.
  await page.setViewportSize({ width: 390, height: 844 });
  await openCycleSettings(page, team.id);
  await expect(page.getByTestId('track-auto-cycles-add-started')).toBeChecked();
  await expect(page.getByTestId('track-auto-cycles-add-completed')).toBeChecked();
  await looks(page, 390, controls());
  expect(errors).toEqual([]);
});
