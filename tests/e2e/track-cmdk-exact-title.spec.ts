import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * ⌘K como Linear: buscar el título exacto de un issue lo muestra primero,
 * aunque haya más de 5 issues con esas palabras tocados después.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; identifier: string };

test.beforeEach(() => {
  test.slow();
});

for (const vp of [
  { name: '1280-light', width: 1280, height: 800, scheme: 'light' as const },
  { name: '390-dark', width: 390, height: 844, scheme: 'dark' as const },
]) {
  test(`⌘K: el título exacto va primero (${vp.name})`, async ({ page, request }) => {
    const word = `pera${uid()}`;
    const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Buscar ${uid()}` } }));
    const exact = await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Login ${word}` } }));
    for (let n = 0; n < 6; n++) {
      await ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Login ${word} falla ${n}` } }));
    }
    // El exacto es el más viejo: antes quedaba afuera de los 5 resultados.
    const db = e2eDb();
    try {
      await db.execute({ sql: "UPDATE track_issues SET updated_at = '2020-01-01 00:00:00' WHERE id = ?", args: [exact.id] });
    } finally {
      db.close();
    }

    await page.emulateMedia({ colorScheme: vp.scheme });
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`/en/app/track/team/${team.id}`, { waitUntil: 'networkidle' });
    await page.keyboard.press('ControlOrMeta+k');
    const dialog = page.getByRole('dialog', { name: 'Search' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox').fill(`login ${word}`);

    // Solo las filas de issues (el título va con L mayúscula; lo tipeado, en minúscula).
    const issues = dialog.getByRole('option').filter({ hasText: new RegExp(`Login ${word}`) });
    await expect(issues.first()).toContainText(exact.identifier);
    await expect(issues.first()).not.toContainText('falla');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-cmdk-exact-title-${vp.name}.png` });

    // Al tocarlo abre ese issue (en su link canónico, /app/track/issue/<ID>/<slug>).
    await issues.first().click();
    await expect(page).toHaveURL(new RegExp(`/app/track/issue/${exact.identifier}(/|$)`));
  });
}
