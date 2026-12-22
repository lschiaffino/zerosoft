import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track: cycles automáticos como en Linear, con enfriamiento y próximos. En
 * los ajustes del team › Cycles, quien es dueño prende los automáticos, elige
 * 1 semana de enfriamiento y 3 próximos y guarda: quedan creados el actual y
 * 3 próximos, cada uno separado por la pausa, y al recargar los valores
 * siguen. A 1280 y a 390 sin scroll lateral y con los controles dentro de la
 * pantalla, en los cinco aspectos, claro y oscuro.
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
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-cycle-cooldown-${width}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

test('Cycles automáticos: enfriamiento y próximos se guardan y crean los cycles separados por la pausa (1280 y 390)', async ({ page, request }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Cooldown ${uid()}` } }));

  await page.setViewportSize({ width: 1280, height: 800 });
  await openCycleSettings(page, team.id);
  const saved = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/track/projects/${team.id}` && r.request().method() === 'PATCH');
  await page.getByTestId('track-auto-cycles-toggle').check();
  expect((await saved).status()).toBe(200);
  await expect(page.getByTestId('track-auto-cycles-cooldown')).toBeVisible();
  await page.getByTestId('track-auto-cycles-cooldown').selectOption('1');
  await page.getByTestId('track-auto-cycles-upcoming').selectOption('3');
  // Avisa que los próximos se vuelven a fechar.
  await expect(page.getByTestId('track-auto-cycles-replan')).toBeVisible();
  const saved2 = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/track/projects/${team.id}` && r.request().method() === 'PATCH');
  await page.getByTestId('track-auto-cycles-save').click();
  expect((await saved2).status()).toBe(200);

  const row = (await sql('SELECT cycle_auto, cycle_weeks, cycle_cooldown, cycle_upcoming FROM track_projects WHERE id = ?', [team.id]))[0];
  expect([row?.cycle_auto, row?.cycle_cooldown, row?.cycle_upcoming]).toEqual([1, 1, 3]);
  const weeks = Number(row?.cycle_weeks);
  // El actual y 3 próximos. Al prender (sin pausa todavía) quedó creado el
  // siguiente pegado al actual; al guardar la pausa se reprogramó (como en
  // Linear) y todos los próximos empiezan una semana después del anterior.
  await expect.poll(async () => (await sql('SELECT id FROM track_cycles WHERE project_id = ?', [team.id])).length).toBe(4);
  const cycles = await sql('SELECT start_at, end_at FROM track_cycles WHERE project_id = ? ORDER BY start_at', [team.id]);
  for (let i = 1; i < cycles.length; i++) {
    expect(dayNumber(String(cycles[i].start_at)) - dayNumber(String(cycles[i - 1].end_at))).toBe(8);
    expect(dayNumber(String(cycles[i].end_at)) - dayNumber(String(cycles[i].start_at))).toBe(weeks * 7 - 1);
  }

  const controls = () => [
    page.getByTestId('track-auto-cycles-toggle').locator('xpath=..'),
    page.getByTestId('track-auto-cycles-cooldown'),
    page.getByTestId('track-auto-cycles-upcoming'),
  ];
  await looks(page, 1280, controls());

  // 390: recargado, los valores siguen.
  await page.setViewportSize({ width: 390, height: 844 });
  await openCycleSettings(page, team.id);
  await expect(page.getByTestId('track-auto-cycles-cooldown')).toHaveValue('1');
  await expect(page.getByTestId('track-auto-cycles-upcoming')).toHaveValue('3');
  await looks(page, 390, controls());
  expect(errors).toEqual([]);
});
