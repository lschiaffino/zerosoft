import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Un solo sonido a la vez, en Lines y en Inbox (WhatsApp falso), como en WhatsApp: con una nota de voz sonando, abrir
 * un video del chat (el visor lo reproduce solo) pausa la nota de voz. Antes sonaban las dos juntas. La nota se pone en
 * bucle para que siga sonando mientras se abre el video (el audio de prueba dura 2 s). Cuenta propia, nombres, números
 * y textos inventados.
 *
 * Archivos del WhatsApp falso: "aud-" es un WAV de 2 s y "mov-" un WebM (lib/groups-provider-fake.ts).
 */

test.describe.configure({ timeout: 240_000 });

const email = ownWorkspace('lines-inbox-one-player');
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Una nota de voz y un video, de la misma persona, hace una hora. */
function events(app: 'inbox' | 'lines', chatId: string, phone: string) {
  const tag = uid();
  const ids = { voice: `aud-${tag}`, video: `mov-${tag}` };
  const base = { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: phone, senderName: 'Vera Prueba' };
  const at = (s: number) => new Date(Date.now() - 3_600_000 + s * 1000).toISOString();
  const ref = (pid: string) => ({ providerMessageId: pid, chatId, fromMe: false });
  return {
    ids,
    events: [
      {
        ...base,
        providerMessageId: ids.voice,
        body: '',
        media: { url: app === 'lines' ? `evo:${ids.voice}` : '', type: 'audio/ogg', name: '', fetchRef: ref(ids.voice), info: { kind: 'voice', ptt: true, duration: 2 } },
        timestamp: at(0),
      },
      {
        ...base,
        providerMessageId: ids.video,
        body: 'Mirá cómo quedó',
        media: { url: app === 'lines' ? `evo:${ids.video}` : '', type: 'video/webm', name: '', fetchRef: ref(ids.video), info: { kind: 'video', width: 360, height: 480, duration: 2 } },
        timestamp: at(10),
      },
    ],
  };
}

const playing = (m: Locator) => m.evaluate((el: HTMLMediaElement) => !el.paused && !el.ended);

/** Nota de voz sonando (en bucle); al abrir el video, el visor lo reproduce y la nota se pausa. */
async function oneAtATime(page: Page, baseURL: string, open: () => Promise<void>, prefix: string) {
  for (const [width, theme] of [
    [1280, 'light'],
    [390, 'dark'],
  ] as const) {
    await test.step(`${width}/${theme}`, async () => {
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
      await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
      await open();
      const voice = page.getByTestId('wa-message').getByTestId('wa-voice').first();
      const audio = voice.locator('audio');
      await voice.scrollIntoViewIfNeeded();
      await audio.evaluate((a: HTMLAudioElement) => {
        a.loop = true;
      });
      await voice.getByTestId('wa-voice-play').click();
      await expect.poll(() => playing(audio), { timeout: 30_000 }).toBe(true);

      const thumb = page.getByTestId('wa-message').locator('.wa-video-thumb').first();
      await thumb.scrollIntoViewIfNeeded();
      await thumb.click();
      const video = page.getByRole('dialog').locator('.wa-viewer-stage video');
      // El visor se carga aparte la primera vez (lazy-panels).
      await expect(video).toBeVisible({ timeout: 90_000 });
      // El visor arranca el video solo (el clic es del usuario).
      await expect.poll(() => playing(video), { timeout: 30_000 }).toBe(true);
      const state = (m: Locator) => m.evaluate((el: HTMLMediaElement) => `muted=${el.muted} marked=${el.hasAttribute('data-one-player')}`);
      await expect.poll(() => playing(audio), { message: `voz ${await state(audio)}, video ${await state(video)}` }).toBe(false);
      await expect(voice.getByTestId('wa-voice-play')).toHaveAccessibleName(/play/i);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      const shot = `${prefix}-${theme}-${width}.png`;
      await page.screenshot({ path: SHOTS ? `${SHOTS}/${shot}` : test.info().outputPath(shot) });

      // Y al revés: con el video sonando en el visor, cerrarlo; la nota vuelve a sonar y no hay otro sonido.
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await voice.getByTestId('wa-voice-play').click();
      await expect.poll(() => playing(audio), { timeout: 30_000 }).toBe(true);
      await voice.getByTestId('wa-voice-play').click();
      await expect.poll(() => playing(audio)).toBe(false);
    });
  }
}

test('Lines: abrir un video pausa la nota de voz que está sonando', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Uno ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const phone = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const chatJid = `${phone}@s.whatsapp.net`;
  const b = events('lines', chatJid, phone);
  const sent = await request.post(new URL(webhookUrl).pathname, { data: { events: b.events } });
  expect(sent.ok(), await sent.text()).toBe(true);
  for (const pid of [b.ids.voice, b.ids.video]) {
    await expect
      .poll(async () => String((await sql('SELECT media_url FROM groups_messages WHERE provider_message_id = ?', [pid]))[0]?.media_url ?? 'x'), { timeout: 20_000 })
      .not.toMatch(/^(evo:.*|x)?$/);
  }
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, chatJid]);
  await oneAtATime(
    page,
    baseURL!,
    async () => {
      await page.goto(`/en/app/lines/inbox/${String(chat.id)}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('wa-message').getByTestId('wa-voice').first()).toBeVisible({ timeout: 60_000 });
    },
    'lines-one-player',
  );
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox: abrir un video pausa la nota de voz que está sonando', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const phone = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const chatJid = `${phone}@s.whatsapp.net`;
  const b = events('inbox', chatJid, phone);
  const sent = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: b.events } });
  expect(sent.ok(), await sent.text()).toBe(true);
  const [th] = await sql('SELECT thread_id FROM inbox_messages WHERE external_id = ?', [b.ids.voice]);
  await oneAtATime(
    page,
    baseURL!,
    async () => {
      await page.goto(`/en/app/inbox?t=${String(th.thread_id)}`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('wa-message').getByTestId('wa-voice').first()).toBeVisible({ timeout: 60_000 });
    },
    'inbox-one-player',
  );
  expect(errors, errors.join('\n')).toEqual([]);
});
