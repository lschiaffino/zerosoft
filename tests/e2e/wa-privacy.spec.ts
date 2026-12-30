import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { openLine } from './helpers/lines-numbers';
import { waLinkIp } from './helpers/wa-link';

/**
 * La privacidad de WhatsApp de Lines y de Inbox, como Ajustes › Privacidad de WhatsApp Web
 * (components/groups/wa/WaPrivacyDialog.tsx): la lista con lo que está puesto, cada fila abre sus opciones, elegir
 * una la guarda en WhatsApp, Esc en las opciones vuelve a la lista con el foco en la fila y Esc en la lista cierra;
 * las confirmaciones de lectura se apagan y prenden en la lista; al abrir de nuevo, lo leído viene del servidor. Y el
 * diálogo en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll de costado. Proveedor falso (nada sale a
 * WhatsApp); por rol y testid. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

test.describe.configure({ timeout: process.env.E2E_DEV === '1' ? 1_200_000 : 480_000 });

ownWorkspace('wa-privacy');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
// next dev (E2E_DEV) compila cada ruta la primera vez, varias a la vez al abrir Ajustes: más margen que en CI.
const LOAD_MS = process.env.E2E_DEV === '1' ? 300_000 : 60_000;

type App = 'lines' | 'inbox';
interface Setup {
  app: App;
  /** El id de la línea o de la cuenta. */
  id: string;
  api: string;
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return errors;
}

async function linesSetup(request: APIRequestContext): Promise<Setup> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Privacy ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  return { app: 'lines', id, api: `/api/groups/privacy?number=${id}` };
}

async function inboxSetup(request: APIRequestContext): Promise<Setup> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  let id = '';
  await expect
    .poll(
      async () => {
        const r = (await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string }; account: { id: string } | null };
        id = r.account?.id ?? '';
        return r.state.status;
      },
      { timeout: 20_000 },
    )
    .toBe('connected');
  return { app: 'inbox', id, api: `/api/inbox/whatsapp/privacy?account=${id}` };
}

async function openPrivacy(page: Page, s: Setup): Promise<Locator> {
  if (s.app === 'lines') {
    await page.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
    const row = page.locator(`[data-number-id="${s.id}"]`);
    await expect(row).toBeVisible({ timeout: LOAD_MS });
    await openLine(row);
    await row.getByTestId('line-privacy-btn').click();
  } else {
    await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
    const card = page.getByTestId('inbox-wa-card').first();
    await card.scrollIntoViewIfNeeded();
    await card.getByTestId('inbox-wa-privacy-btn').click({ timeout: LOAD_MS });
  }
  const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('wa-privacy') });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('wa-privacy-list')).toBeVisible({ timeout: LOAD_MS });
  return dialog;
}

const server = async (request: APIRequestContext, s: Setup) => (await (await request.get(s.api)).json()) as Record<string, string>;

/**
 * Mientras guarda, el diálogo ignora Esc y otro cambio (aria-busy). El servidor ya puede tener el valor nuevo antes de
 * que la respuesta llegue al diálogo: se espera a que termine, como espera la persona.
 */
const idle = (dialog: Locator) => expect(dialog.getByTestId('wa-privacy')).not.toHaveAttribute('aria-busy', 'true');

async function walk(page: Page, request: APIRequestContext, s: Setup) {
  // Arranca con lo de fábrica de WhatsApp: todos ven todo y las confirmaciones prendidas.
  expect(await server(request, s)).toMatchObject({ last: 'all', online: 'all', profile: 'all', status: 'all', groupadd: 'all', readreceipts: 'all' });
  const dialog = await openPrivacy(page, s);
  const lastValue = dialog.getByTestId('wa-privacy-value-last');
  const lastLabel = await lastValue.textContent();

  // Última vez: la fila abre sus opciones con el foco en la flecha; elegir Nadie lo guarda.
  await dialog.getByTestId('wa-privacy-row-last').click();
  await expect(dialog.getByTestId('wa-privacy-screen-last')).toBeVisible();
  await expect(dialog.getByTestId('wa-privacy-back')).toBeFocused();
  const saved = page.waitForResponse((r) => r.url().includes('/privacy') && r.request().method() === 'POST');
  await dialog.getByTestId('wa-privacy-last-none').check();
  expect((await saved).ok()).toBe(true);
  await expect(dialog.getByTestId('wa-privacy-last-none')).toBeChecked();
  await expect.poll(async () => (await server(request, s)).last).toBe('none');
  await idle(dialog);
  // "En línea" igual que la última vez.
  await dialog.getByTestId('wa-privacy-online-match_last_seen').check();
  await expect.poll(async () => (await server(request, s)).online).toBe('match_last_seen');
  await idle(dialog);

  // Esc vuelve a la lista con el diálogo abierto y el foco en la fila; el resumen cambió.
  await page.keyboard.press('Escape');
  await expect(dialog.getByTestId('wa-privacy-screen-last')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('wa-privacy-row-last')).toBeFocused();
  await expect(lastValue).not.toHaveText(lastLabel ?? '');

  // Foto del perfil: Mis contactos; la flecha vuelve.
  await dialog.getByTestId('wa-privacy-row-profile').click();
  await dialog.getByTestId('wa-privacy-profile-contacts').check();
  await expect.poll(async () => (await server(request, s)).profile).toBe('contacts');
  await idle(dialog);
  await dialog.getByTestId('wa-privacy-back').click();
  await expect(dialog.getByTestId('wa-privacy-row-profile')).toBeFocused();

  // Grupos: sin "Nadie" (WhatsApp no lo tiene).
  await dialog.getByTestId('wa-privacy-row-groupadd').click();
  await expect(dialog.getByTestId('wa-privacy-options-groupadd').getByRole('radio')).toHaveCount(2);
  await dialog.getByTestId('wa-privacy-back').click();

  // Confirmaciones de lectura: el interruptor de la lista.
  const receipts = dialog.getByRole('switch');
  await expect(receipts).toBeChecked();
  await receipts.uncheck();
  await expect.poll(async () => (await server(request, s)).readreceipts).toBe('none');
  await idle(dialog);

  // Esc cierra; al abrir de nuevo, todo viene del servidor.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  const again = await openPrivacy(page, s);
  await expect(again.getByRole('switch')).not.toBeChecked();
  await again.getByTestId('wa-privacy-row-last').click();
  await expect(again.getByTestId('wa-privacy-last-none')).toBeChecked();
  await expect(again.getByTestId('wa-privacy-online-match_last_seen')).toBeChecked();
  // Se deja como estaba (el falso sigue vivo entre specs).
  expect((await request.post(s.api, { data: { last: 'all', online: 'all', profile: 'all', readreceipts: 'all' } })).ok()).toBe(true);
  await again.getByTestId('wa-privacy-close').click();
  await expect(again).toBeHidden();
}

for (const app of ['lines', 'inbox'] as const) {
  test(`${app}: WhatsApp privacy, change each setting and read it back`, async ({ page, request }) => {
    const errors = watchErrors(page);
    const s = app === 'lines' ? await linesSetup(request) : await inboxSetup(request);
    await page.setViewportSize({ width: 1280, height: 900 });
    await walk(page, request, s);
    expect(errors).toEqual([]);
  });
}

test('the API refuses what WhatsApp has no option for', async ({ request }) => {
  const s = await linesSetup(request);
  expect((await request.post(s.api, { data: { groupadd: 'none' } })).status()).toBe(400);
  expect((await request.post(s.api, { data: { last: 'contact_blacklist' } })).status()).toBe(400);
  expect((await request.post(s.api, { data: { nope: 'all' } })).status()).toBe(400);
  expect((await request.post(s.api, { data: {} })).status()).toBe(400);
  // Otra línea que no existe: 404.
  expect((await request.get('/api/groups/privacy?number=nope')).status()).toBe(404);
});

test('the privacy dialog: five looks, light and dark, 1280 and 390', async ({ page, request, baseURL }) => {
  const setups = [await linesSetup(request), await inboxSetup(request)];
  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        for (const s of setups) {
          const dialog = await openPrivacy(page, s);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const box = (await dialog.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          // El interruptor dentro del diálogo, y cada fila alta como para tocarla.
          const sw = (await dialog.getByRole('switch').boundingBox())!;
          expect(sw.x + sw.width).toBeLessThanOrEqual(box.x + box.width);
          expect((await dialog.getByTestId('wa-privacy-row-last').boundingBox())!.height).toBeGreaterThanOrEqual(44);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await dialog.screenshot({ path: `${SHOTS}/wa-privacy-${s.app}-${look}-${theme}-${width}.png`, animations: 'disabled' });
          await dialog.getByTestId('wa-privacy-row-last').click();
          await expect(dialog.getByTestId('wa-privacy-screen-last')).toBeVisible();
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await dialog.screenshot({ path: `${SHOTS}/wa-privacy-${s.app}-last-${look}-${theme}-${width}.png`, animations: 'disabled' });
          await page.keyboard.press('Escape');
          await expect(dialog.getByTestId('wa-privacy-screen-last')).toHaveCount(0);
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
        }
      });
    }
  }
  await request.put('/api/profile/look', { data: { look: 'current' } });
});
