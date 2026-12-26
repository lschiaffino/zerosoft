import { expect, test } from '@playwright/test';

/**
 * Desde un insight se ve en qué tableros está, se lo pone o saca de cada uno
 * con una casilla y se crea un tablero nuevo con el insight adentro.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

test('insight: lo pone y lo saca de tableros, y crea uno nuevo con él', async ({ page, request, baseURL }) => {
  const post = async (path: string, data: unknown) => (await request.post(path, { data })).json();
  const { project } = (await post('/api/analytics/projects', { name: `Insight boards ${uid()}` })) as { project: { id: string } };
  const { insight } = (await post('/api/analytics/insights', {
    projectId: project.id,
    name: `Signups ${uid()}`,
    query: { kind: 'trends', series: [{ event: 'signup' }], dateRange: { from: '-7d' } },
  })) as { insight: { id: string } };
  const { dashboard: first } = (await post('/api/analytics/dashboards', { projectId: project.id, name: `Alpha ${uid()}` })) as { dashboard: { id: string } };
  const { dashboard: second } = (await post('/api/analytics/dashboards', { projectId: project.id, name: `Beta ${uid()}` })) as { dashboard: { id: string } };
  await request.patch(`/api/analytics/dashboards/${first.id}`, { data: { insightIds: [insight.id] } });

  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);
  await page.goto(`/en/app/pulse/insights/${insight.id}`);
  const links = page.getByTestId('an-insight-dashboard-link');
  await expect(links).toHaveCount(1);
  await expect(links.first()).toHaveAttribute('data-dashboard-id', first.id);

  const dialog = page.getByTestId('an-insight-dashboards-dialog');
  await expect(async () => {
    await page.getByTestId('an-insight-dashboards').click();
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  const toggle = (id: string) => dialog.locator(`[data-testid="an-insight-dashboard-toggle"][data-dashboard-id="${id}"]`);
  await expect(toggle(first.id)).toBeChecked();
  await expect(toggle(second.id)).not.toBeChecked();

  // Poner en el segundo y sacar del primero: se guarda en el servidor al momento.
  await toggle(second.id).check();
  await expect(toggle(second.id)).toBeEnabled();
  await toggle(first.id).uncheck();
  await expect(toggle(first.id)).toBeEnabled();
  await expect(toggle(first.id)).not.toBeChecked();
  const read = async (id: string) => ((await (await request.get(`/api/analytics/dashboards/${id}`)).json()) as { dashboard: { insightIds: string[] } }).dashboard.insightIds;
  expect(await read(first.id)).toEqual([]);
  expect(await read(second.id)).toEqual([insight.id]);

  // Crear uno nuevo lo suma con el insight adentro.
  await dialog.getByTestId('an-insight-dashboards-new-name').fill(`Gamma ${uid()}`);
  await dialog.getByTestId('an-insight-dashboards-create').click();
  await expect(dialog.getByTestId('an-insight-dashboard-toggle')).toHaveCount(3);
  await expect(dialog.locator('[data-testid="an-insight-dashboard-toggle"]:checked')).toHaveCount(2);

  // Esc cierra; el botón y los links muestran los dos tableros.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(links).toHaveCount(2);
  await expect(page.locator(`[data-testid="an-insight-dashboard-link"][data-dashboard-id="${second.id}"]`)).toBeVisible();
});
