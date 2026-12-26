import { expect, test } from '@playwright/test';

/**
 * Alerta sobre un embudo de Pulse: desde el insight guardado se crea con
 * "cae debajo de" un % de conversión, el cron la controla y el historial
 * muestra el chequeo que disparó. El panel no ofrece elegir serie.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const HOUR = 3_600_000;
const CRON = { authorization: 'Bearer e2e-cron' };

test('alerta de embudo: conversión debajo del umbral dispara y queda en el historial', async ({ page, request, baseURL }) => {
  const { project } = (await (await request.post('/api/analytics/projects', { data: { name: `Funnel alert ${uid()}` } })).json()) as { project: { id: string; publicKey: string } };
  const run = uid();
  const send = async (event: string, who: string, ago: number) => {
    const res = await request.post('/api/ingest/e', {
      headers: { origin: 'http://shop.test' },
      data: { api_key: project.publicKey, event, distinct_id: `${who}-${run}`, timestamp: new Date(Date.now() - ago).toISOString() },
    });
    expect(res.status()).toBe(200);
  };
  // 4 entran al carrito y 1 paga: 25 % de conversión.
  for (const who of ['a', 'b', 'c', 'd']) await send('cart_viewed', who, 3 * HOUR);
  await send('order_paid', 'a', 2 * HOUR);
  const { insight } = await (
    await request.post('/api/analytics/insights', {
      data: { projectId: project.id, name: `Checkout ${uid()}`, query: { kind: 'funnel', steps: [{ event: 'cart_viewed' }, { event: 'order_paid' }], dateRange: { from: '-7d' } } },
    })
  ).json();

  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);
  await page.goto(`/en/app/pulse/insights/${insight.id}`, { waitUntil: 'networkidle' });
  const panel = page.getByTestId('an-alerts-panel');
  await expect(panel).toBeVisible();
  // Un embudo no tiene series para elegir y arranca en "cae debajo de".
  await expect(panel.getByRole('combobox')).toHaveCount(2);
  await expect(panel.getByRole('combobox').first()).toHaveValue('below');
  await panel.getByTestId('an-alert-email-new').uncheck();
  await panel.getByTestId('an-alert-threshold').fill('50');
  const created = page.waitForResponse((r) => r.url().endsWith('/api/analytics/alerts') && r.request().method() === 'POST');
  await panel.getByTestId('an-alert-add').click();
  const res = await created;
  expect(res.status()).toBe(201);
  const { alert } = (await res.json()) as { alert: { id: string; insightKind: string; condition: string; threshold: number } };
  expect(alert).toMatchObject({ insightKind: 'funnel', condition: 'below', threshold: 50 });
  await expect(panel.locator('.an-alert-list li')).toHaveCount(1);

  expect((await request.get('/api/cron/tick', { headers: CRON })).ok()).toBe(true);
  const checks = (await (await request.get(`/api/analytics/alerts/${alert.id}`)).json()) as { checks: Array<{ outcome: string; value: number; notified: number }> };
  expect(checks.checks[0]).toMatchObject({ outcome: 'fired', value: 25, notified: 1 });

  await panel.getByTestId('an-alert-history').click();
  const dialog = page.getByTestId('an-alert-history-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('an-alert-check')).toHaveAttribute('data-outcome', 'fired');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
