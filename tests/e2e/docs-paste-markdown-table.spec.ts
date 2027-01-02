import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Pegar una tabla de Markdown (de un chat de IA, GitHub o un export de Notion):
 * las celdas quedan con negrita, links y código, sin asteriscos ni comillas
 * invertidas a la vista, y se guardan como celdas con formato.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; rows?: string[][]; cells?: string };

async function content(request: APIRequestContext, id: string): Promise<Block[]> {
  return ((await (await request.get(`/api/docs/pages/${id}`)).json()) as { content: Block[] }).content;
}

test('Docs: pegar una tabla de Markdown conserva el formato de las celdas', async ({ request, page }) => {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Tabla ${uid()}` } })).json()) as { id: string };
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content: [{ id: 'a', type: 'paragraph', content: '' }] } })).ok()).toBeTruthy();
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await page.locator('.docs-blocks .docs-editable').first().click();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', '| Name | Notes |\n| --- | --- |\n| **Ana** | run `x_y` |\n| [Site](https://example.com) | a \\| b |');
    document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });

  const table = page.locator('.docs-table');
  await expect(table).toBeVisible();
  await expect(table.locator('strong', { hasText: 'Ana' })).toBeVisible();
  await expect(table.locator('code', { hasText: 'x_y' })).toBeVisible();
  await expect(table.getByRole('link', { name: 'Site' })).toHaveAttribute('href', 'https://example.com');
  await expect(table).not.toContainText('**');
  await expect(table).not.toContainText('`');

  await expect
    .poll(async () => (await content(request, doc.id)).find((b) => b.type === 'table'), { timeout: 10_000 })
    .toMatchObject({ cells: 'html', rows: [['Name', 'Notes'], ['<strong>Ana</strong>', 'run <code>x_y</code>'], [expect.stringContaining('>Site</a>'), 'a | b']] });
});
