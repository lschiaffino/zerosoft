import { expect, test } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

type Block = { id: string; type: string; content: string; rows?: string[][]; header_col?: boolean };

test('Docs table: insert and delete rows and columns at the active cell, header column', async ({ request, page }) => {
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Tabla ${uid()}` } })).json()) as { id: string };
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: { content: [{ id: 'tb', type: 'table', content: '', rows: [['a', 'b'], ['c', 'd']] }] },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

  const cells = page.locator('input[data-cell]');
  await expect(cells).toHaveCount(4);

  await page.locator('input[data-cell="0:0"]').click();
  await page.getByTestId('docs-table-row-below').click();
  await expect(cells).toHaveCount(6);
  await page.getByTestId('docs-table-col-left').click();
  await expect(cells).toHaveCount(9);
  await page.getByTestId('docs-table-del-col').click();
  await expect(cells).toHaveCount(6);
  await page.getByTestId('docs-table-del-row').click();
  await expect(cells).toHaveCount(4);
  await page.getByTestId('docs-table-header-col').check();

  await expect
    .poll(
      async () => {
        const p = (await (await request.get(`/api/docs/pages/${doc.id}`)).json()) as { content: Block[] };
        const t = p.content.find((b) => b.type === 'table');
        return JSON.stringify([t?.rows, t?.header_col]);
      },
      { timeout: 10_000 },
    )
    .toBe(JSON.stringify([[['a', 'b'], ['c', 'd']], true]));
});
