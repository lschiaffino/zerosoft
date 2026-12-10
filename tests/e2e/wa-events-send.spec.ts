import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Mandar un evento de WhatsApp desde el menú + en Lines y en Inbox, contra el WhatsApp falso: el diálogo (nombre,
 * descripción, inicio, fin opcional y lugar) entra en pantalla en los cinco aspectos, claro y oscuro, a 1280 y a 390;
 * un evento sin nombre o que termina antes de empezar no sale; uno bien armado queda en el chat con su tarjeta; y un
 * servidor sin el parche avisa (el falso lo simula con un nombre que empieza con "noevent"). Una persona propia;
 * nombres y números inventados. Con E2E_SHOTS_DIR guarda capturas.
 */

test.describe.configure({ timeout: 900_000 });

const SHOTS = process.env.E2E_SHOTS_DIR;
const uid = () => Math.random().toString(36).slice(2, 8);

function chat(tag: string, title: string) {
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  return [
    { type: 'message', chatId: gid, isGroup: true, fromMe: false, senderPhone: '15550001002', senderName: 'Beto Prueba', chatName: title, providerMessageId: `h-${tag}`, body: 'Hola', timestamp: new Date(Date.now() - 60_000).toISOString() },
  ];
}

async function post(ctx: BrowserContext, path: string, events: unknown[]) {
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

async function openDialog(page: Page, thread: Locator): Promise<Locator> {
  // Clic del DOM: en desarrollo el botón de Next tapa la esquina del campo a 390.
  await thread.locator('.wa-attach').first().evaluate((b) => (b as HTMLButtonElement).click());
  const menu = page.locator('.gr-menu-list.is-attach');
  await expect(menu).toBeVisible();
  await menu.getByTestId('menu-event').click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('event-dialog') });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('event-name')).toBeFocused();
  return dialog;
}

/** El diálogo entra en pantalla, sin scroll lateral, y el fin aparece solo si se pide. */
async function checkDialog(page: Page, dialog: Locator) {
  await expect(dialog.getByTestId('event-end-date')).toHaveCount(0);
  await dialog.getByTestId('event-with-end').check();
  await expect(dialog.getByTestId('event-end-date')).toBeVisible();
  const box = await dialog.boundingBox();
  const vw = page.viewportSize()!.width;
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vw + 1);
  for (const id of ['event-name', 'event-start-date', 'event-start-time', 'event-end-date', 'event-end-time', 'event-place', 'event-send']) {
    const b = await dialog.getByTestId(id).boundingBox();
    expect(b!.x + b!.width, id).toBeLessThanOrEqual(box!.x + box!.width + 1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

const day = () => {
  const d = new Date(Date.now() + 5 * 24 * 60 * 60_000);
  return d.toISOString().slice(0, 10);
};

/** Envíos (solo en la primera pasada): lo que no sale, el aviso del servidor viejo y el que sale con su tarjeta. */
async function sendFlow(page: Page, thread: Locator, tag: string) {
  let dialog = await openDialog(page, thread);
  // Sin nombre: no sale.
  await dialog.getByTestId('event-start-date').fill(day());
  await dialog.getByTestId('event-start-time').fill('10:00');
  await dialog.getByTestId('event-send').click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  // Termina antes de empezar: no sale.
  await dialog.getByTestId('event-name').fill(`Visita ${tag}`);
  await dialog.getByTestId('event-with-end').check();
  await dialog.getByTestId('event-end-date').fill(day());
  await dialog.getByTestId('event-end-time').fill('09:00');
  await dialog.getByTestId('event-send').click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(thread.getByTestId('wa-event')).toHaveCount(0);

  // El servidor sin el parche: avisa y el diálogo queda abierto.
  await dialog.getByTestId('event-with-end').uncheck();
  await dialog.getByTestId('event-name').fill(`noevent ${tag}`);
  await dialog.getByTestId('event-send').click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(thread.getByTestId('wa-event')).toHaveCount(0);

  // Uno bien armado: sale y queda en el chat con su tarjeta.
  dialog = await openDialog(page, thread);
  await dialog.getByTestId('event-name').fill(`Visita ${tag}`);
  await dialog.getByTestId('event-description').fill('Traer las notas.');
  await dialog.getByTestId('event-start-date').fill(day());
  await dialog.getByTestId('event-start-time').fill('10:00');
  await dialog.getByTestId('event-with-end').check();
  await dialog.getByTestId('event-end-date').fill(day());
  await dialog.getByTestId('event-end-time').fill('11:30');
  await dialog.getByTestId('event-place').fill('Oficina Prueba');
  await dialog.getByTestId('event-send').click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  const card = thread.getByTestId('wa-event');
  await expect(card).toHaveCount(1, { timeout: 15_000 });
  await expect(card.getByTestId('wa-event-name')).toContainText(`Visita ${tag}`);
  await expect(card.getByTestId('wa-event-when')).toHaveAttribute('datetime', new RegExp(`^${day()}T10:00`));
  await expect(card.getByTestId('wa-event-place')).toBeVisible();
  await expect(card.getByTestId('wa-event-description')).toBeVisible();
  await expect(card.getByTestId('wa-event-ics')).toBeVisible();
}

test('mandar eventos de WhatsApp desde Lines e Inbox', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, timezoneId: 'UTC' });
  try {
    const email = `wevs-${uid()}@${uid()}.wevs-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Events', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const tag = uid();
    const title = `Agenda ${tag}`;
    await post(ctx, await linesHook(ctx), chat(tag, title));
    await post(ctx, await inboxHook(ctx, email), chat(tag, title));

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
        await page.getByRole('link', { name: new RegExp(title) }).first().click();
        const lines = page.locator('.gr-thread').first();
        await expect(lines.locator('.wa-attach').first()).toBeVisible({ timeout: 30_000 });
        if (i === 0) await sendFlow(page, lines, tag);
        let dialog = await openDialog(page, lines);
        await checkDialog(page, dialog);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-events-send-lines-${look}-${theme}-${width}.png` });
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        if (SHOTS && i < 2) await lines.getByTestId('wa-event').first().screenshot({ path: `${SHOTS}/wa-events-sent-lines-${look}-${theme}-${width}.png` });

        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        await page.locator('.ib-item', { hasText: title }).locator('.ib-row-btn').click();
        const inbox = page.locator('.ib-wa-thread');
        await expect(inbox.locator('.wa-attach').first()).toBeVisible({ timeout: 30_000 });
        if (i === 0) {
          await sendFlow(page, inbox, tag);
          await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
          await expect(page.locator('.ib-item', { hasText: title }).getByTestId('row-kind')).toHaveAttribute('data-kind', 'event', { timeout: 30_000 });
          await page.locator('.ib-item', { hasText: title }).locator('.ib-row-btn').click();
          await expect(inbox.locator('.wa-attach').first()).toBeVisible({ timeout: 30_000 });
        }
        dialog = await openDialog(page, inbox);
        await checkDialog(page, dialog);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-events-send-inbox-${look}-${theme}-${width}.png` });
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
      });
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
