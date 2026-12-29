import { expect, test } from '@playwright/test';

/**
 * Docs › inicio, "Últimas páginas": cada fila lleva ícono (el documento genérico
 * si la página no tiene uno, como en el sidebar), así los títulos quedan alineados
 * aunque alguna tenga emoji. "Editada" es relativa ("5 minutes ago"), como en Notion,
 * en vez de la fecha y hora completas con el año.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

test('Docs: la lista de últimas páginas alinea los títulos y dice hace cuánto se editó', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const plain = `Plain ${uid()}`;
  const withEmoji = `Emoji ${uid()}`;
  await request.post('/api/docs/pages', { data: { title: plain } });
  await request.post('/api/docs/pages', { data: { title: withEmoji, icon: '🚀' } });
  await page.goto('/en/app/docs', { waitUntil: 'networkidle' });

  const section = page.locator('section[aria-labelledby="docs-recent"]');
  const plainCell = section.locator('.docs-cell-page', { hasText: plain });
  const emojiCell = section.locator('.docs-cell-page', { hasText: withEmoji });
  await expect(plainCell).toBeVisible();
  await expect(emojiCell).toBeVisible();
  // Sin ícono elegido va el documento genérico.
  await expect(plainCell.locator('svg')).toHaveCount(1);

  // Los títulos empiezan en la misma x con y sin emoji.
  const textX = (cell: typeof plainCell, title: string) =>
    cell.evaluate((el, t) => {
      const node = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.includes(t))!;
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().left;
    }, title);
  expect(Math.abs((await textX(plainCell, plain)) - (await textX(emojiCell, withEmoji)))).toBeLessThan(4);

  // "Editada" relativa, sin el año.
  const row = section.getByRole('row').filter({ hasText: plain });
  await expect(row).toContainText(/now|minute ago|minutes ago/);
  await expect(row).not.toContainText('this minute');
  await expect(row).not.toContainText(String(new Date().getFullYear()));
});
