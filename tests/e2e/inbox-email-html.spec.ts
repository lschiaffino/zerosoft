import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox, un correo recibido con HTML (cuenta de Gmail de prueba): se ve con su formato en un marco aislado, su script
 * no corre, las imágenes de afuera no se piden hasta "Load images", los links abren en otra pestaña sin opener, y se
 * puede ver como texto. 1280 y 390, los cinco aspectos en claro y oscuro, sin scroll lateral. Con
 * MAIL_HTML_SHOTS=<carpeta> guarda capturas. Datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  const email = `html-${uid()}@${uid()}.mail-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Html', locale: 'en' } });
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
  const dir = process.env.MAIL_HTML_SHOTS;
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

async function openBank(page: Page): Promise<Locator> {
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: 'Banco' }).first().locator('.ib-row-btn').click();
  const frame = page.getByTestId('mail-html');
  await expect(frame).toBeVisible({ timeout: 30_000 });
  return frame;
}

for (const width of [1280, 390]) {
  test(`un correo con HTML se ve aislado (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    // Lo que de verdad sale a la red (un pedido que la política de contenido bloquea no llega acá; el evento
    // "request" de Playwright sí lo cuenta, porque Chromium lo reporta como "blocked:csp").
    const remote: string[] = [];
    await ctx.route('https://img.example.test/**', (route) => {
      remote.push(route.request().url());
      return route.fulfill({ status: 200, contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAAAAACw=', 'base64') });
    });
    await connectGmail(page);
    const frame = await openBank(page);
    await expect(frame).toHaveAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
    const inner = page.frameLocator('[data-testid="mail-html"]');
    await expect(inner.getByRole('heading', { name: 'Tu resumen' })).toBeVisible();
    const link = inner.getByRole('link', { name: 'Ver resumen' });
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    // El script del correo no corrió (ni siquiera sobre su propia página) y la imagen de afuera no se pidió.
    await expect(inner.locator('body')).not.toHaveAttribute('data-ran', '1');
    // La firma es una imagen del propio correo (cid:): se ve sin "Load images", sin pedir nada afuera.
    const firma = inner.getByRole('img', { name: 'Firma del banco' });
    await expect(firma).toHaveAttribute('src', /^data:image\/png;base64,/);
    await expect.poll(() => firma.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth), { timeout: 10_000 }).toBe(1);
    expect(remote).toEqual([]);
    await noSideScroll(page);
    await shot(page.locator('.ib-mail', { has: frame }), `mail-html-${width}`);

    // "Load images": recién ahí se pide.
    await page.getByRole('button', { name: 'Load images' }).click();
    await expect.poll(() => remote.length, { timeout: 15_000 }).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: 'Load images' })).toHaveCount(0);

    // Como texto, y de vuelta con formato.
    await page.getByRole('button', { name: 'Show as text' }).click();
    await expect(page.getByTestId('mail-html')).toHaveCount(0);
    await expect(page.locator('.ib-mail-body', { hasText: 'Ya está disponible tu resumen del mes.' })).toBeVisible();
    await page.getByRole('button', { name: 'Show with formatting' }).click();
    await expect(page.getByTestId('mail-html')).toBeVisible();
    for (const b of await page.locator('.ib-mail-html-bar .btn').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('el correo con HTML en los cinco aspectos: claro a 1280 y oscuro a 390', async ({ browser }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser, 1280);
  await connectGmail(owner.page);
  const baseURL = test.info().project.use.baseURL as string;
  try {
    for (const look of LOOKS) {
      const set = await owner.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
        await ctx.addCookies([
          { name: 'zs_e2e_as', value: owner.email, url: baseURL },
          { name: 'zs_theme', value: theme, url: baseURL },
        ]);
        const page = await ctx.newPage();
        const errors = watchErrors(page);
        const frame = await openBank(page);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await noSideScroll(page);
        await shot(page.locator('.ib-mail', { has: frame }), `mail-html-${look}-${theme}-${width}`);
        expect(errors, errors.join('\n')).toEqual([]);
        await ctx.close();
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
