import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox, correos de Gmail con adjuntos (cuenta de prueba): el correo muestra cada adjunto con su tipo, nombre y
 * tamaño; uno chico se baja con su nombre, uno grande se abre en Gmail en otra pestaña. 1280 y 390, los cinco
 * aspectos en claro y oscuro, sin scroll lateral y con lugar para el dedo. Cada test con su propia persona (la cookie
 * de identidad de e2e). Con MAIL_ATT_SHOTS=<carpeta> guarda capturas para mirarlas.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function person(browser: Browser, width = 1280, theme?: 'light' | 'dark'): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  const email = `mail-${uid()}@${uid()}.mail-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }, ...(theme ? [{ name: 'zs_theme', value: theme, url: baseURL }] : [])]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Mail', locale: 'en' } });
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
  const dir = process.env.MAIL_ATT_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

/** Conecta la cuenta de Gmail de prueba, sincroniza y abre el correo con adjuntos. */
async function connectAndOpen(page: Page): Promise<Locator> {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const card = page.getByTestId('inbox-gmail-card');
  await card.getByRole('link', { name: /Connect (another )?Gmail/ }).click();
  await expect(page.getByText('Gmail is connected.', { exact: false })).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('inbox-gmail-card').getByRole('button', { name: 'Sync now' }).first().click();
  await expect(page.getByTestId('inbox-gmail-card').getByText(/Synced/).first()).toBeVisible({ timeout: 30_000 });
  return openMail(page);
}

async function openMail(page: Page): Promise<Locator> {
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: 'Ana Pérez' }).first().locator('.ib-row-btn').click();
  const list = page.getByTestId('mail-attachments');
  await expect(list).toBeVisible({ timeout: 30_000 });
  return list;
}

for (const width of [1280, 390]) {
  test(`un correo con adjuntos: bajar el chico, abrir el grande en Gmail (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    const list = await connectAndOpen(page);
    const small = list.getByRole('link', { name: /^Download contrato-alquiler\.pdf/ });
    const big = list.getByRole('link', { name: /^Open planos-del-departamento\.zip in Gmail/ });
    await expect(small).toBeVisible();
    await expect(big).toBeVisible();
    await expect(small).toContainText('PDF');
    await expect(big).toContainText('open in Gmail');
    for (const el of [small, big]) expect((await el.boundingBox())!.height, 'alto del adjunto').toBeGreaterThanOrEqual(40);
    await noSideScroll(page);
    await shot(page.locator('.ib-mail', { has: list }), `mail-attachments-${width}`);

    // El chico se baja con su nombre.
    const download = page.waitForEvent('download');
    await small.click();
    expect((await download).suggestedFilename()).toBe('contrato-alquiler.pdf');
    // El grande va a Gmail en otra pestaña (sin seguirlo: es de Google).
    await expect(big).toHaveAttribute('target', '_blank');
    const res = await ctx.request.get((await big.getAttribute('href'))!, { maxRedirects: 0 });
    expect(res.status()).toBe(302);
    expect(new URL(res.headers().location).host).toBe('mail.google.com');
    // Con el teclado: el foco se ve en el adjunto.
    await small.focus();
    await expect(small).toBeFocused();
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('los adjuntos en los cinco aspectos: claro a 1280 y oscuro a 390', async ({ browser }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser);
  await connectAndOpen(owner.page);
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
        const list = await openMail(page);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await noSideScroll(page);
        for (const el of await list.getByRole('link').all()) expect((await el.boundingBox())!.height).toBeGreaterThanOrEqual(40);
        await shot(page.locator('.ib-mail', { has: list }), `mail-attachments-${look}-${theme}-${width}`);
        expect(errors, errors.join('\n')).toEqual([]);
        await ctx.close();
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
