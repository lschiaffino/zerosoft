import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * ⌘K en Track, sin tipear, muestra arriba los issues vistos hace poco (en cualquier dispositivo), el último primero (como el
 * menú de comandos de Linear). Enter abre el primero; al tipear dejan de mostrarse. 1280 claro y 390 oscuro.
 * La lista vive en el servidor, por persona: workspace propio (otros specs abren issues con el usuario demo), en serie,
 * y se vacía con DELETE al empezar.
 */

ownWorkspace('track-cmdk-recent');
test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; identifier: string; title: string };

async function view(page: Page, issue: Issue) {
  await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByText(issue.title).first()).toBeVisible();
}

test.beforeEach(() => {
  test.slow();
});

for (const vp of [
  { name: '1280-light', width: 1280, height: 800, scheme: 'light' as const },
  { name: '390-dark', width: 390, height: 844, scheme: 'dark' as const },
]) {
  test(`⌘K en Track: los vistos hace poco van arriba (${vp.name})`, async ({ page }) => {
    const request = page.request;
    const cleared = await request.delete('/api/track/issues/recent');
    expect(cleared.ok(), await cleared.text()).toBe(true);
    const tag = uid();
    const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Recientes ${tag}` } }));
    const mk = (title: string) => ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${title} ${tag}` } }));
    const a = await mk('Rotate the signing keys');
    const b = await mk('Trim the onboarding email');

    await page.emulateMedia({ colorScheme: vp.scheme });
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto(`/en/app/track/team/${team.id}`, { waitUntil: 'networkidle' });

    // Sin vistos: la paleta de siempre, sin el grupo.
    await page.keyboard.press('ControlOrMeta+k');
    const dialog = page.getByRole('dialog', { name: 'Search' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('option', { name: /New issue/ }).first()).toBeVisible();
    await expect(dialog.getByText('Recent issues', { exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');

    await view(page, a);
    await view(page, b);
    await page.goto(`/en/app/track/team/${team.id}`, { waitUntil: 'networkidle' });
    await page.keyboard.press('ControlOrMeta+k');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Recent issues', { exact: true })).toBeVisible();
    const options = dialog.getByRole('option');
    await expect(options.nth(0)).toContainText(b.title);
    await expect(options.nth(0)).toContainText(b.identifier);
    await expect(options.nth(1)).toContainText(a.title);
    const noSideScroll = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(noSideScroll).toBe(true);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-cmdk-recent-${vp.name}.png` });

    // Al tipear, los vistos dejan de mostrarse (salen los resultados de la búsqueda).
    await dialog.getByRole('combobox').fill(`zzz${tag}`);
    await expect(dialog.getByText('Recent issues', { exact: true })).toHaveCount(0);

    // Sin tipear otra vez, Enter abre el último visto.
    await dialog.getByRole('combobox').fill('');
    await expect(options.nth(0)).toContainText(b.title);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/app/track/issue/${b.identifier}(/|$)`));
  });
}
