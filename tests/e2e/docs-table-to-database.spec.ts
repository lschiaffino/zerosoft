import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * "Convertir en › Base de datos" sobre una tabla simple: las celdas pasan a filas y propiedades (como
 * Notion), en vez de cambiarla por una base vacía y perder la tabla al guardar. Una tabla no ofrece
 * convertirse en texto (perdería las celdas).
 */

const uid = () => Math.random().toString(36).slice(2, 8);
type Db = {
  properties: Array<{ id: string; name: string; type: string }>;
  rows: Array<{ values: Record<string, unknown> }>;
};
type Block = {
  id: string;
  type: string;
  content: string;
  rows?: string[][];
  cells?: string;
  header_row?: boolean;
  db?: Db;
};

async function newDoc(request: APIRequestContext, title: string, content: Block[]) {
  const doc = (await (await request.post('/api/docs/pages', { data: { title } })).json()) as { id: string };
  expect((await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } })).ok()).toBeTruthy();
  return doc;
}
async function blocksOf(request: APIRequestContext, id: string): Promise<Block[]> {
  return (
    (await (await request.get(`/api/docs/pages/${id}`)).json()) as {
      content: Block[];
    }
  ).content;
}

const TABLE: Block = {
  id: 'tbl',
  type: 'table',
  content: '',
  cells: 'html',
  header_row: true,
  rows: [
    ['Task', 'Points', 'Link'],
    ['<strong>Write spec</strong>', '3', '<a href="https://example.com/spec">spec</a>'],
    ['Review', '5', 'https://example.com/review'],
  ],
};

for (const scheme of ['light', 'dark'] as const) {
  test(`Turn into › Database keeps the table's rows and columns (${scheme})`, async ({ request, page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const doc = await newDoc(request, `Table to db ${uid()}`, [TABLE, { id: 'after', type: 'paragraph', content: 'After' }]);
    await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });

    const outer = page.locator('.docs-block-outer[data-bi="0"]');
    await outer.hover();
    await outer.locator('.docs-block-grip').click();
    await page.getByRole('menuitem', { name: 'Turn into' }).click();
    const sub = page.locator('.docs-bmenu-sub');
    // Solo base de datos: pasar la tabla a texto, título o lista perdería las celdas.
    await expect(sub.getByRole('menuitem')).toHaveCount(1);
    await expect(sub.getByRole('menuitem', { name: 'Database' })).toBeVisible();
    await sub.getByRole('menuitem', { name: 'Database' }).click();

    await expect(outer.getByText('Write spec', { exact: true })).toBeVisible();
    await expect(outer.getByText('Review', { exact: true })).toBeVisible();

    await expect
      .poll(async () => {
        const b = (await blocksOf(request, doc.id))[0];
        if (b.type !== 'database' || !b.db) return null;
        const names = b.db.properties.map((p) => `${p.name}:${p.type}`);
        const rows = b.db.rows.map((r) => b.db!.properties.map((p) => r.values[p.id] ?? ''));
        return { names, rows, leftover: b.rows ?? null };
      })
      .toEqual({
        names: ['Task:title', 'Points:number', 'Link:url'],
        rows: [
          ['Write spec', 3, 'https://example.com/spec'],
          ['Review', 5, 'https://example.com/review'],
        ],
        leftover: null,
      });

    // Una base no se vuelve a convertir desde el menú del asa (perdería filas y propiedades).
    await outer.hover();
    await outer.locator('.docs-block-grip').click();
    await expect(page.getByRole('menuitem', { name: 'Turn into' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.docs-block-menu')).toHaveCount(0);

    // SHOTS_DIR (fuera del repo) guarda las capturas para revisar a mano.
    const dir = process.env.SHOTS_DIR;
    if (dir) await page.screenshot({ path: `${dir}/table-to-db-${scheme}-1280.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(outer.getByText('Write spec', { exact: true })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    if (dir) await page.screenshot({ path: `${dir}/table-to-db-${scheme}-390.png` });
  });
}
