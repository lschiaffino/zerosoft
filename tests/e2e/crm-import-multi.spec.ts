import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { setTheme } from './responsive-audit';

/**
 * CRM: import de varios objetos en un archivo (contactos, empresas, deals y tickets),
 * como el "multiple objects" de HubSpot, desde Ajustes › Importar y exportar.
 * Se elige "Varios objetos", se pega un CSV con columnas de los tres, el mapeo
 * sale solo (también con los encabezados de HubSpot), se importa, el resultado
 * dice qué pasó con cada objeto, los registros quedan asociados y el historial
 * tiene un import por objeto. A 1280 y a 390 sin scroll lateral, y el mapeo se
 * lee en los cinco aspectos, claro y oscuro. Workspace propio; todo por testid.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 390, height: 844 };
const NAV = { timeout: 45_000 };

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser, viewport: { width: number; height: number }) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `mimp-owner-${uid()}@crm-mimp-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'MultiImp', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  // Los deals se importan al primer pipeline: el workspace nuevo no trae ninguno.
  const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: 'Sales' } }));
  await ok(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'New' } }));
  return ctx;
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

const csvFor = (tag: string) =>
  [
    'First Name,Email,Company Name,Company Domain Name,Industry,Deal Name,Amount,Ticket name',
    `Ana,ana@${tag}.example,Acme ${tag},${tag}.example,Retail,Renewal ${tag},1200,Login ${tag}`,
    `Bo,bo@${tag}.example,Acme ${tag},${tag}.example,,Renewal ${tag},,`,
    `Cy,cy@beta-${tag}.example,Beta ${tag},,,,,`,
  ].join('\n');

/** Ajustes › Importar: elegir varios objetos, pegar el CSV y pasar al mapeo. */
async function toMapping(page: Page, csv: string) {
  await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('crm-import-history')).toHaveAttribute('data-state', 'ready', NAV);
  await expect(async () => {
    await page.getByTestId('imp-entity').selectOption('multi');
    await page.getByTestId('imp-textarea').fill(csv);
    await page.getByTestId('imp-parse').click();
    await expect(page.getByTestId('imp-next')).toBeVisible({ timeout: 3_000 });
  }).toPass(NAV);
  await page.getByTestId('imp-next').click();
  await expect(page.getByTestId('imp-map-select').first()).toBeVisible();
}

for (const [name, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
  test(`varios objetos en un archivo a ${name}px: mapeo, resultado por objeto, asociaciones e historial`, async ({ browser }) => {
    test.setTimeout(240_000);
    const ctx = await ownWorkspace(browser, viewport);
    const tag = `mimp${uid()}`;
    try {
      const page = await ctx.newPage();
      await toMapping(page, csvFor(tag));

      // El mapeo sale solo: cada columna al objeto que nombra o al primero que la reconoce.
      const col = (i: number) => page.locator(`[data-testid="imp-map-select"][data-col="${i}"]`);
      await expect(col(0)).toHaveValue('contact.firstName');
      await expect(col(1)).toHaveValue('contact.email');
      await expect(col(2)).toHaveValue('company.name');
      await expect(col(3)).toHaveValue('company.domain');
      await expect(col(4)).toHaveValue('company.industry');
      await expect(col(5)).toHaveValue('deal.name');
      await expect(col(6)).toHaveValue('deal.amount');
      await expect(col(7)).toHaveValue('ticket.name');
      // Las opciones van agrupadas por objeto, sin las columnas de vínculo.
      await expect(col(0).locator('optgroup')).toHaveCount(4);
      await expect(col(0).locator('option[value="contact.companyName"]')).toHaveCount(0);
      // Sin mapeos guardados ni clave de match en varios objetos.
      await expect(page.getByTestId('imp-match-field')).toHaveCount(0);
      await noHorizontalScroll(page);
      await page.screenshot({ path: test.info().outputPath(`multi-mapping-${name}.png`), fullPage: true });

      await page.getByTestId('imp-run').click();
      await expect(page.getByTestId('imp-result')).toBeVisible({ timeout: 60_000 });
      const objects = page.getByTestId('imp-object');
      await expect(objects).toHaveCount(4);
      await expect(page.locator('[data-testid="imp-object"][data-object="companies"]')).toBeVisible();
      // Dos empresas (Acme una sola vez), tres contactos, un deal y un ticket.
      await expect(page.getByTestId('imp-created')).toHaveText('7');
      await noHorizontalScroll(page);
      await page.screenshot({ path: test.info().outputPath(`multi-result-${name}.png`), fullPage: true });

      // Un import por objeto en el historial.
      await expect(page.getByTestId('crm-import-row')).toHaveCount(4, NAV);

      // Los contactos quedaron con su empresa y el deal con la empresa y los dos contactos de Acme.
      const contacts = await ok<{ rows: Array<{ id: string; email: string; company_name: string | null }> }>(ctx.request.get(`/api/crm/contacts?q=${tag}`));
      const companyOf = Object.fromEntries(contacts.rows.map((c) => [c.email, c.company_name]));
      expect(companyOf[`ana@${tag}.example`]).toBe(`Acme ${tag}`);
      expect(companyOf[`bo@${tag}.example`]).toBe(`Acme ${tag}`);
      expect(companyOf[`cy@beta-${tag}.example`]).toBe(`Beta ${tag}`);
      const deals = await ok<{ rows: Array<{ id: string; name: string; amount: number | null }> }>(ctx.request.get(`/api/crm/deals?q=${tag}`));
      expect(deals.rows.map((d) => d.name)).toEqual([`Renewal ${tag}`]);
      expect(deals.rows[0].amount).toBe(1200);
      const tickets = await ok<{ rows: Array<{ name: string; contact_email?: string | null }> }>(ctx.request.get(`/api/crm/tickets?q=${tag}`));
      expect(tickets.rows.map((t) => t.name)).toEqual([`Login ${tag}`]);
      expect(tickets.rows[0].contact_email).toBe(`ana@${tag}.example`);

      // La ficha del deal muestra la empresa y los contactos asociados.
      await page.goto(`/en/app/crm/deals/${deals.rows[0].id}`, { waitUntil: 'networkidle' });
      const ana = contacts.rows.find((c) => c.email === `ana@${tag}.example`)!;
      const bo = contacts.rows.find((c) => c.email === `bo@${tag}.example`)!;
      await expect(page.locator(`a[href$="/app/crm/contacts/${ana.id}"]`).first()).toBeAttached(NAV);
      await expect(page.locator(`a[href$="/app/crm/contacts/${bo.id}"]`).first()).toBeAttached();
      await expect(page.getByRole('link', { name: `Acme ${tag}` }).first()).toBeAttached();
    } finally {
      await ctx.close();
    }
  });
}

test('el mapeo de varios objetos se lee en los cinco aspectos, claro y oscuro, a 1280 y a 390', async ({ browser }) => {
  test.setTimeout(300_000);
  const ctx = await ownWorkspace(browser, DESKTOP);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    const page = await ctx.newPage();
    for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
      for (const theme of ['light', 'dark'] as const) {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await setTheme(ctx, baseURL, theme);
        for (const [vw, viewport] of [['1280', DESKTOP], ['390', PHONE]] as const) {
          await page.setViewportSize(viewport);
          await toMapping(page, csvFor(`look${uid()}`));
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const select = page.locator('[data-testid="imp-map-select"][data-col="2"]');
          await expect(select).toHaveValue('company.name');
          const colors = await select.evaluate((el) => {
            let node: Element | null = el;
            let bg = 'rgba(0, 0, 0, 0)';
            while (node && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
              bg = getComputedStyle(node).backgroundColor;
              node = node.parentElement;
            }
            return { ink: getComputedStyle(el).color, bg };
          });
          expect(colors.ink, `${look} ${theme} ${vw}`).not.toBe(colors.bg);
          await noHorizontalScroll(page);
          await page.screenshot({ path: test.info().outputPath(`multi-mapping-${look}-${theme}-${vw}.png`), fullPage: true });
        }
      }
    }
  } finally {
    await ctx.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    await ctx.close();
  }
});
