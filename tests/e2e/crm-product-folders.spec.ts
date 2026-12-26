import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { waitForHydrated } from './helpers/hydration';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: carpetas del catálogo de productos (como las de HubSpot). Un admin
 * crea una carpeta (Esc cierra el formulario), la abre, crea un producto ahí
 * (el modal ya trae la carpeta), ve Todos y Sin carpeta con sus conteos, la
 * renombra (Esc cancela), suma productos a un deal desde el selector agrupado
 * por carpeta y la borra (el producto queda sin carpeta). Después el catálogo
 * con la carpeta abierta en los cinco aspectos a 390 (claro y oscuro
 * alternados) y a 1280 en oscuro, sin scroll lateral. Workspace propio; datos
 * inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

const navLink = (page: Page, key: string) => page.locator(`[data-testid="product-folder-link"][data-folder="${key}"]`);
const row = (page: Page, id: string) => page.locator(`[data-testid="product-row"][data-id="${id}"]`);

test('carpetas de productos: crear, abrir, crear adentro, Todos y Sin carpeta, renombrar, line items agrupados, borrar; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const email = `pfold-${tag}@crm-pfold-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Folders', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });

  // Un producto sin carpeta, de antes.
  const loose = await ok<{ id: string }>(ctx.request.post('/api/crm/products', { data: { name: `Setup ${tag}`, price: 50 } }));

  await page.goto('/en/app/crm/products', { waitUntil: 'domcontentloaded' });
  const newFolder = page.getByTestId('product-folder-new');
  await waitForHydrated(newFolder);
  await expect(navLink(page, 'all')).toHaveAttribute('aria-current', 'page');

  // Esc cierra el formulario de carpeta nueva y devuelve el foco al botón.
  await newFolder.click();
  await expect(page.getByTestId('product-folder-new-name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('product-folder-create')).toHaveCount(0);
  await expect(newFolder).toBeFocused();

  // Crear la carpeta la abre.
  await newFolder.click();
  await page.getByTestId('product-folder-new-name').fill(`Plans ${tag}`);
  const createdFolder = page.waitForResponse((r) => r.url().endsWith('/api/crm/product-folders') && r.request().method() === 'POST', { timeout: 90_000 });
  await page.getByTestId('product-folder-new-name').press('Enter');
  const folder = (await (await createdFolder).json()) as { id: string };
  await expect(page).toHaveURL(new RegExp(`folder=${folder.id}`), { timeout: 60_000 });
  await expect(navLink(page, folder.id)).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('product-folder-title')).toBeVisible();
  await expect(page.getByTestId('product-row')).toHaveCount(0);

  // Producto nuevo con la carpeta abierta: el modal la trae elegida.
  const create = page.getByTestId('crm-quick-product');
  await waitForHydrated(create);
  await create.click();
  await expect(page.getByTestId('product-folder')).toHaveValue(folder.id);
  await page.getByTestId('product-name').fill(`Pro ${tag}`);
  await page.getByTestId('product-price').fill('120');
  const createdProduct = page.waitForResponse((r) => r.url().endsWith('/api/crm/products') && r.request().method() === 'POST', { timeout: 90_000 });
  await page.getByTestId('product-price').press('Enter');
  const pro = (await (await createdProduct).json()) as { id: string; folder_id: string };
  expect(pro.folder_id).toBe(folder.id);
  await expect(row(page, pro.id)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('product-row')).toHaveCount(1);
  await expect(navLink(page, folder.id).getByTestId('product-folder-count')).toHaveText('1');

  // Todos: los dos, con la columna de carpeta.
  await navLink(page, 'all').click();
  await expect(navLink(page, 'all')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('product-row')).toHaveCount(2);
  await expect(row(page, pro.id).getByTestId('product-folder-cell')).toHaveAttribute('data-folder', folder.id);
  await expect(row(page, loose.id).getByTestId('product-folder-cell')).toHaveAttribute('data-folder', '');

  // Sin carpeta: solo el de antes.
  await navLink(page, 'none').click();
  await expect(navLink(page, 'none')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('product-row')).toHaveCount(1);
  await expect(row(page, loose.id)).toBeVisible();

  // Renombrar: Esc cancela; Enter guarda.
  await navLink(page, folder.id).click();
  await expect(navLink(page, folder.id)).toHaveAttribute('aria-current', 'page');
  const renameBtn = page.getByTestId('product-folder-rename');
  await renameBtn.click();
  await expect(page.getByTestId('product-folder-rename-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('product-folder-rename-input')).toHaveCount(0);
  await expect(renameBtn).toBeFocused();
  await renameBtn.click();
  await page.getByTestId('product-folder-rename-input').fill(`Plans 2027 ${tag}`);
  const renamed = page.waitForResponse((r) => r.url().endsWith('/api/crm/product-folders') && r.request().method() === 'PATCH');
  await page.getByTestId('product-folder-rename-input').press('Enter');
  expect((await renamed).ok()).toBe(true);
  await expect(page.getByTestId('product-folder-rename-input')).toHaveCount(0);
  await expect(navLink(page, folder.id)).toHaveAttribute('title', `Plans 2027 ${tag}`);

  // En el deal, el selector agrupa por carpeta: la carpeta y Sin carpeta.
  const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Folders ${tag}` } }));
  const stage = await ok<{ id: string }>(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Demo' } }));
  const deal = await ok<{ id: string }>(ctx.request.post('/api/crm/deals', { data: { name: `Deal ${tag}`, pipelineId: pipeline.id, stageId: stage.id } }));
  await page.goto(`/en/app/crm/deals/${deal.id}`, { waitUntil: 'domcontentloaded' });
  const add = page.getByTestId('li-add-product');
  await waitForHydrated(add);
  await expect(add.getByTestId('li-product-group')).toHaveCount(2);
  await expect(add.getByTestId('li-product-group').first().locator(`option[value="${pro.id}"]`)).toHaveCount(1);
  await expect(add.getByTestId('li-product-group').last().locator(`option[value="${loose.id}"]`)).toHaveCount(1);
  const added = page.waitForResponse((r) => r.url().endsWith(`/api/crm/deals/${deal.id}/line-items`) && r.request().method() === 'POST', { timeout: 90_000 });
  await add.selectOption(pro.id);
  expect((await added).status()).toBe(201);
  await expect(page.getByTestId('li-row')).toHaveCount(1, { timeout: 90_000 });

  // La carpeta en los cinco aspectos, antes de borrarla.
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  for (const { look, theme, phone } of combos) {
    const c = await contextFor(browser, baseURL!, email, phone, theme);
    try {
      await ok(c.request.put('/api/profile/look', { data: { look } }));
      const p = await c.newPage();
      p.on('pageerror', (e) => errors.push(`${look} pageerror ${e.message}`));
      await p.goto(`/en/app/crm/products?folder=${folder.id}`, { waitUntil: 'domcontentloaded' });
      await settle(p);
      await expect(p.locator('html')).toHaveAttribute('data-look', look);
      await expect(p.getByTestId('product-folder-bar')).toBeVisible();
      await check(p, `crm product folder ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
      await p.goto('/en/app/crm/products', { waitUntil: 'domcontentloaded' });
      await settle(p);
      await check(p, `crm products all ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await c.close();
    }
  }

  // Borrar: Esc cierra el diálogo; confirmar vuelve a Todos y el producto queda sin carpeta.
  await page.goto(`/en/app/crm/products?folder=${folder.id}`, { waitUntil: 'domcontentloaded' });
  const del = page.getByTestId('product-folder-delete');
  await waitForHydrated(del);
  await del.click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog')).toBeHidden();
  await del.click();
  const deleted = page.waitForResponse((r) => /\/api\/crm\/product-folders\?id=/.test(r.url()) && r.request().method() === 'DELETE');
  await page.getByTestId('confirm-dialog-confirm').click();
  expect((await deleted).status()).toBe(204);
  await expect(navLink(page, 'all')).toHaveAttribute('aria-current', 'page', { timeout: 60_000 });
  await expect(navLink(page, folder.id)).toHaveCount(0);
  await expect(page.getByTestId('product-row')).toHaveCount(2);
  // Sin carpetas en el workspace no hace falta la columna.
  await expect(page.getByTestId('product-folder-cell')).toHaveCount(0);
  await expect(navLink(page, 'none').getByTestId('product-folder-count')).toHaveText('2');

  await ctx.close();
  expect(errors, errors.join('\n')).toEqual([]);
});
