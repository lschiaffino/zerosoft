import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Crew: cerrar el diálogo de tarea nueva sin crear (Esc, Cancelar o un clic afuera) no tira lo escrito. El pedido, el
 * título, la rama base y el issue de GitHub elegido vuelven al reabrirlo; recargar la página los suelta (solo vive en
 * memoria). Con el GitHub falso de Fleet (FLEET_FAKE=1) y el corredor falso. Selectores por testid y name.
 */
test.setTimeout(120_000);

const uid = () => Math.random().toString(36).slice(2, 8);

async function connect(request: APIRequestContext, repo = 'acme/web') {
  const r = await request.get('/api/fleet/connections');
  expect(r.ok()).toBe(true);
  const { connections } = (await r.json()) as { connections: Array<{ kind: string; selected: string[] }> };
  if (connections.some((c) => c.kind === 'github' && c.selected.includes(repo))) return;
  const add = await request.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${uid()}`, repos: [repo] } });
  expect(add.ok()).toBe(true);
}

test('el borrador de una tarea nueva sobrevive a cerrar el diálogo y se va al volver a cargar la página', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await page.goto('/en/app/crew/tasks?new=1', { waitUntil: 'networkidle' });
  const dialog = page.getByTestId('crew-new-dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('crew-repo').selectOption('acme/web');
  const prompt = 'Make the pricing table scroll on small screens\nand keep the first column fixed';
  await page.getByTestId('crew-prompt').fill(prompt);
  await dialog.locator('input[name="title"]').fill('Pricing table on phones');
  await dialog.locator('input[name="baseBranch"]').fill('develop');

  // Esc lo cierra y "Nueva tarea" lo trae como estaba.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByTestId('crew-new').click();
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('crew-prompt')).toHaveValue(prompt);
  await expect(dialog.locator('input[name="title"]')).toHaveValue('Pricing table on phones');
  await expect(dialog.locator('input[name="baseBranch"]')).toHaveValue('develop');
  await expect(page.getByTestId('crew-repo')).toHaveValue('acme/web');

  // Un issue de GitHub elegido también queda, y un clic afuera tampoco lo pierde.
  await page.getByTestId('crew-gh-issue-open').click();
  await page.getByTestId('crew-gh-issue').and(page.locator('[data-number="12"]')).click();
  await expect(page.getByTestId('crew-gh-linked')).toHaveAttribute('data-number', '12');
  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();
  await page.getByTestId('crew-new').click();
  await expect(page.getByTestId('crew-gh-linked')).toHaveAttribute('data-number', '12');
  await expect(page.getByTestId('crew-prompt')).toHaveValue(prompt);

  // Vaciar lo escrito y desvincular el issue: la próxima vez arranca en blanco.
  await page.getByTestId('crew-gh-issue-remove').click();
  await page.getByTestId('crew-prompt').fill('');
  await dialog.locator('input[name="title"]').fill('');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByTestId('crew-new').click();
  await expect(page.getByTestId('crew-prompt')).toHaveValue('');
  await expect(dialog.locator('input[name="baseBranch"]')).toHaveValue('');

  // Con algo escrito, recargar la página lo suelta: no queda guardado en el navegador.
  await page.getByTestId('crew-prompt').fill('Something to forget');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  await page.getByTestId('crew-new').click();
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('crew-prompt')).toHaveValue('');
});
