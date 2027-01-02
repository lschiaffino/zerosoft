import { expect, test } from '@playwright/test';
import { readFile } from 'fs/promises';

/**
 * Exportar a Markdown: el código en línea sale sin barras, los espacios del
 * borde de una negrita quedan afuera y un párrafo que empieza con "1." no se
 * vuelve lista. Se baja desde el menú de la página, como lo hace una persona.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

test('Docs: el Markdown exportado se ve bien en cualquier visor', async ({ request, page }) => {
  const tag = uid();
  const doc = (await (await request.post('/api/docs/pages', { data: { title: `Md ${tag}` } })).json()) as { id: string };
  const content = [
    { id: 'a', type: 'paragraph', content: 'Corré <code>npm run a_b</code> con <strong>cuidado </strong>hoy' },
    { id: 'b', type: 'paragraph', content: '2027. Un gran año' },
  ];
  const res = await request.patch(`/api/docs/pages/${doc.id}`, { data: { content } });
  expect(res.ok(), await res.text()).toBeTruthy();

  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Page options' }).click();
  await page.getByRole('menu', { name: 'Page options' }).getByTestId('docs-export-open').click();
  const dialog = page.getByTestId('docs-export-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel(/^Markdown/).check();
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByTestId('docs-export-run').click()]);
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  const md = (await readFile((await file.path())!)).toString('utf8');
  expect(md).toContain('Corré `npm run a_b` con **cuidado** hoy');
  expect(md).toContain('2027\\. Un gran año');
  expect(md).not.toContain('a\\_b');
});
