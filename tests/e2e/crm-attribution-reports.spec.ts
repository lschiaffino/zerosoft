import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM: reportes de atribución (Reports › Attribution, como HubSpot). Workspace
 * propio con un form y envíos con utm: por fuente y por campaña, cambio de
 * modelo y de tipo, y a 390 (oscuro, otro aspecto) sin scroll lateral.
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
  for (const utm of [
    { utm_source: 'google', utm_medium: 'cpc', utm_campaign: campaign },
    { utm_source: 'newsletter', utm_medium: 'email' },
  ]) {
    const sent = await ctx.request.post(`/api/crm/forms/submit/${form.token}`, {
      data: { values: { email: `lead-${uid()}@example.test` }, elapsedMs: 9000, utm },
    });
    expect(sent.ok(), await sent.text()).toBe(true);
  }
  const contact = await ctx.request.post('/api/crm/contacts', { data: { firstName: 'Manual', source: 'event' } });
  expect(contact.ok(), await contact.text()).toBe(true);
  return { ctx, page: await ctx.newPage(), campaign };
}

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
