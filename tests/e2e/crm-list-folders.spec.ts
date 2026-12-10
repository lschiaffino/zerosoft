import fs from 'fs';
import path from 'path';
import { expect as baseExpect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * CRM: carpetas de listas (como en HubSpot). En la página de Listas: crear
 * una carpeta, mover dos listas seleccionadas, abrirla, renombrarla, sacar
 * una lista con el botón de la fila, crear otra carpeta al mover y borrar una
 * carpeta (sus listas quedan sin carpeta). Esc cierra el diálogo de mover y
 * el renombre. A 1280 y 390, y un recorrido por los cinco aspectos (claro a
 * 1280, oscuro a 390) sin scroll lateral. Cada prueba usa una cuenta propia.
 * Se busca por rol, testid o atributo; los nombres de carpetas y listas son
 * datos de la prueba. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const ALL_LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** E2E_LOOKS=retro,liquid recorre solo esos; por defecto, los cinco. */
const LOOKS = ALL_LOOKS.filter((l) => !process.env.E2E_LOOKS || process.env.E2E_LOOKS.split(',').includes(l));
test.describe.configure({ timeout: 240_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function shot(page: Page, info: TestInfo, name: string, el?: Locator) {
  // Que terminen las animaciones (el diálogo entra con una) antes de la captura.
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const body = el ? await el.screenshot() : await page.screenshot();
  await info.attach(name, { body, contentType: 'image/png' });
  const dir = process.env.E2E_SHOT_DIR;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function ok<T>(p: Promise<import('@playwright/test').APIResponse>, status = 200): Promise<T> {
  const res = await p;
  expect(res.status(), await res.text()).toBe(status);
  return (await res.json()) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Cuenta nueva, ya onboardeada y sin tours: su propio workspace. */
async function person(browser: Browser, opts: { width?: number } = {}) {
  const baseURL = test.info().project.use.baseURL as string;
  const email = `list-folders-${uid()}@crm-list-folders-e2e.io`;
  const ctx: BrowserContext = await browser.newContext({ baseURL, viewport: { width: opts.width ?? 1280, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.request.get('/api/notes');
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  await sql("UPDATE users SET onboarded_at = datetime('now'), name = 'Folder Owner' WHERE id = ?", [id]);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page, request: ctx.request, errors };
}

async function seedLists(request: APIRequestContext, names: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of names) out[name] = (await ok<{ id: string }>(request.post('/api/crm/lists', { data: { name, kind: 'static' } }), 201)).id;
  return out;
}

const row = (page: Page, id: string) => page.locator(`[data-testid="list-row"][data-list-id="${id}"]`);
const navLink = (page: Page, key: string) => page.getByTestId('list-folders-nav').locator(`[data-testid="list-folder-link"][data-folder="${key}"]`);
const folderCell = (page: Page, id: string) => row(page, id).getByTestId('list-row-folder');

/** Espera la respuesta de la API que dispara la acción. */
async function waitApi(page: Page, action: () => Promise<unknown>, url: RegExp, method: string) {
  const done = page.waitForResponse((r) => url.test(r.url()) && r.request().method() === method);
  await action();
  const res = await done;
  expect(res.ok(), `${method} ${res.url()} → ${res.status()}`).toBe(true);
  return res;
}

for (const width of [1280, 390] as const) {
  test(`carpetas de listas: crear, mover, abrir, renombrar y borrar (${width})`, async ({ browser }) => {
    test.setTimeout(480_000);
    const { ctx, page, request, errors } = await person(browser, { width });
    try {
      const lists = await seedLists(request, ['Webinar leads', 'Trade show', 'Newsletter']);
      await page.goto('/en/app/crm/lists', { waitUntil: 'networkidle' });
      await expect(row(page, lists['Newsletter'])).toBeVisible();
      await expect(navLink(page, 'all').getByTestId('list-folder-count')).toHaveText('3');
      await expect(navLink(page, 'all')).toHaveAttribute('aria-current', 'page');

      // Carpeta nueva: Esc cancela y el foco vuelve al botón; Enter crea.
      await page.getByTestId('list-folder-new').click();
      await page.getByTestId('list-folder-new-name').fill('Draft');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('list-folder-new-name')).toHaveCount(0);
      await expect(page.getByTestId('list-folder-new')).toBeFocused();
      await page.getByTestId('list-folder-new').click();
      await page.getByTestId('list-folder-new-name').fill('Events');
      const created = await waitApi(page, () => page.keyboard.press('Enter'), /\/api\/crm\/list-folders$/, 'POST');
      const events = ((await created.json()) as { id: string }).id;
      await expect(navLink(page, events)).toBeVisible();
      await expect(navLink(page, events).getByTestId('list-folder-count')).toHaveText('0');

      // Seleccionar dos y moverlas a Events desde la barra.
      await row(page, lists['Webinar leads']).getByTestId('list-row-check').check();
      await row(page, lists['Trade show']).getByTestId('list-row-check').check();
      const bar = page.getByTestId('lists-bulk-bar');
      await expect(bar).toBeVisible();
      await bar.getByTestId('lists-bulk-move').click();
      const dialog = page.getByTestId('list-move-dialog');
      await expect(dialog).toBeVisible();
      // Esc cierra sin mover.
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await bar.getByTestId('lists-bulk-move').click();
      await expect(dialog).toBeVisible();
      await waitApi(page, () => dialog.getByTestId('list-move-folders').getByRole('button', { name: 'Events' }).click(), /\/api\/crm\/lists$/, 'PATCH');
      await expect(dialog).toBeHidden();
      await expect(page.getByTestId('list-folder-notice')).toBeVisible();
      await expect(bar).toBeHidden();
      await expect(folderCell(page, lists['Webinar leads'])).toHaveAttribute('data-folder', events);
      await expect(folderCell(page, lists['Trade show'])).toHaveAttribute('data-folder', events);
      await expect(folderCell(page, lists['Newsletter'])).toHaveAttribute('data-folder', '');
      await expect(navLink(page, events).getByTestId('list-folder-count')).toHaveText('2');
      await expect(navLink(page, 'none').getByTestId('list-folder-count')).toHaveText('1');
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);

      // Abrir la carpeta: solo sus dos listas y la URL la recuerda.
      await navLink(page, events).click();
      await expect(navLink(page, events)).toHaveAttribute('aria-current', 'page');
      await expect(page).toHaveURL(new RegExp(`folder=${events}`));
      await expect(page.getByTestId('list-row')).toHaveCount(2);
      await expect(row(page, lists['Newsletter'])).toHaveCount(0);

      // Renombrar: Esc cancela; Enter guarda.
      await page.getByTestId('list-folder-rename').click();
      await page.getByTestId('list-folder-rename-input').fill('Nope');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('list-folder-rename-input')).toHaveCount(0);
      await expect(page.getByTestId('list-folder-title')).toContainText('Events');
      await page.getByTestId('list-folder-rename').click();
      await page.getByTestId('list-folder-rename-input').fill('Events 2027');
      await waitApi(page, () => page.keyboard.press('Enter'), /\/api\/crm\/list-folders$/, 'PATCH');
      await expect(page.getByTestId('list-folder-title')).toContainText('Events 2027');
      await expect(navLink(page, events)).toContainText('Events 2027');

      // Recargar: sigue en la carpeta (viene de la URL y del server).
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByTestId('list-row')).toHaveCount(2);

      // Sacar una con el botón de la fila (a "Sin carpeta").
      await row(page, lists['Trade show']).getByTestId('list-row-move').click();
      await expect(dialog).toBeVisible();
      await waitApi(page, () => dialog.getByTestId('list-move-none').click(), /\/api\/crm\/lists$/, 'PATCH');
      await expect(page.getByTestId('list-row')).toHaveCount(1);
      await expect(navLink(page, 'none').getByTestId('list-folder-count')).toHaveText('2');

      // La ficha de la lista muestra su carpeta y "volver" abre esa carpeta.
      // El clic puede caer durante el refresh que sigue a mover (y next dev compila la ficha la primera vez): se reintenta.
      await expect(async () => {
        if (!page.url().includes(`/app/crm/lists/${lists['Webinar leads']}`)) await row(page, lists['Webinar leads']).getByRole('link').click();
        await expect(page.getByTestId('list-detail-folder')).toBeVisible({ timeout: 15_000 });
      }).toPass({ timeout: 120_000 });
      await page.getByTestId('list-detail-folder').click();
      await expect(page).toHaveURL(new RegExp(`/app/crm/lists\\?folder=${events}`));
      await expect(page.getByTestId('list-row')).toHaveCount(1);

      // Todas → mover Newsletter a una carpeta nueva creada desde el diálogo.
      await navLink(page, 'all').click();
      await row(page, lists['Newsletter']).getByTestId('list-row-move').click();
      await expect(dialog).toBeVisible();
      await dialog.getByTestId('list-move-new-folder').click();
      await dialog.getByTestId('list-move-new-name').fill('Partners');
      await waitApi(page, () => dialog.getByTestId('list-move-new-save').click(), /\/api\/crm\/lists$/, 'PATCH');
      await expect(dialog).toBeHidden();
      const partnersId = await folderCell(page, lists['Newsletter']).getAttribute('data-folder');
      expect(partnersId).toBeTruthy();
      await expect(navLink(page, partnersId!)).toBeVisible();

      // Borrar Events 2027: confirmación; su lista queda sin carpeta y vuelve a Todas.
      await navLink(page, events).click();
      await page.getByTestId('list-folder-delete').click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('alertdialog')).toBeHidden();
      await page.getByTestId('list-folder-delete').click();
      await waitApi(page, () => page.getByTestId('confirm-dialog-confirm').click(), /\/api\/crm\/list-folders\?id=/, 'DELETE');
      await expect(navLink(page, events)).toHaveCount(0);
      await expect(navLink(page, 'all')).toHaveAttribute('aria-current', 'page');
      await expect(page.getByTestId('list-row')).toHaveCount(3);
      await expect(folderCell(page, lists['Webinar leads'])).toHaveAttribute('data-folder', '');
      expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
}

test('carpetas de listas en los cinco aspectos, claro y oscuro, sin scroll lateral', async ({ browser }, info) => {
  test.setTimeout(600_000);
  const { ctx, page, request, errors } = await person(browser);
  try {
    const lists = await seedLists(request, ['Customers in the Pacific Northwest region with renewals this quarter', 'Event follow-up', 'Beta testers']);
    const folder = await ok<{ id: string }>(request.post('/api/crm/list-folders', { data: { name: 'Marketing campaigns for the second half of the year' } }), 201);
    await ok(request.post('/api/crm/list-folders', { data: { name: 'Sales' } }), 201);
    await ok(request.patch('/api/crm/lists', { data: { ids: Object.values(lists).slice(0, 2), folderId: folder.id } }));
    const baseURL = test.info().project.use.baseURL as string;
    for (const look of LOOKS) {
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        await ok(request.put('/api/profile/look', { data: { look } }));
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: 900 });

        await page.goto('/en/app/crm/lists', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await expect(page.getByTestId('list-row')).toHaveCount(3);
        await row(page, lists['Beta testers']).getByTestId('list-row-check').check();
        await expect(page.getByTestId('lists-bulk-bar')).toBeVisible();
        expect(await sideScroll(page)).toBeLessThanOrEqual(0);
        await shot(page, info, `list-folders-all-${look}-${theme}-${width}`);

        await page.getByTestId('lists-bulk-bar').getByTestId('lists-bulk-move').click();
        await expect(page.getByTestId('list-move-dialog')).toBeVisible();
        await shot(page, info, `list-folders-move-${look}-${theme}-${width}`);
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('list-move-dialog')).toBeHidden();

        await navLink(page, folder.id).click();
        await expect(page.getByTestId('list-row')).toHaveCount(2);
        expect(await sideScroll(page)).toBeLessThanOrEqual(0);
        await shot(page, info, `list-folders-open-${look}-${theme}-${width}`);
      }
    }
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
