import { expect, test, type Browser } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * CRM en vivo: el índice de Tareas se actualiza solo cuando otra pestaña (un compañero, la
 * API) crea una tarea o completa una de las que están en pantalla. A 1280 claro y a 390
 * oscuro, sin scroll lateral. Workspace propio; datos inventados.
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

test('tareas en vivo: una nueva aparece y una completada sale de la vista; 1280 claro y 390 oscuro', async ({ browser }) => {
  test.setTimeout(300_000);
  const email = `tasks-live-${uid()}@crm-tasks-live-e2e.test`;
  const setup = await contextFor(browser, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Live', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await setup.close();

  for (const [phone, theme] of [[false, 'light'], [true, 'dark']] as const) {
    const ctx = await contextFor(browser, email, phone, theme);
    const errors: string[] = [];
    try {
      const tag = uid();
      const first = await ok<{ id: string }>(ctx.request.post('/api/crm/activities', { data: { type: 'task', subject: `Live${tag} first` } }));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`/en/app/crm/tasks?q=Live${tag}`, { waitUntil: 'networkidle' });
      const rows = page.getByTestId('crm-task-row');
      await expect(rows).toHaveCount(1);
      await expect(page.locator(`[data-task-id="${first.id}"]`)).toBeVisible();

      // Otra pestaña crea una tarea que entra en la vista: aparece sin recargar.
      const second = await ok<{ id: string }>(ctx.request.post('/api/crm/activities', { data: { type: 'task', subject: `Live${tag} second` } }));
      await expect(page.locator(`[data-task-id="${second.id}"]`)).toBeVisible(LIVE);
      await expect(rows).toHaveCount(2);

      // Otra pestaña completa la primera: sale de la vista de abiertas.
      await ok(ctx.request.patch(`/api/crm/activities/${first.id}`, { data: { done: true } }));
      await expect(page.locator(`[data-task-id="${first.id}"]`)).toHaveCount(0, LIVE);
      await expect(rows).toHaveCount(1);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      await page.screenshot({ path: `test-results/crm-tasks-live-${phone ? 390 : 1280}-${theme}.png` });
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await ctx.close();
    }
  }
});
