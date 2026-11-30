import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Track: en la vista rápida (Espacio sobre una fila) se edita todo sin abrir
 * el issue: el título (clic o R, Enter guarda, Esc descarta, ⌘Z deshace y la
 * fila de atrás sigue), la descripción con el editor del issue (se guarda
 * sola), los sub-issues (agregar varios seguidos y marcar hecho) y los
 * comentarios. En 1280 y 390.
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
type Issue = { id: string; identifier: string; title: string; description: string; status_category: string | null };

const issueOf = async (request: APIRequestContext, id: string) => (await (await request.get(`/api/track/issues/${id}`)).json()) as Issue;
const childrenOf = async (request: APIRequestContext, id: string) =>
  ((await (await request.get(`/api/track/issues/${id}/children`)).json()) as { rows: Issue[] }).rows;

for (const vp of [
  { name: 'desktop', width: 1280, height: 800, touch: false },
  { name: 'phone', width: 390, height: 844, touch: true },
]) {
  test.describe(`vista rápida (${vp.width})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } });

    test('título, descripción, sub-issues y comentarios sin abrir el issue, con ⌘Z', async ({ page, request }) => {
      test.slow();
      const t = await ok<Team>(request.post('/api/track/projects', { data: { name: `Peek full ${uid()}` } }));
      const title = `Peek original ${uid()}`;
      const issue = await ok<Issue>(request.post(`/api/track/projects/${t.id}/issues`, { data: { title } }));

      await page.goto(`/en/app/track/team/${t.slug.toUpperCase()}`);
      const row = page.locator(`tr[data-issue-key="${issue.id}"]`);
      await expect(row).toContainText(title, { timeout: 30_000 });
      await row.hover();
      await page.keyboard.press(' ');
      const peek = page.getByTestId('track-peek');
      await expect(peek.getByTestId('track-peek-title')).toHaveText(title, { timeout: 30_000 });

      // Título con un clic: Enter guarda, la fila de atrás cambia sin recargar.
      await peek.getByTestId('track-peek-title').click();
      const titleInput = peek.getByTestId('track-peek-title-input');
      await expect(titleInput).toBeFocused();
      await titleInput.fill('Renombrado en la vista rápida');
      await titleInput.press('Enter');
      await expect(peek.getByTestId('track-peek-title')).toHaveText('Renombrado en la vista rápida');
      await expect(row).toContainText('Renombrado en la vista rápida');
      await expect.poll(async () => (await issueOf(request, issue.id)).title, { timeout: 20_000 }).toBe('Renombrado en la vista rápida');

      // ⌘Z lo deshace (fila, vista rápida y servidor).
      await page.keyboard.press('ControlOrMeta+z');
      await expect(row).toContainText(title);
      await expect(peek.getByTestId('track-peek-title')).toHaveText(title);
      await expect.poll(async () => (await issueOf(request, issue.id)).title, { timeout: 20_000 }).toBe(title);

      // R entra a editar; Esc descarta sin cerrar la vista rápida.
      await peek.locator('.track-peek-head .track-identifier').click();
      await page.keyboard.press('r');
      await expect(titleInput).toBeFocused();
      await titleInput.fill('No se guarda');
      await titleInput.press('Escape');
      await expect(peek).toBeVisible();
      await expect(peek.getByTestId('track-peek-title')).toHaveText(title);

      // Descripción con el editor del issue: se guarda sola.
      const desc = peek.getByTestId('track-peek-description');
      await desc.click();
      await page.keyboard.type('Escrito desde la vista rápida');
      await expect
        .poll(async () => (await issueOf(request, issue.id)).description, { timeout: 30_000 })
        .toContain('Escrito desde la vista rápida');
      // Esc sale del editor; el segundo Esc cerraría.
      await page.keyboard.press('Escape');
      await expect(peek).toBeVisible();

      // Sub-issues: dos seguidos con Enter y Esc vuelve a la fila.
      await peek.getByTestId('track-peek-subissue-add').click();
      const subInput = peek.getByTestId('track-peek-subissue-input');
      await expect(subInput).toBeFocused();
      await subInput.fill('Hijo A');
      await subInput.press('Enter');
      await subInput.fill('Hijo B');
      await subInput.press('Enter');
      await expect(peek.locator('.track-peek-subrow .track-subtask-title')).toHaveText(['Hijo A', 'Hijo B']);
      await subInput.press('Escape');
      await expect(peek.getByTestId('track-peek-subissue-add')).toBeFocused();
      await expect.poll(async () => (await childrenOf(request, issue.id)).map((c) => c.title).sort(), { timeout: 30_000 }).toEqual(['Hijo A', 'Hijo B']);

      // Marcar uno hecho desde su estado.
      await expect(peek.locator('.track-peek-subrow.is-pending')).toHaveCount(0, { timeout: 30_000 });
      await peek.getByTestId('track-peek-sub-toggle').first().click();
      await expect
        .poll(async () => (await childrenOf(request, issue.id)).find((c) => c.title === 'Hijo A')?.status_category, { timeout: 20_000 })
        .toBe('done');

      // Comentario en el mismo hilo que el issue.
      const comment = peek.getByTestId('track-comment-input');
      await comment.click();
      await page.keyboard.type('Comentario desde la vista rápida');
      await peek.locator('.track-activity-composer button[type="submit"]').click();
      await expect(peek.getByTestId('track-peek-activity')).toContainText('Comentario desde la vista rápida', { timeout: 20_000 });

      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      const peekBox = await peek.boundingBox();
      expect(peekBox!.x + peekBox!.width).toBeLessThanOrEqual(vp.width + 0.5);
      await shot(page, `peek-full-edit-${vp.name}`);

      // Desde la descripción: el primer Esc sale del editor, el segundo cierra.
      await peek.getByTestId('track-peek-description').click();
      await page.keyboard.press('Escape');
      await expect(peek).toBeVisible();
      await expect(peek).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(peek).toBeHidden();

      // Abrir otra vez no entra solo a editar el título (el R de antes no queda pegado).
      await row.hover();
      await page.keyboard.press(' ');
      await expect(peek.getByTestId('track-peek-title')).toBeVisible({ timeout: 30_000 });
      await expect(peek.getByTestId('track-peek-title-input')).toHaveCount(0);
    });
  });
}

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

test('vista rápida editable en los cinco aspectos, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(300_000);
  const t = await ok<Team>(request.post('/api/track/projects', { data: { name: `Peek looks ${uid()}` } }));
  const issue = await ok<Issue>(request.post(`/api/track/projects/${t.id}/issues`, { data: { title: `Peek looks ${uid()}` } }));
  await ok(request.post(`/api/track/projects/${t.id}/issues`, { data: { title: 'Un hijo', parentId: issue.id } }));
  try {
    for (const look of LOOKS) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        const context = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        const page = await context.newPage();
        await page.goto(`/en/app/track/team/${t.slug.toUpperCase()}`);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const row = page.locator(`tr[data-issue-key="${issue.id}"]`);
        await expect(row).toBeVisible({ timeout: 30_000 });
        await row.hover();
        await page.keyboard.press(' ');
        const peek = page.getByTestId('track-peek');
        await expect(peek.getByTestId('track-peek-subissue-add')).toBeVisible({ timeout: 30_000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
        await info.attach(`peek-${look}-${theme}-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/peek-${look}-${theme}-${width}.png` });
        await context.close();
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
