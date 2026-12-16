import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * CRM: export por mail de una vista grande (lib/crm-export-jobs.ts). Cuando "Exportar la vista" llega al
 * tope, el aviso ofrece mandar la vista entera por mail; el pedido se arma en segundo plano y queda en
 * CRM › Exports con su estado y la descarga. Llegar de verdad a 10.000 filas no entra en un e2e: el tope
 * de la descarga directa se simula interceptando sus headers; el pedido por mail y su archivo son reales.
 * A 1280 y a 390, claro y oscuro, sin scroll lateral. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };

async function seed(request: APIRequestContext) {
  const tag = uid();
  for (const first of ['Zoe', 'Ana', 'Mia']) {
    const res = await request.post('/api/crm/contacts', { data: { firstName: first, lastName: `Bulk${tag}`, email: `${first.toLowerCase()}-${tag}@example.test` } });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
  return tag;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

for (const [name, viewport, colorScheme] of [
  ['1280 claro', DESKTOP, 'light'],
  ['390 oscuro', PHONE, 'dark'],
] as const) {
  test.describe(`export por mail a ${name}`, () => {
    test.use({ viewport, colorScheme });

    test('el aviso del tope pide la vista entera por mail y CRM › Exports la deja bajar', async ({ page, request }) => {
      test.setTimeout(180_000);
      const tag = await seed(request);
      await page.goto(`/en/app/crm/contacts?q=Bulk${tag}&sort=name`, { waitUntil: 'networkidle' });

      // La descarga directa "pasa el tope": la vista dice tener 25.000 y el archivo trae 3.
      await page.route('**/api/crm/export?**', async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, headers: { ...res.headers(), 'x-export-total': '25000', 'x-export-count': '3', 'x-export-cap': '3' } });
      });
      await page.getByTestId('export-view').click();
      const download = page.waitForEvent('download');
      await page.getByTestId('export-view-csv').click();
      await download;
      const notice = page.getByTestId('export-view-notice');
      await expect(notice).toBeVisible();
      const mail = notice.getByTestId('export-view-mail');
      await expect(mail).toBeVisible();
      const box = (await notice.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      await noSideScroll(page);

      const posted = page.waitForResponse((r) => r.url().includes('/api/crm/export/jobs') && r.request().method() === 'POST');
      await mail.click();
      const job = ((await (await posted).json()) as { job: { id: string; status: string } }).job;
      expect(job.status).toBe('queued');
      const open = notice.getByTestId('export-view-jobs');
      await expect(open).toBeVisible();
      // Esc cierra el aviso; se vuelve a pedir para seguir el link.
      await page.keyboard.press('Escape');
      await expect(notice).toHaveCount(0);

      await page.goto(`/en/app/crm/exports?job=${job.id}`, { waitUntil: 'networkidle' });
      const row = page.locator(`[data-testid="crm-export-row"][data-job="${job.id}"]`);
      await expect(row).toHaveAttribute('aria-current', 'true');
      // Se arma en segundo plano y la página se refresca sola hasta que está listo.
      await expect(row).toHaveAttribute('data-status', 'done', { timeout: 60_000 });
      const link = row.getByTestId('crm-export-download');
      const href = (await link.getAttribute('href'))!;
      const file = await request.get(href);
      expect(file.ok()).toBeTruthy();
      const lines = (await file.body()).toString('utf8').replace(/^﻿/, '').trim().split(/\r\n/);
      expect(lines).toHaveLength(4);
      expect(lines.slice(1).map((l) => l.includes(`Bulk${tag}`))).toEqual([true, true, true]);
      const dl = page.waitForEvent('download');
      await link.click();
      expect((await dl).suggestedFilename()).toMatch(/^crm-contacts-.*\.csv$/);
      await noSideScroll(page);
    });
  });
}

test('Ajustes › Importar y exportar lleva a CRM › Exports; otro pedido inválido es 400', async ({ page, request }) => {
  const bad = await request.post('/api/crm/export/jobs', { data: { entity: 'activities', format: 'csv', list: '' } });
  expect(bad.status()).toBe(400);
  expect((await request.get('/api/crm/export/jobs/file?id=nope')).status()).toBe(404);
  await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('export-jobs-link').click();
  await page.waitForURL(/\/app\/crm\/exports/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});
