import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { PHONE, settle } from './responsive-audit';

/**
 * Track › Search sin búsqueda muestra los issues vistos hace poco, el último primero (como "Recently viewed" de
 * Linear), también los abiertos en otro dispositivo. Se abren con clic o con J y Enter, "Clear" los saca, y al buscar
 * dejan de mostrarse. A 390 sin scroll lateral y con el botón de 40px; capturas en los cinco aspectos, claro y oscuro.
 * Workspace propio: la lista vive también en el servidor (por persona) y otros specs abren issues con el usuario demo.
 */

const EMAIL = ownWorkspace('track-recent');
test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

type Issue = { id: string; identifier: string; title: string };

async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Recent ${tag}` } }));
  const mk = (title: string) => ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${title} ${tag}` } }));
  return { tag, a: await mk('Rotate the signing keys'), b: await mk('Trim the onboarding email') };
}

const recent = (page: Page) => page.getByTestId('track-search-recent');
const hits = (page: Page) => recent(page).getByTestId('track-search-hit');

async function view(page: Page, issue: Issue) {
  await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByText(issue.title).first()).toBeVisible();
}

/** Vacía la lista de la persona (vive en el servidor). */
async function clearRecent(page: Page) {
  const res = await page.request.delete('/api/track/issues/recent');
  expect(res.ok(), await res.text()).toBe(true);
  await page.goto('/en/app/track/search', { waitUntil: 'networkidle' });
}

test.beforeEach(() => {
  test.slow();
});

test('los issues abiertos salen en Search, el último primero; se abren con teclado y Clear los saca', async ({ page }) => {
  const s = await seed(page.request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await clearRecent(page);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(recent(page)).toHaveCount(0);

  await view(page, s.a);
  await view(page, s.b);
  await page.goto('/en/app/track/search', { waitUntil: 'networkidle' });
  await expect(recent(page).getByRole('heading', { name: 'Recently viewed' })).toBeVisible();
  await expect(hits(page)).toHaveCount(2);
  await expect(hits(page).nth(0)).toContainText(s.b.title);
  await expect(hits(page).nth(0)).toContainText(s.b.identifier);
  await expect(hits(page).nth(1)).toContainText(s.a.title);
  await shot(page, 'track-recent-1280');

  // Volver a abrir el primero lo sube; no se repite. (El issue abre en su dirección con el identificador.)
  await hits(page).nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/app/track/issue/${s.a.identifier}/`));
  await page.goto('/en/app/track/search', { waitUntil: 'networkidle' });
  await expect(hits(page)).toHaveCount(2);
  await expect(hits(page).nth(0)).toContainText(s.a.title);

  // Flecha abajo desde el campo lleva al primero y Enter lo abre.
  await page.getByTestId('track-search-page').getByRole('searchbox').press('ArrowDown');
  await expect(hits(page).nth(0)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/app/track/issue/${s.a.identifier}/`));

  // Al buscar, los vistos dejan lugar a los resultados.
  await page.goto(`/en/app/track/search?q=${s.tag}`, { waitUntil: 'networkidle' });
  await expect(recent(page)).toHaveCount(0);
  await expect(page.getByTestId('track-search-results')).toBeVisible();

  // Clear los saca, y siguen fuera al recargar.
  await page.goto('/en/app/track/search', { waitUntil: 'networkidle' });
  await expect(hits(page)).toHaveCount(2);
  await page.getByTestId('track-search-recent-clear').focus();
  await page.keyboard.press('Enter');
  await expect(recent(page)).toHaveCount(0);
  // El botón se va con la lista: el foco vuelve al campo, no al body.
  await expect(page.getByTestId('track-search-input')).toBeFocused();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-search-hint')).toBeVisible();
  await expect(recent(page)).toHaveCount(0);
});

test('vistos hace poco a 390 sin scroll lateral, Clear de 40px y en los cinco aspectos', async ({ page }) => {
  const s = await seed(page.request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await clearRecent(page);
  await view(page, s.a);
  await view(page, s.b);
  for (const [size, label] of [
    [PHONE, '390'],
    [{ width: 1280, height: 800 }, '1280'],
  ] as const) {
    await page.setViewportSize(size);
    await page.goto('/en/app/track/search', { waitUntil: 'networkidle' });
    await expect(hits(page)).toHaveCount(2);
    await settle(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    expect((await page.getByTestId('track-search-recent-clear').boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect((await hits(page).first().boundingBox())!.height).toBeGreaterThanOrEqual(40);
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        await shot(page, `track-recent-${label}-${look}-${scheme}`);
      }
    }
    await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
    await page.emulateMedia({ colorScheme: 'light' });
  }
});

test('los vistos siguen a la persona a otro dispositivo, y Clear los borra en todos', async ({ page, browser }) => {
  const s = await seed(page.request);
  await page.setViewportSize({ width: 1280, height: 800 });
  await clearRecent(page);
  await view(page, s.a);
  await view(page, s.b);
  // Los abiertos se suben en tandas (no una escritura por issue): al salir del issue va lo pendiente.
  await page.goto('/en/app/track/search', { waitUntil: 'networkidle' });
  await expect(hits(page)).toHaveCount(2);

  // Otro navegador de la misma persona: sin nada en su localStorage, igual ve los dos, el último primero.
  const baseURL = test.info().project.use.baseURL!;
  const other = await browser.newContext({ baseURL, viewport: PHONE });
  try {
    await other.addCookies([{ name: 'zs_e2e_as', value: EMAIL, url: baseURL }]);
    const phone = await other.newPage();
    await phone.goto('/en/app/track/search', { waitUntil: 'networkidle' });
    expect(await phone.evaluate(() => Object.keys(window.localStorage).filter((k) => k.startsWith('zs.track.recent.')).length)).toBe(0);
    await expect(hits(phone)).toHaveCount(2);
    await expect(hits(phone).nth(0)).toContainText(s.b.identifier);
    await expect(hits(phone).nth(1)).toContainText(s.a.identifier);

    // Clear en el teléfono los borra también en la compu.
    const cleared = phone.waitForResponse((r) => r.url().includes('/api/track/issues/recent') && r.request().method() === 'DELETE');
    await phone.getByTestId('track-search-recent-clear').click();
    expect((await cleared).ok()).toBe(true);
    await expect(recent(phone)).toHaveCount(0);
  } finally {
    await other.close();
  }
  await page.goto('/en/app/track/search', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-search-hint')).toBeVisible();
  await expect(recent(page)).toHaveCount(0);
});
