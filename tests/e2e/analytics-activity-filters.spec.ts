import { expect, test, type Page } from '@playwright/test';

/**
 * Pulse › Actividad: filtros por propiedad del evento, un "hasta" que salta a
 * un momento del pasado (y deja de seguir lo nuevo) y el detalle del evento en
 * JSON. Proyecto propio: las filas son solo las de este test.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SHOTS = process.env.ANALYTICS_SHOTS_DIR;

/** Valor de un <input type="datetime-local"> en la hora local. */
function localInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const rows = (page: Page) => page.getByTestId('an-live-table').locator('tbody tr.an-live-row');

test('actividad: filtro por propiedad, saltar a un momento y JSON del evento', async ({ page, request, baseURL }) => {
  const { project } = (await (await request.post('/api/analytics/projects', { data: { name: `Activity ${uid()}` } })).json()) as {
    project: { id: string; publicKey: string };
  };
  const now = Date.now();
  for (const [event, who, plan, ago] of [
    ['upgrade', 'ana', 'pro-monthly', 3 * DAY],
    ['upgrade', 'bob', 'team-yearly', HOUR],
    ['viewed_pricing', 'ana', 'pro-yearly', HOUR],
  ] as const) {
    const res = await request.post('/api/ingest/e', {
      headers: { origin: 'http://shop.test' },
      data: { api_key: project.publicKey, event, distinct_id: who, properties: { plan }, timestamp: new Date(now - ago).toISOString() },
    });
    expect(res.status()).toBe(200);
  }

  // Un filtro inválido responde 400.
  expect((await request.get(`/api/analytics/events?project=${project.id}&filters=${encodeURIComponent('[{"key":"a\\"b"}]')}`)).status()).toBe(400);

  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);
  await page.goto('/en/app/pulse/events', { waitUntil: 'networkidle' });
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByTestId('an-live-status')).toHaveAttribute('data-state', 'live');

  // plan empieza con "pro": los dos de ana.
  const toggle = page.getByTestId('an-live-filters-toggle');
  await expect(async () => {
    await toggle.click();
    await expect(page.getByTestId('an-live-filters')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const panel = page.getByTestId('an-live-filters');
  await panel.getByRole('button', { name: '+ Filter' }).click();
  const filter = panel.getByRole('group', { name: 'Filter 1' });
  await filter.getByLabel('Property', { exact: true }).fill('plan');
  await filter.getByLabel('Operator').selectOption('starts_with');
  await filter.getByLabel('Value').fill('pro');
  await page.getByTestId('an-live-apply').click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByTestId('an-live-status')).toHaveAttribute('data-state', 'live');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/activity-filters.png`, fullPage: true });

  // Hasta hace dos días: queda solo el evento de hace tres, y la lista deja de seguir lo nuevo.
  await panel.getByTestId('an-live-until').fill(localInput(now - 2 * DAY));
  await panel.getByTestId('an-live-until').press('Enter');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByTestId('an-live-status')).toHaveAttribute('data-state', 'until');
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0);

  // Detalle en JSON, con el evento y sus propiedades.
  await rows(page).first().getByRole('button').first().click();
  const detail = page.getByTestId('an-live-detail');
  await detail.getByTestId('an-live-view-json').click();
  await expect(detail.getByTestId('an-live-view-json')).toHaveAttribute('aria-pressed', 'true');
  const json = JSON.parse((await detail.getByTestId('an-live-json').textContent()) ?? '{}') as { event: string; distinct_id: string; properties: { plan: string } };
  expect(json).toMatchObject({ event: 'upgrade', distinct_id: 'ana', properties: { plan: 'pro-monthly' } });

  // Quitar filtros vuelve a los tres y a seguir en vivo.
  await panel.getByTestId('an-live-clear').click();
  await expect(rows(page)).toHaveCount(3);
  await expect(page.getByTestId('an-live-status')).toHaveAttribute('data-state', 'live');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
});
