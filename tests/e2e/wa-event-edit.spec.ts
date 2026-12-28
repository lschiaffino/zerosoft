import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Un evento de WhatsApp cambiado o cancelado en el teléfono después de mandarlo (parche 0021 de infra/evolution,
 * lib/wa-event-edit.ts), en Lines y en Inbox: con el chat abierto, la tarjeta pasa a ser el evento de ahora (otro
 * nombre, tachada, sin Agregar al calendario ni los botones de responder) sin recargar. Claro a 1280 y oscuro a 390,
 * sin scroll lateral. Proveedor falso; nombres y números inventados.
 */

test.describe.configure({ timeout: 600_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
type Ev = Record<string, unknown>;

function startIso(): string {
  const day = new Date(Date.now() + 3 * 24 * 60 * 60_000);
  day.setUTCHours(15, 0, 0, 0);
  return day.toISOString();
}

async function post(ctx: BrowserContext, path: string, events: Ev[]) {
  const res = await ctx.request.post(path, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function linesHook(ctx: BrowserContext): Promise<string> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Cambios ${uid()}` } });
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

/** Manda el evento, abre el chat, lo cambia y lo cancela desde "el teléfono" y mira la tarjeta. */
async function editFlow(page: Page, thread: Locator, hook: string, ctx: BrowserContext, gid: string, pid: string, tag: string, open: () => Promise<void>) {
  await post(ctx, hook, [
    { type: 'message', chatId: gid, isGroup: true, chatName: `Cambios ${tag}`, fromMe: false, senderPhone: '15550001102', senderName: 'Beto Prueba', providerMessageId: pid, body: '', waEvent: { name: `Asado ${tag}`, start: startIso() }, timestamp: new Date().toISOString() },
  ]);
  await open();
  const card = thread.getByTestId('wa-event');
  await expect(card).toHaveCount(1, { timeout: 60_000 });
  await expect(card.getByTestId('wa-event-name')).toContainText(`Asado ${tag}`);
  await expect(card).not.toHaveAttribute('data-canceled', 'true');

  // Cambiado en el teléfono: otro nombre y un lugar, sin recargar.
  const later = new Date(Date.parse(startIso()) + 24 * 60 * 60_000).toISOString();
  await post(ctx, hook, [{ type: 'event_edit', chatId: gid, eventProviderMessageId: pid, waEvent: { name: `Asado movido ${tag}`, start: later, location: { name: 'Club Prueba' } }, at: new Date().toISOString() }]);
  await expect(card.getByTestId('wa-event-name')).toContainText(`Asado movido ${tag}`, { timeout: 30_000 });
  await expect(card.getByTestId('wa-event-when')).toHaveAttribute('datetime', later);
  await expect(card.getByTestId('wa-event-place')).toBeVisible();

  // Cancelado: tachado, sin calendario ni responder.
  await post(ctx, hook, [{ type: 'event_edit', chatId: gid, eventProviderMessageId: pid, waEvent: { name: `Asado movido ${tag}`, start: later, canceled: true }, at: new Date(Date.now() + 1000).toISOString() }]);
  await expect(card).toHaveAttribute('data-canceled', 'true', { timeout: 30_000 });
  await expect(card.getByTestId('wa-event-canceled')).toBeVisible();
  await expect(card.getByTestId('wa-event-ics')).toHaveCount(0);
  await expect(card.getByTestId('wa-event-respond')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test('evento cambiado y cancelado en el teléfono: la tarjeta se actualiza en Lines e Inbox', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, timezoneId: 'UTC' });
  try {
    const email = `wee-${uid()}@${uid()}.wee-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Edits', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const lines = await linesHook(ctx);
    const inbox = await inboxHook(ctx, email);

    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    for (const [theme, width] of [
      ['light', 1280],
      ['dark', 390],
    ] as const) {
      await test.step(`${theme}/${width}`, async () => {
        await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
        const tag = uid();
        const gid = `1203631${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;

        await editFlow(page, page.locator('.gr-thread').first(), lines, ctx, gid, `eve-l-${tag}`, tag, async () => {
          await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
          // La fila del chat (el resumen del día también lo nombra).
          await page.locator('.gr-row', { hasText: `Cambios ${tag}` }).first().click();
        });

        await editFlow(page, page.locator('.ib-wa-thread'), inbox, ctx, gid, `eve-i-${tag}`, tag, async () => {
          await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
          await page.locator('.ib-item', { hasText: `Cambios ${tag}` }).locator('.ib-row-btn').click();
        });
      });
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
