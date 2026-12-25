import { expect, test } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { setTheme } from './responsive-audit';

/**
 * Track en el teléfono con el aspecto Retro: la celda de la casilla de cada fila de la lista tiene el fondo de la
 * fila. A 640px o menos la regla de tablas fijaba la primera celda con el fondo de la página y, en Retro (página
 * gris, filas blancas), cada fila mostraba un cuadrado gris (hallazgo de la pasada visual).
 *
 * El aspecto es de la cuenta: workspace propio, sin tocar la cuenta demo compartida.
 */

ownWorkspace('track-retro-phone');

const uid = () => Math.random().toString(36).slice(2, 8);

test('lista a 390 en Retro: la casilla no deja un cuadrado con otro fondo', async ({ page, context, baseURL }) => {
  test.setTimeout(120_000);
  expect((await page.request.put('/api/profile/look', { data: { look: 'retro' } })).ok()).toBe(true);
  const team = (await (await page.request.post('/api/track/projects', { data: { name: `Retro ${uid()}` } })).json()) as { id: string };
  const res = await page.request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Retro row ${uid()}`, priority: 'high' } });
  expect(res.ok(), await res.text()).toBe(true);
  const issue = (await res.json()) as { id: string };

  for (const theme of ['light', 'dark'] as const) {
    await setTheme(context, baseURL!, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/en/app/track/team/${team.id}`);
    await expect(page.locator('html')).toHaveAttribute('data-look', 'retro');
    const row = page.locator(`[data-issue-key="${issue.id}"]`).first();
    await expect(row).toBeVisible();
    const cell = row.getByTestId('track-select-row').locator('xpath=..');
    expect(await cell.evaluate((el) => getComputedStyle(el).backgroundColor), `fondo de la celda (${theme})`).toBe('rgba(0, 0, 0, 0)');
  }
});
