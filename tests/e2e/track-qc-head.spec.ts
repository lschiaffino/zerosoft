import { expect, test } from '@playwright/test';

/**
 * Track: la cabecera del composer de issues ("<team> › New issue") va en una sola línea a 390, aunque el team
 * tenga un nombre largo: el team se corta con "…" y "New issue" queda entero. Con la letra de Retro el team y
 * "New issue" se partían en dos renglones cada uno (hallazgo de la pasada visual).
 */

const uid = () => Math.random().toString(36).slice(2, 8);

test('composer a 390: team largo y "New issue" en una sola línea', async ({ page, request }) => {
  const team = (await (await request.post('/api/track/projects', { data: { name: `Platform and Infrastructure for every enterprise region ${uid()}` } })).json()) as {
    id: string;
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/en/app/track/team/${team.id}`);
  await expect(page.getByTestId('track-list-new').or(page.locator('[data-issue-row]')).first()).toBeVisible();
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('c');
  await expect(page.getByTestId('track-qc')).toBeVisible();

  const title = page.getByTestId('track-qc-crumb-title');
  const teamEl = page.getByTestId('track-qc-crumb-team').or(page.getByTestId('track-qc-team')).first();
  const [t, m] = await Promise.all([title.boundingBox(), teamEl.boundingBox()]);
  const line = await title.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.4);
  // Un renglón cada uno, en la misma línea.
  expect(t!.height).toBeLessThan(line * 1.5);
  expect(m!.height).toBeLessThan(line * 1.5 + 12);
  expect(Math.abs(t!.y + t!.height / 2 - (m!.y + m!.height / 2))).toBeLessThanOrEqual(4);
  // "New issue" entero; el team, cortado con "…" si no entra.
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('track-qc')).toHaveCount(0);
});
