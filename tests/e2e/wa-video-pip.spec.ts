import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * Imagen en imagen en el visor de videos, en Lines y en Inbox, como en WhatsApp de escritorio: el botón del visor (o
 * el de los controles del navegador) pasa el video a una ventanita flotante, el visor se cierra y el video sigue
 * sonando mientras se usa el chat; al cerrar la ventanita se para. Una foto no tiene el botón. En los cinco aspectos,
 * claro y oscuro, a 1280 y 390: el botón mide lo mismo que Cerrar, entra en la cabecera y no hay scroll de costado.
 *
 * El video es el de prueba del WhatsApp falso (id "mov-"). Cuenta propia; nombres, números y textos inventados.
 * Guarda capturas del visor en cada aspecto (ver SHOTS).
 */

test.describe.configure({ timeout: 600_000 });

const email = ownWorkspace('wa-video-pip');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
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

/** Una foto y después un video, del mismo contacto. */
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
    info: kind === 'video' ? { kind, width: 360, height: 480, duration: 20 } : { kind },
  });
  const at = (s: number) => new Date(t0 + s * 1000).toISOString();
  return [
    // Un texto en el medio: dos medias seguidas se juntan en un álbum.
    { ...base, providerMessageId: `pic-${tag}`, body: '', media: media(`pic-${tag}`, 'image/jpeg', 'image'), timestamp: at(10) },
    { ...base, providerMessageId: `txt-${tag}`, body: 'Hello', timestamp: at(600) },
    { ...base, providerMessageId: `mov-${tag}`, body: '', media: media(`mov-${tag}`, 'video/webm', 'video'), timestamp: at(1200) },
  ];
}

// En el CI las capturas van al artefacto e2e-results (shots/); afuera, con PIP_SHOTS=<carpeta>.
const SHOTS = process.env.PIP_SHOTS ?? (process.env.CI ? 'e2e-results/shots' : '');

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pip-${name}.png` });
}

/** Lo que hay en la ventanita: un video del contenedor de imagen en imagen, sonando. */
const pipState = (page: Page) =>
  page.evaluate(() => {
    const el = document.pictureInPictureElement as HTMLVideoElement | null;
    return { inPip: !!el, inHost: !!el?.closest('[data-testid="wa-pip-host"]'), paused: el?.paused ?? true, time: el?.currentTime ?? 0 };
  });

/** Abre el video en el visor y lo deja sonando (mudo: el navegador sin pantalla no tiene salida de audio). */
async function openVideo(page: Page, thread: Locator): Promise<Locator> {
  const thumb = thread.locator('.wa-video-thumb').last();
  await thumb.scrollIntoViewIfNeeded();
  await thumb.click();
  const viewer = page.getByRole('dialog').filter({ has: page.locator('.wa-viewer-stage') });
  const video = viewer.locator('.wa-viewer-stage video');
  await expect(video).toBeVisible();
  await video.evaluate((v: HTMLVideoElement) => {
    v.muted = true;
    return v.play().catch(() => undefined);
  });
  return viewer;
}

async function walk(page: Page, thread: Locator) {
  // El botón entra en la cabecera, mide lo mismo que Cerrar, y la página no se corre de costado.
  const viewer = await openVideo(page, thread);
  const pip = viewer.getByTestId('viewer-pip');
  await expect(pip).toBeVisible();
  const [p, c] = await Promise.all([pip.boundingBox(), viewer.locator('.wa-viewer-head button').last().boundingBox()]);
  expect(Math.abs(p!.width - c!.width)).toBeLessThan(1);
  expect(Math.abs(p!.height - c!.height)).toBeLessThan(1);
  expect(p!.x + p!.width).toBeLessThanOrEqual(c!.x + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  return viewer;
}

async function flow(page: Page, open: () => Promise<Locator>, otherRow: Locator) {
  const thread = await open();
  const viewer = await openVideo(page, thread);
  // En la foto no hay botón; en el video sí.
  await page.keyboard.press('ArrowLeft');
  await expect(viewer.locator('.wa-viewer-stage img')).toBeVisible();
  await expect(viewer.getByTestId('viewer-pip')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(viewer.locator('.wa-viewer-stage video')).toBeVisible();
  await viewer.locator('.wa-viewer-stage video').evaluate((v: HTMLVideoElement) => {
    v.muted = true;
    return v.play().catch(() => undefined);
  });
  await viewer.getByTestId('viewer-pip').click();
  // El visor se cierra y el video sigue en la ventanita, sonando.
  await expect(viewer).toHaveCount(0);
  await expect.poll(() => pipState(page).then((s) => s.inPip && s.inHost && !s.paused)).toBe(true);
  const t1 = (await pipState(page)).time;
  await expect.poll(() => pipState(page).then((s) => s.time), { timeout: 10_000 }).toBeGreaterThan(t1);
  // Se puede seguir usando el chat y cambiar a otro: el video no se corta.
  await expect(thread.getByRole('textbox').first()).toBeVisible();
  await otherRow.click();
  await expect.poll(() => pipState(page).then((s) => s.inPip && !s.paused)).toBe(true);
  // Al cerrar la ventanita, el video se para y se va.
  await page.evaluate(() => document.exitPictureInPicture());
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-testid="wa-pip-host"] video').length)).toBe(0);
  await expect.poll(() => pipState(page).then((s) => s.inPip)).toBe(false);

  // Con el botón de imagen en imagen de los controles del navegador, lo mismo (el evento es el mismo).
  const again = await openVideo(page, await open());
  await again.locator('.wa-viewer-stage video').evaluate((v: HTMLVideoElement) => v.requestPictureInPicture().then(() => undefined));
  await expect(again).toHaveCount(0);
  await expect.poll(() => pipState(page).then((s) => s.inPip && s.inHost)).toBe(true);
  await page.evaluate(() => document.exitPictureInPicture());
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-testid="wa-pip-host"] video').length)).toBe(0);
}

async function lookWalk(page: Page, request: APIRequestContext, baseURL: string, app: App, open: () => Promise<Locator>) {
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
            const viewer = await walk(page, thread);
            await shot(page, `${app}-${look}-${theme}-${width}`);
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

test('Inbox: imagen en imagen desde el visor sigue sonando al cerrar el visor y cambiar de chat', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 860 });
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const hook = `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`;
  const who = phone();
  const name = `Pip ${uid()}`;
  expect((await request.post(hook, { data: { events: events('inbox', who, name) } })).ok()).toBe(true);
  const other = phone();
  const otherName = `Otro ${uid()}`;
  const hi = { type: 'message', chatId: `${other}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: other, senderName: otherName, providerMessageId: `hi-${uid()}`, body: 'Hola', timestamp: new Date().toISOString() };
  expect((await request.post(hook, { data: { events: [hi] } })).ok()).toBe(true);
  let th: Record<string, unknown> | undefined;
  let ot: Record<string, unknown> | undefined;
  await expect
    .poll(async () => {
      [th] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [String(acc.id), who]);
      [ot] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [String(acc.id), other]);
      return !!th && !!ot;
    })
    .toBe(true);
  // El hilo por su rol: una copia oculta del HTML en streaming no cuenta.
  const thread = page.getByRole('region', { name, exact: true });
  const open = async () => {
    await page.goto(`/en/app/inbox?t=${String(th!.id)}`, { waitUntil: 'domcontentloaded' }).catch(() => page.goto(`/en/app/inbox?t=${String(th!.id)}`, { waitUntil: 'domcontentloaded' }));
    await expect(thread.locator('.wa-video-thumb')).toBeVisible({ timeout: 30_000 });
    // El primer cuadro lo dibuja el cliente: con eso la burbuja ya responde al clic (antes de hidratar no abre el visor).
    await expect(thread.locator('.wa-video-thumb .wa-poster')).toHaveAttribute('data-poster', 'frame', { timeout: 60_000 });
    return thread;
  };
  await flow(page, open, page.locator(`[data-testid="inbox-row"][data-thread-id="${String(ot!.id)}"]`).filter({ visible: true }).locator('.ib-row-btn'));
  await lookWalk(page, request, baseURL!, 'inbox', open);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Lines: imagen en imagen desde el visor sigue sonando al cerrar el visor y cambiar de chat', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 860 });
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Pip ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const hook = new URL(webhookUrl).pathname;
  const who = phone();
  const name = `Pip ${uid()}`;
  expect((await request.post(hook, { data: { events: events('lines', who, name) } })).ok()).toBe(true);
  const other = phone();
  const hi = { type: 'message', chatId: `${other}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: other, senderName: `Otro ${uid()}`, providerMessageId: `hi-${uid()}`, body: 'Hola', timestamp: new Date().toISOString() };
  expect((await request.post(hook, { data: { events: [hi] } })).ok()).toBe(true);
  let chatId = '';
  let otherId = '';
  await expect
    .poll(async () => {
      chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, `${who}@s.whatsapp.net`]))[0]?.id ?? '');
      otherId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, `${other}@s.whatsapp.net`]))[0]?.id ?? '');
      return !!chatId && !!otherId;
    })
    .toBe(true);
  const thread = page.getByRole('region', { name, exact: true });
  const open = async () => {
    await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'domcontentloaded' });
    await expect(thread.locator('.wa-video-thumb')).toBeVisible({ timeout: 30_000 });
    // El primer cuadro lo dibuja el cliente: con eso la burbuja ya responde al clic (antes de hidratar no abre el visor).
    await expect(thread.locator('.wa-video-thumb .wa-poster')).toHaveAttribute('data-poster', 'frame', { timeout: 60_000 });
    return thread;
  };
  await flow(page, open, page.locator(`[data-testid="chat-row"][data-chat-id="${otherId}"]`).filter({ visible: true }).locator('.gr-row'));
  await lookWalk(page, request, baseURL!, 'lines', open);
  expect(errors, errors.join('\n')).toEqual([]);
});
