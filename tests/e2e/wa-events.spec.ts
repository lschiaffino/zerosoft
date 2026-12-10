import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Eventos de WhatsApp (el "Evento" del menú de adjuntar del teléfono) en Lines y en Inbox, como WhatsApp Web: la
 * tarjeta con el nombre, cuándo, dónde, el link de la llamada y la descripción; uno cancelado, tachado y sin
 * "Agregar al calendario"; la cita de una respuesta con el ícono del calendario; "Agregar al calendario" baja el .ics.
 * Los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll lateral. Una persona propia; nombres y números
 * inventados. Con E2E_SHOTS_DIR guarda capturas.
 */

test.describe.configure({ timeout: 900_000 });

const SHOTS = process.env.E2E_SHOTS_DIR;
const uid = () => Math.random().toString(36).slice(2, 8);
type Ev = Record<string, unknown>;

function seed(title: string, tag: string): Ev[] {
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const t0 = Date.now() - 60 * 60_000;
  const at = (min: number) => new Date(t0 + min * 60_000).toISOString();
  const day = new Date(Date.now() + 3 * 24 * 60 * 60_000);
  day.setUTCHours(15, 0, 0, 0);
  const start = day.toISOString();
  const end = new Date(day.getTime() + 90 * 60_000).toISOString();
  const m = (o: Ev): Ev => ({ type: 'message', chatId: gid, isGroup: true, fromMe: false, senderPhone: '15550001002', senderName: 'Beto Prueba', ...o });
  return [
    m({
      chatName: title,
      providerMessageId: `ev-${tag}`,
      body: '',
      waEvent: {
        name: `Planning ${tag} con un nombre largo para ver que no se sale de la burbuja`,
        description: 'Traer las notas de la semana.\nEl informe va después.',
        start,
        end,
        location: { name: 'Oficina Prueba', address: 'Calle Inventada 123, Piso 4', lat: -34.6, lng: -58.38 },
        joinLink: 'https://call.whatsapp.com/video/Prueba123',
      },
      timestamp: at(0),
    }),
    m({ providerMessageId: `evc-${tag}`, body: '', waEvent: { name: `Cena ${tag}`, start, canceled: true }, timestamp: at(1) }),
    m({ providerMessageId: `r-${tag}`, fromMe: true, senderPhone: '', senderName: '', body: `ev-reply-${tag}`, status: 'read', replyToProviderId: `ev-${tag}`, timestamp: at(2) }),
    // Un chat 1:1 cuyo último mensaje es un evento: la lista lo muestra con el ícono del calendario.
    {
      type: 'message',
      chatId: `1555000${Math.floor(1000 + Math.random() * 8999)}@s.whatsapp.net`,
      isGroup: false,
      fromMe: false,
      senderPhone: '',
      senderName: `Agenda ${tag}`,
      providerMessageId: `evd-${tag}`,
      body: '',
      waEvent: { name: `Visita ${tag}`, start },
      timestamp: at(3),
    },
  ];
}

async function post(ctx: BrowserContext, path: string, events: Ev[]) {
  const res = await ctx.request.post(path, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function linesHook(ctx: BrowserContext): Promise<string> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Eventos ${uid()}` } });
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

async function checkThread(page: Page, thread: Locator, tag: string, download: boolean) {
  const cards = thread.getByTestId('wa-event');
  await expect(cards).toHaveCount(2, { timeout: 30_000 });
  const open = cards.filter({ has: page.getByTestId('wa-event-ics') });
  const canceled = cards.filter({ has: page.getByTestId('wa-event-canceled') });
  await expect(open).toHaveCount(1);
  await expect(canceled).toHaveCount(1);

  await expect(open.getByTestId('wa-event-name')).toContainText(`Planning ${tag}`);
  await expect(open.getByTestId('wa-event-when')).toHaveAttribute('datetime', /T15:00:00/);
  await expect(open.getByTestId('wa-event-place')).toHaveAttribute('href', /openstreetmap\.org/);
  await expect(open.getByTestId('wa-event-call')).toHaveAttribute('href', 'https://call.whatsapp.com/video/Prueba123');
  await expect(open.getByTestId('wa-event-description')).toBeVisible();
  // El nombre no se repite como texto del mensaje: lo dice la tarjeta.
  await expect(open.locator('xpath=ancestor::*[@data-testid="wa-message"][1]').locator('.wa-text')).toHaveCount(0);

  await expect(canceled).toHaveAttribute('data-canceled', 'true');
  await expect(canceled.getByTestId('wa-event-ics')).toHaveCount(0);
  await expect(canceled.getByTestId('wa-event-name')).toHaveCSS('text-decoration-line', 'line-through');

  // La tarjeta entra en su burbuja (el nombre largo se parte).
  for (const card of [open, canceled]) {
    const bubble = card.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " gr-bubble ")][1]');
    const [c, b] = await Promise.all([card.boundingBox(), bubble.boundingBox()]);
    expect(c!.x).toBeGreaterThanOrEqual(b!.x - 1);
    expect(c!.x + c!.width).toBeLessThanOrEqual(b!.x + b!.width + 1);
  }

  // La respuesta cita el evento con el ícono del calendario.
  const reply = thread.locator('[data-testid="wa-message"]', { hasText: `ev-reply-${tag}` });
  await expect(reply.locator('.gr-quote').getByTestId('wa-quote-kind')).toHaveAttribute('data-kind', 'event');

  if (download) {
    const [file] = await Promise.all([page.waitForEvent('download'), open.getByTestId('wa-event-ics').click()]);
    expect(file.suggestedFilename()).toMatch(/\.ics$/);
    const text = await readFile((await file.path())!, 'utf8');
    expect(text).toContain('BEGIN:VEVENT');
    expect(text).toContain(`SUMMARY:Planning ${tag}`);
    expect(text).toMatch(/DTSTART:\d{8}T150000Z/);
    expect(text).toMatch(/DTEND:\d{8}T163000Z/);
  }

  // Desde el teclado: el botón tiene foco visible.
  await open.getByTestId('wa-event-ics').focus();
  await expect(open.getByTestId('wa-event-ics')).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test('eventos de WhatsApp en Lines e Inbox: tarjeta, cancelado, cita y .ics', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, acceptDownloads: true, timezoneId: 'UTC' });
  try {
    const email = `wev-${uid()}@${uid()}.wev-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Events', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const tag = uid();
    const title = `Eventos ${tag}`;
    await post(ctx, await linesHook(ctx), seed(title, tag));
    await post(ctx, await inboxHook(ctx, email), seed(title, tag));

    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    const runs = [
      ['current', 'light', 1280],
      ['current', 'dark', 390],
      ['current', 'dark', 1280],
      ['current', 'light', 390],
      ['lines', 'light', 1280],
      ['lines', 'dark', 390],
      ['classic', 'dark', 1280],
      ['classic', 'light', 390],
      ['liquid', 'light', 1280],
      ['liquid', 'dark', 390],
      ['retro', 'dark', 1280],
      ['retro', 'light', 390],
    ] as const;
    for (const [i, [look, theme, width]] of runs.entries()) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });

        await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
        await expect(page.getByRole('link', { name: new RegExp(`Agenda ${tag}`) }).first().getByTestId('row-kind-event')).toBeVisible({ timeout: 30_000 });
        await page.getByRole('link', { name: new RegExp(title) }).first().click();
        const lines = page.locator('.gr-thread').first();
        await checkThread(page, lines, tag, i === 0);
        if (SHOTS) await lines.getByTestId('wa-event').first().locator('xpath=ancestor::*[@data-testid="wa-message"][1]').screenshot({ path: `${SHOTS}/wa-events-lines-${look}-${theme}-${width}.png` });

        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        await expect(page.locator('.ib-item', { hasText: `Agenda ${tag}` }).getByTestId('row-kind')).toHaveAttribute('data-kind', 'event', { timeout: 30_000 });
        await page.locator('.ib-item', { hasText: title }).locator('.ib-row-btn').click();
        const inbox = page.locator('.ib-wa-thread');
        await checkThread(page, inbox, tag, i === 0);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-events-inbox-${look}-${theme}-${width}.png` });
      });
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
