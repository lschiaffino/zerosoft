import { expect, test } from '@playwright/test';

/**
 * Docs: los colores de texto y de fondo también se ven en la página publicada (el centro de ayuda no
 * carga los estilos del editor: la paleta va en los de lectura).
 */

const uid = () => Math.random().toString(36).slice(2, 8);

test('Docs: la página publicada muestra el color de texto, el fondo de un bloque y el de una celda', async ({ request, page }) => {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Colores ${uid()}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: {
      published: true,
      content: [
        { id: 'plain', type: 'paragraph', content: 'Sin color' },
        { id: 'red', type: 'paragraph', content: 'Texto rojo', color: 'red' },
        { id: 'bg', type: 'paragraph', content: 'Fondo amarillo', color: 'yellow_bg' },
        { id: 'inline', type: 'paragraph', content: 'Una <span data-color="blue">palabra azul</span> y <span data-color="green_bg">otra con fondo</span>' },
        { id: 'tb', type: 'table', content: '', rows: [['a', 'b'], ['c', 'd']], cell_bg: [['', 'pink'], ['', '']] },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();

  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Share/ }).click();
  const href = await page.locator('.docs-public-meta a').first().getAttribute('href');
  await page.goto(href!, { waitUntil: 'networkidle' });

  const style = (text: string, prop: 'color' | 'backgroundColor') =>
    page.getByText(text, { exact: true }).evaluate((el, p) => getComputedStyle(el)[p as 'color'], prop);
  const ink = await style('Sin color', 'color');
  expect(await style('Texto rojo', 'color')).not.toBe(ink);
  expect(await style('palabra azul', 'color')).not.toBe(ink);
  expect(await style('otra con fondo', 'backgroundColor')).not.toBe('rgba(0, 0, 0, 0)');
  const block = page.locator('.docs-colored[data-color="yellow_bg"]');
  expect(await block.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  const cells = page.locator('table tr').first().locator('td, th');
  expect(await cells.nth(1).evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(
    await cells.nth(0).evaluate((el) => getComputedStyle(el).backgroundColor),
  );
  // 390 px: sin scroll lateral.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
