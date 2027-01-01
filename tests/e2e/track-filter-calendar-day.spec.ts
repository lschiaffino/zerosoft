import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * Filtros de fecha por día calendario, como en Linear: F › Due › Today deja los que vencen hoy, el operador pasa a
 * "is not" (también los que no tienen fecha), Created › Today trae lo creado hoy en el día local de quien mira y
 * Yesterday nada. Antes las fechas solo tenían before / after / vacío.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function blur(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(2, 2);
}

/** Día local del navegador, desplazado `days`. */
async function localDay(page: Page, days: number): Promise<string> {
  return page.evaluate((d) => {
    const t = new Date();
    t.setDate(t.getDate() + d);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
  }, days);
}

/** Team con un issue que vence hoy, uno mañana y uno sin fecha. */
async function seed(page: Page, request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Calendar ${tag}` } }));
  await page.goto('about:blank');
  const today = await localDay(page, 0);
  const tomorrow = await localDay(page, 1);
  const mk = async (title: string, dueDate: string | null) => {
    const issue = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${title} ${tag}`, priority: 'medium' } }));
    if (dueDate) await ok(request.patch(`/api/track/issues/${issue.id}`, { data: { dueDate } }));
  };
  await mk('Due today', today);
  await mk('Due tomorrow', tomorrow);
  await mk('No due date', null);
  return { teamId: team.id, tag };
}

async function noSideways(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
}

for (const vp of [
  { name: 'desktop-light', width: 1280, height: 800, scheme: 'light' as const },
  { name: 'mobile-dark', width: 390, height: 844, scheme: 'dark' as const },
]) {
  test(`Fechas por día: Due is today / is not today, Created is today / yesterday (${vp.name})`, async ({ page, request }) => {
    const { teamId, tag } = await seed(page, request);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.emulateMedia({ colorScheme: vp.scheme });
    const rows = page.locator('[data-issue-row]');
    await page.goto(`/en/app/track/team/${teamId}`);
    await expect(rows).toHaveCount(3);
    await blur(page);

    // F › Due › Today: solo el que vence hoy.
    await page.keyboard.press('f');
    await page.getByTestId('track-filter-field-due').click();
    await expect(page.getByTestId('track-filter-date-today')).toBeVisible();
    await expect(page.getByTestId('track-filter-date-yesterday')).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/calendar-day-presets-${vp.name}.png` });
    await page.getByTestId('track-filter-date-today').click();
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(`Due today ${tag}`);
    const chip = page.getByTestId('track-filter-chip');
    await expect(chip).toHaveCount(1);
    await expect(chip).toContainText('Due');
    await expect(page.getByTestId('track-filter-op')).toHaveText('is');
    await expect(chip).toContainText('today');
    await noSideways(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/calendar-day-due-today-${vp.name}.png` });

    // Operador "is not": mañana y sin fecha.
    await page.getByTestId('track-filter-op').click();
    await page.getByRole('menuitemcheckbox', { name: 'is not', exact: true }).click();
    await expect(page.getByTestId('track-filter-op')).toHaveText('is not');
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: `Due today ${tag}` })).toHaveCount(0);
    await expect(rows.filter({ hasText: `No due date ${tag}` })).toHaveCount(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/calendar-day-due-not-today-${vp.name}.png` });

    // Sin filtros, Created › Today: los tres se crearon hoy (en el día local).
    await page.locator('.track-filter-clear').click();
    await expect(rows).toHaveCount(3);
    await blur(page);
    await page.keyboard.press('f');
    await page.getByTestId('track-filter-field-created').click();
    await page.getByTestId('track-filter-date-today').click();
    await expect(page.getByTestId('track-filter-op')).toHaveText('is');
    await expect(rows).toHaveCount(3);

    // El valor del chip pasa a yesterday: ninguno.
    await page.locator('.track-filter-chip-part.is-values').click();
    await page.getByRole('menuitemcheckbox', { name: 'yesterday', exact: true }).click();
    await expect(chip).toContainText('yesterday');
    await expect(rows).toHaveCount(0);
    await noSideways(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/calendar-day-created-yesterday-${vp.name}.png` });
  });
}

test('Fechas por día: el chip "Due is today" entra en los cinco aspectos (390)', async ({ page, request }) => {
  test.slow();
  const { teamId, tag } = await seed(page, request);
  await page.setViewportSize({ width: 390, height: 844 });
  const rows = page.locator('[data-issue-row]');
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro']) {
      await switchLook(page, look);
      await page.goto(`/en/app/track/team/${teamId}`);
      await expect(rows).toHaveCount(3);
      await blur(page);
      await page.keyboard.press('f');
      await page.getByTestId('track-filter-field-due').click();
      await page.getByTestId('track-filter-date-today').click();
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(`Due today ${tag}`);
      await expect(page.getByTestId('track-filter-chip')).toBeInViewport();
      await noSideways(page);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/calendar-day-390-${look}.png` });
      await page.locator('.track-filter-clear').click();
      await expect(rows).toHaveCount(3);
    }
  } finally {
    await switchLook(page, 'current');
  }
});
