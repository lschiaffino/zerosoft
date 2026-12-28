import { expect, test, type Locator } from '@playwright/test';

/**
 * Docs: un título largo llena el ancho de la columna (como en Notion) en vez de
 * repartirse en líneas angostas (text-wrap: balance lo dejaba en ~60% del ancho y
 * rearmaba todas las líneas en cada tecla). Y en el menú "…", el conteo de palabras
 * no deja "read" solo en la segunda línea.
 */

const uid = () => Math.random().toString(36).slice(2, 6);

/** Ancho de cada línea de texto del elemento. */
const lineWidths = (el: Locator) =>
  el.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    // Un rect por línea (los rects de una misma línea comparten top).
    const byTop = new Map<number, number>();
    for (const r of range.getClientRects()) byTop.set(Math.round(r.top), (byTop.get(Math.round(r.top)) ?? 0) + r.width);
    return [...byTop.values()];
  });

test('Docs: un título largo usa el ancho de la columna y el conteo de palabras no deja una palabra sola', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const title = `Quarterly planning notes for the customer success and onboarding teams in LATAM ${uid()}`;
  const doc = (await (await request.post('/api/docs/pages', { data: { title } })).json()) as { id: string };
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

  const titleEl = page.getByRole('textbox', { name: 'Page title' });
  await expect(titleEl).toHaveText(title);
  const column = (await page.locator('.docs-blocks').first().boundingBox())!.width;
  const lines = await lineWidths(titleEl);
  expect(lines.length).toBeGreaterThan(1);
  // La primera línea llega cerca del borde de la columna (con balance quedaba en ~60%).
  expect(lines[0]).toBeGreaterThan(column * 0.8);

  await page.getByRole('button', { name: 'Page options' }).click();
  const stats = page.getByRole('menu', { name: 'Page options' }).getByRole('note');
  await expect(stats).toBeVisible();
  const statLines = await lineWidths(stats);
  if (statLines.length > 1) expect(statLines.at(-1)!).toBeGreaterThan(statLines[0] * 0.4);
});
