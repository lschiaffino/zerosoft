import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { setTheme } from './responsive-audit';

/**
 * CRM: reportes de atribución (Reports › Attribution, como HubSpot). Workspace
 * propio con un form y envíos con utm: por fuente y por campaña, cambio de
 * modelo y de tipo, y a 390 (oscuro, otro aspecto) sin scroll lateral. Los
 * modelos en W (deals y revenue) y de recorrido completo (revenue) con un deal
 * de un contacto que llegó por el form, en los cinco aspectos, claro y oscuro.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const NAV = { timeout: 30_000 };

test.describe.configure({ timeout: 120_000 });

async function workspace(browser: Browser, opts: { width: number; scheme: 'light' | 'dark'; look?: string }) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: opts.width, height: opts.width < 500 ? 844 : 900 }, colorScheme: opts.scheme });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `attr-${uid()}@crm-attribution-e2e.test`, url: baseURL }]);
  if (opts.look) await ctx.addCookies([{ name: 'zs_look', value: opts.look, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Attr', locale: 'en', apps: ['crm'] } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });

  const created = await ctx.request.post('/api/crm/forms', {
    data: {
      name: `Demo ${uid()}`,
      status: 'active',
      fields: [{ id: 'email', type: 'email', label: 'Email', property: 'email', required: true }],
      settings: { minSubmitSeconds: 0 },
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const form = (await created.json()) as { token: string };
  const campaign = `spring-${uid()}`;
  const emails: string[] = [];
  for (const utm of [
    { utm_source: 'google', utm_medium: 'cpc', utm_campaign: campaign },
    { utm_source: 'newsletter', utm_medium: 'email' },
  ]) {
    const email = `lead-${uid()}@example.test`;
    emails.push(email);
    const sent = await ctx.request.post(`/api/crm/forms/submit/${form.token}`, {
      data: { values: { email }, elapsedMs: 9000, utm },
    });
    expect(sent.ok(), await sent.text()).toBe(true);
  }
  const contact = await ctx.request.post('/api/crm/contacts', { data: { firstName: 'Manual', source: 'event' } });
  expect(contact.ok(), await contact.text()).toBe(true);
  return { ctx, page: await ctx.newPage(), campaign, emails };
}

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

/** Un deal abierto del contacto que llegó por el anuncio: la conversión de "Deals creados". */
async function dealFromAd(ctx: BrowserContext, email: string) {
  const found = await ok<{ rows: Array<{ id: string; email?: string }> }>(ctx.request.get(`/api/crm/contacts?q=${encodeURIComponent(email)}`));
  const contact = found.rows.find((r) => r.email === email)!;
  expect(contact).toBeTruthy();
  const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Attr ${uid()}` } }));
  const stage = await ok<{ id: string }>(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name: 'Open' } }));
  await ok(ctx.request.post('/api/crm/deals', { data: { name: `Deal ${uid()}`, pipelineId: pipeline.id, stageId: stage.id, amount: 1200, contactIds: [contact.id] } }));
}

const options = (page: Page) => page.getByTestId('attribution-model').locator('option');

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.url().includes('/api/') && r.status() >= 400) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return errors;
}

const rows = (page: Page) => page.getByTestId('attribution-row');

test('atribución de contactos por fuente y por campaña, con cambio de modelo y de tipo', async ({ browser }) => {
  const { ctx, page, campaign } = await workspace(browser, { width: 1280, scheme: 'light' });
  const errors = watchErrors(page);

  // Desde los reportes estándar, la pestaña Atribución.
  await page.goto('/en/app/crm/reports', { waitUntil: 'networkidle' });
  await page.getByRole('navigation').locator('a[href$="/app/crm/reports/attribution"]').click();
  await page.waitForURL(/\/app\/crm\/reports\/attribution/, NAV);

  const report = page.getByTestId('attribution-report');
  await expect(report).toHaveAttribute('data-type', 'contact', NAV);
  await expect(page.getByTestId('attribution-conversions').locator('.stat-num')).toHaveText('3');
  for (const key of ['ads', 'email', 'event']) await expect(rows(page).and(page.locator(`[data-key="${key}"]`))).toHaveCount(1);
  await expect(rows(page)).toHaveCount(3);

  // Por campaña: la del envío y "sin campaña" para los otros dos.
  await page.getByTestId('attribution-dimension').selectOption('campaign');
  await page.waitForURL(/by=campaign/, NAV);
  await expect(rows(page)).toHaveCount(2, NAV);
  await expect(rows(page).last()).toHaveAttribute('data-key', '');
  await expect(rows(page).and(page.locator(`[data-key="${campaign}"]`))).toHaveCount(1);

  // Otro modelo: queda en la URL y marcado en la tabla comparativa.
  await page.getByTestId('attribution-model').selectOption('first');
  await page.waitForURL(/model=first/, NAV);
  await expect(report).toHaveAttribute('data-model', 'first', NAV);
  await expect(page.getByTestId('attribution-compare').locator('thead th.is-current')).toHaveCount(1);

  // Revenue: sin deals ganados, vacío.
  await page.getByTestId('attribution-type-revenue').click();
  await expect(report).toHaveAttribute('data-type', 'revenue', NAV);
  await expect(page.getByTestId('attribution-empty')).toBeVisible();
  await expect(page.getByTestId('attribution-type-revenue')).toHaveAttribute('aria-selected', 'true');

  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('atribución a 390 en oscuro y otro aspecto: sin scroll lateral', async ({ browser }) => {
  const { ctx, page } = await workspace(browser, { width: 390, scheme: 'dark', look: 'lines' });
  await page.goto('/en/app/crm/reports/attribution?by=channel&model=u_shaped', { waitUntil: 'networkidle' });
  await expect(rows(page)).toHaveCount(3, NAV);
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
  await ctx.close();
});

test('en W y recorrido completo: solo en los reportes que los tienen, en la URL y en la tabla comparativa', async ({ browser }) => {
  const { ctx, page, emails } = await workspace(browser, { width: 1280, scheme: 'light' });
  const errors = watchErrors(page);
  await dealFromAd(ctx, emails[0]);
  const report = page.getByTestId('attribution-report');

  // Contactos: sin los modelos con hitos de deal; uno pedido por URL vuelve al lineal.
  await page.goto('/en/app/crm/reports/attribution?type=contact&model=w_shaped', { waitUntil: 'networkidle' });
  await expect(report).toHaveAttribute('data-model', 'linear', NAV);
  await expect(options(page).and(page.locator('[value="w_shaped"]'))).toHaveCount(0);

  // Deals creados: en W sí, recorrido completo no.
  await page.getByTestId('attribution-type-deal').click();
  await expect(report).toHaveAttribute('data-type', 'deal', NAV);
  await expect(options(page).and(page.locator('[value="w_shaped"]'))).toHaveCount(1);
  await expect(options(page).and(page.locator('[value="full_path"]'))).toHaveCount(0);
  await page.getByTestId('attribution-model').selectOption('w_shaped');
  await page.waitForURL(/model=w_shaped/, NAV);
  await expect(report).toHaveAttribute('data-model', 'w_shaped', NAV);
  // El único toque del deal es el anuncio: se lleva todo el crédito.
  await expect(rows(page)).toHaveCount(1, NAV);
  await expect(rows(page).first()).toHaveAttribute('data-key', 'ads');
  const head = page.getByTestId('attribution-compare').locator('thead th');
  // Fuente, seis modelos y la parte.
  await expect(head).toHaveCount(8);
  await expect(page.getByTestId('attribution-compare').locator('thead th.is-current')).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath('attribution-deal-w-1280-light.png'), fullPage: true });

  // Revenue: los siete modelos.
  await page.getByTestId('attribution-type-revenue').click();
  await expect(report).toHaveAttribute('data-type', 'revenue', NAV);
  await expect(options(page).and(page.locator('[value="full_path"]'))).toHaveCount(1);
  await expect(report).toHaveAttribute('data-model', 'w_shaped');

  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('el reporte de deals con los modelos nuevos se lee en los cinco aspectos, claro y oscuro, y a 390', async ({ browser }) => {
  test.setTimeout(240_000);
  const { ctx, page, emails } = await workspace(browser, { width: 1280, scheme: 'light' });
  await dealFromAd(ctx, emails[0]);
  const baseURL = test.info().project.use.baseURL as string;
  for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
    for (const theme of ['light', 'dark'] as const) {
      expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      await setTheme(ctx, baseURL, theme);
      await page.goto('/en/app/crm/reports/attribution?type=deal&model=w_shaped', { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const current = page.getByTestId('attribution-compare').locator('thead th.is-current');
      await expect(current).toHaveCount(1, NAV);
      const colors = await current.evaluate((el) => {
        let node: Element | null = el;
        let bg = 'rgba(0, 0, 0, 0)';
        while (node && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
          bg = getComputedStyle(node).backgroundColor;
          node = node.parentElement;
        }
        return { ink: getComputedStyle(el).color, bg };
      });
      expect(colors.ink, `${look} ${theme}`).not.toBe(colors.bg);
      await page.getByTestId('attribution-report').screenshot({ path: test.info().outputPath(`attribution-${look}-${theme}.png`) });
    }
  }
  // A 390 en oscuro: la tabla comparativa con siete columnas no abre scroll lateral en la página.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/crm/reports/attribution?type=revenue&model=full_path', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('attribution-report')).toHaveAttribute('data-model', 'full_path', NAV);
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll, `scrollWidth ${scroll} > ${inner}`).toBeLessThanOrEqual(inner + 1);
  await page.screenshot({ path: test.info().outputPath('attribution-390-dark.png'), fullPage: true });
  await ctx.close();
});
