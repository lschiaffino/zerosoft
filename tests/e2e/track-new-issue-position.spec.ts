import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Track: dónde queda un issue nuevo en la lista de un team. El orden por
 * defecto es Manual (como el resto de las listas): el issue creado desde la
 * fila "+ New issue" del grupo queda abajo de todo en ese grupo, justo arriba
 * de la fila, y sigue ahí al recargar. El creado con C (composer) también va
 * abajo de su grupo, se trae a la vista y se marca un momento. En 1280 y 390.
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

for (const vp of [
  { name: 'desktop', width: 1280, height: 800, touch: false },
  { name: 'phone', width: 390, height: 844, touch: true },
]) {
  test.describe(`issue nuevo en la lista (${vp.width})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch });

    test('Manual por defecto: el nuevo queda abajo de su grupo, también al recargar y con el composer', async ({ page, request }) => {
      test.slow();
      const team = await ok<Team>(request.post('/api/track/projects', { data: { name: `Posición ${uid()}` } }));
      const first = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: 'Primero' } }));
      await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: 'Segundo' } }));

      await page.goto(`/en/app/track/team/${team.slug.toUpperCase()}`);
      const group = page.getByTestId('track-group').filter({ has: page.locator(`[data-issue-key="${first.id}"]`) });
      const titles = group.locator('tr[data-issue-row] .track-issue-title');
      // Sin orden manual todavía: por orden de alta, el más viejo arriba.
      await expect(titles).toHaveText(['Primero', 'Segundo'], { timeout: 30_000 });
      await expect(page.locator('[data-track-sort]').first()).toHaveAttribute('data-track-sort', 'manual');

      // Fila "+ New issue" del grupo: dos seguidos, cada uno abajo de todo.
      await group.locator('.track-quick-add-btn').click();
      const input = group.locator('.track-quick-add input');
      await expect(input).toBeFocused();
      await input.fill('Tercero');
      await input.press('Enter');
      await input.fill('Cuarto');
      await input.press('Enter');
      await expect(titles).toHaveText(['Primero', 'Segundo', 'Tercero', 'Cuarto']);
      await expect(input).toBeFocused();
      // El último queda pegado arriba de la fila de alta.
      const [last, add] = await Promise.all([group.locator('tr[data-issue-row]').last().boundingBox(), group.locator('.track-quick-add').boundingBox()]);
      expect(add!.y).toBeGreaterThanOrEqual(last!.y + last!.height - 1);
      await shot(page, `new-issue-position-${vp.name}-inline`);
      await input.press('Escape');

      // Recargar: el servidor ordena igual.
      await expect(page.locator('tr[data-issue-row].is-pending')).toHaveCount(0, { timeout: 60_000 });
      await page.reload();
      await expect(titles).toHaveText(['Primero', 'Segundo', 'Tercero', 'Cuarto'], { timeout: 30_000 });

      // Composer (C): también abajo de su grupo, traído a la vista y marcado.
      const composer = page.getByRole('dialog', { name: /New issue/ });
      await expect(async () => {
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press('c');
        await expect(composer).toBeVisible({ timeout: 1500 });
      }).toPass({ timeout: 15_000 });
      await page.keyboard.type('Quinto desde el composer');
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(composer).toBeHidden();
      await expect(titles).toHaveText(['Primero', 'Segundo', 'Tercero', 'Cuarto', 'Quinto desde el composer'], { timeout: 30_000 });
      const fifth = group.locator('tr[data-issue-row]').last();
      await expect(fifth).toHaveClass(/is-new/, { timeout: 30_000 });
      await expect(fifth).toBeInViewport();
      await shot(page, `new-issue-position-${vp.name}-composer`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    });
  });
}
