import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { openLine } from './helpers/lines-numbers';
import { waLinkIp } from './helpers/wa-link';

/**
 * El perfil de WhatsApp de una línea de Lines y de un número de Inbox, como Ajustes › Perfil de WhatsApp Web
 * (components/groups/wa/WaProfileDialog.tsx): la foto (subirla y sacarla), el nombre y la info con su lápiz, Enter
 * guarda, Esc deja la edición sin cerrar el diálogo y otro Esc lo cierra; los topes de WhatsApp (25 y 139). Y el
 * diálogo en los cinco aspectos, claro y oscuro, a 1280 y 390, con un nombre y una info largos, sin scroll de costado.
 * Proveedor falso (nada sale a WhatsApp); por rol y testid. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

test.describe.configure({ timeout: 480_000 });

ownWorkspace('wa-profile');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
/** Una foto PNG de 1×1 (el navegador la recorta y la manda como JPEG). */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return errors;
}

async function linesLine(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Profile ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  return id;
}

async function inboxAccount(request: APIRequestContext): Promise<string> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  let account = '';
  await expect
    .poll(
      async () => {
        const r = (await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string }; account: { id: string } | null };
        account = r.account?.id ?? '';
        return r.state.status;
      },
      { timeout: 20_000 },
    )
    .toBe('connected');
  return account;
}

/** Abre el perfil desde Ajustes de cada app y devuelve el diálogo. */
async function openProfile(page: Page, app: 'lines' | 'inbox', lineId: string): Promise<Locator> {
  if (app === 'lines') {
    await page.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
    const line = page.locator(`[data-number-id="${lineId}"]`);
    await expect(line).toBeVisible({ timeout: 60_000 });
    await openLine(line);
    await line.getByTestId('line-profile-btn').click();
  } else {
    await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
    const card = page.getByTestId('inbox-wa-card').first();
    await card.scrollIntoViewIfNeeded();
    await card.getByTestId('inbox-wa-profile').click({ timeout: 60_000 });
  }
  const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('wa-profile') });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('wa-profile-name-value')).toBeVisible({ timeout: 60_000 });
  return dialog;
}

async function walkProfile(page: Page, dialog: Locator, tag: string) {
  const name = `Sales ${tag}`;
  // Nombre: el lápiz abre el campo con el nombre de ahora; Enter guarda y el foco vuelve al lápiz.
  await dialog.getByTestId('wa-profile-name-edit').click();
  const nameInput = dialog.getByTestId('wa-profile-name-input');
  await expect(nameInput).toBeFocused();
  await nameInput.fill(name);
  const saved = page.waitForResponse((r) => r.url().includes('/profile') && r.request().method() === 'POST');
  await nameInput.press('Enter');
  expect((await saved).ok()).toBe(true);
  await expect(dialog.getByTestId('wa-profile-name-value')).toHaveText(name);
  await expect(dialog.getByTestId('wa-profile-name-edit')).toBeFocused();

  // Más largo que el tope de WhatsApp: la cuenta queda en negativo y Guardar no se puede.
  await dialog.getByTestId('wa-profile-name-edit').click();
  await nameInput.fill('x'.repeat(26));
  await expect(nameInput).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByTestId('wa-profile-name-save')).toBeDisabled();
  // Vacío: avisa y no guarda.
  await nameInput.fill('');
  await nameInput.press('Enter');
  await expect(dialog.getByTestId('wa-profile-error')).toBeVisible();
  // Esc deja la edición (el nombre de antes sigue) y el diálogo queda abierto.
  await nameInput.press('Escape');
  await expect(nameInput).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('wa-profile-name-value')).toHaveText(name);

  // Info.
  await dialog.getByTestId('wa-profile-about-edit').click();
  const about = dialog.getByTestId('wa-profile-about-input');
  await about.fill(`Open 9 to 6 ${tag}`);
  await dialog.getByTestId('wa-profile-about-save').click();
  await expect(dialog.getByTestId('wa-profile-about-value')).toHaveText(`Open 9 to 6 ${tag}`);

  // Foto: subirla la muestra; sacarla la saca.
  await expect(dialog.getByTestId('wa-profile-photo-img')).toHaveCount(0);
  await dialog.getByTestId('wa-profile-photo-input').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: PNG });
  await expect(dialog.getByTestId('wa-profile-photo-img')).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByTestId('wa-profile-photo')).toHaveAttribute('data-has-photo', '');
  await dialog.getByTestId('wa-profile-photo-remove').click();
  await expect(dialog.getByTestId('wa-profile-photo-img')).toHaveCount(0);
  await expect(dialog.getByTestId('wa-profile-photo-remove')).toHaveCount(0);

  // Esc cierra el diálogo; al abrirlo de nuevo, lo guardado viene de WhatsApp.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

test('Lines and Inbox: change the WhatsApp profile name, about and photo', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const line = await linesLine(request);
  const account = await inboxAccount(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  // Lo que arranca cada línea: el perfil de ejemplo del WhatsApp falso, leído de cada app.
  expect(await (await request.get(`/api/groups/profile?number=${line}`)).json()).toMatchObject({ name: 'zerosoft', picture: '' });
  expect(await (await request.get(`/api/inbox/whatsapp/profile?account=${account}`)).json()).toMatchObject({ name: 'zerosoft', picture: '' });

  await walkProfile(page, await openProfile(page, 'lines', line), tag);
  const linesNow = (await (await request.get(`/api/groups/profile?number=${line}`)).json()) as { name: string; about: string; picture: string };
  expect(linesNow).toMatchObject({ name: `Sales ${tag}`, about: `Open 9 to 6 ${tag}`, picture: '' });
  const reopened = await openProfile(page, 'lines', line);
  await expect(reopened.getByTestId('wa-profile-name-value')).toHaveText(`Sales ${tag}`);
  await reopened.getByTestId('wa-profile-close').click();
  await expect(reopened).toBeHidden();

  await walkProfile(page, await openProfile(page, 'inbox', account), tag);
  const inboxNow = (await (await request.get(`/api/inbox/whatsapp/profile?account=${account}`)).json()) as { name: string; about: string };
  expect(inboxNow).toMatchObject({ name: `Sales ${tag}`, about: `Open 9 to 6 ${tag}` });
  expect(errors).toEqual([]);
});

test('the WhatsApp profile dialog: five looks, light and dark, 1280 and 390, long name and about', async ({ page, request, baseURL }) => {
  const line = await linesLine(request);
  const account = await inboxAccount(request);
  // Lo más largo que deja WhatsApp, sin espacios en el nombre: tiene que cortar de renglón sin correr el diálogo.
  const long = { name: 'W'.repeat(25), about: `${'Supercalifragilistic'.repeat(4)} ${'a'.repeat(58)}`.slice(0, 139) };
  expect((await request.post(`/api/groups/profile?number=${line}`, { data: long })).ok()).toBe(true);
  expect((await request.post(`/api/inbox/whatsapp/profile?account=${account}`, { data: long })).ok()).toBe(true);
  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        for (const app of ['lines', 'inbox'] as const) {
          const dialog = await openProfile(page, app, app === 'lines' ? line : account);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(dialog.getByTestId('wa-profile-name-value')).toHaveText(long.name);
          await expect(dialog.getByTestId('wa-profile-about-value')).toHaveText(long.about);
          // El diálogo entero a la vista de costado, y el nombre largo dentro de él.
          const box = (await dialog.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          const nameBox = (await dialog.getByTestId('wa-profile-name-value').boundingBox())!;
          expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(box.x + box.width);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await dialog.screenshot({ path: `${SHOTS}/wa-profile-${app}-${look}-${theme}-${width}.png`, animations: 'disabled' });
          // Editando, el campo y su cuenta entran en el ancho.
          await dialog.getByTestId('wa-profile-about-edit').click();
          await expect(dialog.getByTestId('wa-profile-about-input')).toBeFocused();
          const editBox = (await dialog.getByTestId('wa-profile-about-save').boundingBox())!;
          expect(editBox.x + editBox.width).toBeLessThanOrEqual(box.x + box.width);
          await page.keyboard.press('Escape');
          await expect(dialog.getByTestId('wa-profile-about-input')).toHaveCount(0);
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        }
      });
    }
  }
  await request.put('/api/profile/look', { data: { look: 'current' } });
});
