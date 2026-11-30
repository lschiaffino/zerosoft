import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Track: R renombra igual en todos lados. En la página del issue lleva al
 * título con el texto elegido; sobre la fila de un sub-issue, el título se
 * edita en el lugar (Enter guarda, Esc descarta). En 1280 y 390.
 */

const uid = () => Math.random().toString(36).slice(2, 8).toUpperCase().replace(/[^A-Z]/g, 'Q');

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; title: string };
const titleOf = async (request: APIRequestContext, id: string) => ((await (await request.get(`/api/track/issues/${id}`)).json()) as Issue).title;

for (const vp of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`R en el issue abierto y en un sub-issue (${vp.width})`, async ({ page, request }) => {
    test.slow();
    await page.setViewportSize(vp);
    const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `R ${uid()}` } }));
    const parent = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Padre ${uid()}` } }));
    const child = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: 'Hijo viejo', parentId: parent.id } }));
    await page.goto(`/en/app/track/issues/${parent.id}`);
    const title = page.getByTestId('track-issue-title');
    await expect(title).toHaveValue(parent.title, { timeout: 30_000 });

    // R en el issue abierto: el foco va al título con el texto elegido.
    await expect(async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('r');
      await expect(title).toBeFocused({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    expect(await title.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart)).toBe(parent.title.length);
    await page.keyboard.press('Escape');
    await expect(title).not.toBeFocused();

    // R sobre la fila del sub-issue: campo en el lugar.
    const row = page.locator(`.track-subtask-row[data-issue-key="${child.id}"]`);
    const input = row.getByTestId('track-inline-title-input');
    await expect(async () => {
      await row.hover();
      await page.keyboard.press('r');
      await expect(input).toBeFocused({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await page.keyboard.type('Hijo nuevo');
    await page.keyboard.press('Enter');
    await expect(row).toContainText('Hijo nuevo');
    await expect(page).toHaveURL(/\/app\/track\/issues?\//);
    expect(page.url()).not.toContain('/team/');
    await expect.poll(() => titleOf(request, child.id), { timeout: 20_000 }).toBe('Hijo nuevo');

    // Esc descarta.
    await expect(async () => {
      await row.hover();
      await page.keyboard.press('r');
      await expect(input).toBeFocused({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await page.keyboard.type('No');
    await page.keyboard.press('Escape');
    await expect(row).toContainText('Hijo nuevo');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });
}
