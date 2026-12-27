import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Diálogos de Crew: solo un clic que empieza y termina afuera los cierra. Seleccionar texto del pedido arrastrando
 * y soltar el mouse fuera del diálogo no lo cierra ni pierde lo escrito (el navegador manda ese clic al <dialog>).
 * Con el GitHub falso de Fleet (FLEET_FAKE=1). Selectores por testid, sin textos visibles.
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

test('soltar afuera una selección del pedido no cierra el diálogo; un clic afuera y Esc sí', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await page.goto('/en/app/crew/tasks?new=1', { waitUntil: 'networkidle' });
  const dialog = page.getByTestId('crew-new-dialog');
  await expect(dialog).toBeVisible();
  const prompt = page.getByTestId('crew-prompt');
  const text = 'Add a dark mode toggle to the settings page and remember the choice';
  await prompt.fill(text);

  // Arrastrar desde el pedido hasta fuera del diálogo y soltar ahí: es seleccionar texto, no cerrar.
  const box = (await prompt.boundingBox())!;
  await page.mouse.move(box.x + box.width - 8, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 10, { steps: 4 });
  await page.mouse.move(4, 4, { steps: 6 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await expect(prompt).toHaveValue(text);

  // Al revés: apretar afuera y soltar adentro tampoco cierra.
  const dbox = (await dialog.boundingBox())!;
  await page.mouse.move(4, 4);
  await page.mouse.down();
  await page.mouse.move(dbox.x + dbox.width / 2, dbox.y + dbox.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();

  // Un clic que empieza y termina afuera lo cierra.
  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();

  // Esc también.
  await page.getByTestId('crew-new').click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
