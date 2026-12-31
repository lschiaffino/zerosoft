import { expect, test, type Route } from '@playwright/test';

/**
 * Registro de Relay: si se cambia de filtro rápido, la respuesta lenta del filtro anterior no pisa la del filtro que
 * quedó elegido (antes la lista mostraba lo que entró bajo la pestaña Enviados, o al revés). Respuestas inventadas con
 * page.route, sin tocar la base.
 */

const row = (id: string, direction: 'in' | 'out') => ({
  id,
  createdAt: '2026-12-30 12:00:00',
  direction,
  numberId: 'n-e2e',
  numberName: 'E2E',
  contact: 'E2E',
  source: direction === 'out' ? 'api' : '',
  status: direction === 'out' ? 'sent' : 'received',
  error: '',
  preview: 'e2e',
  media: '',
});

test('cambiar de filtro rápido deja la lista del último filtro, aunque la respuesta anterior llegue después', async ({ page }) => {
  await page.goto('/en/app/relay/logs', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('relay-logs')).toBeVisible();

  let releaseOut: () => void = () => {};
  const outHeld = new Promise<void>((resolve) => (releaseOut = resolve));
  await page.route('**/api/relay/messages?*', async (route: Route) => {
    const dir = new URL(route.request().url()).searchParams.get('direction');
    if (dir === 'out') await outHeld;
    const direction = dir === 'out' ? 'out' : 'in';
    await route.fulfill({ json: { messages: [row(`e2e-${direction}`, direction)] } });
  });

  await page.getByTestId('relay-logs-dir-out').click();
  await page.getByTestId('relay-logs-dir-in').click();
  const rows = page.getByTestId('relay-logs-list').locator('li');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-direction', 'in');

  // Ahora llega la respuesta vieja de Enviados: no tiene que reemplazar la lista ni dejar el botón ocupado a medias.
  const late = page.waitForResponse((r) => r.url().includes('direction=out'));
  releaseOut();
  await late;
  await page.waitForTimeout(300);
  await expect(page.getByTestId('relay-logs-dir-in')).toHaveAttribute('aria-selected', 'true');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-direction', 'in');
  await expect(page.getByTestId('relay-logs-refresh')).not.toHaveAttribute('aria-busy', 'true');
});
