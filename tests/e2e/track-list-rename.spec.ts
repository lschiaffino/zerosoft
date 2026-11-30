import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Track: renombrar un issue desde la lista sin abrirlo. R sobre la fila (o
 * ⌘K › Rename) cambia el título por un campo con el texto elegido; Enter
 * guarda (la fila cambia al instante y ⌘Z lo deshace), Esc descarta. En 1280
 * y 390.
 */

const uid = () => Math.random().toString(36).slice(2, 8).toUpperCase().replace(/[^A-Z]/g, 'Q');
const SHOTS = process.env.E2E_SHOTS_DIR;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Team = { id: string; slug: string };
type Issue = { id: string; identifier: string; title: string };
const titleOf = async (request: APIRequestContext, id: string) => ((await (await request.get(`/api/track/issues/${id}`)).json()) as Issue).title;

for (const vp of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`renombrar en la fila con R y ⌘K (${vp.width}): Enter guarda, ⌘Z deshace, Esc descarta`, async ({ page, request }) => {
    test.slow();
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const t = await ok<Team>(request.post('/api/track/projects', { data: { name: `Rename ${uid()}` } }));
    const title = `Antes ${uid()}`;
    const issue = await ok<Issue>(request.post(`/api/track/projects/${t.id}/issues`, { data: { title } }));

    await page.goto(`/en/app/track/team/${t.slug.toUpperCase()}`);
    const row = page.locator(`tr[data-issue-key="${issue.id}"]`);
    await expect(row).toContainText(title, { timeout: 30_000 });

    // R sobre la fila: campo con el título elegido, sin salir de la lista.
    const input = row.getByTestId('track-inline-title-input');
    await expect(async () => {
      await row.hover();
      await page.keyboard.press('r');
      await expect(input).toBeFocused({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await expect(input).toHaveValue(title);
    expect(await input.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!)).toBe(title.length);
    await shot(page, `list-rename-${vp.name}`);
    await page.keyboard.type('Después');
    await page.keyboard.press('Enter');
    await expect(input).toBeHidden();
    await expect(row).toContainText('Después');
    await expect(page).toHaveURL(/\/app\/track\/team\//);
    await expect.poll(() => titleOf(request, issue.id), { timeout: 20_000 }).toBe('Después');

    // ⌘Z vuelve al título anterior (fila y servidor).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('ControlOrMeta+z');
    await expect(row).toContainText(title);
    await expect.poll(() => titleOf(request, issue.id), { timeout: 20_000 }).toBe(title);

    // Esc descarta.
    await row.hover();
    await page.keyboard.press('r');
    await expect(input).toBeFocused();
    await page.keyboard.type('No va');
    await page.keyboard.press('Escape');
    await expect(input).toBeHidden();
    await expect(row).toContainText(title);
    expect(await titleOf(request, issue.id)).toBe(title);

    // ⌘K › Rename hace lo mismo.
    await row.hover();
    await page.keyboard.press('ControlOrMeta+k');
    const palette = page.locator('.cmdk');
    await expect(palette).toBeVisible();
    await page.keyboard.type('Rename');
    await expect(palette.getByRole('option', { name: /^Rename/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(palette).toBeHidden();
    await expect(input).toBeFocused();
    // Sigue abierto después de que la paleta devuelve el foco.
    await page.waitForTimeout(700);
    await expect(input).toBeFocused();
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
}
