import path from 'path';
import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';
import { switchLook } from './helpers/look';

/**
 * Estados de WhatsApp (historias de 24 h) en Lines y en Inbox, como la pestaña Estados de WhatsApp Web (WhatsApp falso):
 * - los estados que llegan por el webhook aparecen en Estados (sidebar), con su anillo, en "Recientes";
 * - el visor a pantalla completa: pausa, siguiente y anterior (botones y flechas), texto, foto y video; Esc cierra;
 * - lo visto queda visto (en la base y en "Vistos");
 * - publicar un estado de texto propio (el modal cierra con Esc y con el telón) queda en "Mi estado";
 * - a 1280 y 390 sin scroll lateral, y en los cinco aspectos, claro a 1280 y oscuro a 390.
 * Nombres y números inventados. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

const FIRST_MS = 60_000;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
}

async function shot(page: Page, name: string) {
  await noSideScroll(page);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `wa-status-${name}.png`) });
}

/** Tres estados de una persona (texto, foto y video) y uno de otra, como los normaliza el webhook. */
function stories(author: string, name: string, other: string, otherName: string) {
  const at = (minAgo: number) => new Date(Date.now() - minAgo * 60_000).toISOString();
  const base = { type: 'story', chatId: 'status@broadcast', fromMe: false };
  const media = (id: string, type: string) => ({ type, fetchRef: { providerMessageId: id, chatId: 'status@broadcast', fromMe: false } });
  const img = `img-st-${uid()}`;
  const mov = `mov-st-${uid()}`;
  return [
    { ...base, providerMessageId: `st-${uid()}`, authorPhone: author, authorName: name, kind: 'text', body: 'Abrimos el sábado de 10 a 14', bg: '#2f5d8a', timestamp: at(50) },
    { ...base, providerMessageId: img, authorPhone: author, authorName: name, kind: 'image', body: 'La vidriera nueva', media: media(img, 'image/png'), timestamp: at(40) },
    { ...base, providerMessageId: mov, authorPhone: author, authorName: name, kind: 'video', body: '', media: media(mov, 'video/webm'), timestamp: at(30) },
    // Como lo manda Evolution (status@broadcast): pasa por el mismo parser que en producción.
    {
      type: 'fake_evolution',
      body: {
        event: 'messages.upsert',
        data: {
          key: { remoteJid: 'status@broadcast', fromMe: false, id: `st-${uid()}`, participant: `${other}@s.whatsapp.net` },
          pushName: otherName,
          message: { extendedTextMessage: { text: 'De viaje hasta el lunes', backgroundArgb: 0xff8a3d3d } },
          messageTimestamp: Math.floor(Date.now() / 1000) - 20 * 60,
        },
      },
    },
  ];
}

/** Un número falso de Lines conectado que recibió estados de dos personas. */
async function linesStatuses(request: APIRequestContext): Promise<{ numberId: string; name: string; otherName: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Estados ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const name = `Rosalía ${uid()}`;
  const otherName = `Teodoro ${uid()}`;
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: stories(phone(), name, phone(), otherName) } })).ok()).toBe(true);
  return { numberId, name, otherName };
}

/** El WhatsApp falso de Inbox conectado, con estados de dos personas. */
async function inboxStatuses(request: APIRequestContext): Promise<{ accountId: string; name: string; otherName: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect
    .poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 })
    .toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const name = `Clementina ${uid()}`;
  const otherName = `Baltasar ${uid()}`;
  expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: stories(phone(), name, phone(), otherName) } })).ok()).toBe(true);
  return { accountId: String(acc.id), name, otherName };
}

const person = (page: Page, name: string) => page.getByTestId('wa-status-person').filter({ hasText: name });

/** Abre a esa persona, pausa y recorre sus tres estados con botones y flechas; Esc cierra y queda en Vistos. */
async function walkViewer(page: Page, name: string, width: number, app: string) {
  const row = person(page, name);
  await expect(row).toHaveAttribute('data-viewed', '0');
  await row.click();
  const viewer = page.getByRole('dialog', { name: new RegExp(name) });
  await expect(viewer).toBeVisible();
  await expect(viewer).toHaveAttribute('data-testid', 'wa-status-viewer');
  await viewer.getByTestId('wa-status-pause').click();
  await expect(viewer.getByTestId('wa-status-pause')).toHaveAttribute('aria-pressed', 'true');
  await expect(viewer).toHaveAttribute('data-index', '0');
  await expect(viewer).toHaveAttribute('data-kind', 'text');
  await shot(page, `${app}-viewer-text-${width}`);
  await page.keyboard.press('ArrowRight');
  await expect(viewer).toHaveAttribute('data-index', '1');
  await expect(viewer).toHaveAttribute('data-kind', 'image');
  // La foto se baja del WhatsApp falso a pedido: la ruta la da como imagen.
  const src = await viewer.locator('img[data-testid="wa-status-content"]').getAttribute('src');
  const file = await page.request.get(src!, { timeout: FIRST_MS });
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toMatch(/^image\//);
  await expect
    .poll(() => viewer.locator('img[data-testid="wa-status-content"]').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { timeout: FIRST_MS })
    .toBe(true);
  await shot(page, `${app}-viewer-image-${width}`);
  await viewer.getByTestId('wa-status-next').click();
  await expect(viewer).toHaveAttribute('data-index', '2');
  await expect(viewer).toHaveAttribute('data-kind', 'video');
  await expect(viewer.locator('video[data-testid="wa-status-content"]')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(viewer).toHaveAttribute('data-index', '1');
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  // Los tres quedaron vistos: la persona pasa a Vistos; la otra sigue en Recientes.
  await expect(page.getByTestId('wa-status-viewed').getByTestId('wa-status-person').filter({ hasText: name })).toHaveAttribute('data-viewed', '1');
  await expect(row).toBeFocused();
}

/** Publica un estado de texto propio (el modal cierra antes con Esc y con el telón). */
async function postOwn(page: Page, text: string) {
  const mine = page.getByTestId('wa-status-mine');
  // Otros tests de la cuenta demo pueden haber publicado antes: se cuenta uno más que al empezar.
  const count = async () => Number(/\d+/.exec((await mine.textContent()) ?? '')?.[0] ?? 0);
  const before = await count();
  const add = page.getByTestId('wa-status-add');
  await add.click();
  const compose = page.getByTestId('wa-status-compose');
  await expect(compose).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(compose).toBeHidden();
  await add.click();
  await expect(compose).toBeVisible();
  // El telón: la esquina de la página, fuera del modal.
  await page.mouse.click(5, 5);
  await expect(compose).toBeHidden();
  await add.click();
  await expect(page.getByTestId('wa-status-post')).toBeDisabled();
  await page.getByTestId('wa-status-text').fill(text);
  const swatches = page.getByTestId('wa-status-bg');
  await swatches.nth(2).click();
  await expect(swatches.nth(2)).toHaveAttribute('aria-checked', 'true');
  const posted = page.waitForResponse((r) => /\/api\/(groups|inbox)\/status$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
  await page.getByTestId('wa-status-post').click();
  expect((await posted).status()).toBe(201);
  await expect(compose).toBeHidden();
  await expect.poll(count).toBe(before + 1);
  await mine.click();
  const viewer = page.getByTestId('wa-status-viewer');
  await expect(viewer).toBeVisible();
  await expect(viewer.getByTestId('wa-status-content')).toContainText(text);
  await viewer.getByTestId('wa-status-close').click();
  await expect(viewer).toBeHidden();
}

for (const width of [1280, 390]) {
  test.describe(`a ${width}`, () => {
    test.beforeEach(async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width, height: 800 });
    });

    test('Lines: ver los estados de los contactos y publicar uno de texto', async ({ page, request }) => {
      const errors = watchErrors(page);
      const { numberId, name, otherName } = await linesStatuses(request);
      await page.goto('/en/app/lines/status', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('wa-status')).toBeVisible({ timeout: FIRST_MS });
      if (width === 1280) await expect(page.locator('a[href$="/app/lines/status"][aria-current="page"]').first()).toBeVisible();
      await expect(person(page, otherName)).toHaveAttribute('data-viewed', '0');
      await shot(page, `lines-list-${width}`);
      await walkViewer(page, name, width, 'lines');
      await expect.poll(async () => Number((await sql('SELECT COUNT(*) AS n FROM wa_statuses WHERE app = ? AND account_id = ? AND viewed_at IS NOT NULL', ['lines', numberId]))[0].n)).toBe(3);
      // La otra persona sigue sin ver.
      await expect(person(page, otherName)).toHaveAttribute('data-viewed', '0');
      await postOwn(page, `Hoy cerramos temprano ${uid()}`);
      const [own] = await sql('SELECT bg, from_me FROM wa_statuses WHERE app = ? AND account_id = ? AND from_me = 1', ['lines', numberId]);
      expect(own).toMatchObject({ from_me: 1 });
      await shot(page, `lines-after-${width}`);
      // Recargar: lo visto sigue visto.
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByTestId('wa-status-viewed').getByTestId('wa-status-person').filter({ hasText: name })).toBeVisible();
      expect(errors, errors.join('\n')).toEqual([]);
    });

    test('Inbox: ver los estados de los contactos y publicar uno de texto', async ({ page, request }) => {
      const errors = watchErrors(page);
      const { accountId, name, otherName } = await inboxStatuses(request);
      await page.goto('/en/app/inbox/status', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('wa-status')).toBeVisible({ timeout: FIRST_MS });
      if (width === 1280) await expect(page.locator('a[href$="/app/inbox/status"][aria-current="page"]').first()).toBeVisible();
      await expect(person(page, otherName)).toHaveAttribute('data-viewed', '0');
      await shot(page, `inbox-list-${width}`);
      await walkViewer(page, name, width, 'inbox');
      await expect.poll(async () => Number((await sql('SELECT COUNT(*) AS n FROM wa_statuses WHERE app = ? AND account_id = ? AND viewed_at IS NOT NULL', ['inbox', accountId]))[0].n)).toBeGreaterThanOrEqual(3);
      await postOwn(page, `Vuelvo el martes ${uid()}`);
      expect((await sql('SELECT 1 FROM wa_statuses WHERE app = ? AND account_id = ? AND from_me = 1', ['inbox', accountId])).length).toBeGreaterThanOrEqual(1);
      await shot(page, `inbox-after-${width}`);
      expect(errors, errors.join('\n')).toEqual([]);
    });
  });
}

async function lookPage(browser: Browser, baseURL: string, theme: 'light' | 'dark', width: number) {
  const context = await browser.newContext({ baseURL });
  await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
  const page = await context.newPage();
  await page.setViewportSize({ width, height: 800 });
  return { context, page };
}

test('Estados en Lines e Inbox, en los cinco aspectos, claro a 1280 y oscuro a 390', async ({ browser, baseURL, request }, info) => {
  test.setTimeout(480_000);
  const a = await linesStatuses(request);
  const b = await inboxStatuses(request);
  try {
    for (const look of LOOKS) {
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        const { context, page } = await lookPage(browser, baseURL!, theme, width);
        await switchLook(page, look, context.request);
        const errors = watchErrors(page);
        for (const [app, url, who] of [
          ['lines', '/en/app/lines/status', a.otherName],
          ['inbox', '/en/app/inbox/status', b.otherName],
        ] as const) {
          await page.goto(url, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(person(page, who)).toBeVisible({ timeout: FIRST_MS });
          await noSideScroll(page);
          await info.attach(`status-${app}-${look}-${theme}-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
          if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `wa-status-look-${app}-${look}-${theme}-${width}.png`) });
          await person(page, who).click();
          const viewer = page.getByTestId('wa-status-viewer');
          await expect(viewer).toBeVisible();
          await viewer.getByTestId('wa-status-pause').click();
          await noSideScroll(page);
          if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `wa-status-look-${app}-viewer-${look}-${theme}-${width}.png`) });
          await page.keyboard.press('Escape');
          await expect(viewer).toBeHidden();
        }
        expect(errors, errors.join('\n')).toEqual([]);
        await context.close();
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
