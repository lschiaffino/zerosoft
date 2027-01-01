import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { switchLook } from './helpers/look';

/**
 * Shift+. y Shift+, cambian la velocidad de la nota de voz que suena, como en WhatsApp Web, en Lines y en Inbox
 * (WhatsApp falso). 1× → 1.5× → 2× y se queda en 2×; Shift+, baja. En el campo del mensaje Shift+. escribe ">" y no
 * toca la velocidad. Los dos atajos salen en la lista de atajos de WhatsApp Web (Lines sin chat elegido, la ayuda de
 * Inbox), que se mira en los cinco aspectos, claro y oscuro, a 1280 y a 390. Todo por testid, rol o atributo.
 *
 * Audios del WhatsApp falso: "aud-" es un WAV de 2 s (lib/groups-provider-fake.ts); el test lo pone en loop para que
 * siga sonando mientras prueba las teclas.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('wa-voice-speed-keys');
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

function voiceEvent(app: 'inbox' | 'lines', chatId: string, phone: string) {
  const pid = `aud-k-${uid()}`;
  return {
    pid,
    event: {
      type: 'message',
      chatId,
      isGroup: false,
      fromMe: false,
      senderPhone: phone,
      senderName: 'Vera Prueba',
      providerMessageId: pid,
      body: '',
      media: { url: app === 'lines' ? `evo:${pid}` : '', type: 'audio/ogg', name: '', fetchRef: { providerMessageId: pid, chatId, fromMe: false }, info: { kind: 'voice', ptt: true, duration: 2 } },
      timestamp: new Date(Date.now() - 600_000).toISOString(),
    },
  };
}

const rate = (v: Locator) => v.locator('audio').evaluate((a: HTMLAudioElement) => a.playbackRate);

/** La nota suena en loop; las teclas suben y bajan la velocidad; en el campo del mensaje no cuentan. */
async function keys(page: Page, voice: Locator, field: Locator) {
  await page.evaluate(() => window.localStorage.setItem('wa-voice-speed', '1'));
  await voice.locator('audio').evaluate((a: HTMLAudioElement) => {
    a.loop = true;
  });
  const play = voice.getByTestId('wa-voice-play');
  await play.click();
  // Suena: el botón pasa a Pausa y a la izquierda aparece la velocidad.
  await expect(play).toHaveAccessibleName(/pause/i, { timeout: 60_000 });
  await expect.poll(() => voice.locator('audio').evaluate((a: HTMLAudioElement) => !a.paused), { timeout: 30_000 }).toBe(true);
  const speed = voice.getByRole('button', { name: /×$/ });
  await expect(speed).toHaveAccessibleName(/1×$/);
  // El foco queda en el botón de reproducir, como después de tocarlo.
  await page.keyboard.press('Shift+Period');
  await expect(speed).toHaveAccessibleName(/1\.5×$/);
  await page.keyboard.press('Shift+Period');
  await expect(speed).toHaveAccessibleName(/2×$/);
  await page.keyboard.press('Shift+Period');
  await expect(speed).toHaveAccessibleName(/2×$/);
  await expect.poll(() => rate(voice)).toBe(2);
  await page.keyboard.press('Shift+Comma');
  await expect(speed).toHaveAccessibleName(/1\.5×$/);
  await expect.poll(() => rate(voice)).toBe(1.5);
  // Queda elegida para las demás, como el botón.
  expect(await page.evaluate(() => window.localStorage.getItem('wa-voice-speed'))).toBe('1.5');
  // En el campo del mensaje Shift+. escribe.
  await field.focus();
  await page.keyboard.press('Shift+Period');
  await expect(field).toHaveValue('>');
  await expect(speed).toHaveAccessibleName(/1\.5×$/);
  await field.fill('');
  await play.click();
  await expect(play).toHaveAccessibleName(/play/i);
  // En pausa las teclas no hacen nada (el foco sigue en el botón de reproducir).
  await page.keyboard.press('Shift+Period');
  await expect(speed).toHaveAccessibleName(/1\.5×$/);
}

/** `open` devuelve la lista de atajos, o null donde no se muestra (Lines en el teléfono: la lista de chats ocupa todo). */
async function looks(page: Page, baseURL: string, open: () => Promise<Locator | null>, prefix: string) {
  try {
    for (const look of LOOKS) {
      await switchLook(page, look);
      for (const width of [1280, 390]) {
        for (const theme of ['light', 'dark'] as const) {
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
          await test.step(`${look}/${theme}/${width}`, async () => {
            await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
            const list = await open();
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            if (list) {
              await expect(list.locator('[data-shortcut="voiceFaster"] kbd')).toHaveCount(2);
              await expect(list.locator('[data-shortcut="voiceSlower"] kbd')).toHaveCount(2);
              await list.locator('[data-shortcut="voiceSlower"]').scrollIntoViewIfNeeded();
            }
            expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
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

test('Lines: Shift+. y Shift+, cambian la velocidad de la nota de voz que suena, como WhatsApp Web', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Velocidad ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const phone = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const chatJid = `${phone}@s.whatsapp.net`;
  const v = voiceEvent('lines', chatJid, phone);
  const sent = await request.post(new URL(webhookUrl).pathname, { data: { events: [v.event] } });
  expect(sent.ok(), await sent.text()).toBe(true);
  await expect
    .poll(async () => String((await sql('SELECT media_url FROM groups_messages WHERE provider_message_id = ?', [v.pid]))[0]?.media_url ?? 'x'), { timeout: 20_000 })
    .not.toMatch(/^(evo:.*|x)?$/);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, chatJid]);

  await page.goto(`/en/app/lines/inbox/${String(chat.id)}`, { waitUntil: 'domcontentloaded' });
  const voice = page.getByTestId('wa-message').getByTestId('wa-voice').first();
  await expect(voice).toBeVisible({ timeout: 60_000 });
  await keys(page, voice, page.locator('.wa-composer textarea').first());

  await looks(
    page,
    baseURL!,
    async () => {
      // En el teléfono la lista de chats ocupa la pantalla: se mira el chat con la nota de voz.
      if ((page.viewportSize()?.width ?? 1280) < 500) {
        await page.goto(`/en/app/lines/inbox/${String(chat.id)}`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('wa-message').getByTestId('wa-voice').first()).toBeVisible({ timeout: 60_000 });
        return null;
      }
      await page.goto('/en/app/lines/inbox', { waitUntil: 'domcontentloaded' });
      const list = page.getByTestId('wa-shortcuts');
      await expect(list).toBeVisible({ timeout: 60_000 });
      return list;
    },
    'lines-voice-speed-keys',
  );
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox: Shift+. y Shift+, cambian la velocidad de la nota de voz que suena, como WhatsApp Web', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const phone = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const v = voiceEvent('inbox', `${phone}@s.whatsapp.net`, phone);
  const sent = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [v.event] } });
  expect(sent.ok(), await sent.text()).toBe(true);
  const [th] = await sql('SELECT thread_id FROM inbox_messages WHERE external_id = ?', [v.pid]);

  await page.goto(`/en/app/inbox?t=${String(th.thread_id)}`, { waitUntil: 'networkidle' });
  const voice = page.getByTestId('wa-message').getByTestId('wa-voice').first();
  await expect(voice).toBeVisible({ timeout: 60_000 });
  await keys(page, voice, page.locator('.ib-wa-thread .wa-composer textarea').first());

  await looks(
    page,
    baseURL!,
    async () => {
      await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
      await page.keyboard.press('?');
      const list = page.getByTestId('wa-shortcuts');
      await expect(list).toBeVisible({ timeout: 60_000 });
      return list;
    },
    'inbox-voice-speed-keys',
  );
  expect(errors, errors.join('\n')).toEqual([]);
});
