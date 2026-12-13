import { expect, test } from '@playwright/test';

/**
 * Historial de una alerta de Pulse: antes del primer chequeo está vacío; después
 * del cron muestra el chequeo que disparó, con el valor y a quién avisó. Esc lo cierra.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const DAY = 86_400_000;
const CRON = { authorization: 'Bearer e2e-cron' };

test('historial de alerta: vacío, luego el chequeo que disparó con sus avisos', async ({ page, request, baseURL }) => {
  const { project } = (await (await request.post('/api/analytics/projects', { data: { name: `Alert history ${uid()}` } })).json()) as { project: { id: string; publicKey: string } };
  for (const who of ['a', 'b', 'c']) {
    const res = await request.post('/api/ingest/e', {
      headers: { origin: 'http://shop.test' },
      data: { api_key: project.publicKey, event: 'signed_up', distinct_id: `${who}-${uid()}`, timestamp: new Date(Date.now() - DAY).toISOString() },
    });
    expect(res.status()).toBe(200);
  }
  const { insight } = await (
    await request.post('/api/analytics/insights', { data: { projectId: project.id, name: `Signups ${uid()}`, query: { kind: 'trends', series: [{ event: 'signed_up' }], dateRange: { from: '-7d' } } } })
  ).json();

  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);
  await page.goto(`/en/app/pulse/insights/${insight.id}`, { waitUntil: 'networkidle' });
  const panel = page.getByTestId('an-alerts-panel');
  await panel.getByTestId('an-alert-email-new').uncheck();
  await panel.getByRole('spinbutton').fill('0');
  const created = page.waitForResponse((r) => r.url().endsWith('/api/analytics/alerts') && r.request().method() === 'POST');
  await panel.getByTestId('an-alert-add').click();
  const { alert } = (await (await created).json()) as { alert: { id: string } };

  // Sin chequeos todavía.
  await panel.getByTestId('an-alert-history').click();
  const dialog = page.getByTestId('an-alert-history-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('an-alert-history-empty')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // El cron de cada hora la controla: ayer hubo 3, más que 0.
  expect((await request.get('/api/cron/tick', { headers: CRON })).ok()).toBe(true);
  const res = (await (await request.get(`/api/analytics/alerts/${alert.id}`)).json()) as { checks: Array<{ outcome: string; value: number; notified: number }> };
  expect(res.checks).toHaveLength(1);
  expect(res.checks[0]).toMatchObject({ outcome: 'fired', value: 3, notified: 1 });

  await panel.getByTestId('an-alert-history').click();
  await expect(dialog).toBeVisible();
  const check = dialog.getByTestId('an-alert-check');
  await expect(check).toHaveCount(1);
  await expect(check).toHaveAttribute('data-outcome', 'fired');
  await expect(check.getByTestId('an-alert-check-sent')).toBeVisible();
  await dialog.getByTestId('an-alert-history-close').click();
  await expect(dialog).toBeHidden();
});
