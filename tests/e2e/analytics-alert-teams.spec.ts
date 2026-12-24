import { expect, test } from '@playwright/test';

/**
 * Webhook de Microsoft Teams en una alerta de Pulse: una URL de Workflows se
 * reconoce como Teams, la prueba sale bien (PULSE_ALERT_WEBHOOK_FAKE) y el
 * diálogo se cierra con Esc.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const TEAMS_URL = `https://prod-12.westus.logic.azure.com:443/workflows/${uid()}/triggers/manual/paths/invoke?api-version=2016-06-01&sig=${uid()}`;

test('alerta con webhook de Teams: se reconoce y la prueba sale', async ({ page, request, baseURL }) => {
  const { project } = (await (await request.post('/api/analytics/projects', { data: { name: `Teams alert ${uid()}` } })).json()) as { project: { id: string } };
  const { insight } = await (
    await request.post('/api/analytics/insights', { data: { projectId: project.id, name: `Signups ${uid()}`, query: { kind: 'trends', series: [{ event: 'signed_up' }], dateRange: { from: '-7d' } } } })
  ).json();

  await page.context().addCookies([{ name: 'zs_analytics_project', value: project.id, url: baseURL! }]);
  await page.goto(`/en/app/pulse/insights/${insight.id}`, { waitUntil: 'networkidle' });
  const panel = page.getByTestId('an-alerts-panel');
  await panel.getByTestId('an-alert-email-new').uncheck();
  await panel.getByTestId('an-alert-webhook-new').fill(TEAMS_URL);
  const created = page.waitForResponse((r) => r.url().endsWith('/api/analytics/alerts') && r.request().method() === 'POST');
  await panel.getByTestId('an-alert-add').click();
  const res = await created;
  expect(res.status()).toBe(201);
  const { alert } = (await res.json()) as { alert: { webhook: { kind: string; hint: string } | null } };
  expect(alert.webhook?.kind).toBe('teams');
  // La URL lleva la firma: nunca vuelve entera al navegador.
  expect(alert.webhook?.hint).not.toContain('sig=');
  await expect(panel.getByTestId('an-alert-hook')).toHaveCount(1);

  await panel.getByTestId('an-alert-webhook').click();
  const dialog = page.getByTestId('an-alert-webhook-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('an-alert-webhook-current')).toBeVisible();
  const tested = page.waitForResponse((r) => /\/api\/analytics\/alerts\/[^/]+$/.test(r.url()) && r.request().method() === 'POST');
  await dialog.getByTestId('an-alert-webhook-test').click();
  expect(((await (await tested).json()) as { ok: boolean }).ok).toBe(true);
  await expect(dialog.getByTestId('an-alert-webhook-status')).toHaveAttribute('data-tone', 'ok');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
