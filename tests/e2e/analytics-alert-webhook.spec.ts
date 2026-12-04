import { expect, test } from '@playwright/test';

/**
 * Alertas de Pulse a un webhook (Slack, Discord o JSON): se agrega al crear la
 * alerta, se prueba, se cambia y se quita desde el diálogo de la alerta. Con
 * PULSE_ALERT_WEBHOOK_FAKE nada sale a internet y una URL con /fail responde 500.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const DAY = 86_400_000;
const CRON = { authorization: 'Bearer e2e-cron' };

test('alerta con webhook: se crea, se prueba, avisa el error, se cambia y se quita', async ({ page, request, baseURL }) => {
  const { project } = (await (await request.post('/api/analytics/projects', { data: { name: `Alert hook ${uid()}` } })).json()) as { project: { id: string; publicKey: string } };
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

  // Una URL que no es https no crea la alerta y lo dice.
  await panel.getByRole('spinbutton').fill('0');
  await panel.getByTestId('an-alert-email-new').uncheck();
  await panel.getByTestId('an-alert-webhook-new').fill('http://hooks.example.com/x');
  const rejected = page.waitForResponse((r) => r.url().endsWith('/api/analytics/alerts') && r.request().method() === 'POST');
  await panel.getByTestId('an-alert-add').click();
  expect((await rejected).status()).toBe(400);
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(panel.getByTestId('an-alert-webhook')).toHaveCount(0);

  // Con una URL de Slack se crea y la fila lo muestra, sin la URL.
  await panel.getByTestId('an-alert-webhook-new').fill(`https://hooks.slack.com/services/T0/B0/${uid()}secret`);
  const created = page.waitForResponse((r) => r.url().endsWith('/api/analytics/alerts') && r.request().method() === 'POST');
  await panel.getByTestId('an-alert-add').click();
  const res = await created;
  expect(res.status()).toBe(201);
  const { alert } = (await res.json()) as { alert: { id: string; webhook: { kind: string; hint: string } } };
  expect(alert.webhook.kind).toBe('slack');
  expect(JSON.stringify(alert)).not.toContain('secret');
  await expect(panel.getByTestId('an-alert-hook')).toHaveCount(1);
  await expect(panel.getByTestId('an-alert-webhook-new')).toHaveValue('');

  // Diálogo: la prueba sale bien.
  await panel.getByTestId('an-alert-webhook').click();
  const dialog = page.getByTestId('an-alert-webhook-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('an-alert-webhook-current')).toBeVisible();
  await expect(dialog.getByTestId('an-alert-webhook-url')).toBeFocused();
  await dialog.getByTestId('an-alert-webhook-test').click();
  await expect(dialog.getByTestId('an-alert-webhook-status')).toHaveAttribute('data-tone', 'ok');

  // Cambiar a una URL que falla: guardar con Enter, probar y ver el error.
  await dialog.getByTestId('an-alert-webhook-url').fill(`https://example.com/fail/${uid()}`);
  const saved = page.waitForResponse((r) => r.url().includes(`/api/analytics/alerts/${alert.id}`) && r.request().method() === 'PATCH');
  await dialog.getByTestId('an-alert-webhook-url').press('Enter');
  expect((await saved).ok()).toBe(true);
  await expect(dialog.getByTestId('an-alert-webhook-url')).toHaveValue('');
  const tested = page.waitForResponse((r) => r.url().includes(`/api/analytics/alerts/${alert.id}`) && r.request().method() === 'POST');
  await dialog.getByTestId('an-alert-webhook-test').click();
  const testRes = await tested;
  expect(testRes.status(), await testRes.text()).toBe(200);
  expect(await testRes.json()).toMatchObject({ ok: false, error: 'http_500' });
  await expect(dialog.getByTestId('an-alert-webhook-status')).toHaveAttribute('data-tone', 'error');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(panel.getByTestId('an-alert-hook')).toHaveClass(/is-error/);

  // El cron la dispara: el aviso sigue y el error de entrega queda guardado.
  expect((await request.get('/api/cron/tick', { headers: CRON })).ok()).toBe(true);
  const fired = (await (await request.get(`/api/analytics/alerts/${alert.id}`)).json()) as { alert: { state: string; webhookError: string | null; webhook: { kind: string } } };
  expect(fired.alert).toMatchObject({ state: 'firing', webhookError: 'http_500', webhook: { kind: 'generic' } });

  // Quitarlo.
  await panel.getByTestId('an-alert-webhook').click();
  const removed = page.waitForResponse((r) => r.url().includes(`/api/analytics/alerts/${alert.id}`) && r.request().method() === 'PATCH');
  await dialog.getByTestId('an-alert-webhook-remove').click();
  expect((await removed).ok()).toBe(true);
  await expect(dialog.getByTestId('an-alert-webhook-test')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel.getByTestId('an-alert-hook')).toHaveCount(0);
});
