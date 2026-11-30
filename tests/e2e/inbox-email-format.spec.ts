import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

/**
 * Inbox, correos con formato y firma (cuenta de Gmail de prueba): la firma se guarda en Ajustes (Esc vuelve a lo
 * guardado), los botones del campo (y ⌘B) arman negrita, cursiva, link y lista, y la respuesta sale con la firma.
 * 1280 y 390, los cinco aspectos en claro y oscuro, sin scroll lateral y con lugar para el dedo. Con
 * MAIL_FORMAT_SHOTS=<carpeta> guarda capturas. Datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const email = `fmt-${uid()}@${uid()}.mail-e2e.test`;
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Fmt', locale: 'en' } });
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
  const dir = process.env.MAIL_FORMAT_SHOTS;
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

async function openMartin(page: Page): Promise<Locator> {
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: 'Martín' }).first().locator('.ib-row-btn').click();
  const field = page.getByRole('textbox', { name: 'Reply' });
  await expect(field).toBeVisible({ timeout: 30_000 });
  return field;
}

for (const width of [1280, 390]) {
  test(`firma y formato en un correo (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    await connectGmail(page);

    // La firma: se escribe, Esc vuelve a lo guardado, se guarda.
    const sig = page.getByTestId('gmail-signature');
    await sig.fill('Algo que no va');
    await sig.press('Escape');
    await expect(sig).toHaveValue('');
    await sig.fill('Ana Prueba\n*Ventas*');
    await page.getByRole('button', { name: 'Save signature' }).click();
    await expect(page.getByText('Signature saved')).toBeVisible();
    await noSideScroll(page);
    await shot(page.getByTestId('inbox-gmail-card'), `signature-${width}`);

    // El campo: los botones de formato (con lugar para el dedo) y ⌘B.
    const field = await openMartin(page);
    const group = page.getByRole('group', { name: 'Formatting' });
    for (const name of ['Bold', 'Italic', 'Link', 'List']) {
      const b = group.getByRole('button', { name });
      await expect(b).toBeVisible();
      expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    }
    await field.fill('Voy seguro');
    await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 10));
    await group.getByRole('button', { name: 'Bold' }).click();
    await expect(field).toHaveValue('Voy **seguro**');
    await field.press('End');
    await field.pressSequentially(' y llevo ');
    await field.press('ControlOrMeta+b');
    await expect(field).toHaveValue('Voy **seguro** y llevo ****');
    await field.fill('Voy **seguro**');
    await noSideScroll(page);
    await shot(page.locator('.ib-composer'), `composer-format-${width}`);

    // Sale con la firma; el correo mandado se ve sin las marcas.
    const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/inbox\/threads\/[^/]+\/messages$/.test(r.url()));
    await field.press('ControlOrMeta+Enter');
    expect(((await sent).postDataJSON() as { body: string }).body).toBe('Voy **seguro**');
    const mine = page.locator('.ib-mail.is-me').last();
    await expect(mine).toContainText('Voy seguro', { timeout: 30_000 });
    await expect(mine).toContainText('Ana Prueba');
    await expect(mine).not.toContainText('**');
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('el campo con formato en los cinco aspectos: claro a 1280 y oscuro a 390', async ({ browser }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const owner = await person(browser, 1280);
  await connectGmail(owner.page);
  try {
    for (const look of LOOKS) {
      const set = await owner.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        // La misma persona (ya hizo el onboarding), con el tema y el ancho de esta pasada.
        const baseURL = test.info().project.use.baseURL as string;
        const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
        await ctx.addCookies([
          { name: 'zs_e2e_as', value: owner.email, url: baseURL },
          { name: 'zs_theme', value: theme, url: baseURL },
        ]);
        const page = await ctx.newPage();
        const errors = watchErrors(page);
        await openMartin(page);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await noSideScroll(page);
        await shot(page.locator('.ib-composer'), `composer-${look}-${theme}-${width}`);
        expect(errors, errors.join('\n')).toEqual([]);
        await ctx.close();
      }
    }
  } finally {
    await owner.ctx.close();
  }
});

for (const width of [1280, 390]) {
  test(`formato en "Mensaje nuevo" y ⌘Z lo deshace (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    await connectGmail(page);

    // En el campo de respuesta: negrita con el botón y ⌘Z vuelve a lo de antes.
    const field = await openMartin(page);
    await field.fill('Voy seguro');
    await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 10));
    await page.getByRole('group', { name: 'Formatting' }).getByRole('button', { name: 'Bold' }).click();
    await expect(field).toHaveValue('Voy **seguro**');
    await field.press('ControlOrMeta+z');
    await expect(field).toHaveValue('Voy seguro');

    // "Mensaje nuevo": los mismos botones (con lugar para el dedo), ⌘I y ⌘Z.
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await page.keyboard.press('c');
    const dialog = page.getByRole('dialog', { name: 'New message' });
    await expect(dialog).toBeVisible();
    const group = dialog.getByRole('group', { name: 'Formatting' });
    for (const name of ['Bold', 'Italic', 'Link', 'List']) expect((await group.getByRole('button', { name }).boundingBox())!.height).toBeGreaterThanOrEqual(40);
    const body = dialog.getByLabel('Message', { exact: true });
    await body.fill('uno\ndos');
    await body.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 7));
    await group.getByRole('button', { name: 'List' }).click();
    await expect(body).toHaveValue('- uno\n- dos');
    await body.press('ControlOrMeta+z');
    await expect(body).toHaveValue('uno\ndos');
    await body.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 3));
    await body.press('ControlOrMeta+i');
    await expect(body).toHaveValue('*uno*\ndos');
    await noSideScroll(page);
    await shot(dialog, `new-message-format-${width}`);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}
