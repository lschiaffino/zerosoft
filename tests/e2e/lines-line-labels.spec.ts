import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Lines: cómo se nombra cada línea en el selector de la bandeja (lib/line-label.ts). El botón dice el nombre y
 * los últimos dígitos, como la lista; una línea sin nombre propio muestra su teléfono (nunca "WhatsApp" ni el
 * nombre del proveedor); una que nunca se vinculó dice "Not connected". A 390 px los dígitos se siguen viendo.
 * Contra el WhatsApp falso (teléfono 15550000001); nada sale a WhatsApp.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function fakeLine(request: APIRequestContext, name: string | undefined, connect: boolean): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', ...(name ? { name } : {}) } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  if (connect) {
    await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
    await expect
      .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
      .toBe('connected');
  }
  return id;
}

// Las partes del CI comparten la persona demo: la línea elegida queda en sus preferencias y las líneas nuevas en su
// lista. Sin limpiar, los specs que siguen abrían la bandeja filtrada a "Ventas … con un nombre largo" y no
// encontraban sus chats.
const created: string[] = [];
test.afterEach(async ({ request }) => {
  await request.put('/api/groups/prefs', { data: { line: 'all' } });
  for (const id of created.splice(0)) await request.delete(`/api/groups/numbers/${id}`).catch(() => null);
});

test('Lines: el selector de línea muestra nombre y últimos dígitos', async ({ page, request }) => {
  const tag = uid();
  const named = await fakeLine(request, `Ventas ${tag} con un nombre largo para cortar`, true);
  created.push(named);
  const unnamed = await fakeLine(request, undefined, true);
  created.push(unnamed);
  created.push(await fakeLine(request, `Pendiente ${tag}`, false));
  const put = await request.put('/api/groups/prefs', { data: { line: named } });
  expect(put.ok(), await put.text()).toBe(true);

  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  const select = page.getByTestId('lines-line-select');
  await expect(select).toContainText(`Ventas ${tag}`);
  await expect(page.getByTestId('lines-line-select-hint')).toHaveText('···0001');
  await expect(select).toHaveAttribute('aria-label', new RegExp(`Ventas ${tag}.*···0001$`));

  await select.click();
  const list = page.getByRole('listbox', { name: 'Line' });
  await expect(list).toBeVisible();
  // Sin nombre propio: el teléfono con formato, no el nombre del proveedor.
  const bare = list.locator(`[role="option"][data-value="${unnamed}"]`);
  await expect(bare.locator('.zs-msel-label')).toHaveText('+1 555 000 0001');
  // Nunca se vinculó: sin dígitos, con su estado.
  const pending = list.getByRole('option', { name: new RegExp(`Pendiente ${tag}`) });
  await expect(pending.locator('.zs-msel-hint')).toHaveText('Not connected');
  // Elegirla: el botón dice lo mismo que la opción.
  await pending.click();
  await expect(select).toContainText(`Pendiente ${tag}`);
  await expect(page.getByTestId('lines-line-select-hint')).toHaveText('Not connected');

  // A 390 px el nombre se corta y los dígitos quedan a la vista, sin scroll de costado.
  await request.put('/api/groups/prefs', { data: { line: named } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/es/app/lines/inbox', { waitUntil: 'networkidle' });
  const hint = page.getByTestId('lines-line-select-hint');
  await expect(hint).toHaveText('···0001');
  const btn = (await page.getByTestId('lines-line-select').boundingBox())!;
  const tail = (await hint.boundingBox())!;
  expect(tail.width).toBeGreaterThan(0);
  expect(tail.x + tail.width).toBeLessThanOrEqual(btn.x + btn.width + 0.5);
  expect(tail.x + tail.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});
