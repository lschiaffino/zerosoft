import fs from 'fs';
import { expect, test, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';

/**
 * Docs › menú ••• de la página en una ventana baja: es largo (Presentar lo alargó una fila), así que no pasa del
 * borde de abajo de la ventana y se desplaza adentro. "Move to trash", el último, se alcanza y funciona. Antes
 * quedaba fuera de la pantalla y no se podía tocar. Escritorio claro y teléfono oscuro, en los cinco aspectos.
 * Workspace propio: el recorrido por aspectos cambia el de la cuenta.
 */
ownWorkspace('docs-page-menu-fit');

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-page-menu-fit-${name}.png` });
}

async function openMenu(page: Page) {
  await page.getByRole('button', { name: 'Page options' }).click();
  const menu = page.getByRole('menu', { name: 'Page options' });
  await expect(menu).toBeVisible();
  return menu;
}

/** El menú entero dentro de la ventana, y el último ítem se alcanza desplazando el menú. */
async function expectFits(page: Page) {
  const menu = page.getByRole('menu', { name: 'Page options' });
  const { bottom, inner, scrolls } = await menu.evaluate((el) => ({
    bottom: el.getBoundingClientRect().bottom,
    inner: window.innerHeight,
    scrolls: el.scrollHeight > el.clientHeight,
  }));
  expect(bottom, 'el menú no pasa del borde de abajo').toBeLessThanOrEqual(inner);
  expect(scrolls, 'a esta altura el menú se desplaza adentro').toBe(true);
  const trash = menu.getByRole('menuitem', { name: 'Move to trash' });
  await trash.scrollIntoViewIfNeeded();
  await expect(trash).toBeInViewport({ ratio: 1 });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

test('the page menu fits a short window and Move to trash is reachable', async ({ page, request }) => {
  test.setTimeout(240_000);
  const doc = await (await request.post('/api/docs/pages', { data: { title: `Menu fit ${uid()}` } })).json();

  // Escritorio bajo, claro: el menú se desplaza y "Move to trash" manda la página a la papelera.
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await openMenu(page);
  await expectFits(page);
  await shot(page, '1280-light');
  // Esc lo cierra.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: 'Page options' })).toBeHidden();

  // Teléfono oscuro, en los cinco aspectos.
  await page.setViewportSize({ width: 390, height: 640 });
  await page.emulateMedia({ colorScheme: 'dark' });
  try {
    for (const look of LOOKS) {
      await switchLook(page, look, request);
      await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await openMenu(page);
      await expectFits(page);
      await shot(page, `390-dark-${look}`);
      await page.keyboard.press('Escape');
    }
  } finally {
    await switchLook(page, 'current', request);
  }

  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  const menu = await openMenu(page);
  await menu.getByRole('menuitem', { name: 'Move to trash' }).click();
  await page.waitForURL(/\/en\/app\/docs$/);
  const archived = await (await request.get(`/api/docs/pages/${doc.id}`)).json();
  expect(archived.archived ?? archived.page?.archived).toBe(true);
});
