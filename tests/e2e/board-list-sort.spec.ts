import { expect, test } from '@playwright/test';

/** Board: el menú "Ordenar por" de la lista reordena las pizarras y se recuerda. */
test('Board: ordenar la lista por nombre y recordar la elección', async ({ page }) => {
  const tag = `sort${Date.now()}`;
  for (const name of [`${tag} C`, `${tag} A`, `${tag} B`]) {
    const res = await page.request.post('/api/boards', { data: { name } });
    expect(res.ok()).toBe(true);
  }
  await page.goto('/en/app/board');
  const sort = page.getByTestId('board-sort');
  await expect(sort).toBeVisible();
  await sort.selectOption('name');

  const names = () => page.getByTestId('board-card-name').allTextContents().then((all) => all.filter((n) => n.startsWith(tag)));
  await expect.poll(names).toEqual([`${tag} A`, `${tag} B`, `${tag} C`]);

  await page.reload();
  await expect(page.getByTestId('board-sort')).toHaveValue('name');
  await expect.poll(names).toEqual([`${tag} A`, `${tag} B`, `${tag} C`]);
});
