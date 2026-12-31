import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { switchLook } from './helpers/look';

/**
 * Notas de voz seguidas, en Lines y en Inbox (WhatsApp falso), como en WhatsApp: tres notas de voz una detrás de otra,
 * un texto y otra nota. Al reproducir la primera y elegir 2×, la segunda y la tercera suenan solas al terminar la
 * anterior, a 2×; el texto corta la tanda y la cuarta no arranca. Se ve en los cinco aspectos, claro y oscuro, a 1280
 * y a 390, sin scroll de costado. Cuenta propia, nombres, números y textos inventados; todo por testid, rol o clase de
 * estado.
 *
 * Audios del WhatsApp falso: "aud-" es un WAV de 2 s (lib/groups-provider-fake.ts).
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('wa-voice-chain');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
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

/** Tres notas de voz, un texto y otra nota, de la misma persona, hace una hora. */
function events(app: 'inbox' | 'lines', chatId: string, phone: string) {
  const tag = uid();
  const ids = [`aud-a-${tag}`, `aud-b-${tag}`, `aud-c-${tag}`, `aud-d-${tag}`];
  const base = { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: phone, senderName: 'Vera Prueba' };
  const at = (s: number) => new Date(Date.now() - 3_600_000 + s * 1000).toISOString();
  const voice = (pid: string, s: number) => ({
    ...base,
    providerMessageId: pid,
    body: '',
    media: { url: app === 'lines' ? `evo:${pid}` : '', type: 'audio/ogg', name: '', fetchRef: { providerMessageId: pid, chatId, fromMe: false }, info: { kind: 'voice', ptt: true, duration: 2 } },
    timestamp: at(s),
  });
  return {
    ids,
    events: [voice(ids[0], 0), voice(ids[1], 10), voice(ids[2], 20), { ...base, providerMessageId: `txt-${tag}`, body: 'Eso es todo por ahora', timestamp: at(30) }, voice(ids[3], 40)],
  };
}

const audio = (v: Locator) => v.locator('audio');
/** Sonó (avanzó o terminó). */
const played = (v: Locator) => audio(v).evaluate((a: HTMLAudioElement) => a.currentTime > 0 || a.ended);
const ended = (v: Locator) => audio(v).evaluate((a: HTMLAudioElement) => a.ended);

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

/** La tanda: la primera con 2×, la segunda y la tercera solas a 2×, la cuarta (después del texto) no. */
async function chain(voices: Locator) {
  await expect(voices).toHaveCount(4);
  const [a, b, c, d] = [voices.nth(0), voices.nth(1), voices.nth(2), voices.nth(3)];
  await a.getByTestId('wa-voice-play').click();
  await expect.poll(() => played(a), { timeout: 60_000 }).toBe(true);
  // Empezada, a la izquierda va la velocidad: 1× → 1.5× → 2×.
  const speed = a.getByRole('button', { name: /×$/ });
  await speed.click();
  await speed.click();
  await expect(speed).toHaveAccessibleName(/2×$/);
  await expect.poll(() => ended(a), { timeout: 30_000 }).toBe(true);
  // La que sigue arranca sola, con la velocidad elegida.
  await expect.poll(() => played(b), { timeout: 60_000 }).toBe(true);
  expect(await audio(b).evaluate((x: HTMLAudioElement) => x.playbackRate)).toBe(2);
  await expect.poll(() => ended(b), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => played(c), { timeout: 60_000 }).toBe(true);
  await expect.poll(() => ended(c), { timeout: 30_000 }).toBe(true);
  // El texto corta la tanda: la cuarta sigue sin sonar (la siguiente arrancaría en el mismo momento en que termina la
  // anterior).
  expect(await audio(d).evaluate((x: HTMLAudioElement) => x.paused && x.currentTime === 0)).toBe(true);
  await expect(d.getByTestId('wa-voice-play')).toHaveAccessibleName(/play/i);
}

async function looks(page: Page, baseURL: string, open: () => Promise<Locator>, prefix: string) {
  // A 1× (la tanda dejó 2×): el audio dura 2 s y da tiempo a pausarlo.
  await page.evaluate(() => window.localStorage.setItem('wa-voice-speed', '1'));
  try {
    for (const look of LOOKS) {
      await switchLook(page, look);
      for (const width of [1280, 390]) {
        for (const theme of ['light', 'dark'] as const) {
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
          await test.step(`${look}/${theme}/${width}`, async () => {
            await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
            const voices = await open();
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await expect(voices).toHaveCount(4);
            // La segunda, empezada: con la velocidad a la izquierda, como queda mientras suena la tanda.
            const b = voices.nth(1);
            await b.scrollIntoViewIfNeeded();
            const play = b.getByTestId('wa-voice-play');
            await play.click();
            await expect.poll(() => played(b), { timeout: 30_000 }).toBe(true);
            // En pausa queda empezada (la velocidad sigue a la izquierda) y la tanda no sigue.
            await play.click();
            await expect(play).toHaveAccessibleName(/play/i);
            await expect(b.getByRole('button', { name: /×$/ })).toBeVisible();
            await noSideScroll(page);
            const shot = `${prefix}-${look}-${theme}-${width}.png`;
            await page.screenshot({ path: SHOTS ? `${SHOTS}/${shot}` : test.info().outputPath(shot) });
          });
        }
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
  }
}

test('Lines: notas de voz seguidas suenan una detrás de otra, con la velocidad elegida, hasta otro mensaje', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Audios ${uid()}` } });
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
  // Los audios quedan guardados al llegar.
  for (const pid of b.ids) {
    await expect
      .poll(async () => String((await sql('SELECT media_url FROM groups_messages WHERE provider_message_id = ?', [pid]))[0]?.media_url ?? 'x'), { timeout: 20_000 })
      .not.toMatch(/^(evo:.*|x)?$/);
  }
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, chatJid]);
  const open = async () => {
    await page.goto(`/en/app/lines/inbox/${String(chat.id)}`, { waitUntil: 'domcontentloaded' });
    const voices = page.getByTestId('wa-message').getByTestId('wa-voice');
    await expect(voices.first()).toBeVisible({ timeout: 60_000 });
    return voices;
  };

  await chain(await open());
  await looks(page, baseURL!, open, 'lines-voice-chain');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox: notas de voz seguidas suenan una detrás de otra, con la velocidad elegida, hasta otro mensaje', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const phone = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const chatJid = `${phone}@s.whatsapp.net`;
  const b = events('inbox', chatJid, phone);
  const sent = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: b.events } });
  expect(sent.ok(), await sent.text()).toBe(true);
  const [th] = await sql('SELECT thread_id FROM inbox_messages WHERE external_id = ?', [b.ids[0]]);
  const open = async () => {
    await page.goto(`/en/app/inbox?t=${String(th.thread_id)}`, { waitUntil: 'networkidle' });
    const voices = page.getByTestId('wa-message').getByTestId('wa-voice');
    await expect(voices.first()).toBeVisible({ timeout: 60_000 });
    return voices;
  };

  await chain(await open());
  await looks(page, baseURL!, open, 'inbox-voice-chain');
  expect(errors, errors.join('\n')).toEqual([]);
});
