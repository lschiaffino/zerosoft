import { expect, test, type Browser } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * CRM en vivo: la página de una lista estática se actualiza sola cuando otra pestaña (un
 * compañero, la API) le suma un miembro, le cambia el nombre a uno o lo saca. A 1280 claro y
 * a 390 oscuro, sin scroll lateral. Workspace propio; datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const LIVE = { timeout: 30_000 };

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, email: string, phone: boolean, theme: 'light' | 'dark') {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

test('la página de una lista en vivo: entra un miembro, cambia y sale; 1280 claro y 390 oscuro', async ({ browser }) => {
  test.setTimeout(300_000);
  const email = `list-live-${uid()}@crm-list-live-e2e.test`;
  const setup = await contextFor(browser, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Live', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await setup.close();

  for (const [phone, theme] of [[false, 'light'], [true, 'dark']] as const) {
    const ctx = await contextFor(browser, email, phone, theme);
    const errors: string[] = [];
    try {
      const tag = uid();
      const list = await ok<{ id: string }>(ctx.request.post('/api/crm/lists', { data: { name: `Live ${tag}`, entity: 'contacts', kind: 'static' } }));
      const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: `Ana${tag}`, email: `ana-${tag}@list-live.example` } }));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`/en/app/crm/lists/${list.id}`, { waitUntil: 'networkidle' });
      const row = page.locator(`[data-testid="list-member-row"][data-record-id="${contact.id}"]`);
      await expect(row).toHaveCount(0);

      // Otra pestaña suma el contacto: aparece sin recargar.
      await ok(ctx.request.post(`/api/crm/lists/${list.id}/members`, { data: { recordIds: [contact.id] } }));
      await expect(row).toBeVisible(LIVE);

      // Le cambian el nombre: la fila lo muestra.
      await ok(ctx.request.patch(`/api/crm/contacts/${contact.id}`, { data: { firstName: `Bea${tag}` } }));
      await expect(row).toContainText(`Bea${tag}`, LIVE);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `test-results/crm-list-live-${phone ? 390 : 1280}-${theme}.png` });

      // Lo sacan de la lista: la fila se va.
      const removed = await ctx.request.delete(`/api/crm/lists/${list.id}/members`, { data: { recordId: contact.id } });
      expect(removed.ok(), await removed.text()).toBe(true);
      await expect(row).toHaveCount(0, LIVE);
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await ctx.close();
    }
  }
});
