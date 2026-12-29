import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Filtros de la lista: Labels › "No labels", como Linear. Solo o junto a otra label (es "alguna de"),
 * queda en la URL y se ve igual en los cinco aspectos, claro y oscuro, a 390 y 1280.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function blur(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(2, 2);
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('Labels › No labels filtra los issues sin labels, solo o con otra label', async ({ page, request }) => {
  const u = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `No labels ${u}` } }));
  const bug = `Bug ${u}`;
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: 'Has bug label', priority: 'low', labels: [{ name: bug, color: '#ef4444' }] } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: 'Has ui label', priority: 'low', labels: [{ name: `UI ${u}`, color: '#3b82f6' }] } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: 'Has no label', priority: 'low' } }));

  const rows = page.locator('tr[data-issue-row]');
  await page.goto(`/en/app/track/team/${team.id}?view=list`);
  await expect(rows).toHaveCount(3);
  await blur(page);

  // F › Labels › No labels: queda el que no tiene.
  await page.keyboard.press('f');
  await page.getByTestId('track-filter-field-label').click();
  const none = page.getByTestId('track-filter-value-__none__');
  await expect(none).toHaveText(/No labels/);
  await none.click();
  await expect(none).toHaveAttribute('aria-checked', 'true');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Has no label');

  // Sumar Bug: "alguna de" No labels o Bug.
  await page.getByRole('menuitemcheckbox', { name: bug }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: 'Has ui label' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('track-filter-chip')).toHaveCount(1);
  await expect(page.getByTestId('track-filter-chip')).toContainText('No labels');

  // El filtro viaja en la URL: al recargar sigue igual.
  await page.reload();
  await expect(rows).toHaveCount(2);
  await expect(page.getByTestId('track-filter-chip')).toContainText('No labels');

  // El menú del chip, en los cinco aspectos, claro y oscuro, a 390 y 1280.
  for (const size of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(size);
    await blur(page);
    await page.locator('.track-filter-chip-part.is-values').click();
    const item = page.getByRole('menuitemcheckbox', { name: 'No labels' });
    await expect(item).toHaveAttribute('aria-checked', 'true');
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        const where = `${look} ${scheme} ${size.width}`;
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await expect(item, where).toBeVisible();
        expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-filter-no-labels-${look}-${scheme}-${size.width}.png` });
      }
    }
    await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
    await page.emulateMedia({ colorScheme: 'light' });
    await page.keyboard.press('Escape');
    await expect(item).toBeHidden();
  }
});
