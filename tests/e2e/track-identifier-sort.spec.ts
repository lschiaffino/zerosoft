import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Display › Ordering › ID ordena por el número del issue, como Linear:
 * ENG-2 va antes que ENG-10 (antes salía ENG-1, ENG-10, ENG-11, ENG-2…).
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; identifier: string };

const rows = (page: Page) => page.locator('tr[data-issue-row]');
const order = (page: Page) => rows(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-issue-key') ?? ''));

test.beforeEach(() => {
  test.slow();
});

for (const vp of [
  { name: '1280-light', width: 1280, height: 800, scheme: 'light' as const },
  { name: '390-dark', width: 390, height: 844, scheme: 'dark' as const },
]) {
  test(`Ordering › ID: ENG-2 antes que ENG-10 (${vp.name})`, async ({ page, request }) => {
    const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Orden ${uid()}` } }));
    const made: Issue[] = [];
    for (let n = 1; n <= 11; n++) {
      made.push(await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Paso ${n}` } })));
    }
    const num = (i: Issue) => Number(i.identifier.split('-').pop());
    const expected = [...made].sort((a, b) => num(a) - num(b)).map((i) => i.id);

    await page.emulateMedia({ colorScheme: vp.scheme });
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`/en/app/track/team/${team.id}`, { waitUntil: 'networkidle' });
    await expect(rows(page)).toHaveCount(11);

    await page.getByTestId('track-display').click();
    await page.getByTestId('track-group-by').click();
    await page.getByTestId('track-group-by-none').click();
    await page.getByTestId('track-sort-by').click();
    await page.getByTestId('track-sort-by-identifier').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('track-display-panel')).toHaveCount(0);

    await expect.poll(() => order(page)).toEqual(expected);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-identifier-sort-${vp.name}.png` });

    // Al recargar, la lista que llega del servidor viene en el mismo orden.
    await page.reload({ waitUntil: 'networkidle' });
    await expect.poll(() => order(page)).toEqual(expected);
  });
}
