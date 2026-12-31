import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Destacar y Reenviar en la cabecera del visor de fotos y videos, en Lines y en Inbox (WhatsApp falso), como el visor
 * de WhatsApp Web: la estrella destaca la foto sin cerrar el visor (y sigue destacada al volver a abrirlo) y la quita;
 * Reenviar cierra el visor y deja el mensaje elegido para reenviar, como Reenviar en el menú del mensaje. Recorre los
 * cinco aspectos, claro y oscuro, a 1280 y 390: todos los botones de la cabecera entran en el ancho, sin scroll de costado.
 * El video es el de prueba del WhatsApp falso (id "mov-"). Cuenta propia; nombres, números y textos inventados.
 * E2E_SHOTS_DIR=<carpeta> guarda capturas.
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('wa-viewer-star-forward');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'];
type App = 'lines' | 'inbox';

// Con next dev (E2E_DEV) la recarga en caliente no recarga la página a mitad del recorrido.
test.beforeEach(({ page }) => page.route('**/_next/webpack-hmr', (r) => r.abort()));

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Una foto, un texto y un video, del mismo contacto (el texto en el medio: dos medias seguidas son un álbum). */
function events(app: App, who: string, name: string) {
  const tag = uid();
  const chatId = `${who}@s.whatsapp.net`;
  const t0 = Date.now() - 3_600_000;
  const base = { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: who, senderName: name };
  const media = (pid: string, type: string, kind: string) => ({
    url: app === 'lines' ? `evo:${pid}` : '',
    type,
    name: '',
    fetchRef: { providerMessageId: pid, chatId, fromMe: false },
    info: kind === 'video' ? { kind, width: 360, height: 480, duration: 20 } : { kind, width: 480, height: 320 },
  });
  const at = (s: number) => new Date(t0 + s * 1000).toISOString();
  return [
    { ...base, providerMessageId: `pic-${tag}`, body: '', media: media(`pic-${tag}`, 'image/png', 'image'), timestamp: at(10) },
    { ...base, providerMessageId: `txt-${tag}`, body: 'Hello', timestamp: at(600) },
    { ...base, providerMessageId: `mov-${tag}`, body: '', media: media(`mov-${tag}`, 'video/webm', 'video'), timestamp: at(1200) },
  ];
}

/** Abre el visor en el video (la burbuja ya responde al clic) y vuelve a la foto con ←. */
async function openPhoto(page: Page, thread: Locator): Promise<Locator> {
  const thumb = thread.locator('.wa-video-thumb').last();
  await thumb.scrollIntoViewIfNeeded();
  await thumb.click();
  const viewer = page.getByRole('dialog').filter({ has: page.locator('.wa-viewer-stage') });
  await expect(viewer.locator('.wa-viewer-stage video')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(viewer.locator('.wa-viewer-stage img')).toBeVisible();
  return viewer;
}

/** Todos los botones de la cabecera adentro del ancho y del mismo tamaño; la página sin scroll de costado. */
async function headerFits(page: Page, viewer: Locator, width: number) {
  const boxes = await viewer.locator('.wa-viewer-head .wa-icon-btn').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  expect(boxes.length).toBeGreaterThanOrEqual(5);
  for (const b of boxes) {
    expect(b.x >= 0 && b.x + b.width <= width + 1, `${b.x} ${b.width}`).toBe(true);
    expect(Math.abs(b.width - boxes[0].width)).toBeLessThan(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

/** Destacar, ver que sigue al volver a abrir, quitarlo; después Reenviar deja el mensaje elegido. */
async function flow(page: Page, open: () => Promise<Locator>) {
  let viewer = await openPhoto(page, await open());
  const star = viewer.getByTestId('viewer-star');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(viewer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  viewer = await openPhoto(page, await open());
  await expect(viewer.getByTestId('viewer-star')).toHaveAttribute('aria-pressed', 'true');
  await viewer.getByTestId('viewer-star').click();
  await expect(viewer.getByTestId('viewer-star')).toHaveAttribute('aria-pressed', 'false');
  // Reenviar: el visor se cierra y la foto queda elegida para reenviar.
  await viewer.getByTestId('viewer-forward').click();
  await expect(viewer).toHaveCount(0);
  const bar = page.getByTestId('selection-bar').filter({ visible: true });
  await expect(bar).toBeVisible();
  await expect(bar.locator('[data-action="forward"]')).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
}

async function walk(page: Page, request: APIRequestContext, baseURL: string, app: App, open: () => Promise<Locator>) {
  try {
    for (const look of LOOKS) {
      await switchLook(page, look, request);
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        for (const width of [1280, 390]) {
          await test.step(`${app} ${look} ${theme} ${width}`, async () => {
            await page.setViewportSize({ width, height: width > 500 ? 860 : 844 });
            const thread = await open();
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            const viewer = await openPhoto(page, thread);
            await expect(viewer.getByTestId('viewer-star')).toBeVisible();
            await expect(viewer.getByTestId('viewer-forward')).toBeVisible();
            await headerFits(page, viewer, width);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/viewer-star-${app}-${look}-${theme}-${width}.png` });
            // El video: también se destaca y se reenvía; en vez de Copiar foto, imagen en imagen (si el navegador la tiene).
            await page.keyboard.press('ArrowRight');
            await expect(viewer.locator('.wa-viewer-stage video')).toBeVisible();
            await headerFits(page, viewer, width);
            await page.keyboard.press('Escape');
            await expect(viewer).toHaveCount(0);
          });
        }
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL }]);
  }
}

test('Inbox: Star and Forward in the media viewer', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const hook = `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`;
  const who = phone();
  const name = `Destacar ${uid()}`;
  expect((await request.post(hook, { data: { events: events('inbox', who, name) } })).ok()).toBe(true);
  let th: Record<string, unknown> | undefined;
  await expect
    .poll(async () => {
      [th] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [String(acc.id), who]);
      return !!th;
    })
    .toBe(true);
  // Con next dev la primera vez compila la ruta del hilo, más que los 15 s que el cliente espera.
  expect((await request.get(`/api/inbox/threads/${String(th!.id)}`, { timeout: 180_000 })).ok()).toBe(true);
  // El hilo por su rol: una copia oculta del HTML en streaming no cuenta.
  const thread = page.getByRole('region', { name, exact: true });
  const open = async () => {
    await page.goto(`/en/app/inbox?t=${String(th!.id)}`, { waitUntil: 'domcontentloaded' }).catch(() => page.goto(`/en/app/inbox?t=${String(th!.id)}`, { waitUntil: 'domcontentloaded' }));
    await expect(thread.locator('.wa-video-thumb')).toBeVisible({ timeout: 30_000 });
    // El primer cuadro lo dibuja el cliente: con eso la burbuja ya responde al clic.
    await expect(thread.locator('.wa-video-thumb .wa-poster')).toHaveAttribute('data-poster', 'frame', { timeout: 60_000 });
    return thread;
  };
  await page.setViewportSize({ width: 1280, height: 860 });
  await flow(page, open);
  await walk(page, request, baseURL!, 'inbox', open);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Lines: Star and Forward in the media viewer', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Destacar ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const who = phone();
  const name = `Destacar ${uid()}`;
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: events('lines', who, name) } })).ok()).toBe(true);
  let chatId = '';
  await expect
    .poll(async () => {
      chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, `${who}@s.whatsapp.net`]))[0]?.id ?? '');
      return !!chatId;
    })
    .toBe(true);
  // La foto queda bajada (ya no "evo:"), como la ve la persona.
  await expect
    .poll(async () => String((await sql("SELECT media_url FROM groups_messages WHERE chat_id = ? AND media_type LIKE 'image/%'", [chatId]))[0]?.media_url ?? 'x'), { timeout: 20_000 })
    .not.toMatch(/^(evo:.*|x)?$/);
  const thread = page.getByRole('region', { name, exact: true });
  const open = async () => {
    await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'domcontentloaded' });
    await expect(thread.locator('.wa-video-thumb')).toBeVisible({ timeout: 30_000 });
    await expect(thread.locator('.wa-video-thumb .wa-poster')).toHaveAttribute('data-poster', 'frame', { timeout: 60_000 });
    return thread;
  };
  await page.setViewportSize({ width: 1280, height: 860 });
  await flow(page, open);
  await walk(page, request, baseURL!, 'lines', open);
  expect(errors, errors.join('\n')).toEqual([]);
});
