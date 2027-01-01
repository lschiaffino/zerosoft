import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lista de chats, en Inbox y en Lines: cuando lo último es un mensaje de video (el video redondo de WhatsApp,
 * ptvMessage), la fila dice "Mensaje de video" con la cámara, como WhatsApp; antes decía "Video", igual que un video
 * común. Un video común que llega después vuelve a ser "Video". Con el WhatsApp falso, en los cinco aspectos, claro y
 * oscuro a 1280 y 390, sin scroll de costado (capturas en E2E_SHOTS_DIR).
 *
 * Nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Un mensaje de video (round) o un video común, sin texto, de la persona. */
function video(app: 'inbox' | 'lines', p: string, name: string, round: boolean, at: number): Record<string, unknown> {
  const chatId = `${p}@s.whatsapp.net`;
  const pid = `mov-${round ? 'n' : 'v'}-${uid()}`;
  return {
    type: 'message',
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: p,
    senderName: name,
    providerMessageId: pid,
    body: '',
    timestamp: new Date(at).toISOString(),
    media: {
      url: app === 'lines' ? `evo:${pid}` : '',
      type: 'video/webm',
      name: '',
      fetchRef: { providerMessageId: pid, chatId, fromMe: false },
      info: { kind: 'video', duration: 6, width: 480, height: 480, ...(round ? { round: true } : {}) },
    },
  };
}

/** El tipo de la fila, con su ícono, en una línea, adentro del ancho y sin scroll de costado. */
async function checkRow(page: Page, row: Locator, kind: string) {
  const k = row.getByTestId('row-kind');
  await expect(k).toHaveAttribute('data-kind', kind, { timeout: 30_000 });
  await expect(k.locator('svg').first()).toBeVisible();
  const box = (await row.boundingBox())!;
  const vw = page.viewportSize()!.width;
  expect(box.x >= 0 && box.x + box.width <= vw + 1, `${box.x} ${box.width}`).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

async function looks(page: Page, request: APIRequestContext, baseURL: string, app: string, open: () => Promise<Locator>) {
  try {
    for (const [i, look] of LOOKS.entries()) {
      await switchLook(page, look, request);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await test.step(`${app} ${look} ${theme} ${width}`, async () => {
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
          await page.setViewportSize({ width, height: width > 500 ? 860 : 844 });
          const row = await open();
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await checkRow(page, row, 'videoNote');
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/video-note-row-${app}-${look}-${theme}-${width}.png`, animations: 'disabled' });
        });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL }]);
  }
}

test('Inbox: la fila de un mensaje de video dice Mensaje de video', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const hook = `/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`;
  const p = phone();
  const name = `Nora Ronda ${uid()}`;
  const t0 = Date.now() - 60_000;
  const res = await request.post(hook, { data: { events: [video('inbox', p, name, true, t0)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const [th] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), `${p}@s.whatsapp.net`]);
  // La lista puede tener una copia oculta de la fila (medición/arrastre): la que se ve.
  const row = page.locator(`[data-testid="inbox-row"][data-thread-id="${String(th.id)}"]`).filter({ visible: true });
  const open = async () => {
    await page.goto('/en/app/inbox', { waitUntil: 'domcontentloaded' }).catch(() => page.goto('/en/app/inbox', { waitUntil: 'domcontentloaded' }));
    await expect(row).toBeVisible({ timeout: 60_000 });
    return row;
  };
  await page.setViewportSize({ width: 1280, height: 860 });
  await open();
  await checkRow(page, row, 'videoNote');
  // Sin miniatura en la fila (el círculo no es una foto) y el texto no es el de un video común.
  await expect(row.locator('.wa-row-thumb')).toHaveCount(0);
  await looks(page, request, baseURL!, 'inbox', open);
  // Un video común después: la fila vuelve a ser la de un video.
  expect((await request.post(hook, { data: { events: [video('inbox', p, name, false, t0 + 20_000)] } })).ok()).toBe(true);
  await open();
  await checkRow(page, row, 'video');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Lines: la fila de un mensaje de video dice Mensaje de video', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Ronda ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const hook = new URL(webhookUrl).pathname;
    const p = phone();
    const name = `Nora Ronda ${uid()}`;
    const t0 = Date.now() - 60_000;
    expect((await request.post(hook, { data: { events: [video('lines', p, name, true, t0)] } })).ok()).toBe(true);
    let chatId = '';
    await expect
      .poll(async () => {
        chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, `${p}@s.whatsapp.net`]))[0]?.id ?? '');
        return chatId;
      })
      .not.toBe('');
    const row = page.locator(`[data-testid="chat-row"][data-chat-id="${chatId}"]`).filter({ visible: true });
    const open = async () => {
      await page.goto('/en/app/lines/inbox', { waitUntil: 'domcontentloaded' }).catch(() => page.goto('/en/app/lines/inbox', { waitUntil: 'domcontentloaded' }));
      await expect(row).toBeVisible({ timeout: 60_000 });
      return row;
    };
    await page.setViewportSize({ width: 1280, height: 860 });
    await open();
    await checkRow(page, row, 'videoNote');
    await looks(page, request, baseURL!, 'lines', open);
    expect((await request.post(hook, { data: { events: [video('lines', p, name, false, t0 + 20_000)] } })).ok()).toBe(true);
    await open();
    await checkRow(page, row, 'video');
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});
