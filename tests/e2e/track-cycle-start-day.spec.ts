import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track: día de inicio de los cycles automáticos, como en Linear. En los
 * ajustes del team › Cycles, quien es dueño prende los automáticos, elige
 * lunes y guarda: el próximo cycle se reprograma y empieza un lunes, con la
 * duración entera; al recargar el valor sigue y al volver a "cualquier día"
 * el próximo vuelve a quedar pegado al actual. A 1280 y a 390 sin scroll
 * lateral y con el selector dentro de la pantalla, en los cinco aspectos,
 * claro y oscuro. Nada depende del día en que corre: se comparan días de la
 * semana y diferencias entre fechas.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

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

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);
const weekday = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).getUTCDay();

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
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-cycle-start-day-${width}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

async function nextCycles(teamId: string, today: string) {
  return (await sql('SELECT start_at, end_at FROM track_cycles WHERE project_id = ? ORDER BY start_at', [teamId])).filter(
    (c) => String(c.start_at).slice(0, 10) > today,
  );
}

test('Cycles automáticos: el día de inicio reprograma el próximo para ese día de la semana (1280 y 390)', async ({ page, request }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Start day ${uid()}` } }));
  const patch = () =>
    page.waitForResponse((r) => new URL(r.url()).pathname === `/api/track/projects/${team.id}` && r.request().method() === 'PATCH');

  await page.setViewportSize({ width: 1280, height: 800 });
  await openCycleSettings(page, team.id);
  const on = patch();
  await page.getByTestId('track-auto-cycles-toggle').check();
  expect((await on).status()).toBe(200);
  // El actual (arranca hoy en el server) marca "hoy".
  const current = (await sql('SELECT start_at FROM track_cycles WHERE project_id = ? ORDER BY start_at LIMIT 1', [team.id]))[0];
  const today = String(current.start_at).slice(0, 10);

  await page.getByTestId('track-auto-cycles-start-day').selectOption('1');
  await expect(page.getByTestId('track-auto-cycles-replan')).toBeVisible();
  const saved = patch();
  await page.getByTestId('track-auto-cycles-save').click();
  expect((await saved).status()).toBe(200);

  const row = (await sql('SELECT cycle_start_day, cycle_weeks FROM track_projects WHERE id = ?', [team.id]))[0];
  expect(row?.cycle_start_day).toBe(1);
  const weeks = Number(row?.cycle_weeks);
  await expect.poll(async () => (await nextCycles(team.id, today)).map((c) => weekday(String(c.start_at)))).toEqual([1]);
  const [next] = await nextCycles(team.id, today);
  expect(dayNumber(String(next.end_at)) - dayNumber(String(next.start_at))).toBe(weeks * 7 - 1);

  const controls = () => [page.getByTestId('track-auto-cycles-start-day')];
  await looks(page, 1280, controls());

  // 390: recargado, el valor sigue; volver a cualquier día lo pega al actual.
  await page.setViewportSize({ width: 390, height: 844 });
  await openCycleSettings(page, team.id);
  await expect(page.getByTestId('track-auto-cycles-start-day')).toHaveValue('1');
  await looks(page, 390, controls());
  await page.getByTestId('track-auto-cycles-start-day').selectOption('');
  const back = patch();
  await page.getByTestId('track-auto-cycles-save').click();
  expect((await back).status()).toBe(200);
  const currentEnd = String(
    (await sql('SELECT end_at FROM track_cycles WHERE project_id = ? ORDER BY start_at LIMIT 1', [team.id]))[0].end_at,
  );
  await expect
    .poll(async () => (await nextCycles(team.id, today)).map((c) => dayNumber(String(c.start_at)) - dayNumber(currentEnd)))
    .toEqual([1]);
  expect(errors).toEqual([]);
});
