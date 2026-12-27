import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Filtros de la lista: Alt/Option-clic (o Alt+Enter) en un valor deja solo ese valor en vez de sumarlo, como en
 * Linear. Vale en el menú de Filter y en el de valores de un chip; un clic común sigue sumando o sacando.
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

test('Alt-clic y Alt+Enter dejan solo ese valor en el filtro', async ({ page, request }) => {
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Only ${uid()}` } }));
  for (const priority of ['urgent', 'high', 'low']) {
    await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Only ${priority}`, priority } }));
  }
  const rows = page.locator('tr[data-issue-row]');
  await page.goto(`/en/app/track/team/${team.id}`);
  await expect(rows).toHaveCount(3);
  await blur(page);

  // F › Priority: dos valores con clic común (se suman).
  await page.keyboard.press('f');
  await page.getByTestId('track-filter-field-priority').click();
  await page.getByTestId('track-filter-value-urgent').click();
  await page.getByTestId('track-filter-value-high').click();
  await expect(page.getByTestId('track-filter-value-urgent')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('track-filter-value-high')).toHaveAttribute('aria-checked', 'true');
  await expect(rows).toHaveCount(2);
  // El menú avisa del atajo.
  await expect(page.locator('.track-keymenu-hint')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-filter-only.png` });

  // Alt-clic en Low: queda solo Low.
  await page.getByTestId('track-filter-value-low').click({ modifiers: ['Alt'] });
  await expect(page.getByTestId('track-filter-value-low')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('track-filter-value-urgent')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('track-filter-value-high')).toHaveAttribute('aria-checked', 'false');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Only low');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('track-filter-chip')).toHaveCount(1);

  // En el chip: un clic común suma Urgent, Alt+Enter sobre High deja solo High.
  await page.locator('.track-filter-chip-part.is-values').click();
  const menu = page.getByRole('menu', { name: 'Priority' });
  await menu.getByRole('menuitemcheckbox', { name: 'Urgent' }).click();
  await expect(rows).toHaveCount(2);
  await page.keyboard.type('high');
  await page.keyboard.press('Alt+Enter');
  await expect(menu.getByRole('menuitemcheckbox', { name: 'High' })).toHaveAttribute('aria-checked', 'true');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Only high');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('track-filter-chip')).toHaveCount(1);
});
