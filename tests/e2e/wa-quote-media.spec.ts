import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * La cita de un mensaje sin texto propio, como WhatsApp Web, en Lines y en Inbox: el ícono de lo que es (foto, nota de
 * voz, ubicación, contacto, encuesta), un texto que nunca queda vacío (la pregunta, el contacto, el lugar o la palabra
 * del tipo) y, en una foto, la miniatura a la derecha. También en la barra de "respondiendo" arriba del campo.
 * En Actual claro a 1280 y en Retro oscuro a 390, sin scroll lateral. Una persona propia; nombres y números inventados.
 */

test.describe.configure({ timeout: 600_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
type Ev = Record<string, unknown>;

/** Un grupo con foto, nota de voz, ubicación, contacto y encuesta, y una respuesta propia a cada uno. */
function seed(title: string): Ev[] {
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const t0 = Date.now() - 60 * 60_000;
  const at = (min: number) => new Date(t0 + min * 60_000).toISOString();
  const tag = uid();
  const ref = (id: string) => ({ providerMessageId: id, chatId: gid, fromMe: false });
  const m = (o: Ev): Ev => ({ type: 'message', chatId: gid, isGroup: true, fromMe: false, senderPhone: '15550001002', senderName: 'Beto Prueba', ...o });
  const reply = (to: string, body: string, min: number) => m({ providerMessageId: `r-${to}-${tag}`, fromMe: true, senderPhone: '', senderName: '', body, status: 'read', replyToProviderId: `${to}-${tag}`, timestamp: at(min) });
  return [
    m({ chatName: title, providerMessageId: `img-${tag}`, body: '', media: { url: '', type: 'image/png', name: '', fetchRef: ref(`img-${tag}`), info: { kind: 'image', width: 480, height: 320 } }, timestamp: at(0) }),
    m({ providerMessageId: `aud-${tag}`, body: '', media: { url: '', type: 'audio/ogg', name: '', fetchRef: ref(`aud-${tag}`), info: { kind: 'voice', ptt: true, duration: 2 } }, timestamp: at(1) }),
    m({ providerMessageId: `loc-${tag}`, body: '', location: { lat: -34.6, lng: -58.38, name: 'Plaza de prueba', address: 'Av. Inventada 123' }, timestamp: at(2) }),
    m({ providerMessageId: `ctc-${tag}`, body: '', contacts: [{ name: 'Eva Prueba', phones: ['+1 555 000 1009'] }], timestamp: at(3) }),
    m({ providerMessageId: `poll-${tag}`, body: '', poll: { question: '¿A qué hora?', options: ['12:00', '13:00'], multi: false }, timestamp: at(4) }),
    reply('img', 'qm-foto', 5),
    reply('aud', 'qm-voz', 6),
    reply('loc', 'qm-lugar', 7),
    reply('ctc', 'qm-contacto', 8),
    reply('poll', 'qm-encuesta', 9),
  ];
}

async function post(ctx: BrowserContext, path: string, events: Ev[]) {
  const res = await ctx.request.post(path, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function linesHook(ctx: BrowserContext): Promise<string> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Citas ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await ctx.request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await ctx.request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await ctx.request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return new URL(webhookUrl).pathname;
}

async function inboxHook(ctx: BrowserContext, email: string): Promise<string> {
  expect((await ctx.request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await ctx.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const [row] = (await db.execute({ sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", args: [email] })).rows;
    return `/api/inbox/webhook/${String(row.id)}/${String(row.webhook_secret)}`;
  } finally {
    db.close();
  }
}

/** La cita dentro de la respuesta: ícono del tipo, texto no vacío y, si corresponde, la miniatura cargada. */
async function expectQuote(scope: Locator, body: string, kind: string, thumb: boolean) {
  const quote = scope.locator('[data-testid="wa-message"]', { hasText: body }).locator('.gr-quote');
  await expect(quote.getByTestId('wa-quote-kind')).toHaveAttribute('data-kind', kind);
  expect(((await quote.locator(':scope > span').innerText()) ?? '').trim().length).toBeGreaterThan(0);
  if (thumb) {
    const img = quote.getByTestId('wa-quote-thumb');
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0);
    // Pegada al borde derecho de la cita, sin taparle el texto.
    const [q, t, s] = await Promise.all([quote.boundingBox(), img.boundingBox(), quote.locator(':scope > span').boundingBox()]);
    expect(Math.abs(q!.x + q!.width - (t!.x + t!.width))).toBeLessThanOrEqual(1);
    expect(s!.x + s!.width).toBeLessThanOrEqual(t!.x + 1);
  } else {
    await expect(quote.getByTestId('wa-quote-thumb')).toHaveCount(0);
  }
}

async function checkThread(page: Page, thread: Locator) {
  await expect(thread.locator('[data-testid="wa-message"]', { hasText: 'qm-encuesta' })).toBeVisible({ timeout: 30_000 });
  await expectQuote(thread, 'qm-foto', 'image', true);
  await expectQuote(thread, 'qm-voz', 'voice', false);
  await expectQuote(thread, 'qm-lugar', 'location', false);
  await expectQuote(thread, 'qm-contacto', 'contact', false);
  await expectQuote(thread, 'qm-encuesta', 'poll', false);
  // Responder a la foto: la barra de arriba del campo también lleva el ícono y la miniatura.
  const photo = thread.locator('[data-testid="wa-message"]', { has: page.locator('.wa-image, .gr-media img') }).first();
  await photo.locator('.gr-bubble').first().click({ button: 'right' });
  await page.locator('.gr-menu-list.is-portal[role="menu"]').getByRole('menuitem', { name: 'Reply', exact: true }).click();
  const bar = page.locator('.wa-replying');
  await expect(bar.getByTestId('wa-quote-kind')).toHaveAttribute('data-kind', 'image');
  await expect(bar.getByTestId('wa-quote-thumb')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bar).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test('cita de foto, voz, ubicación, contacto y encuesta como WhatsApp Web en Lines e Inbox', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL });
  try {
    const email = `qm-${uid()}@${uid()}.qm-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Quotes', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const title = `Citas ${uid()}`;
    await post(ctx, await linesHook(ctx), seed(title));
    await post(ctx, await inboxHook(ctx, email), seed(title));

    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    for (const [look, theme, width] of [['current', 'light', 1280], ['retro', 'dark', 390]] as const) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });

        await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
        await page.getByRole('link', { name: new RegExp(title) }).first().click();
        await checkThread(page, page.locator('.gr-thread').first());

        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        await page.locator('.ib-item', { hasText: title }).locator('.ib-row-btn').click();
        await checkThread(page, page.locator('.ib-wa-thread'));
      });
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
