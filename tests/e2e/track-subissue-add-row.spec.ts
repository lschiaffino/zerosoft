import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Track: dentro de un issue, la lista de sub-issues termina en una fila
 * "+ Add sub-issue" (como la fila "+ New issue" de las listas). Abre el
 * composer en el lugar, Enter crea y deja el foco para el siguiente, los
 * nuevos quedan abajo en el orden en que se tipearon, y Esc cierra con el
 * foco de vuelta en la fila. En 1280 y 390, y en los cinco aspectos.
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

type Issue = { id: string; identifier: string; title: string };

async function parentWithChild(request: APIRequestContext) {
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Sub add ${uid()}` } }));
  const parent = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Padre ${uid()}` } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: 'Hijo existente', parentId: parent.id } }));
  return parent;
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const vp of [
  { name: 'desktop', width: 1280, height: 800, touch: false },
  { name: 'phone', width: 390, height: 844, touch: true },
]) {
  test.describe(`sub-issues (${vp.width})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch });

    test(`fila "+ Add sub-issue" al final: crea varios seguidos, abajo y en orden, Esc vuelve a la fila`, async ({ page, request }) => {
      test.slow();
      const parent = await parentWithChild(request);
      await page.goto(`/en/app/track/issues/${parent.id}`);
      const rows = page.locator('.track-subtask-row[data-issue-key]');
      await expect(rows).toHaveCount(1, { timeout: 30_000 });

      const addRow = page.getByTestId('track-subissue-add-row');
      await expect(addRow).toBeVisible();
      // La fila va después de la última sub-issue y se toca cómoda.
      const [last, add] = await Promise.all([rows.last().boundingBox(), addRow.boundingBox()]);
      expect(add!.y).toBeGreaterThanOrEqual(last!.y + last!.height - 1);
      expect(add!.height).toBeGreaterThanOrEqual(vp.touch ? 40 : 32);
      await shot(page, `subissue-add-row-${vp.name}`);

      await addRow.click();
      const input = page.getByTestId('track-subissue-input');
      await expect(input).toBeFocused();
      await expect(addRow).toBeHidden();
      for (const title of ['Uno', 'Dos', 'Tres']) {
        await input.fill(title);
        await input.press('Enter');
        await expect(input).toHaveValue('');
        await expect(input).toBeFocused();
      }
      // Aparecen al instante (optimistas), abajo y en el orden en que se tipearon.
      const shown = page.locator('.track-subtask-row:not(.is-composer):not(.is-add)');
      await expect(shown.locator('.track-subtask-title')).toHaveText(['Hijo existente', 'Uno', 'Dos', 'Tres']);
      // Todas con su identificador real (ya guardadas) antes de seguir.
      await expect(page.locator('.track-subtask-row.is-pending')).toHaveCount(0, { timeout: 60_000 });
      await expect(rows).toHaveCount(4);
      await shot(page, `subissue-add-row-${vp.name}-composing`);

      // Esc cierra el composer sin salir del issue y el foco vuelve a la fila.
      await input.press('Escape');
      await expect(input).toBeHidden();
      await expect(addRow).toBeFocused();
      await expect(page).toHaveURL(/\/app\/track\/issue/);
      expect(await noSideScroll(page)).toBeLessThanOrEqual(1);

      // Recargar mantiene el orden: los nuevos quedan abajo.
      await page.reload();
      await expect(rows.locator('.track-subtask-title')).toHaveText(['Hijo existente', 'Uno', 'Dos', 'Tres'], { timeout: 30_000 });

      // Enter en la fila con el teclado también abre el composer; Esc vacío no crea nada.
      await addRow.focus();
      await page.keyboard.press('Enter');
      await expect(input).toBeFocused();
      await input.press('Escape');
      await expect(rows).toHaveCount(4);
    });
  });
}

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

test('la fila "+ Add sub-issue" en los cinco aspectos, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(240_000);
  const parent = await parentWithChild(request);
  try {
    for (const look of LOOKS) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        const context = await browser.newContext({ baseURL, viewport: { width, height: 900 }, hasTouch: width < 500 });
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        const page = await context.newPage();
        await page.goto(`/en/app/track/issues/${parent.id}`);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const list = page.getByTestId('track-subissues');
        await expect(page.getByTestId('track-subissue-add-row')).toBeVisible({ timeout: 30_000 });
        expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
        await info.attach(`subissue-add-${look}-${theme}-${width}`, { body: await list.screenshot(), contentType: 'image/png' });
        if (SHOTS) await list.screenshot({ path: `${SHOTS}/subissue-add-${look}-${theme}-${width}.png` });
        await context.close();
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
