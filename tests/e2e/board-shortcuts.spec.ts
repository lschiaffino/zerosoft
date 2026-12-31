import { expect, test } from '@playwright/test';

/** Board: la hoja de atajos propios se abre desde las herramientas del lienzo y se cierra con Esc. */
test('Board: la hoja de atajos lista los atajos de Board y se cierra con Esc', async ({ page }) => {
  const res = await page.request.post('/api/boards', { data: { name: 'Atajos' } });
  expect(res.ok()).toBe(true);
  const { id } = (await res.json()) as { id: string };
  await page.goto(`/es/app/board/${id}`);

  const button = page.getByTestId('board-shortcuts');
  await expect(button).toBeVisible({ timeout: 30_000 });
  await button.click();
  await expect(page.getByTestId('board-shortcuts-sheet')).toBeVisible();
  for (const group of ['stickies', 'canvas', 'present']) {
    await expect(page.getByTestId(`board-shortcuts-${group}`)).toBeVisible();
  }
  await expect(page.getByTestId('board-shortcut-newSticky').locator('kbd')).toHaveText('N');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('board-shortcuts-sheet')).toBeHidden();
});

/** Board: la hoja lista bloquear/desbloquear (Mod+Shift+L), que las plantillas usan para su estructura. */
test('Board: la hoja de atajos muestra bloquear la selección con tres teclas', async ({ page }) => {
  const res = await page.request.post('/api/boards', { data: { name: 'Atajo bloquear' } });
  const { id } = (await res.json()) as { id: string };
  await page.goto(`/es/app/board/${id}`);
  await page.getByTestId('board-shortcuts').click({ timeout: 30_000 });
  const keys = page.getByTestId('board-shortcut-lockSelection').locator('kbd');
  await expect(keys).toHaveCount(3);
  await expect(keys.last()).toHaveText('L');
  await expect(keys.first()).toHaveText(/^(Ctrl|⌘)$/);
});

type SavedEl = { type: string; locked?: boolean; isDeleted?: boolean };

/** Board: las columnas de una plantilla nacen bloqueadas y siguen así después de editar y guardar. */
test('Board: la estructura de la plantilla queda bloqueada al editar y guardar', async ({ page }) => {
  const res = await page.request.post('/api/boards', { data: { name: 'Retro bloqueada', template: 'retro', locale: 'es' } });
  expect(res.ok()).toBe(true);
  const { id } = (await res.json()) as { id: string };
  const saved = async () => {
    const body = (await (await page.request.get(`/api/boards/${id}`)).json()) as { scene: { elements: SavedEl[] } };
    return body.scene.elements.filter((e) => !e.isDeleted);
  };
  const before = await saved();
  const lockedBefore = before.filter((e) => e.locked).length;
  expect(lockedBefore).toBeGreaterThan(0);

  await page.goto(`/es/app/board/${id}`);
  await page.waitForFunction(() => Boolean((window as unknown as { __boardApi?: unknown }).__boardApi), null, { timeout: 30_000 });
  // Un sticky nuevo fuerza un guardado de la escena entera.
  await page.mouse.move(300, 650);
  await page.keyboard.press('n');
  await page.keyboard.type('nota', { delay: 30 });
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await saved()).length, { timeout: 20_000 }).toBeGreaterThan(before.length);
  expect((await saved()).filter((e) => e.locked).length).toBe(lockedBefore);
});
