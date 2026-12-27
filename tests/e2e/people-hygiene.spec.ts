import { expect, test } from '@playwright/test';

/**
 * People: el control de datos de Reportes. Una ficha creada solo con el
 * nombre tiene vacíos, y el panel los cuenta. No se busca a la persona por
 * nombre: la base compartida puede tener otras fichas incompletas y el panel
 * muestra solo las primeras de cada vacío.
 */

test('Reportes cuenta las fichas con datos sin completar', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const res = await request.post('/api/people/employees', { data: { name: `Hilda Hygiene ${Math.random().toString(36).slice(2, 8)}` } });
  expect(res.ok(), `${res.url()} → ${res.status()}`).toBe(true);

  await page.goto('/en/app/people/reports', { waitUntil: 'networkidle' });
  const panel = page.getByTestId('people-hygiene');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('people-hygiene-summary')).toBeVisible();
  const dept = page.getByTestId('people-hygiene-department');
  await expect(dept).toBeVisible();
  await expect(dept.getByRole('link').first()).toHaveAttribute('href', /\/app\/people\/\w+/);
  expect(errors).toEqual([]);
});
