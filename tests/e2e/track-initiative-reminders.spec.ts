import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track: recordatorios de update en las initiatives, como en Linear. En las
 * propiedades de la initiative se elige la frecuencia (semanal, cada 2 semanas
 * o apagado) y el día; se guarda al elegir y sigue al recargar. Apagado oculta
 * el día. A 1280 y a 390 sin scroll lateral, con los controles dentro de la
 * pantalla, en los cinco aspectos, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function looks(page: Page, width: number, controls: Locator[]) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      for (const c of controls) {
        await c.scrollIntoViewIfNeeded();
        const box = await c.boundingBox();
        expect(box, 'visible').not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
      }
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-initiative-reminders-${width}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

for (const width of [1280, 390]) {
  test(`initiative: frecuencia y día del recordatorio de update (${width})`, async ({ page, request }) => {
    test.setTimeout(240_000);
    test.slow(process.env.E2E_DEV === '1');
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.setViewportSize({ width, height: 900 });
    const { me } = await ok<{ me: string }>(request.get('/api/track/plans?meta=1'));
    const ini = await ok<{ id: string; update_cadence: string }>(
      request.post('/api/track/initiatives', { data: { name: `Reminders ${uid()}`, status: 'active', leadId: me } }),
    );
    // Las nuevas arrancan semanales.
    expect(ini.update_cadence).toBe('weekly');

    await page.goto(`/en/app/track/initiatives/${ini.id}`);
    const cadence = page.getByTestId('tp-ini-p-cadence');
    const day = page.getByTestId('tp-ini-p-day');
    await expect(cadence).toHaveValue('weekly');
    await expect(day).toHaveValue('5');
    // El select tiene su label (accesible por rol).
    await expect(page.getByRole('combobox', { name: 'Update reminders' })).toBeVisible();

    const patched = () =>
      page.waitForResponse((r) => new URL(r.url()).pathname === `/api/track/initiatives/${ini.id}` && r.request().method() === 'PATCH');

    let saved = patched();
    await cadence.selectOption('biweekly');
    expect((await saved).ok()).toBeTruthy();
    saved = patched();
    await day.selectOption('2');
    expect((await saved).ok()).toBeTruthy();

    await looks(page, width, [cadence, day]);

    await page.reload();
    await expect(cadence).toHaveValue('biweekly');
    await expect(day).toHaveValue('2');
    const row = await ok<{ initiative: { update_cadence: string; update_day: number; next_reminder_at: string | null } }>(
      request.get(`/api/track/initiatives/${ini.id}`),
    );
    expect(row.initiative).toMatchObject({ update_cadence: 'biweekly', update_day: 2 });
    expect(row.initiative.next_reminder_at).not.toBeNull();

    // Apagado: sin día ni recordatorio programado.
    saved = patched();
    await cadence.selectOption('off');
    expect((await saved).ok()).toBeTruthy();
    await expect(day).toHaveCount(0);
    const off = await ok<{ initiative: { next_reminder_at: string | null } }>(request.get(`/api/track/initiatives/${ini.id}`));
    expect(off.initiative.next_reminder_at).toBeNull();

    expect(errors).toEqual([]);
  });
}
