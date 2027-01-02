import { expect, test, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: Ajustes › Avisos. Cada persona elige, por evento, si el aviso le llega
 * a la bandeja y si le llega por email: se prende y apaga, se guarda y queda
 * guardado al volver. Ajustes › Avisos lleva a la pestaña. La pestaña pasa la
 * auditoría en el aspecto por defecto a 1280 (claro y oscuro) y en los cinco a
 * 390 (claro y oscuro alternados). Un workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const URL = '/en/app/crm/settings?tab=notifications';
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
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

type Prefs = Record<string, { inbox: boolean; email: boolean }>;

test('CRM: avisos por evento y canal, guardar, link desde Ajustes › Avisos, y en los cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const email = `notify-${uid()}@crm-notify-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Notify prefs', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const read = async () => (await ok<{ prefs: Prefs }>(setup.request.get('/api/crm/notify-prefs'))).prefs;
  expect((await read()).quote).toEqual({ inbox: true, email: false });

  const page = await setup.newPage();
  // Desde Ajustes › Avisos se llega a la pestaña del CRM.
  await page.goto('/en/app/settings/notifications', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('notifications-crm-link').click();
  await expect(page).toHaveURL(/\/app\/crm\/settings\?tab=notifications/);
  const table = page.getByTestId('crm-notify-prefs');
  await expect(table).toBeVisible();
  // Nueve eventos para todos más el de calidad de datos, que solo ve un admin (el owner lo es).
  await expect(table.locator('tbody tr')).toHaveCount(10);
  await expect(page.getByTestId('crm-notify-dataQuality-inbox')).not.toBeChecked();

  const quoteEmail = page.getByTestId('crm-notify-quote-email');
  const followInbox = page.getByTestId('crm-notify-follow-inbox');
  await expect(quoteEmail).not.toBeChecked();
  await expect(followInbox).toBeChecked();
  await quoteEmail.check();
  await followInbox.uncheck();
  await page.locator('[data-setting="crm-notifications"] button[type="submit"]').click();
  await expect.poll(async () => (await read()).quote.email, { timeout: 60_000 }).toBe(true);
  expect((await read()).follow).toEqual({ inbox: false, email: false });

  // Al volver, quedó guardado.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('crm-notify-quote-email')).toBeChecked();
  await expect(page.getByTestId('crm-notify-follow-inbox')).not.toBeChecked();
  await setup.close();

  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  for (const { look, theme, phone } of combos) {
    const ctx = await contextFor(browser, baseURL!, email, phone, theme);
    try {
      await ok(ctx.request.put('/api/profile/look', { data: { look } }));
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(`${p.url()} pageerror ${e.message}`));
      p.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
      });
      await p.goto(URL, { waitUntil: 'domcontentloaded' });
      await settle(p);
      await expect(p.locator('html')).toHaveAttribute('data-look', look);
      await expect(p.getByTestId('crm-notify-quote-email')).toBeChecked();
      await check(p, `crm notify settings ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
