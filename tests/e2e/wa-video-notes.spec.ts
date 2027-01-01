import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * Mensaje de video (el video redondo de WhatsApp, ptvMessage), en Inbox y en Lines, con el WhatsApp falso: se ve en
 * un círculo sin burbuja, como un sticker, con lo que dura abajo; un clic lo reproduce ahí mismo y otro lo pausa,
 * como WhatsApp Web. Un video común que llega justo después no se junta con él en un álbum. En los cinco aspectos,
 * claro a 1280 y oscuro a 390, sin scroll de costado (capturas en la carpeta del test).
 *
 * El video es el de prueba del falso (id "mov-": un WebM de 360x480). Nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Miniatura de WhatsApp de prueba: un JPEG chico de un solo color. */
const THUMB = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAyAP/bAEMACBAQExATFhYWFhYWGhgaGxsbGhoaGhsbGx0dHSIiIh0dHRsbHR0gICIiJSYlIyMiIyYmKCgoMDAuLjg4OkVFU//EAEsAAQEAAAAAAAAAAAAAAAAAAAAFAQEAAAAAAAAAAAAAAAAAAAAFEAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAAAAAA/8AAEQgAEAAMAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8AggCiL//Z';

/** Un texto, el mensaje de video y, 20 segundos después, un video común de la misma persona. */
function events(app: 'inbox' | 'lines', phone: string, name: string): Array<Record<string, unknown>> {
  const tag = uid();
  const chatId = `${phone}@s.whatsapp.net`;
  const t0 = Date.now() - 3_600_000;
  const base = { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: phone, senderName: name };
  const media = (pid: string, info: Record<string, unknown>) => ({
    url: app === 'lines' ? `evo:${pid}` : '',
    type: 'video/webm',
    name: '',
    fetchRef: { providerMessageId: pid, chatId, fromMe: false },
    info: { kind: 'video', thumbnail: THUMB, ...info },
  });
  const at = (s: number) => new Date(t0 + s * 1000).toISOString();
  return [
    { ...base, providerMessageId: `t0-${tag}`, body: 'Mirá cómo quedó', timestamp: at(0) },
    { ...base, providerMessageId: `mov-n-${tag}`, body: '', media: media(`mov-n-${tag}`, { round: true, duration: 6, width: 480, height: 480 }), timestamp: at(10) },
    { ...base, providerMessageId: `mov-v-${tag}`, body: '', media: media(`mov-v-${tag}`, { duration: 20, width: 360, height: 480 }), timestamp: at(30) },
  ];
}

/** El círculo: sin burbuja, redondo, con la duración; el video común sigue en su caja y no hay álbum. */
async function checkNote(page: Page, thread: Locator): Promise<Locator> {
  const note = thread.getByTestId('wa-video-note');
  await expect(note).toHaveCount(1, { timeout: 30_000 });
  await note.scrollIntoViewIfNeeded();
  await expect(note).toBeVisible();
  await expect(note).toHaveAttribute('aria-pressed', 'false');
  await expect(thread.locator('.gr-msg').filter({ has: page.getByTestId('wa-video-note') })).toHaveClass(/is-bare/);
  await expect(thread.locator('.wa-album')).toHaveCount(0);
  await expect(thread.locator('.wa-video-thumb')).toHaveCount(1);
  const box = (await note.boundingBox())!;
  expect(Math.abs(box.width - box.height)).toBeLessThan(2);
  expect(box.width).toBeGreaterThan(200);
  expect(await note.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('50%');
  await expect(note.locator('.wa-video-note-len')).toHaveText('0:06');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  return note;
}

/** Un clic lo reproduce en el círculo (sin visor), otro lo pausa; al terminar vuelve al principio. */
async function checkPlays(page: Page, note: Locator) {
  const video = note.locator('video');
  await video.evaluate((v: HTMLVideoElement) => {
    v.muted = true;
  });
  // El archivo cargó: el del falso es un WebM de 360x480 de un par de segundos.
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => `${v.readyState > 0} ${v.videoWidth}x${v.videoHeight}`), { timeout: 30_000 }).toBe('true 360x480');
  await note.click();
  await expect(note).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toHaveClass(/is-playing/);
  await expect(page.locator('.wa-viewer')).toHaveCount(0);
  await note.click();
  await expect(note).toHaveAttribute('aria-pressed', 'false');
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  // De nuevo, hasta el final: el anillo avanzó y, al terminar, vuelve a cero y queda para reproducir otra vez.
  await note.click();
  await expect(note).toHaveAttribute('aria-pressed', 'true');
  await expect(note).toHaveAttribute('aria-pressed', 'false', { timeout: 30_000 });
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBe(0);
  await expect(note.locator('.wa-video-note-len')).toHaveText('0:06');
}

async function looks(page: Page, request: APIRequestContext, baseURL: string, thread: Locator, app: string, open: () => Promise<void>) {
  try {
    for (const look of LOOKS) {
      await switchLook(page, look, request);
      for (const [width, theme] of [
        [1280, 'light'],
        [390, 'dark'],
      ] as const) {
        await test.step(`${app} ${look} ${theme} ${width}`, async () => {
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
          await page.setViewportSize({ width, height: width > 500 ? 860 : 844 });
          await open();
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await checkNote(page, thread);
          await page.screenshot({ path: test.info().outputPath(`${app}-video-note-${look}-${theme}-${width}.png`) });
        });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
    await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL }]);
  }
}

test('Inbox: un mensaje de video se ve redondo y se reproduce ahí mismo', async ({ page, request, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const phone = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const name = `Nora Ronda ${uid()}`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: events('inbox', phone, name) } });
  expect(res.ok(), await res.text()).toBe(true);
  const [th] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), `${phone}@s.whatsapp.net`]);
  const thread = page.getByRole('region', { name, exact: true });
  const open = async () => {
    await page.goto(`/en/app/inbox?t=${String(th.id)}`, { waitUntil: 'domcontentloaded' }).catch(() => page.goto(`/en/app/inbox?t=${String(th.id)}`, { waitUntil: 'domcontentloaded' }));
    await expect(thread.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: 30_000 });
  };
  await open();
  await checkPlays(page, await checkNote(page, thread));
  await looks(page, request, baseURL!, thread, 'inbox', open);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Lines: un mensaje de video se ve redondo y se reproduce ahí mismo', async ({ page, request, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Ronda ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect
      .poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
      .toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const phone = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
    const name = `Nora Ronda ${uid()}`;
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: events('lines', phone, name) } });
    expect(res.ok(), await res.text()).toBe(true);
    let chatId = '';
    await expect
      .poll(async () => {
        chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, `${phone}@s.whatsapp.net`]))[0]?.id ?? '');
        return chatId;
      })
      .not.toBe('');
    // El hilo por su rol: una copia oculta del HTML en streaming no cuenta.
    const thread = page.getByRole('region', { name, exact: true });
    const open = async () => {
      await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'domcontentloaded' });
      await expect(thread.getByTestId('wa-video-note')).toBeVisible({ timeout: 30_000 });
    };
    await open();
    await checkPlays(page, await checkNote(page, thread));
    await looks(page, request, baseURL!, thread, 'lines', open);
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});
