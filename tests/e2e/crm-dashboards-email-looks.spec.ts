import { expect, test } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM Dashboards, el diálogo de "Enviar por email" (y editando un envío): en los cinco aspectos,
 * claro y oscuro, a 1280 y 390, con un envío ya programado en la lista. Sin
 * scroll lateral, nada fuera de pantalla, el menú de Acciones cierra con Esc
 * y afuera, y sin errores del servidor.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

test('Enviar dashboard por email: cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, request, baseURL }) => {
  test.setTimeout(600_000);
  const created = await request.post('/api/crm/dashboards', { data: { name: `Looks email ${uid()}`, template: 'sales', visibility: 'everyone' } });
  expect(created.ok(), await created.text()).toBe(true);
  const d = (await created.json()) as { id: string };
  const errors: string[] = [];
  try {
    let seeded = false;
    for (const look of LOOKS) {
      for (const theme of ['light', 'dark'] as const) {
        for (const phone of [false, true]) {
          const res = await request.put('/api/profile/look', { data: { look } });
          expect(res.ok()).toBe(true);
          const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
          await setTheme(ctx, baseURL!, theme);
          const page = await ctx.newPage();
          page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
          page.on('response', (r) => {
            if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
          });
          await page.goto(`/en/app/crm/dashboards?d=${d.id}`, { waitUntil: 'domcontentloaded' });
          await settle(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const label = `dash-email ${look} ${theme} ${phone ? 390 : 1280}`;

          // El menú de Acciones cierra con Esc y con un clic afuera.
          const actions = page.getByTestId('cdb-actions');
          await actions.click();
          const item = page.locator('[role="menuitem"][data-key="email"]');
          await expect(item).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(item).toBeHidden();
          await actions.click();
          await expect(item).toBeVisible();
          await page.mouse.click(5, (phone ? PHONE.height : 860) - 5);
          await expect(item).toBeHidden();

          await actions.click();
          await item.click();
          const dialog = page.getByTestId('cdb-email');
          await expect(dialog).toBeVisible();
          await expect(dialog.getByTestId('cdb-email-recipients')).toBeVisible();
          if (!seeded) {
            // Un envío programado para que la lista también se vea.
            await dialog.getByTestId('cdb-email-frequency').selectOption('weekly');
            const box = dialog.locator('input[type="checkbox"]').first();
            await box.check();
            const saved = page.waitForResponse((r) => r.url().includes('/api/crm/dashboards/schedules') && r.request().method() === 'POST');
            await dialog.getByTestId('cdb-email-create').click();
            expect((await saved).status()).toBe(201);
            seeded = true;
          }
          await expect(dialog.getByTestId('cdb-email-row')).toHaveCount(1);
          await check(page, label, { tap: phone });
          expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), label).toBe(true);
          if (process.env.LOOKS_SHOTS) await page.screenshot({ path: `${process.env.LOOKS_SHOTS}/${label.replace(/ /g, '-')}.png` });
          // Editando: la fila marcada y el formulario con Cancelar, también sin scroll lateral.
          await dialog.getByTestId('cdb-email-edit').click();
          await expect(dialog.getByTestId('cdb-email-cancel')).toBeVisible();
          await check(page, `${label} edit`, { tap: phone });
          expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), label).toBe(true);
          if (process.env.LOOKS_SHOTS) await page.screenshot({ path: `${process.env.LOOKS_SHOTS}/${label.replace(/ /g, '-')}-edit.png` });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          await ctx.close();
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
