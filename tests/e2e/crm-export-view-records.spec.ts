import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * CRM: "Exportar la vista" desde el listado de leads y de un objeto propio, como en contactos: un menú con
 * CSV y Excel que cierra con Esc y con un clic afuera, y el archivo trae lo que muestra la vista (búsqueda y
 * orden) con los nombres en lugar de ids. A 1280 y a 390, sin scroll lateral. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

async function json<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

/** La CSV como filas de celdas (las de estos datos no llevan comas ni comillas). */
function csvRows(body: Buffer): string[][] {
  return body.toString('utf8').replace(/^﻿/, '').trim().split(/\r\n/).map((l) => l.split(','));
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

/** Abre el menú, comprueba que entra en la pantalla y que cierra con Esc y con un clic afuera. */
async function menuBehaves(page: Page, width: number) {
  const trigger = page.getByTestId('export-view');
  const menu = page.getByTestId('export-view-menu');
  await trigger.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveCount(2);
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  await noSideScroll(page);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 300);
  await expect(menu).toHaveCount(0);
}

async function seed(request: APIRequestContext) {
  const tag = uid();
  for (const name of [`Zeta ${tag}`, `Alpha ${tag}`, `Other lead ${uid()}`]) {
    await json(request.post('/api/crm/leads', { data: { name } }));
  }
  const obj = await json<{ id: string; slug: string }>(
    request.post('/api/crm/objects', { data: { singular: `Machine ${tag}`, plural: `Machines ${tag}`, primaryLabel: 'Serial' } }),
  );
  for (const name of [`S-${tag}-2`, `S-${tag}-1`, `X-${uid()}`]) {
    await json(request.post(`/api/crm/objects/${obj.id}/records`, { data: { name } }));
  }
  return { tag, obj };
}

for (const [name, viewport] of [
  ['1280', DESKTOP],
  ['390', PHONE],
] as const) {
  test.describe(`exportar la vista de leads y objetos propios a ${name}`, () => {
    test.use({ viewport });

    test('el menú baja la vista filtrada y ordenada', async ({ page, request }) => {
      test.setTimeout(180_000);
      const s = await seed(request);

      // Leads: búsqueda y orden por nombre.
      await page.goto(`/en/app/crm/leads?q=${s.tag}&sort=name`, { waitUntil: 'networkidle' });
      await menuBehaves(page, viewport.width);
      await page.getByTestId('export-view').click();
      const leadsHref = (await page.getByTestId('export-view-csv').getAttribute('href'))!;
      expect(leadsHref).toContain('entity=leads');
      const leads = csvRows(await (await request.get(leadsHref)).body());
      expect(leads.slice(1).map((r) => r[1])).toEqual([`Alpha ${s.tag}`, `Zeta ${s.tag}`]);
      const download = page.waitForEvent('download');
      await page.getByTestId('export-view-xlsx').click();
      expect((await download).suggestedFilename()).toMatch(/^crm-leads-.*\.xlsx$/);
      await expect(page.getByTestId('export-view-menu')).toHaveCount(0);
      await expect(page.getByTestId('export-view-notice')).toHaveCount(0);
      await noSideScroll(page);

      // Objeto propio: búsqueda y orden por nombre.
      await page.goto(`/en/app/crm/objects/${s.obj.slug}?q=S-${s.tag}&sort=name`, { waitUntil: 'networkidle' });
      await menuBehaves(page, viewport.width);
      await page.getByTestId('export-view').click();
      const objHref = (await page.getByTestId('export-view-csv').getAttribute('href'))!;
      const records = csvRows(await (await request.get(objHref)).body());
      expect(records[0][1]).toBe('Serial');
      expect(records.slice(1).map((r) => r[1])).toEqual([`S-${s.tag}-1`, `S-${s.tag}-2`]);
      await page.keyboard.press('Escape');
      await noSideScroll(page);
    });
  });
}
