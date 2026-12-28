import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM, export para leer (como HubSpot): "Exportar la vista" abre un menú con
 * CSV y Excel; el archivo trae las columnas de la tabla en su orden (con el
 * Record ID primero), nombres en lugar de ids y una columna por propiedad
 * propia. El menú cierra con Esc (vuelve el foco al botón) y con un clic
 * afuera. Ajustes › Importar/Exportar ofrece Excel, CSV y JSON por objeto.
 * A 1280 en claro y oscuro, y el menú abierto en los cinco aspectos a 390.
 * Un workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({
    baseURL,
    viewport: phone ? PHONE : { width: 1280, height: 860 },
    acceptDownloads: true,
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

const csvRows = (body: Buffer) =>
  body
    .toString('utf8')
    .replace(/^﻿/, '')
    .trim()
    .split('\r\n')
    .map((l) => l.split(','));

/**
 * La auditoría mira solo lo que agrega este cambio: el menú de exportar, sus
 * ítems, el botón y los links de Ajustes (más el scroll lateral de la página).
 * El resto de la página (sidebar, barra) ya lo auditan sus propios specs.
 */
const ONLY_EXPORT = /^(?!hscroll page)(?!\w+ [^"]*(atl-menu|export-view|exp-|btn-small)).*/s;
/** A 1280, con mouse, el tamaño táctil y el zoom de iOS no aplican. */
const ONLY_EXPORT_DESKTOP = new RegExp(`^(tap|zoom) |${ONLY_EXPORT.source}`, 's');

async function shot(page: Page, name: string) {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

test('export view: menu with CSV and Excel, the columns of the table, names in place of ids; settings offers the three formats', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `export-readable-${tag}@crm-export-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Export readable', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(setup.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'tier', label: 'Tier', type: 'text' } }));
  const company = await ok<{ id: string }>(setup.request.post('/api/crm/companies', { data: { name: `Exportco ${tag}` } }));
  const contacts: string[] = [];
  for (let i = 0; i < 3; i++) {
    const c = await ok<{ id: string }>(
      setup.request.post('/api/crm/contacts', {
        data: { firstName: `Ex${i}`, lastName: tag, email: `ex${i}-${tag}@export.example`, companyId: company.id, custom: { tier: `T${i}` } },
      }),
    );
    contacts.push(c.id);
  }
  await setup.close();

  const errors: string[] = [];
  const watch = (page: Page) => {
    page.on('pageerror', (e) => errors.push(`${page.url()} pageerror ${e.message}`));
    page.on('response', (r) => {
      if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
    });
  };

  // 1280, claro y oscuro: el menú, Esc, clic afuera, y lo que baja.
  for (const theme of ['light', 'dark'] as const) {
    const ctx = await contextFor(browser, baseURL!, email, false, theme);
    try {
      const page = await ctx.newPage();
      watch(page);
      await page.goto(`/en/app/crm/contacts?q=${tag}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('.crm-table tbody tr')).toHaveCount(3);
      const trigger = page.getByTestId('export-view');
      const menu = page.getByTestId('export-view-menu');

      await trigger.click();
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('menuitem')).toHaveCount(2);
      await shot(page, `export-menu-1280-${theme}`);
      await check(page, `export menu 1280 ${theme}`, { ignore: ONLY_EXPORT_DESKTOP });
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect(menu).toBeVisible();
      await page.mouse.click(5, 400);
      await expect(menu).toHaveCount(0);

      // La CSV: las columnas de la tabla en su orden, más el Record ID primero; la empresa por nombre.
      await trigger.click();
      const csvHref = (await page.getByTestId('export-view-csv').getAttribute('href'))!;
      expect(csvHref).toContain('columns=');
      const visibleCols = await page.locator('.crm-table thead th[data-col]').count();
      const csv = await ctx.request.get(csvHref);
      expect(csv.ok()).toBe(true);
      const [header, ...rows] = csvRows(await csv.body());
      expect(header).toHaveLength(visibleCols + 1);
      expect(rows.map((r) => r[0]).sort()).toEqual([...contacts].sort());
      const flat = rows.flat();
      expect(flat).toContain(`Exportco ${tag}`);
      expect(flat).not.toContain(company.id);

      // Excel: baja un .xlsx por el menú y avisa nada (la vista no pasa el tope).
      const download = page.waitForEvent('download');
      await page.getByTestId('export-view-xlsx').click();
      expect((await download).suggestedFilename()).toMatch(/^crm-contacts-.*\.xlsx$/);
      await expect(menu).toHaveCount(0);
      await expect(page.getByTestId('export-view-notice')).toHaveCount(0);

      // Con una columna propia agregada desde la URL de la vista, sale con su valor.
      const withTier = new URL(csvHref, baseURL);
      withTier.searchParams.set('columns', `${withTier.searchParams.get('columns')},custom:tier`);
      const [tierHeader, ...tierRows] = csvRows(await (await ctx.request.get(withTier.toString())).body());
      expect(tierHeader).toHaveLength(visibleCols + 2);
      expect(tierRows.map((r) => r.at(-1)).sort()).toEqual(['T0', 'T1', 'T2']);

      // Ajustes: Excel, CSV y JSON por objeto; el Excel es un .xlsx de verdad.
      await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'domcontentloaded' });
      await settle(page);
      const row = page.getByTestId('export-contacts');
      await expect(row.getByTestId('export-xlsx')).toBeVisible();
      await expect(row.getByTestId('export-csv')).toBeVisible();
      await expect(row.getByTestId('export-json')).toBeVisible();
      const xlsx = await ctx.request.get((await row.getByTestId('export-xlsx').getAttribute('href'))!);
      expect(xlsx.headers()['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      expect((await xlsx.body()).subarray(0, 2).toString('latin1')).toBe('PK');
      await shot(page, `export-settings-1280-${theme}`);
      await check(page, `export settings 1280 ${theme}`, { ignore: ONLY_EXPORT_DESKTOP });
    } finally {
      await ctx.close();
    }
  }

  // 390, los cinco aspectos (claro y oscuro alternados): el menú abierto entra en pantalla.
  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 ? ('dark' as const) : ('light' as const);
    const ctx = await contextFor(browser, baseURL!, email, true, theme);
    try {
      await ok(ctx.request.put('/api/profile/look', { data: { look } }));
      const page = await ctx.newPage();
      watch(page);
      await page.goto(`/en/app/crm/contacts?q=${tag}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await page.getByTestId('export-view').click();
      const menu = page.getByTestId('export-view-menu');
      await expect(menu).toBeVisible();
      const box = (await menu.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
      for (const item of await menu.getByRole('menuitem').all()) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      await shot(page, `export-menu-390-${look}-${theme}`);
      await check(page, `export menu 390 ${look} ${theme}`, { tap: true, ignore: ONLY_EXPORT });
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
