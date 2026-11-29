import { expect, test, type APIRequestContext, type Locator, type Page, type Request } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Deshacer envío en Lines e Inbox (Ajustes › Visualización › Deshacer envío): con el ajuste prendido, el texto
 * aparece en el chat pero no sale hasta que se cumple el tiempo. Arriba del campo, la barra cuenta los segundos con
 * Deshacer (el texto vuelve al campo y no se manda nada), Enviar ya y Ctrl/⌘+Z con el campo vacío. Apagado (por
 * defecto) todo sale al instante. Cuenta propia: el ajuste es de la persona y no toca al resto de la suite. Contra
 * el WhatsApp falso; nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 240_000 });

const email = ownWorkspace('wa-undo-send');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const SHOTS = process.env.E2E_SHOTS_DIR;

const inbound = (from: string, tag: string) => [
  { type: 'message', chatId: `${from}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: from, senderName: `Paula ${tag}`, providerMessageId: `us-${tag}`, body: 'Hola', timestamp: new Date().toISOString() },
];

async function seedLines(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Deshacer ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const from = phone();
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: inbound(from, uid()) } });
  expect(res.ok(), await res.text()).toBe(true);
  const db = e2eDb();
  try {
    const { rows } = await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [numberId, `${from}@s.whatsapp.net`] });
    return `/en/app/lines/inbox/${String(rows[0].id)}`;
  } finally {
    db.close();
  }
}

async function seedInbox(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const { rows } = await db.execute({
      sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?",
      args: [email],
    });
    const from = phone();
    const res = await request.post(`/api/inbox/webhook/${String(rows[0].id)}/${String(rows[0].webhook_secret)}`, { data: { events: inbound(from, uid()) } });
    expect(res.ok(), await res.text()).toBe(true);
    const { rows: t } = await db.execute({ sql: 'SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', args: [String(rows[0].id), `${from}@s.whatsapp.net`] });
    return `/en/app/inbox?t=${String(t[0].id)}`;
  } finally {
    db.close();
  }
}

/** Los POST de envío de la página, con su texto. */
function watchSends(page: Page, path: RegExp): string[] {
  const sends: string[] = [];
  page.on('request', (r: Request) => {
    if (r.method() !== 'POST' || !path.test(new URL(r.url()).pathname)) return;
    sends.push(String(((r.postDataJSON() ?? {}) as { body?: string }).body ?? ''));
  });
  return sends;
}

const bubble = (page: Page, text: string): Locator => page.getByTestId('wa-message').filter({ hasText: text });

const APPS = [
  { app: 'lines', seed: seedLines, field: (p: Page) => p.getByTestId('composer-input'), send: /^\/api\/groups\/chats\/[^/]+\/messages$/ },
  { app: 'inbox', seed: seedInbox, field: (p: Page) => p.getByRole('textbox', { name: 'Message' }), send: /^\/api\/inbox\/threads\/[^/]+\/messages$/ },
] as const;

test('the setting shows in Display, off by default, and is saved', async ({ page, request }) => {
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const off = page.locator('[data-option="undoSend-off"]');
  await expect(off).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-option="undoSend-10"]').click();
  await expect(page.locator('[data-option="undoSend-10"]')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => ((await (await request.get('/api/chat-style')).json()) as { display: { undoSend: string } }).display.undoSend).toBe('10');
  // El mismo ajuste en Lines.
  await page.goto('/en/app/lines/settings?tab=appearance', { waitUntil: 'networkidle' });
  await expect(page.locator('[data-option="undoSend-10"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-option="undoSend-off"]').click();
  await expect.poll(async () => ((await (await request.get('/api/chat-style')).json()) as { display: { undoSend: string } }).display.undoSend).toBe('off');
});

/** Pasada visual (solo con E2E_SHOTS_DIR): la barra en los cinco aspectos, claro y oscuro, a 1280 y 390. */
test('the bar in every look, light and dark, at 1280 and 390', async ({ page, request }) => {
  test.skip(!SHOTS, 'visual pass only');
  test.setTimeout(400_000);
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: '30' } } })).ok()).toBe(true);
  for (const a of APPS) {
    const url = await a.seed(request);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width > 600 ? 800 : 844 });
      await page.goto(url, { waitUntil: 'networkidle' });
      const field = a.field(page);
      await expect(field).toBeVisible({ timeout: 90_000 });
      await field.fill(`Visual check ${uid()} Bartolomé Fernández-Etcheverry de la Concepción`);
      await field.press('Enter');
      await expect(page.getByTestId('undo-send-bar')).toBeVisible();
      for (const look of ['current', 'lines', 'classic', 'liquid', 'retro']) {
        for (const theme of ['light', 'dark']) {
          await page.evaluate(([l, th]) => {
            document.documentElement.setAttribute('data-look', l);
            document.documentElement.setAttribute('data-theme', th);
          }, [look, theme]);
          await page.getByTestId('undo-send').hover();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          await page.screenshot({ path: `${SHOTS}/v-${a.app}-${width}-${look}-${theme}.png` });
        }
      }
      await page.getByTestId('undo-send').click();
      await expect(page.getByTestId('undo-send-bar')).toBeHidden();
    }
  }
  expect((await request.put('/api/chat-style', { data: { display: { undoSend: 'off' } } })).ok()).toBe(true);
});

for (const a of APPS) {
  test(`${a.app}: undo keeps the text, send now and the timer send it once`, async ({ page, request }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    expect((await request.put('/api/chat-style', { data: { display: { undoSend: '30' } } })).ok()).toBe(true);
    const url = await a.seed(request);
    const sends = watchSends(page, a.send);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url, { waitUntil: 'networkidle' });
    const field = a.field(page);
    await expect(field).toBeVisible({ timeout: 90_000 });

    // Deshacer: la burbuja aparece y se va, el texto vuelve al campo y no sale nada.
    const one = `Undo me ${uid()}`;
    await field.fill(one);
    await field.press('Enter');
    const bar = page.getByTestId('undo-send-bar');
    await expect(bar).toBeVisible();
    await expect(bubble(page, one)).toBeVisible();
    await expect(field).toHaveValue('');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/undo-send-${a.app}-1280.png` });
    await page.getByTestId('undo-send').click();
    await expect(bar).toBeHidden();
    await expect(bubble(page, one)).toHaveCount(0);
    await expect(field).toHaveValue(one);
    expect(sends).toEqual([]);

    // Ctrl/⌘+Z con el campo vacío también deshace.
    await field.press('Enter');
    await expect(bar).toBeVisible();
    await expect(field).toHaveValue('');
    await field.press('ControlOrMeta+z');
    await expect(bar).toBeHidden();
    await expect(field).toHaveValue(one);
    expect(sends).toEqual([]);

    // Enviar ya: sale una vez y queda guardado.
    await field.press('Enter');
    await expect(bar).toBeVisible();
    await page.getByTestId('undo-send-now').click();
    await expect(bar).toBeHidden();
    await expect.poll(() => sends.filter((s) => s === one).length).toBe(1);
    await expect(bubble(page, one)).toHaveCount(1);

    // A 390 la barra entra sin scroll lateral.
    await page.setViewportSize({ width: 390, height: 844 });
    const two = `Wait for me ${uid()} with a long line that should not push the page sideways at all`;
    await field.fill(two);
    await field.press('Enter');
    await expect(bar).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/undo-send-${a.app}-390.png` });
    await page.getByTestId('undo-send-now').click();
    await expect.poll(() => sends.filter((s) => s === two).length).toBe(1);

    // Apagado: sale al instante, sin barra.
    expect((await request.put('/api/chat-style', { data: { display: { undoSend: 'off' } } })).ok()).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    const three = `Right away ${uid()}`;
    await a.field(page).fill(three);
    await a.field(page).press('Enter');
    await expect.poll(() => sends.filter((s) => s === three).length).toBe(1);
    await expect(bar).toBeHidden();
    expect(errors).toEqual([]);
  });
}
