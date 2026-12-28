import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Track: con varios issues seleccionados, ⌘. copia sus IDs ("ENG-2, ENG-10", en el orden de la lista) y ⌘⇧, un
 * link por línea. Antes los dos atajos no hacían nada con más de un issue. En ⌘K aparecen como "Copy 2 issue IDs".
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

test('copiar los IDs y los links de varios issues seleccionados', async ({ page, request, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'leer el portapapeles solo en Chromium');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Copy many ${tag}` } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `One ${tag}` } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Two ${tag}` } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Three ${tag}` } }));

  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(`/en/app/track/team/${team.id}`, { waitUntil: 'networkidle' });
    const rows = page.locator('tr[data-issue-row]');
    await expect(rows).toHaveCount(3);
    const ids = await rows.evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.issueIdentifier ?? ''));
    expect(ids.every(Boolean)).toBe(true);

    // Primera y tercera fila seleccionadas: se copian esas dos, en el orden de la lista.
    await rows.nth(0).hover();
    await page.keyboard.press('x');
    await rows.nth(2).hover();
    await page.keyboard.press('x');
    await expect(page.getByTestId('track-bulk-bar')).toBeVisible();
    await expect(page.locator('tr[data-issue-row].is-selected')).toHaveCount(2);

    await page.evaluate(() => navigator.clipboard.writeText(''));
    await page.keyboard.press('ControlOrMeta+Period');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${ids[0]}, ${ids[2]}`);
    await expect(page.getByTestId('track-notice')).toContainText('2 issue IDs');

    await page.keyboard.press('ControlOrMeta+Shift+Comma');
    await expect
      .poll(async () => (await page.evaluate(() => navigator.clipboard.readText())).split('\n').map((u) => new URL(u).pathname.split('/')[4]))
      .toEqual([ids[0], ids[2]]);

    // Clic derecho sobre una fila seleccionada: Copy ID copia toda la selección, igual que ⌘.
    if (width === 1280) {
      await page.evaluate(() => navigator.clipboard.writeText(''));
      await rows.nth(2).click({ button: 'right' });
      await page.getByTestId('track-context-menu').getByRole('menuitem', { name: /^Copy ID/ }).click();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(`${ids[0]}, ${ids[2]}`);
      await expect(page.locator('tr[data-issue-row].is-selected')).toHaveCount(2);
    }

    // ⌘K con la selección: las dos acciones con su cantidad. La rama no (es de un issue).
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.locator('.cmdk');
    await expect(palette).toBeVisible();
    await page.locator('.cmdk-input').fill('copy');
    await expect(palette.locator('[data-action="copy-id"]')).toContainText('Copy 2 issue IDs');
    await expect(palette.locator('[data-action="copy-link"]')).toContainText('Copy 2 issue URLs');
    await expect(palette.locator('[data-action="copy-branch"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});
