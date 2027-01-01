import fs from 'fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';

/**
 * Docs › breadcrumb: la "/" antes de una parte del camino abre las páginas que cuelgan de la parte
 * anterior (sus hermanas), con la actual marcada, y lleva a otra sin abrir el sidebar. Se cierra con
 * Esc (el foco vuelve a la "/") y con un clic afuera. Sin las de la papelera ni las subpáginas, y otro
 * workspace no ve nada. Workspace propio: el recorrido por aspectos cambia el de la cuenta.
 */

ownWorkspace('docs-breadcrumb-siblings');

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/docs-breadcrumb-siblings-${name}.png` });
}

async function create(request: APIRequestContext, title: string, parent?: string) {
  const res = await request.post('/api/docs/pages', { data: { title, ...(parent ? { parent_id: parent } : {}) } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

/** Wiki › Handbook (Alpha, Beta, Gamma; Beta tiene una subpágina; una cuarta en la papelera). */
async function tree(request: APIRequestContext) {
  const tag = uid();
  const wiki = await create(request, `Wiki ${tag}`);
  const handbook = await create(request, `Handbook ${tag}`, wiki);
  const alpha = await create(request, `Alpha ${tag}`, handbook);
  const beta = await create(request, `Beta ${tag}`, handbook);
  const gamma = await create(request, `Gamma ${tag}`, handbook);
  await create(request, `Beta child ${tag}`, beta);
  const trashed = await create(request, `Trashed ${tag}`, handbook);
  expect((await request.patch(`/api/docs/pages/${trashed}`, { data: { archived: true } })).ok()).toBeTruthy();
  return { tag, wiki, handbook, alpha, beta, gamma };
}

test('Docs: the breadcrumb "/" lists the pages next to this one and opens another', async ({ page, request }) => {
  const t = await tree(request);
  await page.goto(`/en/app/docs/${t.beta}`, { waitUntil: 'networkidle' });
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
  const sep = crumbs.getByRole('button', { name: `Pages in Handbook ${t.tag}` });
  await expect(sep).toHaveAttribute('aria-expanded', 'false');

  await sep.click();
  const menu = page.getByRole('menu', { name: `Pages in Handbook ${t.tag}` });
  await expect(menu).toBeVisible();
  // En el orden del sidebar, sin la de la papelera ni la subpágina de Beta.
  // Sin posición propia el sidebar las ordena por la última edición (lib/docs.ts): el orden se toma del API.
  const listed = (await (await request.get(`/api/docs/pages?parent=${t.handbook}`)).json()) as { rows: Array<{ id: string; title: string }> };
  const order = listed.rows.map((r) => r.title);
  // La que sigue a Beta en ese orden (↓ da la vuelta al final de la lista).
  const next = listed.rows[(order.indexOf(`Beta ${t.tag}`) + 1) % listed.rows.length];
  expect([...order].sort()).toEqual([`Alpha ${t.tag}`, `Beta ${t.tag}`, `Gamma ${t.tag}`]);
  await expect(menu.getByRole('menuitem')).toHaveText(order);
  const current = menu.getByRole('menuitem', { name: `Beta ${t.tag}` });
  await expect(current).toHaveAttribute('aria-current', 'page');
  await expect(current).toBeFocused();
  await expect(sep).toHaveAttribute('aria-expanded', 'true');
  await shot(page, 'open-1280-light');

  // Esc cierra y devuelve el foco a la "/".
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(sep).toBeFocused();

  // Un clic en la "/" abierta la cierra (no la vuelve a abrir); un clic afuera también.
  await sep.click();
  await expect(menu).toBeVisible();
  await sep.click();
  await expect(menu).toBeHidden();
  await sep.click();
  await expect(menu).toBeVisible();
  await page.locator('.docs-blocks').click({ position: { x: 10, y: 10 } });
  await expect(menu).toBeHidden();

  // Con el teclado: Enter abre, ↓ baja a la que sigue, Enter la abre.
  await sep.focus();
  await page.keyboard.press('Enter');
  await expect(current).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: next.title })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/app/docs/${next.id}$`));
  await expect(page.locator('.docs-breadcrumb-current')).toHaveText(next.title);

  // La "/" de más arriba lista lo que cuelga de Wiki: solo Handbook, marcada.
  await crumbs.getByRole('button', { name: `Pages in Wiki ${t.tag}` }).click();
  const upper = page.getByRole('menu', { name: `Pages in Wiki ${t.tag}` });
  await expect(upper.getByRole('menuitem')).toHaveText([`Handbook ${t.tag}`]);
  await expect(upper.getByRole('menuitem', { name: `Handbook ${t.tag}` })).toHaveAttribute('aria-current', 'page');
  await page.keyboard.press('Escape');

  // Una página de primer nivel no tiene "/".
  await page.goto(`/en/app/docs/${t.wiki}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('docs-breadcrumb-siblings')).toHaveCount(0);
});

test('Docs: another workspace gets no pages from the siblings list', async ({ playwright, request }) => {
  const t = await tree(request);
  const port = Number(process.env.E2E_PORT) || 3210;
  const email = `sib-other-${uid()}@own-e2e.test`;
  const other = await playwright.request.newContext({
    baseURL: `http://localhost:${port}`,
    storageState: { cookies: [{ name: 'zs_e2e_as', value: email, domain: 'localhost', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }], origins: [] },
  });
  try {
    const onboard = await other.post('/api/onboarding', { data: { kind: 'full', mode: 'personal', name: 'other', locale: 'en' } });
    expect(onboard.ok(), await onboard.text()).toBe(true);
    const res = await other.get(`/api/docs/pages?parent=${t.handbook}`);
    expect(res.ok()).toBe(true);
    expect(((await res.json()) as { rows: unknown[] }).rows).toEqual([]);
  } finally {
    await other.dispose();
  }
});

test('Docs: the siblings "/" and its menu fit at 390 in the five looks, light and dark', async ({ browser, request }) => {
  test.setTimeout(process.env.CI ? 150_000 : 600_000);
  const t = await tree(request);
  const baseURL = test.info().project.use.baseURL as string;
  const state = await request.storageState();
  const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: state });
  try {
    const page = await phone.newPage();
    for (const [i, look] of LOOKS.entries()) {
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await switchLook(page, look, phone.request);
        await page.goto(`/en/app/docs/${t.beta}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        // En el teléfono se ve solo la última parte: su "/" es la única, de 40px para el dedo.
        const sep = page.getByRole('button', { name: `Pages in Handbook ${t.tag}` });
        const box = await sep.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(40);
        expect(box!.height).toBeGreaterThanOrEqual(40);
        // El título de la página no queda apretado por la "/": entra entero (un título corto mide menos de 80px).
        const title = await page.locator('.docs-breadcrumb-current').evaluate((el) => ({ full: el.scrollWidth, shown: el.clientWidth }));
        expect(title.shown >= title.full - 1 || title.shown > 80, JSON.stringify(title)).toBe(true);
        await sep.tap();
        const menu = page.getByRole('menu', { name: `Pages in Handbook ${t.tag}` });
        await expect(menu.getByRole('menuitem')).toHaveCount(3);
        const m = await menu.boundingBox();
        expect(m!.x).toBeGreaterThanOrEqual(0);
        expect(m!.x + m!.width).toBeLessThanOrEqual(390);
        for (const it of await menu.getByRole('menuitem').all()) expect((await it.boundingBox())!.height).toBeGreaterThanOrEqual(40);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        if (i === 0 || scheme === 'dark') await shot(page, `${look}-${scheme}-390`);
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
      }
    }
    // Un toque en Alpha lleva a Alpha.
    await page.getByRole('button', { name: `Pages in Handbook ${t.tag}` }).tap();
    await page.getByRole('menuitem', { name: `Alpha ${t.tag}` }).tap();
    await expect(page).toHaveURL(new RegExp(`/app/docs/${t.alpha}$`));
    await switchLook(page, 'current', phone.request);
  } finally {
    await phone.close();
  }
});
