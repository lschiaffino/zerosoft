import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { syncGmail } from './helpers/inbox-gmail';

/**
 * Inbox, un hilo de correo en una línea (cuenta de Gmail de prueba, sin modelo de IA: el resumen de prueba). Debajo
 * de la cabecera, "Resumir" lo pide; queda en el hilo y en la fila de la lista. 1280 y 390, los cinco aspectos en
 * claro y oscuro: la línea en un renglón, dentro del hilo y sin scroll de costado. Datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  const email = `sum-${uid()}@${uid()}.mail-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Sum', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return { ctx, page: await ctx.newPage(), email };
}

async function connectGmail(page: Page) {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-gmail-card').getByRole('link', { name: /Connect (another )?Gmail/ }).click();
  await expect(page.getByText('Gmail is connected.', { exact: false })).toBeVisible({ timeout: 30_000 });
  await syncGmail(page);
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'scroll lateral').toBeLessThanOrEqual(0);
}

/** El correo de Martín (uno común, sin HTML). Devuelve el id del hilo. */
async function openMartin(page: Page): Promise<string> {
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  const row = page.getByTestId('inbox-row').filter({ hasText: 'Martín' }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  const id = (await row.getAttribute('data-thread')) ?? '';
  await row.locator('.ib-row-btn').click();
  await expect(page.getByTestId('mail-summary')).toBeVisible({ timeout: 30_000 });
  return id;
}

/** La línea del resumen en un renglón y dentro del hilo. */
async function lineFits(page: Page) {
  const line = page.getByTestId('mail-summary');
  const convo = (await page.locator('.ib-convo').boundingBox())!;
  const box = (await line.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(convo.x - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(convo.x + convo.width + 1);
  expect(box.height, 'la línea del resumen ocupa un renglón').toBeLessThanOrEqual(52);
}

for (const width of [1280, 390]) {
  test(`resumir un hilo de correo en una línea (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await connectGmail(page);
    const id = await openMartin(page);
    expect(id).not.toBe('');
    await expect(page.getByTestId('mail-summary-text')).toHaveCount(0);
    const btn = page.getByTestId('mail-summarize');
    if (width < 500) expect((await btn.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    const asked = page.waitForResponse((r) => r.request().method() === 'POST' && new URL(r.url()).pathname === `/api/inbox/threads/${id}/wa`);
    await btn.click();
    expect((await asked).status()).toBe(200);
    const text = page.getByTestId('mail-summary-text');
    await expect(text).toBeVisible();
    await expect(text).toContainText('Asado el sábado');
    await lineFits(page);
    await noSideScroll(page);
    await test.info().attach(`summary-${width}`, { body: await page.locator('.ib-convo').screenshot(), contentType: 'image/png' });

    // En la lista: la fila del hilo muestra el resumen.
    await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
    const row = page.locator(`[data-testid="inbox-row"][data-thread="${id}"]`);
    await expect(row.getByTestId('row-summary')).toContainText('Asado el sábado', { timeout: 30_000 });
    await noSideScroll(page);
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test('la línea del resumen en los cinco aspectos: claro a 1280 y oscuro a 390', async ({ browser }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser, 1280);
  await connectGmail(owner.page);
  await openMartin(owner.page);
  await owner.page.getByTestId('mail-summarize').click();
  await expect(owner.page.getByTestId('mail-summary-text')).toBeVisible();
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      expect((await owner.ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        await test.step(`${look}/${theme}/${width}`, async () => {
          const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
          await ctx.addCookies([
            { name: 'zs_e2e_as', value: owner.email, url: baseURL },
            { name: 'zs_theme', value: theme, url: baseURL },
          ]);
          const page = await ctx.newPage();
          await openMartin(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.getByTestId('mail-summary-text')).toBeVisible();
          await lineFits(page);
          await noSideScroll(page);
          await test.info().attach(`summary-${look}-${theme}-${width}`, { body: await page.locator('.ib-convo').screenshot(), contentType: 'image/png' });
          await ctx.close();
        });
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
