import { expect, test, type Browser } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * CRM en vivo: la ficha de un lead se actualiza sola cuando otra pestaña (un compañero, la
 * API) le cambia el nombre o le suma una nota, y si lo borran avisa con la vuelta a la lista
 * en vez de recargar a un 404. A 1280 claro y a 390 oscuro, sin scroll lateral. Workspace
 * propio; datos inventados.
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

test('la ficha del lead en vivo: nombre, nota y borrado; 1280 claro y 390 oscuro', async ({ browser }) => {
  test.setTimeout(300_000);
  const email = `lead-live-${uid()}@crm-lead-live-e2e.test`;
  const setup = await contextFor(browser, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Live', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await setup.close();

  for (const [phone, theme] of [[false, 'light'], [true, 'dark']] as const) {
    const ctx = await contextFor(browser, email, phone, theme);
    const errors: string[] = [];
    try {
      const tag = uid();
      const lead = await ok<{ id: string }>(ctx.request.post('/api/crm/leads', { data: { name: `Lead${tag} One` } }));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`/en/app/crm/leads/${lead.id}`, { waitUntil: 'networkidle' });
      const title = page.getByRole('heading', { level: 1 });
      await expect(title).toHaveText(`Lead${tag} One`);

      // Otra pestaña le cambia el nombre: la ficha abierta lo muestra sin recargar.
      await ok(ctx.request.patch(`/api/crm/leads/${lead.id}`, { data: { name: `Lead${tag} Two` } }));
      await expect(title).toHaveText(`Lead${tag} Two`, LIVE);

      // Una nota nueva en el lead aparece sola en el timeline.
      await page.goto(`/en/app/crm/leads/${lead.id}?tab=activity`, { waitUntil: 'networkidle' });
      const subject = `Lead note ${uid()}`;
      await ok(ctx.request.post('/api/crm/activities', { data: { type: 'note', subject, body: 'From another tab', leadId: lead.id } }));
      await expect(page.getByTestId('crm-timeline-item').filter({ hasText: subject })).toBeVisible(LIVE);

      // Borrado en otra pestaña: aviso con la vuelta a la lista, sin scroll lateral.
      const removed = await ctx.request.delete(`/api/crm/leads/${lead.id}`);
      expect(removed.ok(), await removed.text()).toBe(true);
      const gone = page.getByTestId('record-gone');
      await expect(gone).toBeVisible(LIVE);
      await expect(gone).toHaveAttribute('role', 'alert');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `test-results/crm-lead-live-gone-${phone ? 390 : 1280}-${theme}.png` });
      await gone.getByTestId('record-gone-back').click();
      await expect(page).toHaveURL(/\/app\/crm\/leads(\?|$)/);
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await ctx.close();
    }
  }
});
