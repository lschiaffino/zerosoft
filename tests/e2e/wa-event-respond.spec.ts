import { expect, test, type BrowserContext, type Locator, type Page, type Response } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Responder a un evento de WhatsApp desde Lines y desde Inbox (Voy, Quizás, No voy), con el proveedor falso (lo que
 * hace nuestro Evolution con el parche 0020). La respuesta se ve marcada al instante (aria-pressed y data-mine), los
 * conteos cambian, queda guardada (sigue después de recargar) y también se responde con el teclado. Un evento que el
 * servidor no sabe responder (id "norsvp…" en el falso, como un Evolution sin el parche) vuelve atrás y deja los
 * botones deshabilitados con el motivo. Los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll lateral.
 * Nombres y números inventados. Con E2E_SHOTS_DIR guarda capturas.
 */

test.describe.configure({ timeout: 900_000 });

const SHOTS = process.env.E2E_SHOTS_DIR;
const uid = () => Math.random().toString(36).slice(2, 8);
type Ev = Record<string, unknown>;
const ORDER = ['going', 'maybe', 'not_going'] as const;

function seed(title: string, pid: string, others = true): Ev[] {
  const gid = `1203632${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const start = new Date(Date.now() + 3 * 24 * 60 * 60_000).toISOString();
  const rsvp = (o: Ev): Ev => ({ type: 'event_response', chatId: gid, eventProviderMessageId: pid, voterName: '', ...o });
  return [
    {
      type: 'message',
      chatId: gid,
      isGroup: true,
      chatName: title,
      fromMe: false,
      senderPhone: '15550003001',
      senderName: 'Beto Prueba',
      providerMessageId: pid,
      body: '',
      waEvent: { name: `Cena con un nombre largo para ver cómo entra ${pid}`, start },
      timestamp: new Date(Date.now() - 30 * 60_000).toISOString(),
    },
    ...(others ? [rsvp({ voterPhone: '15550003002', voterName: 'Ana Prueba', response: 'going' }), rsvp({ voterPhone: '15550003003', voterName: 'Ceci Prueba', response: 'maybe' })] : []),
  ];
}

async function post(ctx: BrowserContext, path: string, events: Ev[]) {
  const res = await ctx.request.post(path, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function linesHook(ctx: BrowserContext): Promise<string> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Respond ${uid()}` } });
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

/** La respuesta de la ruta que responde al evento (Lines: POST; Inbox: PATCH; las dos con action 'rsvp'). */
const isRsvp = (r: Response) => /\/api\/(groups|inbox)\/messages\//.test(r.url()) && (r.request().postData() ?? '').includes('"rsvp"');

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

/** Responde con lo que sigue a la respuesta actual (con el mouse o el teclado) y comprueba que se marca y cuenta. */
async function answer(page: Page, thread: Locator, keyboard: boolean): Promise<string> {
  const card = thread.getByTestId('wa-event');
  await expect(card).toHaveCount(1, { timeout: 30_000 });
  const group = card.getByTestId('wa-event-respond');
  await expect(group).toBeVisible();
  await expect(card.getByTestId('wa-event-respond-why')).toHaveCount(0);
  const before = (await group.getAttribute('data-mine')) ?? '';
  const next = ORDER[(ORDER.indexOf(before as (typeof ORDER)[number]) + 1) % ORDER.length];
  const btn = group.getByTestId(`wa-event-respond-${next}`);
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  await expect(btn).not.toHaveAttribute('aria-disabled', 'true');
  const box = card.getByTestId('wa-event-rsvps');
  const attr = { going: 'data-going', maybe: 'data-maybe', not_going: 'data-not-going' } as const;
  const count = Number((await box.getAttribute(attr[next])) ?? 0);
  const sent = page.waitForResponse(isRsvp);
  if (keyboard) {
    await btn.focus();
    await page.keyboard.press('Enter');
  } else await btn.click();
  expect((await sent).ok()).toBe(true);
  await expect(group).toHaveAttribute('data-mine', next);
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(group.locator('[aria-pressed="true"]')).toHaveCount(1);
  await expect(box).toHaveAttribute(attr[next], String(count + 1));
  // Los tres botones entran en la burbuja.
  const bubble = card.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " gr-bubble ")][1]');
  const [g, b] = await Promise.all([group.boundingBox(), bubble.boundingBox()]);
  expect(g!.x).toBeGreaterThanOrEqual(b!.x - 1);
  expect(g!.x + g!.width).toBeLessThanOrEqual(b!.x + b!.width + 1);
  await noSideScroll(page);
  return next;
}

/** Un servidor sin el parche: la respuesta vuelve atrás y los botones quedan deshabilitados con el motivo. */
async function refused(page: Page, thread: Locator) {
  const card = thread.getByTestId('wa-event');
  await expect(card).toHaveCount(1, { timeout: 30_000 });
  const group = card.getByTestId('wa-event-respond');
  await expect(group).toHaveAttribute('data-mine', '');
  const sent = page.waitForResponse(isRsvp);
  await group.getByTestId('wa-event-respond-going').click();
  expect((await sent).ok()).toBe(false);
  await expect(group).toHaveAttribute('data-mine', '');
  await expect(card.getByTestId('wa-event-respond-why')).toBeVisible();
  for (const r of ORDER) await expect(group.getByTestId(`wa-event-respond-${r}`)).toHaveAttribute('aria-disabled', 'true');
  await expect(group).toHaveAttribute('aria-describedby', /.+/);
  await noSideScroll(page);
}

test('responder a un evento de WhatsApp en Lines e Inbox: marcado, conteos, guardado, teclado y servidor sin el parche', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, timezoneId: 'UTC' });
  try {
    const email = `wre-${uid()}@${uid()}.wre-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Respond', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const tag = uid();
    const okTitle = `Cena ${tag} sale`;
    const noTitle = `Cena ${tag} sin parche`;
    const lines = await linesHook(ctx);
    const inbox = await inboxHook(ctx, email);
    for (const hook of [lines, inbox]) {
      await post(ctx, hook, seed(okTitle, `resp-ev-${tag}`));
      await post(ctx, hook, seed(noTitle, `norsvp-ev-${tag}`, false));
    }

    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    const openLines = async (title: string) => {
      await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
      await page.getByRole('link', { name: new RegExp(title) }).first().click();
      return page.locator('.gr-thread').first();
    };
    const openInbox = async (title: string) => {
      await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
      await page.locator('.ib-item', { hasText: title }).locator('.ib-row-btn').click();
      return page.locator('.ib-wa-thread');
    };
    const runs = [
      ['current', 'light', 1280],
      ['current', 'dark', 390],
      ['lines', 'dark', 1280],
      ['lines', 'light', 390],
      ['classic', 'light', 1280],
      ['classic', 'dark', 390],
      ['liquid', 'dark', 1280],
      ['liquid', 'light', 390],
      ['retro', 'light', 1280],
      ['retro', 'dark', 390],
    ] as const;
    let i = 0;
    for (const [look, theme, width] of runs) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
        const keyboard = i++ % 2 === 1;

        let thread = await openLines(okTitle);
        const mineLines = await answer(page, thread, keyboard);
        if (SHOTS) await thread.getByTestId('wa-event').screenshot({ path: `${SHOTS}/wa-event-respond-lines-${look}-${theme}-${width}.png` });
        // Queda guardada: después de recargar sigue marcada.
        thread = await openLines(okTitle);
        await expect(thread.getByTestId('wa-event-respond')).toHaveAttribute('data-mine', mineLines, { timeout: 30_000 });
        thread = await openLines(noTitle);
        await refused(page, thread);
        if (SHOTS) await thread.getByTestId('wa-event').screenshot({ path: `${SHOTS}/wa-event-respond-lines-refused-${look}-${theme}-${width}.png` });

        thread = await openInbox(okTitle);
        const mineInbox = await answer(page, thread, keyboard);
        if (SHOTS) await thread.getByTestId('wa-event').screenshot({ path: `${SHOTS}/wa-event-respond-inbox-${look}-${theme}-${width}.png` });
        thread = await openInbox(okTitle);
        await expect(thread.getByTestId('wa-event-respond')).toHaveAttribute('data-mine', mineInbox, { timeout: 30_000 });
        thread = await openInbox(noTitle);
        await refused(page, thread);
        if (SHOTS) await thread.getByTestId('wa-event').screenshot({ path: `${SHOTS}/wa-event-respond-inbox-refused-${look}-${theme}-${width}.png` });
      });
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
