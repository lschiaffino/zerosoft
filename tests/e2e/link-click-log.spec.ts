import { expect, test } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Registro de clics de un link: un clic sin país, ciudad ni dispositivo (sin datos de geo, o de un bot que no
 * los manda) se mostraba como "Ninguno" en cada celda, mientras los desgloses de arriba decían "Desconocido"
 * para lo mismo. La celda usa ahora la misma etiqueta que el desglose. Se compara con lo que muestra la página,
 * sin depender del texto.
 */

test.use({ timezoneId: 'UTC' });

test('Link: el registro de clics nombra un dato que falta igual que los desgloses', async ({ page }) => {
  const res = await page.request.post('/api/links', { data: { url: 'https://example.com/click-log', slug: `lcl${Math.random().toString(36).slice(2, 8)}` } });
  expect(res.status(), await res.text()).toBe(201);
  const link = (await res.json()) as { id: string };
  const db = e2eDb();
  try {
    const ts = new Date(Date.now() - 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
    await db.execute({ sql: `INSERT INTO clicks (link_id, ts, referrer, source) VALUES (?, ?, 'direct', 'link')`, args: [link.id, ts] });
  } finally {
    db.close();
  }

  await page.goto(`/en/app/links/${link.id}?tab=analytics`, { waitUntil: 'networkidle' });
  // El desglose de ciudades tiene una sola fila: la de los clics sin ciudad.
  const cities = page.getByRole('region', { name: 'Cities' });
  const unknownLabel = (await cities.locator('.breakdown-name').first().innerText()).trim();
  expect(unknownLabel.length).toBeGreaterThan(0);

  const row = page.getByTestId('link-click-log').locator('tbody tr').first();
  const cells = row.locator('td');
  // Columnas: fecha, país, ciudad, referrer, dispositivo, navegador, sistema.
  for (const i of [1, 2, 4, 5, 6]) await expect(cells.nth(i)).toHaveText(unknownLabel);
});
