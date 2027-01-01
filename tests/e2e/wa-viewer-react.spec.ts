import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Reaccionar desde el visor de fotos y videos, en Lines y en Inbox (WhatsApp falso), como el visor de WhatsApp Web: la
 * carita de la cabecera abre la barra rápida bajo el botón; elegir un emoji reacciona sin cerrar el visor y el botón lo
 * muestra (y sigue al volver a abrirlo); el mismo emoji lo quita; "+" abre todos los emojis. Esc y un clic afuera cierran
 * solo la barra, no el visor. Recorre los cinco aspectos, claro y oscuro, a 1280 y 390: la barra y la cabecera entran en
 * el ancho, sin scroll de costado. Cuenta propia; nombres, números y textos inventados. E2E_SHOTS_DIR=<carpeta> guarda
 * capturas.
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('wa-viewer-react');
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

/** Adentro del ancho; la página sin scroll de costado. */
async function fits(page: Page, el: Locator, width: number) {
  const b = (await el.boundingBox())!;
  expect(b.x >= 0 && b.x + b.width <= width + 1, `${b.x} ${b.width}`).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

/** Todos los botones de la cabecera adentro del ancho y del mismo tamaño. */
async function headerFits(page: Page, viewer: Locator, width: number) {
  const boxes = await viewer.locator('.wa-viewer-head .wa-icon-btn').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  expect(boxes.length).toBeGreaterThanOrEqual(6);
  for (const b of boxes) {
    expect(b.x >= 0 && b.x + b.width <= width + 1, `${b.x} ${b.width}`).toBe(true);
    expect(Math.abs(b.width - boxes[0].width)).toBeLessThan(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

/** Reaccionar, ver que sigue al volver a abrir, cambiarla desde todos los emojis y quitarla; Esc y afuera cierran la barra sola. */
async function flow(page: Page, open: () => Promise<Locator>) {
  let viewer = await openPhoto(page, await open());
  const button = viewer.getByTestId('viewer-react');
  const quick = viewer.getByTestId('viewer-quick-react');
  await expect(button).not.toHaveAttribute('data-on', '');
  // Esc cierra la barra, no el visor.
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(quick).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(quick).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await expect(button).toBeFocused();
  // Un clic afuera (el fondo del visor, que si no lo cierra) cierra la barra sola.
  await button.click();
  await expect(quick).toBeVisible();
  const stage = (await viewer.locator('.wa-viewer-stage').boundingBox())!;
  await page.mouse.click(stage.x + 8, stage.y + stage.height - 8);
  await expect(quick).toHaveCount(0);
  await expect(viewer).toBeVisible();
  // Elegir: reacciona sin cerrar el visor y el botón la muestra.
  await button.click();
  await quick.getByRole('button').first().click();
  await expect(quick).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await expect(button).toHaveAttribute('data-on', '');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  // Sigue al volver a abrir (viene del servidor); el emoji propio, marcado en la barra.
  viewer = await openPhoto(page, await open());
  await expect(viewer.getByTestId('viewer-react')).toHaveAttribute('data-on', '');
  await viewer.getByTestId('viewer-react').click();
  await expect(viewer.getByTestId('viewer-quick-react').getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
  // "+": todos los emojis; Esc los cierra sin cerrar el visor; elegir uno cambia la reacción.
  await viewer.getByTestId('viewer-react-more').click();
  const all = viewer.getByTestId('expression-panel');
  await expect(all).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(all).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await viewer.getByTestId('viewer-react').click();
  await viewer.getByTestId('viewer-react-more').click();
  const emoji = all.locator('button[data-emoji]').nth(3);
  await expect(emoji).toBeVisible();
  await emoji.click();
  await expect(all).toHaveCount(0);
  await expect(viewer).toBeVisible();
  await expect(viewer.getByTestId('viewer-react')).toHaveAttribute('data-on', '');
  // El primero de la barra la cambia de nuevo y otra vez lo mismo la quita.
  await viewer.getByTestId('viewer-react').click();
  await viewer.getByTestId('viewer-quick-react').getByRole('button').first().click();
  await expect(viewer.getByTestId('viewer-react')).toHaveAttribute('data-on', '');
  await viewer.getByTestId('viewer-react').click();
  await expect(viewer.getByTestId('viewer-quick-react').getByRole('button').first()).toHaveAttribute('aria-pressed', 'true');
  await viewer.getByTestId('viewer-quick-react').getByRole('button').first().click();
  await expect(viewer.getByTestId('viewer-react')).not.toHaveAttribute('data-on', '');
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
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
            await headerFits(page, viewer, width);
            await viewer.getByTestId('viewer-react').click();
            const quick = viewer.getByTestId('viewer-quick-react');
            await expect(quick).toBeVisible();
            await fits(page, quick, width);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/viewer-react-${app}-${look}-${theme}-${width}.png` });
            await viewer.getByTestId('viewer-react-more').click();
            const all = viewer.getByTestId('expression-panel');
            await expect(all.locator('button[data-emoji]').first()).toBeVisible();
            await fits(page, all, width);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/viewer-react-all-${app}-${look}-${theme}-${width}.png` });
            await page.keyboard.press('Escape');
            await expect(all).toHaveCount(0);
            // El video también se reacciona.
            await page.keyboard.press('ArrowRight');
            await expect(viewer.locator('.wa-viewer-stage video')).toBeVisible();
            await expect(viewer.getByTestId('viewer-react')).toBeVisible();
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

test('Inbox: React in the media viewer', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const hook = `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`;
  const who = phone();
  const name = `Reaccion ${uid()}`;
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

test('Lines: React in the media viewer', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Reaccion ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const who = phone();
  const name = `Reaccion ${uid()}`;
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
