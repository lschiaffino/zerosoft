import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

/**
 * Una vista guardada con un nombre largo (el campo acepta 100 caracteres): el botón
 * de la vista se corta con "…" y lleva el nombre entero en el title, Display sigue a
 * la vista y nada se corre de costado. "Guardar los cambios en “…”" baja de línea
 * dentro del menú. Antes el botón medía lo que el nombre entero: a 1280 la barra se
 * salía de la pantalla y a 390 el nombre arrancaba fuera del borde izquierdo. Linear
 * arregló lo mismo en noviembre (Guardar fuera de la pantalla con una vista larga).
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR;
// 100 caracteres justos, el máximo del campo.
const longName = () => `Customer escalations waiting on engineering review for the enterprise billing migration ${uid()}`.padEnd(100, 'x').slice(0, 100);

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function blur(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

async function filterBy(page: Page, value: string) {
  await blur(page);
  await page.keyboard.press('f');
  await page.getByTestId('track-filter-quick').fill(value);
  await page.keyboard.press('Enter');
}

/** Team con dos issues y una vista guardada (por el diálogo, a 1280) con un nombre de 100 caracteres. */
async function teamWithLongView(page: Page, request: APIRequestContext) {
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Long view ${uid()}` } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `High one ${uid()}`, priority: 'high' } }));
  await ok(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Low one ${uid()}`, priority: 'low' } }));
  const name = longName();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${team.id}`);
  await expect(page.locator('[data-issue-row]')).toHaveCount(2);
  await filterBy(page, 'high');
  await expect(page.locator('[data-issue-row]')).toHaveCount(1);
  await page.getByTestId('track-save-view').click();
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page).toHaveURL(/savedView=/);
  const viewId = new URL(page.url()).searchParams.get('savedView')!;
  return { teamId: team.id, viewId, name };
}

/** El botón de la vista entra en la pantalla y no empuja la página de costado; Display queda a la vista. */
async function expectTriggerFits(page: Page, name: string) {
  const trigger = page.getByTestId('track-saved-views');
  await expect(trigger).toHaveAttribute('title', name);
  await expect(trigger).toBeInViewport({ ratio: 1 });
  const m = await page.evaluate(() => {
    const b = document.querySelector<HTMLElement>('[data-testid="track-saved-views"]')!.getBoundingClientRect();
    const label = document.querySelector<HTMLElement>('.track-saved-views-label')!;
    return {
      left: Math.round(b.left),
      right: Math.round(b.right),
      width: Math.round(b.width),
      vw: window.innerWidth,
      clipped: label.scrollWidth > label.clientWidth,
      page: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(m.left, JSON.stringify(m)).toBeGreaterThanOrEqual(0);
  expect(m.right, JSON.stringify(m)).toBeLessThanOrEqual(m.vw);
  expect(m.width, JSON.stringify(m)).toBeLessThanOrEqual(240);
  // El nombre no entra entero: se corta (con "…" por CSS) en vez de estirar el botón.
  expect(m.clipped, JSON.stringify(m)).toBe(true);
  expect(m.page, JSON.stringify(m)).toBeLessThanOrEqual(0);
  await expect(page.getByTestId('track-display')).toBeInViewport();
}

/** Con cambios sin guardar: "Guardar los cambios en “…”" entra en el menú, y el menú no se corre de costado. */
async function expectMenuFits(page: Page) {
  await page.getByTestId('track-saved-views').click();
  const update = page.getByTestId('track-view-update');
  await expect(update).toBeVisible();
  const m = await page.evaluate(() => {
    const menu = document.querySelector<HTMLElement>('.track-saved-views-menu')!;
    const up = document.querySelector<HTMLElement>('[data-testid="track-view-update"]')!;
    const r = menu.getBoundingClientRect();
    return {
      menuOverflow: menu.scrollWidth - menu.clientWidth,
      updateOverflow: up.scrollWidth - up.clientWidth,
      left: Math.round(r.left),
      right: Math.round(r.right),
      vw: window.innerWidth,
      page: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(m.menuOverflow, JSON.stringify(m)).toBeLessThanOrEqual(0);
  expect(m.updateOverflow, JSON.stringify(m)).toBeLessThanOrEqual(0);
  expect(m.left, JSON.stringify(m)).toBeGreaterThanOrEqual(0);
  expect(m.right, JSON.stringify(m)).toBeLessThanOrEqual(m.vw);
  expect(m.page, JSON.stringify(m)).toBeLessThanOrEqual(0);
}

for (const vp of [
  { name: 'desktop-light', width: 1280, height: 800, scheme: 'light' as const },
  { name: 'mobile-dark', width: 390, height: 844, scheme: 'dark' as const },
]) {
  test(`Vista guardada con nombre largo: el botón se corta y nada se sale (${vp.name})`, async ({ page, request }) => {
    const { teamId, viewId, name } = await teamWithLongView(page, request);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.emulateMedia({ colorScheme: vp.scheme });
    await page.goto(`/en/app/track/team/${teamId}?savedView=${viewId}`);
    await expect(page.locator('[data-issue-row]')).toHaveCount(1);
    await expectTriggerFits(page, name);
    await shot(page, `saved-view-long-${vp.name}`);
    // Borrar el filtro deja la vista con cambios: aparece "Guardar los cambios en …".
    await page.locator('.track-filter-clear').click();
    await expect(page.locator('[data-issue-row]')).toHaveCount(2);
    await expectTriggerFits(page, name);
    await expectMenuFits(page);
    await shot(page, `saved-view-long-menu-${vp.name}`);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('track-view-update')).toBeHidden();
  });
}

test('Vista guardada con nombre largo: el botón entra en los cinco aspectos (390)', async ({ page, request }) => {
  // Cinco cargas de la página: más margen que el de un recorrido.
  test.slow();
  const { teamId, viewId, name } = await teamWithLongView(page, request);
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro']) {
      await switchLook(page, look);
      await page.goto(`/en/app/track/team/${teamId}?savedView=${viewId}`);
      await expect(page.locator('[data-issue-row]')).toHaveCount(1);
      await expectTriggerFits(page, name);
      await shot(page, `saved-view-long-390-${look}`);
    }
  } finally {
    await switchLook(page, 'current');
  }
});
