import { expect, type Locator } from '@playwright/test';

/**
 * Lines › Ajustes › Números: abre el detalle de una línea (estado, avisos, color, grupo y acciones). `line` es el
 * <tbody> de la línea (`[data-number-id]` o `.gr-number`). El clic puede caer antes de que la página termine de
 * hidratar: se repite hasta que la fila queda abierta.
 */
export async function openLine(line: Locator) {
  const row = line.locator('tr.gr-number-row');
  await row.scrollIntoViewIfNeeded();
  await expect(async () => {
    if ((await row.getAttribute('aria-expanded')) !== 'true') await line.getByTestId('line-open').click();
    await expect(row).toHaveAttribute('aria-expanded', 'true', { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}
