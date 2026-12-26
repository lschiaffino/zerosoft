import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: los listados de contactos, empresas y deals abren con las columnas de HubSpot, en
 * su orden, cuando nadie eligió otras (fila `default-columns` de content/feature-parity/crm.ts).
 * Después, la pasada visual: los tres listados en los cinco aspectos, claro y oscuro, a 1280
 * y 390, sin scroll lateral ni cortes, con "Editar columnas" y el menú de la columna que
 * cierran con Esc y con un clic afuera. Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// Capturas: LOOKS_SHOTS local; en CI quedan en test-results (artefacto del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/default-columns-shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

const LISTS = [
  { entity: 'contacts', path: '/en/app/crm/contacts', cols: ['name', 'email', 'phone', 'owner', 'company', 'lastActivity', 'leadStatus', 'created'] },
  { entity: 'companies', path: '/en/app/crm/companies', cols: ['name', 'owner', 'created', 'phone', 'lastActivity', 'location', 'industry'] },
  { entity: 'deals', path: '/en/app/crm/deals?view=table', cols: ['name', 'stage', 'closeDate', 'owner', 'amount'] },
] as const;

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

const headerIds = (page: Page) => page.locator('.crm-table thead th[data-col]').evaluateAll((ths) => ths.map((th) => th.getAttribute('data-col')));

/** Abre "Editar columnas". Un clic antes de que la página hidrate no abre nada: se repite hasta que el diálogo está. */
async function openEditColumns(page: Page) {
  const dialog = page.getByTestId('edit-columns-dialog');
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.getByTestId('edit-columns-btn').click();
    await expect(dialog).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  return dialog;
}

/** Workspace con un contacto, una empresa y un deal con nombres largos, para que se note si algo se corta. */
async function seed(browser: Browser, baseURL: string, email: string, tag: string) {
  const setup = await contextFor(browser, baseURL, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Columns', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const company = await ok<{ id: string }>(
    setup.request.post('/api/crm/companies', {
      data: { name: `Northwind Logistics International Holdings ${tag}`, industry: 'Transportation and logistics', phone: '+1 202 555 0147', city: 'San Francisco', country: 'United States' },
    }),
  );
  await ok(
    setup.request.post('/api/crm/contacts', {
      data: { firstName: 'Maximiliana', lastName: `Montenegro-Etchegaray ${tag}`, email: `maximiliana.montenegro-${tag}@northwind-logistics.example`, phone: '+1 202 555 0148', leadStatus: 'connected', companyId: company.id },
    }),
  );
  await ok(setup.request.post('/api/crm/contacts', { data: { firstName: 'Bo', lastName: tag, email: `bo-${tag}@b.example` } }));
  const pipeline = await ok<{ id: string }>(setup.request.post('/api/crm/pipelines', { data: { name: `Columns ${tag}` } }));
  const stage = await ok<{ id: string }>(setup.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Proposal' } }));
  await ok(
    setup.request.post('/api/crm/deals', {
      data: { name: `Annual platform renewal with premium support ${tag}`, pipelineId: pipeline.id, stageId: stage.id, amount: 184500, closeDate: '2027-03-31', companyId: company.id },
    }),
  );
  await setup.close();
}

test('the three lists open with the HubSpot columns, in order', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `defcols-${tag}@crm-defcols-e2e.test`;
  await seed(browser, baseURL!, email, tag);
  const c = await contextFor(browser, baseURL!, email, false, 'light');
  const page = await c.newPage();
  for (const list of LISTS) {
    await page.goto(list.path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.crm-table tbody tr').first()).toBeVisible({ timeout: 90_000 });
    expect(await headerIds(page), list.entity).toEqual([...list.cols]);
    // La primera fija, como en HubSpot, en contactos y empresas.
    if (list.entity !== 'deals') await expect(page.locator('.crm-table')).toHaveClass(/is-frozen/);
  }

  // Lo que se sacó de las de siempre sigue a mano en "Editar columnas", y "Restablecer" vuelve a las de HubSpot.
  await page.goto('/en/app/crm/contacts', { waitUntil: 'domcontentloaded' });
  const dialog = await openEditColumns(page);
  for (const id of ['lifecycle', 'tags']) await expect(dialog.getByTestId(`edit-columns-option-${id}`)).not.toBeChecked();
  await dialog.getByTestId('edit-columns-option-lifecycle').check();
  await dialog.getByTestId('edit-columns-apply').click();
  await expect(page.locator('.crm-table thead th[data-col="lifecycle"]')).toBeVisible();
  // Lo elegido queda en este navegador: recargar sin params lo conserva.
  await page.goto('/en/app/crm/contacts', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.crm-table thead th[data-col="lifecycle"]')).toBeVisible({ timeout: 60_000 });
  await (await openEditColumns(page)).getByTestId('edit-columns-reset').click();
  await expect.poll(() => headerIds(page)).toEqual([...LISTS[0].cols]);
  await c.close();
});

// Un test por aspecto: si uno falla se sabe cuál, y cada uno arranca con su workspace.
for (const look of LOOKS) test(`lists with the default columns in the ${look} look, light and dark, 1280 and 390`, async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `defcols-${look}-${tag}@crm-defcols-e2e.test`;
  await seed(browser, baseURL!, email, tag);

  for (const theme of ['light', 'dark'] as const) {
    for (const phone of [false, true]) {
      const c = await contextFor(browser, baseURL!, email, phone, theme);
      await ok(c.request.put('/api/profile/look', { data: { look } }));
      const p = await c.newPage();
      for (const list of LISTS) {
        const label = `${list.entity} ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(list.path, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        await expect(p.locator('.crm-table tbody tr').first()).toBeVisible({ timeout: 90_000 });
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(sw, `${label}: scroll lateral`).toBeLessThanOrEqual(cw + 1);
        if (!phone) {
          const [tsw, tcw] = await p.getByTestId('table-scroll').evaluate((el) => [el.scrollWidth, el.clientWidth]);
          // Con datos largos la tabla puede ser más ancha que la página (como en HubSpot): entonces se
          // desplaza adentro, con el nombre fijo, y el borde derecho avisa que hay más columnas.
          if (tsw > tcw + 1) await expect(p.locator('.table-scroll').first(), `${label}: sin aviso de más columnas`).toHaveAttribute('data-more-right', 'true');
          // Ningún encabezado cortado.
          const cut = await p.locator('.crm-table thead th[data-col]').evaluateAll((ths) =>
            ths.filter((th) => {
              const text = th.querySelector<HTMLElement>('.th-label, .th-sort') ?? (th as HTMLElement);
              return text.scrollWidth > text.clientWidth + 1;
            }).map((th) => th.getAttribute('data-col')),
          );
          expect(cut, `${label}: encabezados cortados`).toEqual([]);
        }
        if (SHOTS) await p.screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
      }

      // Overlays del listado de contactos: "Editar columnas" cierra con Esc; el menú de la columna con un clic afuera.
      await p.goto(LISTS[0].path, { waitUntil: 'domcontentloaded' });
      await expect(p.locator('.crm-table tbody tr').first()).toBeVisible({ timeout: 90_000 });
      const dialog = await openEditColumns(p);
      await check(p, `edit columns ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/edit-columns-${look}-${theme}-${phone ? 390 : 1280}.png` });
      await p.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      if (!phone) {
        await p.locator('.crm-table thead th[data-col="leadStatus"]').hover();
        await p.getByTestId('col-menu-leadStatus').click();
        const menu = p.getByTestId('col-menu-leadStatus-list');
        await expect(menu).toBeVisible();
        await p.locator('h1').first().click();
        await expect(menu).toBeHidden();
      }
      await c.close();
    }
  }
});
