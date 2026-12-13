import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { syncGmail } from './helpers/inbox-gmail';

/**
 * Inbox, tres detalles del recorrido (cuenta de Gmail de prueba):
 * - el marco del HTML de un correo toma el alto de su contenido (sin espacio vacío abajo ni scroll adentro);
 * - a 390 el renglón de abajo del título del hilo (canal y dirección) se lee entero, no "Gmail…";
 * - a 390 la fila de herramientas de "Mensaje nuevo" entra en un renglón: subrayado, tachado y cita van al menú
 *   "Más formato" (se cierra con Esc sin cerrar el diálogo, y tocando afuera).
 * 1280 y 390, los cinco aspectos en claro y oscuro, sin scroll lateral. Con MOBILE_POLISH_SHOTS=<carpeta> guarda
 * capturas. Datos inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function person(browser: Browser, width: number): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
  const email = `polish-${uid()}@${uid()}.mail-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Polish', locale: 'en' } });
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
  const dir = process.env.MOBILE_POLISH_SHOTS;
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
  await syncGmail(page);
}

/** El correo del banco (el de HTML de la cuenta de prueba). */
async function openBank(page: Page): Promise<Locator> {
  await page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: 'Banco' }).first().locator('.ib-row-btn').click();
  const frame = page.getByTestId('mail-html');
  await expect(frame).toBeVisible({ timeout: 30_000 });
  return frame;
}

/** El marco mide lo que su documento: sin scroll adentro y sin más de unos px vacíos abajo. */
async function frameFits(page: Page, frame: Locator) {
  await expect(frame).toHaveAttribute('data-fit', '1', { timeout: 15_000 });
  const inner = page.frameLocator('[data-testid="mail-html"]');
  await expect(inner.getByRole('heading', { name: 'Tu resumen' })).toBeVisible();
  await expect
    .poll(async () => {
      const box = (await frame.boundingBox())!;
      const doc = await inner.locator('html').evaluate((html) => {
        const cs = getComputedStyle(html);
        const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
        return { scroll: html.scrollHeight - html.clientHeight, content: document.body.getBoundingClientRect().height + pad };
      });
      // Sin scroll adentro, y lo que sobra abajo (alto del marco menos el contenido y el borde) es casi nada.
      return doc.scroll <= 1 && box.height - doc.content <= 6;
    }, { timeout: 15_000 })
    .toBe(true);
  // El correo de prueba es corto: el marco quedó bastante más chico que los 420px fijos de antes.
  expect((await frame.boundingBox())!.height).toBeLessThan(400);
}

/** El renglón de abajo del título del hilo se ve entero (sin "…") en el teléfono; en escritorio queda dentro de la cabecera. */
async function subtitleReadable(page: Page, mobile: boolean) {
  const sub = page.getByTestId('inbox-thread-sub');
  await expect(sub).toBeVisible();
  await expect(page.getByTestId('inbox-thread-channel')).toBeVisible();
  if (mobile) expect(await sub.evaluate((el) => el.scrollWidth - el.clientWidth), 'el renglón del canal se corta').toBeLessThanOrEqual(1);
  const head = (await page.locator('.ib-convo-head').boundingBox())!;
  const box = (await sub.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(head.x + head.width + 1);
}

/** "Mensaje nuevo" (tecla C): la fila de herramientas del mensaje. */
async function openNewMessage(page: Page): Promise<Locator> {
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.keyboard.press('c');
  const dialog = page.getByRole('dialog', { name: 'New message' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Formatting' })).toBeVisible();
  return dialog;
}

/** Las herramientas visibles de la fila están en un solo renglón y dentro del diálogo. */
async function toolsOneRow(dialog: Locator) {
  const tools = dialog.locator('.ib-compose-label-tools');
  // Centros verticales: los botones tienen altos distintos (el de AI es más bajo en escritorio) y van centrados.
  const mids = await tools.evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>('button')]
      .filter((b) => b.offsetParent !== null && b.closest('[role="menu"]') === null)
      .map((b) => {
        const r = b.getBoundingClientRect();
        return Math.round(r.top + r.height / 2);
      }),
  );
  expect(mids.length).toBeGreaterThan(3);
  expect(Math.max(...mids) - Math.min(...mids), 'la fila de herramientas ocupa más de un renglón').toBeLessThanOrEqual(4);
  const d = (await dialog.boundingBox())!;
  const t = (await tools.boundingBox())!;
  expect(t.x).toBeGreaterThanOrEqual(d.x - 1);
  expect(t.x + t.width).toBeLessThanOrEqual(d.x + d.width + 1);
}

for (const width of [1280, 390]) {
  test(`el marco del correo se ajusta, el subtítulo se lee y "Mensaje nuevo" entra en un renglón (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    test.slow(process.env.E2E_DEV === '1');
    const { ctx, page } = await person(browser, width);
    const errors = watchErrors(page);
    await connectGmail(page);

    // El marco del HTML toma el alto del correo, también después de "Load images".
    const frame = await openBank(page);
    await frameFits(page, frame);
    await subtitleReadable(page, width < 500);
    await noSideScroll(page);
    await shot(page.locator('.ib-convo'), `thread-${width}`);
    await page.getByRole('button', { name: 'Load images' }).click();
    await expect(page.getByRole('button', { name: 'Load images' })).toHaveCount(0);
    await frameFits(page, frame);

    // "Mensaje nuevo": la fila de herramientas en un renglón.
    const dialog = await openNewMessage(page);
    await toolsOneRow(dialog);
    const more = dialog.getByTestId('email-format-more');
    const body = dialog.getByLabel('Message', { exact: true });
    if (width >= 1024) {
      // Con lugar, los siete botones están en la barra y no hay menú.
      await expect(more).toBeHidden();
      for (const k of ['underline', 'strike', 'quote']) await expect(dialog.getByTestId(`email-format-${k}`)).toBeVisible();
    } else {
      for (const k of ['underline', 'strike', 'quote']) await expect(dialog.getByTestId(`email-format-${k}`)).toBeHidden();
      for (const name of ['Bold', 'Italic', 'Link', 'List']) await expect(dialog.getByRole('group', { name: 'Formatting' }).getByRole('button', { name, exact: true })).toBeVisible();
      await expect(more).toBeVisible();
      expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      // El menú: abre, Esc lo cierra sin cerrar el diálogo y el foco vuelve al botón.
      await more.click();
      const menu = dialog.getByRole('menu', { name: 'More formatting' });
      await expect(menu).toBeVisible();
      await expect(more).toHaveAttribute('aria-expanded', 'true');
      await expect(menu.getByRole('menuitem').first()).toBeFocused();
      for (const it of await menu.getByRole('menuitem').all()) expect((await it.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      const m = (await menu.boundingBox())!;
      expect(m.x).toBeGreaterThanOrEqual(0);
      expect(m.x + m.width).toBeLessThanOrEqual(width);
      await noSideScroll(page);
      await shot(dialog, `new-message-menu-${width}`);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(dialog).toBeVisible();
      await expect(more).toBeFocused();
      // Un toque afuera también lo cierra.
      await more.click();
      await expect(menu).toBeVisible();
      await dialog.getByRole('textbox', { name: 'Subject' }).click();
      await expect(menu).toBeHidden();
      await expect(dialog).toBeVisible();
      // Elegir del menú da formato a lo seleccionado.
      await body.fill('hola mundo');
      await body.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 10));
      await more.click();
      await menu.getByTestId('email-format-menu-underline').click();
      await expect(menu).toBeHidden();
      await expect(body).toHaveValue('hola ++mundo++');
      // Las flechas recorren el menú.
      await more.click();
      await expect(menu.getByTestId('email-format-menu-underline')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(menu.getByTestId('email-format-menu-strike')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    }
    await noSideScroll(page);
    await shot(dialog, `new-message-${width}`);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(errors, errors.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('los tres detalles en los cinco aspectos: claro a 1280 y oscuro a 390', async ({ browser }) => {
  test.setTimeout(360_000);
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
        await test.step(`${look}/${theme}/${width}`, async () => {
          const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
          await ctx.addCookies([
            { name: 'zs_e2e_as', value: owner.email, url: baseURL },
            { name: 'zs_theme', value: theme, url: baseURL },
          ]);
          const page = await ctx.newPage();
          const errors = watchErrors(page);
          const frame = await openBank(page);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await frameFits(page, frame);
          await subtitleReadable(page, width < 500);
          await noSideScroll(page);
          await shot(page.locator('.ib-convo'), `thread-${look}-${theme}-${width}`);
          const dialog = await openNewMessage(page);
          await toolsOneRow(dialog);
          if (width < 500) {
            await dialog.getByTestId('email-format-more').click();
            await expect(dialog.getByRole('menu', { name: 'More formatting' })).toBeVisible();
          }
          await noSideScroll(page);
          await shot(dialog, `new-message-${look}-${theme}-${width}`);
          expect(errors, errors.join('\n')).toEqual([]);
          await ctx.close();
        });
      }
    }
  } finally {
    await owner.ctx.close();
  }
});
