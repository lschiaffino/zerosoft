import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox, división Calendario (cuenta de Gmail de prueba): la pestaña aparece con Gmail conectado, lista solo los
 * correos con invitación (con el .ics para bajar) y Hecho la saca de la lista. En el teléfono se llega desde la lista
 * de vistas. 1280 y 390, los cinco aspectos en claro y oscuro, sin scroll lateral. Con CALENDAR_SPLIT_SHOTS=<carpeta>
 * guarda capturas. Datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** Los remitentes de la cuenta de prueba (lib/inbox/gmail.ts): la invitación y un correo común. */
const INVITE_FROM = 'Lucía Gómez';
const PLAIN_FROM = 'Martín';

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const email = `cal-${uid()}@${uid()}.mail-e2e.test`;
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Cal', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page: await ctx.newPage(), email };
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function shot(target: Page | Locator, name: string) {
  const body = await target.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.CALENDAR_SPLIT_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

async function connectGmail(page: Page) {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-gmail-card').getByRole('link', { name: /Connect (another )?Gmail/ }).click();
  await expect(page.getByText('Gmail is connected.', { exact: false })).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('inbox-gmail-card').getByRole('button', { name: 'Sync now' }).first().click();
  await expect(page.getByTestId('inbox-gmail-card').getByText(/Synced/).first()).toBeVisible({ timeout: 30_000 });
}

const rows = (page: Page) => page.locator('.ib-item');

test('sin Gmail no hay pestaña Calendario', async ({ browser }) => {
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page } = await person(browser, 1280);
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('inbox-tab-inbox')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('inbox-tab-calendar')).toHaveCount(0);
  await expect(page.locator('#ib-view-select option[value="v:calendar"]')).toHaveCount(0);
  await ctx.close();
});

for (const width of [1280, 390]) {
  test(`la división Calendario lista solo las invitaciones (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    await connectGmail(page);
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    if (width > 500) {
      await page.getByTestId('inbox-tab-calendar').click();
      await expect(page.getByTestId('inbox-tab-calendar')).toHaveAttribute('aria-current', 'page');
    } else {
      await page.locator('#ib-view-select').selectOption('v:calendar');
    }
    await expect(page).toHaveURL(/\/inbox\/v\/calendar/);
    await expect(rows(page)).toHaveCount(1, { timeout: 30_000 });
    await expect(rows(page).filter({ hasText: INVITE_FROM })).toHaveCount(1);
    await expect(rows(page).filter({ hasText: PLAIN_FROM })).toHaveCount(0);
    await noSideScroll(page);
    await shot(page, `calendar-list-${width}`);

    // El correo trae el .ics para bajarlo.
    await rows(page).first().locator('.ib-row-btn').click();
    const atts = page.getByTestId('mail-attachments');
    await expect(atts).toBeVisible({ timeout: 30_000 });
    await expect(atts.getByRole('link', { name: /invite\.ics/ })).toBeVisible();
    await noSideScroll(page);
    await shot(page, `calendar-open-${width}`);

    // Archivarla (menú de la fila) la saca de la división.
    if (width > 500) {
      await rows(page).first().click({ button: 'right' });
      const menu = page.getByTestId('context-menu');
      await expect(menu).toBeVisible();
      await menu.locator('[data-key="archive"]').click();
      await expect(rows(page)).toHaveCount(0, { timeout: 30_000 });
      await expect(page.getByTestId('inbox-tab-calendar')).toHaveAttribute('aria-current', 'page');
      await noSideScroll(page);
      await shot(page, `calendar-empty-${width}`);
    }
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('la división Calendario en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ browser }) => {
  test.setTimeout(420_000);
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser, 1280);
  await connectGmail(owner.page);
  try {
    for (const look of LOOKS) {
      const set = await owner.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          const baseURL = test.info().project.use.baseURL as string;
          const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
          await ctx.addCookies([
            { name: 'zs_e2e_as', value: owner.email, url: baseURL },
            { name: 'zs_theme', value: theme, url: baseURL },
          ]);
          const page = await ctx.newPage();
          const errors = watchErrors(page);
          await page.goto('/en/app/inbox/v/calendar', { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(rows(page)).toHaveCount(1, { timeout: 30_000 });
          if (width > 500) await expect(page.getByTestId('inbox-tab-calendar')).toHaveAttribute('aria-current', 'page');
          else await expect(page.locator('#ib-view-select')).toHaveValue('v:calendar');
          await noSideScroll(page);
          await shot(page, `calendar-${look}-${theme}-${width}`);
          expect(errors, errors.join('\n')).toEqual([]);
          await ctx.close();
        }
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
