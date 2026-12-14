import fs from 'node:fs';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Ajustes › Importar y exportar: leads, productos, cotizaciones y cada objeto propio bajan en CSV o
 * Excel para leer. Workspace propio: lo que trae el archivo no depende de otros archivos.
 */
ownWorkspace('crm-export-records');
test.describe.configure({ timeout: 150_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };

test('exportar leads, productos, cotizaciones y un objeto propio desde Ajustes', async ({ page, request }) => {
  const tag = uid();
  expect((await request.post('/api/crm/products', { data: { name: `Export product ${tag}`, price: 99, currency: 'USD', recurring: 'monthly' } })).status()).toBe(201);
  expect((await request.post('/api/crm/leads', { data: { name: `Export lead ${tag}`, source: 'referral' } })).status()).toBe(201);
  const objRes = await request.post('/api/crm/objects', { data: { singular: `Vehicle ${tag}`, plural: `Vehicles ${tag}`, primaryLabel: 'Plate' } });
  expect(objRes.status()).toBe(201);
  const obj = (await objRes.json()) as { id: string; slug: string };
  expect((await request.post(`/api/crm/objects/${obj.id}/records`, { data: { name: `PL-${tag}` } })).status()).toBe(201);

  await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
  for (const id of ['export-leads', 'export-products', 'export-quotes', `export-obj-${obj.slug}`]) {
    await expect(page.getByTestId(id), id).toBeVisible(NAV);
    await expect(page.getByTestId(id).getByTestId('export-csv')).toHaveAttribute('href', /\/api\/crm\/export\?entity=/);
  }

  // Productos en CSV: nombre, precio y frecuencia de cobro legibles.
  const products = page.getByTestId('export-products');
  const [csv] = await Promise.all([page.waitForEvent('download'), products.getByTestId('export-csv').click()]);
  expect(csv.suggestedFilename()).toMatch(/^crm-products-.*\.csv$/);
  const text = fs.readFileSync((await csv.path())!, 'utf8');
  expect(text).toContain(`Export product ${tag}`);
  expect(text).toContain('Monthly');

  // Leads en Excel.
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-leads').getByTestId('export-xlsx').click()]);
  expect(xlsx.suggestedFilename()).toMatch(/^crm-leads-.*\.xlsx$/);

  // El objeto propio: su archivo lleva el slug y trae el registro.
  const [objCsv] = await Promise.all([page.waitForEvent('download'), page.getByTestId(`export-obj-${obj.slug}`).getByTestId('export-csv').click()]);
  expect(objCsv.suggestedFilename()).toContain(`crm-${obj.slug}-`);
  expect(fs.readFileSync((await objCsv.path())!, 'utf8')).toContain(`PL-${tag}`);

  // En 390 la lista de exports entra sin scroll lateral.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('export-products')).toBeVisible(NAV);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

const LOOKS = (process.env.EXPORT_RECORDS_LOOKS?.split(',') ?? ['current', 'lines', 'classic', 'liquid', 'retro']) as Array<'current' | 'lines' | 'classic' | 'liquid' | 'retro'>;
/** Capturas para revisar a mano (una carpeta fuera del repo); vacío = no se guardan. */
const SHOTS = process.env.EXPORT_RECORDS_SHOTS || '';

async function setLook(request: APIRequestContext, look: (typeof LOOKS)[number]) {
  const res = await request.put('/api/profile/look', { data: { look } });
  expect(res.ok(), await res.text()).toBe(true);
}

test('la lista de exports en los cinco aspectos, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request, storageState }) => {
  test.setTimeout(420_000);
  try {
    for (const look of LOOKS) {
      await setLook(request, look);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        const context = await browser.newContext({ baseURL, storageState: storageState as never });
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        const page = await context.newPage();
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const row = page.getByTestId('export-quotes');
        await expect(row).toBeVisible(NAV);
        // Los botones entran en la fila y la fila en la pantalla.
        const [box, csv] = await Promise.all([row.boundingBox(), row.getByTestId('export-csv').boundingBox()]);
        expect(csv!.x + csv!.width).toBeLessThanOrEqual(box!.x + box!.width + 0.5);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        if (SHOTS) {
          await row.scrollIntoViewIfNeeded();
          await page.locator('.exp').screenshot({ path: `${SHOTS}/export-${look}-${theme}-${width}.png` });
        }
        await context.close();
      }
    }
  } finally {
    await setLook(request, 'current');
  }
});
