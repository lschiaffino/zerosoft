import fs from 'node:fs';
import { expect, test } from '@playwright/test';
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
  await page.goto('/en/app/crm/settings?tab=import');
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
