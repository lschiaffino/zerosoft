import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Quién va a un evento de WhatsApp (Voy, Quizás, No voy) en Lines y en Inbox: la tarjeta muestra los conteos y "Ver
 * quién va" despliega a las personas por respuesta, con la de la cuenta marcada; Esc cierra la lista y devuelve el
 * foco. Las respuestas llegan por el webhook del proveedor falso (event_response, lo que manda nuestro Evolution con
 * el parche 0019). Los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll lateral. Nombres y números
 * inventados. Con E2E_SHOTS_DIR guarda capturas.
 */

test.describe.configure({ timeout: 900_000 });

const SHOTS = process.env.E2E_SHOTS_DIR;
const uid = () => Math.random().toString(36).slice(2, 8);
type Ev = Record<string, unknown>;

function seed(title: string, tag: string): Ev[] {
  const gid = `1203631${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const start = new Date(Date.now() + 3 * 24 * 60 * 60_000).toISOString();
  const pid = `rsvp-ev-${tag}`;
  const rsvp = (o: Ev): Ev => ({ type: 'event_response', chatId: gid, eventProviderMessageId: pid, voterName: '', ...o });
  return [
    {
      type: 'message',
      chatId: gid,
      isGroup: true,
      chatName: title,
      fromMe: false,
      senderPhone: '15550002001',
      senderName: 'Beto Prueba',
      providerMessageId: pid,
      body: '',
      waEvent: { name: `Asado ${tag}`, start },
      timestamp: new Date(Date.now() - 30 * 60_000).toISOString(),
    },
    rsvp({ voterPhone: '15550002002', voterName: 'Ana Prueba con un nombre bastante largo para la lista', response: 'going' }),
    rsvp({ voterPhone: '15550002003', voterName: 'Ceci Prueba', response: 'maybe' }),
    rsvp({ voterPhone: '15550002004', voterName: 'Dani Prueba', response: 'not_going' }),
    rsvp({ voterPhone: '', fromMe: true, response: 'going' }),
    // Ceci cambia de idea: cuenta la última.
    rsvp({ voterPhone: '15550002003', voterName: 'Ceci Prueba', response: 'going' }),
  ];
}

async function post(ctx: BrowserContext, path: string, events: Ev[]) {
  const res = await ctx.request.post(path, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function linesHook(ctx: BrowserContext): Promise<string> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Rsvp ${uid()}` } });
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

async function checkCard(page: Page, thread: Locator) {
  const card = thread.getByTestId('wa-event');
  await expect(card).toHaveCount(1, { timeout: 30_000 });
  const box = card.getByTestId('wa-event-rsvps');
  await expect(box).toHaveAttribute('data-going', '3', { timeout: 30_000 });
  await expect(box).toHaveAttribute('data-maybe', '0');
  await expect(box).toHaveAttribute('data-not-going', '1');
  const toggle = box.getByTestId('wa-event-rsvps-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const list = box.getByTestId('wa-event-rsvp-list');
  await expect(list.locator('section')).toHaveCount(2);
  await expect(list.locator('section[data-response="going"] li')).toHaveCount(3);
  await expect(list.locator('section[data-response="going"] li.is-me')).toHaveCount(1);
  await expect(list.locator('section[data-response="not_going"] li')).toHaveCount(1);
  // La lista entra en la burbuja (el nombre largo se parte).
  const bubble = card.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " gr-bubble ")][1]');
  const [l, b] = await Promise.all([list.boundingBox(), bubble.boundingBox()]);
  expect(l!.x).toBeGreaterThanOrEqual(b!.x - 1);
  expect(l!.x + l!.width).toBeLessThanOrEqual(b!.x + b!.width + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // Esc cierra la lista (no el chat) y el foco vuelve al botón.
  await toggle.focus();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await expect(thread.getByTestId('wa-event')).toHaveCount(1);
}

test('quién va a un evento de WhatsApp en Lines e Inbox: conteos, lista y Esc', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, timezoneId: 'UTC' });
  try {
    const email = `wrs-${uid()}@${uid()}.wrs-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Rsvps', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const tag = uid();
    const title = `Asado ${tag} grupo`;
    await post(ctx, await linesHook(ctx), seed(title, tag));
    await post(ctx, await inboxHook(ctx, email), seed(title, tag));

    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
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
    for (const [look, theme, width] of runs) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });

        await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
        await page.getByRole('link', { name: new RegExp(title) }).first().click();
        const lines = page.locator('.gr-thread').first();
        await checkCard(page, lines);
        if (SHOTS) await lines.getByTestId('wa-event').screenshot({ path: `${SHOTS}/wa-event-rsvps-lines-${look}-${theme}-${width}.png` });

        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        await page.locator('.ib-item', { hasText: title }).locator('.ib-row-btn').click();
        const inbox = page.locator('.ib-wa-thread');
        await checkCard(page, inbox);
        if (SHOTS) await inbox.getByTestId('wa-event').screenshot({ path: `${SHOTS}/wa-event-rsvps-inbox-${look}-${theme}-${width}.png` });
      });
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
