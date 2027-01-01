import { expect as baseExpect, test, type Page } from '@playwright/test';

/**
 * CRM › Resumen, "Ganados vs perdidos": el gráfico se dibuja al tamaño de su panel. Antes era un viewBox fijo de
 * 760 px escalado a la columna (~430 px a 1280), y los meses y números de los ejes quedaban en ~6 px.
 */
const expect = baseExpect.configure({ timeout: 20_000 });

async function labelHeights(page: Page) {
  return page.locator('[data-testid="crm-wonlost-chart"] text').evaluateAll((els) =>
    els.map((el) => (el as SVGGraphicsElement).getBoundingClientRect().height),
  );
}

test('the won/lost chart keeps full-size axis labels on desktop and phone', async ({ page }) => {
  // next dev (E2E_DEV) compila el Resumen la primera vez: más margen que el de CI.
  test.slow(process.env.E2E_DEV === '1');
  // Un deal ganado este mes: el gráfico tiene datos aunque la base esté vacía.
  const pipes = (await (await page.request.get('/api/crm/pipelines')).json()) as {
    rows: Array<{ id: string; stages: Array<{ id: string; is_won?: number; isWon?: boolean }> }>;
  };
  const pipeline = pipes.rows[0];
  const won = pipeline.stages.find((s) => s.is_won === 1 || s.isWon === true);
  expect(won, 'a won stage').toBeTruthy();
  const res = await page.request.post('/api/crm/deals', {
    data: { name: `Chart ${Math.random().toString(36).slice(2, 8)}`, pipelineId: pipeline.id, stageId: won!.id, amount: 100 },
  });
  expect(res.ok(), await res.text()).toBe(true);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/en/app/crm', { waitUntil: 'domcontentloaded' });
    const chart = page.getByTestId('crm-wonlost-chart');
    await chart.scrollIntoViewIfNeeded();
    await expect(chart).toBeVisible();
    await expect(page.getByTestId('crm-wonlost-empty')).toHaveCount(0);
    // Seis meses en el eje X.
    await expect(chart.locator('text.chart-xlabel')).toHaveCount(6);
    // El SVG se mide y vuelve a dibujar: las etiquetas terminan a su tamaño de CSS (10-11 px), no escaladas.
    await expect.poll(async () => Math.min(...(await labelHeights(page))), { message: `label height at ${width}px` }).toBeGreaterThanOrEqual(9);
    const box = await chart.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(170);
    const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(sw, `no sideways scroll at ${width}px`).toBeLessThanOrEqual(cw);
  }
});
