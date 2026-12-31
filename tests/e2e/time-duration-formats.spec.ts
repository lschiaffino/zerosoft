import { expect, test } from '@playwright/test';

/**
 * Time: la grilla semanal entiende "1h30", ".5" y "2 horas" como duraciones
 * (antes decía que no se entendían y volvía a vacío). Fechas de la página, no
 * del runner; sin textos visibles en los selectores.
 */
test.setTimeout(120_000);

test('la grilla guarda 1h30, .5 y 2 horas', async ({ page }) => {
  const created = await page.request.post('/api/time/projects', { data: { name: `Formats ${Math.random().toString(36).slice(2, 7)}` } });
  expect(created.status()).toBe(201);
  const { project } = (await created.json()) as { project: { id: string } };

  await page.goto('/es/app/time?view=week', { waitUntil: 'networkidle' });
  const grid = page.getByTestId('time-week-grid');
  await grid.getByTestId('time-week-add-row').click();
  const dialog = page.getByTestId('time-week-row-dialog');
  await dialog.locator('select[name=project]').selectOption(project.id);
  const taskId = await dialog.locator('select[name=task]').inputValue();
  await dialog.getByTestId('time-week-row-submit').click();
  await expect(dialog).toBeHidden();
  const row = grid.locator(`[data-testid=time-week-row][data-row="${project.id}|${taskId}"]`);
  const cells = row.getByTestId('time-week-cell');
  await expect(cells).toHaveCount(7);

  for (const [i, typed, shown] of [
    [0, '1h30', '1:30'],
    [1, '.5', '0:30'],
    [2, '2 horas', '2:00'],
  ] as const) {
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/time/entries') && r.request().method() === 'POST');
    await cells.nth(i).fill(typed);
    await cells.nth(i).press('Enter');
    expect((await saved).status()).toBe(201);
    await expect(cells.nth(i)).toHaveValue(shown);
  }
  await expect(row.getByTestId('time-week-row-total')).toHaveText('4:00');

  await page.request.delete(`/api/time/projects/${project.id}`);
});
