import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Stickers Lottie de WhatsApp (application/was) en Lines y en Inbox, con el WhatsApp falso: el mensaje "lot-" baja un
 * ZIP con la animación como los de WhatsApp, y el sticker se dibuja con lottie-web, chico y sin burbuja, y se mueve.
 * Uno que no se puede abrir (el falso devuelve una foto) muestra el lugar del sticker. Con movimiento reducido queda
 * quieto en el primer cuadro. Cada test con su propia persona; nombres y números inventados.
 */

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

async function person(browser: Browser, reduced = false): Promise<{ ctx: BrowserContext; page: Page; email: string; errors: string[] }> {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const email = `lot-${uid()}@${uid()}.lot-e2e.test`;
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Lottie', locale: 'en' } });
  expect(onb.ok(), await onb.text()).toBe(true);
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return { ctx, page, email, errors };
}

/** Un chat con un sticker Lottie que se abre ("lot-") y uno que no ("bad-": el falso devuelve una foto). */
function lottieEvents(name: string) {
  const p = phone();
  const tag = uid();
  const chatId = `${p}@s.whatsapp.net`;
  const at = (s: number) => new Date(Date.now() - 60_000 + s * 1000).toISOString();
  const base = { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: p, senderName: name, body: '' };
  const sticker = (id: string, s: number) => ({
    ...base,
    providerMessageId: id,
    media: { url: `evo:${id}`, type: 'application/was', name: '', fetchRef: { providerMessageId: id, chatId, fromMe: false }, info: { kind: 'sticker', lottie: true, animated: true, width: 512, height: 512 } },
    timestamp: at(s),
  });
  return { chatId, events: [{ ...base, providerMessageId: `t-${tag}`, body: 'mirá', timestamp: at(0) }, sticker(`lot-${tag}`, 1), sticker(`bad-${tag}`, 2)] };
}

async function linesThread(ctx: BrowserContext, page: Page, name: string): Promise<Locator> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Lottie ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await ctx.request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await ctx.request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await ctx.request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const { chatId, events } = lottieEvents(name);
  const res = await ctx.request.post(new URL(webhookUrl).pathname, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [id, chatId]);
  await page.goto(`/en/app/lines/inbox/${String(chat.id)}`, { waitUntil: 'networkidle' });
  const thread = page.locator('.gr-thread').first();
  await expect(thread.locator('.gr-thread-head')).toBeVisible({ timeout: 60_000 });
  return thread;
}

async function inboxThread(ctx: BrowserContext, page: Page, email: string, name: string): Promise<Locator> {
  expect((await ctx.request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await ctx.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const res = await ctx.request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: lottieEvents(name).events } });
  expect(res.ok(), await res.text()).toBe(true);
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  const item = page.locator('.ib-item', { hasText: name });
  await expect(item).toBeVisible({ timeout: 30_000 });
  await item.locator('.ib-row-btn').click();
  const thread = page.locator('.ib-wa-thread');
  await expect(thread.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: 30_000 });
  return thread;
}

/** Lo que mueve la animación: el transform del grupo del cuadrado (cambia de un cuadro a otro). */
const frame = (sticker: Locator) => sticker.locator('svg g[transform]').evaluateAll((els) => els.map((e) => e.getAttribute('transform')).join('|'));

async function expectLottie(thread: Locator, state: 'playing' | 'still') {
  const sticker = thread.getByTestId('lottie-sticker');
  await expect(sticker).toHaveCount(1, { timeout: 30_000 });
  await expect(sticker).toHaveAttribute('data-state', state, { timeout: 30_000 });
  await expect(sticker.locator('svg')).toBeVisible();
  // Chico y sin burbuja, como los demás stickers.
  await expect(thread.locator('.is-bare').getByTestId('lottie-sticker')).toHaveCount(1);
  const box = (await sticker.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(192);
  expect(box.height).toBeLessThanOrEqual(192);
  // El que no se pudo abrir: el lugar del sticker.
  await expect(thread.locator('.wa-image.is-sticker.is-missing')).toHaveCount(1, { timeout: 30_000 });
  const first = await frame(sticker);
  expect(first).not.toBe('');
  if (state === 'playing') await expect.poll(() => frame(sticker), { timeout: 10_000 }).not.toBe(first);
}

test.describe.configure({ timeout: 180_000 });

test('Lines: un sticker Lottie se reproduce; uno roto muestra el lugar del sticker', async ({ browser }) => {
  const { ctx, page, errors } = await person(browser);
  try {
    const thread = await linesThread(ctx, page, `Lottie ${uid()}`);
    await expectLottie(thread, 'playing');
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('Inbox: un sticker Lottie se reproduce; uno roto muestra el lugar del sticker', async ({ browser }) => {
  const { ctx, page, email, errors } = await person(browser);
  try {
    const thread = await inboxThread(ctx, page, email, `Lottie ${uid()}`);
    await expectLottie(thread, 'playing');
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('Lines e Inbox: con movimiento reducido el sticker Lottie queda quieto', async ({ browser }) => {
  const { ctx, page, email, errors } = await person(browser, true);
  try {
    await expectLottie(await linesThread(ctx, page, `Lottie ${uid()}`), 'still');
    await expectLottie(await inboxThread(ctx, page, email, `Lottie ${uid()}`), 'still');
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
