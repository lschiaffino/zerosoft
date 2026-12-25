import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Lista de issues: la celda de vencimiento vacía no muestra nada hasta pasar por la fila, y una con fecha se ve
 * siempre. La celda lo sabe por su clase (.is-empty), no por un :has() que hacía recalcular el estilo de toda la
 * lista con cada cambio.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

test('vencimiento vacío: oculto sin hover, visible al pasar por la fila; con fecha se ve siempre', async ({ page, request }) => {
  test.slow();
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Due ${tag}` } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `With date ${tag}`, dueDate: '2027-02-01' } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `No date ${tag}` } }));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/en/app/track/issues?q=${tag}`, { waitUntil: 'networkidle' });
  const withDate = page.locator('.track-table tbody tr', { hasText: `With date ${tag}` }).locator('.track-col-due');
  const noDate = page.locator('.track-table tbody tr', { hasText: `No date ${tag}` }).locator('.track-col-due');
  await expect(withDate).toHaveCount(1);
  await expect(noDate).toHaveClass(/is-empty/);
  await expect(withDate).not.toHaveClass(/is-empty/);

  // El mouse lejos de las filas.
  await page.mouse.move(700, 5);
  await expect(noDate.locator('> *').first()).toHaveCSS('opacity', '0');
  await expect(withDate.locator('> *').first()).toHaveCSS('opacity', '1');

  // Al pasar por la fila aparece el control para poner la fecha.
  await page.locator('.track-table tbody tr', { hasText: `No date ${tag}` }).hover();
  await expect(noDate.locator('> *').first()).toHaveCSS('opacity', '1');

  // Ponerle fecha saca la clase: la celda queda visible sin hover.
  const issues = (await (await request.get(`/api/track/issues?q=${tag}`)).json()) as { rows: Array<{ id: string; title: string }> };
  const target = issues.rows.find((r) => r.title.startsWith('No date'))!;
  await ok(request.patch(`/api/track/issues/${target.id}`, { data: { dueDate: '2027-03-01' } }));
  await page.reload({ waitUntil: 'networkidle' });
  await page.mouse.move(700, 5);
  await expect(noDate).not.toHaveClass(/is-empty/);
  await expect(noDate.locator('> *').first()).toHaveCSS('opacity', '1');
});
