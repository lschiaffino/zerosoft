import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Editar o cancelar desde Lines y desde Inbox un evento de WhatsApp que mandó la línea o la cuenta, con el proveedor
 * falso (lo que hace nuestro Evolution con el parche 0022). "Editar evento" abre el formulario con lo que tiene el
 * evento; Guardar cambia la tarjeta (otro nombre y lugar) y Esc cierra sin cambiar nada; "Cancelar evento" pide
 * confirmación y deja la tarjeta tachada y sin Editar. Un evento que el servidor no sabe cambiar (id "noedit…" en el
 * falso, como un Evolution sin el parche) muestra el error en el diálogo, que queda abierto, y después Editar ya no
 * aparece. Un evento de otra persona no tiene Editar. Los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll
 * lateral. Nombres y números inventados. Con E2E_SHOTS_DIR guarda capturas.
 */

test.describe.configure({ timeout: 900_000 });

const SHOTS = process.env.E2E_SHOTS_DIR;
const uid = () => Math.random().toString(36).slice(2, 8);
type Ev = Record<string, unknown>;

function startIso(days = 3): string {
  const day = new Date(Date.now() + days * 24 * 60 * 60_000);
  day.setUTCHours(15, 0, 0, 0);
  return day.toISOString();
}

/** Un grupo con un evento: propio (fromMe) o de otra persona. */
function seed(title: string, pid: string, fromMe = true): Ev[] {
  const gid = `1203633${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  return [
    {
      type: 'message',
      chatId: gid,
      isGroup: true,
      chatName: title,
      fromMe,
      senderPhone: fromMe ? '' : '15550001202',
      senderName: fromMe ? '' : 'Beto Prueba',
      providerMessageId: pid,
      body: '',
      waEvent: { name: `Asado ${title}`, start: startIso(), location: { name: 'Club Prueba', address: 'Calle Falsa 123' } },
      timestamp: new Date().toISOString(),
    },
  ];
}

async function post(ctx: BrowserContext, path: string, events: Ev[]) {
  const res = await ctx.request.post(path, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function linesHook(ctx: BrowserContext): Promise<string> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Editar ${uid()}` } });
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

/** El diálogo de evento abierto (Lines tiene dos: Evento nuevo y Editar evento). */
const openDialog = (page: Page) => page.locator('dialog[open]').filter({ has: page.getByTestId('event-dialog') });

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

/** Editar, Esc, guardar y cancelar un evento propio. */
async function editAndCancel(page: Page, thread: Locator, tag: string, shot: string) {
  const card = thread.getByTestId('wa-event');
  await expect(card).toHaveCount(1, { timeout: 60_000 });
  const edit = card.getByTestId('wa-event-edit');
  await expect(edit).toBeVisible();

  // Esc cierra sin cambiar nada.
  await edit.click();
  let dlg = openDialog(page);
  await expect(dlg).toBeVisible();
  await expect(dlg.getByTestId('event-name')).toHaveValue(`Asado ${tag}`);
  await expect(dlg.getByTestId('event-place')).toHaveValue('Club Prueba');
  await dlg.getByTestId('event-name').fill(`Asado sin guardar ${tag}`);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(card.getByTestId('wa-event-name')).toHaveText(`Asado ${tag}`);

  // Guardar: otro nombre, otro día y otro lugar.
  await edit.click();
  dlg = openDialog(page);
  await expect(dlg.getByTestId('event-name')).toHaveValue(`Asado ${tag}`);
  await dlg.getByTestId('event-name').fill(`Asado movido ${tag}`);
  const later = new Date(startIso(4));
  const pad = (n: number) => String(n).padStart(2, '0');
  await dlg.getByTestId('event-start-date').fill(`${later.getUTCFullYear()}-${pad(later.getUTCMonth() + 1)}-${pad(later.getUTCDate())}`);
  await dlg.getByTestId('event-place').fill('Parque Prueba');
  if (SHOTS) await dlg.screenshot({ path: `${SHOTS}/wa-event-edit-dialog-${shot}.png` });
  await noSideScroll(page);
  await dlg.getByTestId('event-send').click();
  await expect(dlg).toHaveCount(0, { timeout: 30_000 });
  await expect(card.getByTestId('wa-event-name')).toHaveText(`Asado movido ${tag}`);
  await expect(card.getByTestId('wa-event-place')).toHaveText('Parque Prueba');
  await expect(card.getByTestId('wa-event-when')).toHaveAttribute('datetime', later.toISOString());
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/wa-event-edit-card-${shot}.png` });

  // Cancelar: confirmar ("Mantener" primero no cancela), tachado y sin Editar.
  await edit.click();
  dlg = openDialog(page);
  await dlg.getByTestId('event-cancel').click();
  await expect(page.getByTestId('confirm-dialog-cancel')).toBeFocused();
  await page.getByTestId('confirm-dialog-cancel').click();
  await expect(card).not.toHaveAttribute('data-canceled', 'true');
  await dlg.getByTestId('event-cancel').click();
  if (SHOTS) await page.locator('dialog.ui-confirm[open]').screenshot({ path: `${SHOTS}/wa-event-edit-confirm-${shot}.png` });
  await page.getByTestId('confirm-dialog-confirm').click();
  await expect(card).toHaveAttribute('data-canceled', 'true', { timeout: 30_000 });
  await expect(openDialog(page)).toHaveCount(0);
  await expect(card.getByTestId('wa-event-edit')).toHaveCount(0);
  await expect(card.getByTestId('wa-event-respond')).toHaveCount(0);
  await noSideScroll(page);
}

/** El servidor no sabe cambiarlo: el error queda en el diálogo y después Editar ya no aparece. */
async function refused(page: Page, thread: Locator, shot: string) {
  const card = thread.getByTestId('wa-event');
  await expect(card).toHaveCount(1, { timeout: 60_000 });
  await card.getByTestId('wa-event-edit').click();
  const dlg = openDialog(page);
  await dlg.getByTestId('event-name').fill('Otro nombre');
  await dlg.getByTestId('event-send').click();
  await expect(dlg.getByTestId('event-error')).toBeVisible({ timeout: 30_000 });
  await expect(dlg).toBeVisible();
  if (SHOTS) await dlg.screenshot({ path: `${SHOTS}/wa-event-edit-refused-${shot}.png` });
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(card.getByTestId('wa-event-edit')).toHaveCount(0);
  await expect(card).not.toHaveAttribute('data-canceled', 'true');
}

test('editar y cancelar un evento propio desde Lines e Inbox, en los cinco aspectos', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, timezoneId: 'UTC' });
  try {
    const email = `wes-${uid()}@${uid()}.wes-e2e.test`;
    await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Event edits', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
    const lines = await linesHook(ctx);
    const inbox = await inboxHook(ctx, email);

    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    const openLines = async (title: string) => {
      // Con next dev la lista puede pintarse antes de hidratar o fallar mientras compila: se vuelve a cargar y tocar
      // hasta que el chat abre.
      const row = page.getByRole('link', { name: new RegExp(title) }).first();
      await expect(async () => {
        await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
        await row.click({ timeout: 15_000 });
        await expect(page.locator('.gr-thread').first().getByTestId('wa-event')).toHaveCount(1, { timeout: 10_000 });
      }).toPass({ timeout: 180_000 });
      return page.locator('.gr-thread').first();
    };
    const openInbox = async (title: string) => {
      const row = page.locator('.ib-item', { hasText: title }).locator('.ib-row-btn');
      await expect(async () => {
        await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
        await row.click({ timeout: 15_000 });
        await expect(page.locator('.ib-wa-thread').getByTestId('wa-event')).toHaveCount(1, { timeout: 10_000 });
      }).toPass({ timeout: 180_000 });
      return page.locator('.ib-wa-thread');
    };

    // Un evento de otra persona no tiene Editar (en las dos apps).
    const theirs = `Ajeno ${uid()}`;
    await post(ctx, lines, seed(theirs, `wes-l-theirs-${uid()}`, false));
    await post(ctx, inbox, seed(theirs, `wes-i-theirs-${uid()}`, false));
    for (const open of [openLines, openInbox]) {
      const card = (await open(theirs)).getByTestId('wa-event');
      await expect(card).toHaveCount(1, { timeout: 60_000 });
      await expect(card.getByTestId('wa-event-respond')).toBeVisible();
      await expect(card.getByTestId('wa-event-edit')).toHaveCount(0);
    }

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
        const shot = `${look}-${theme}-${width}`;
        const ok = `Editar ${uid()}`;
        const no = `Viejo ${uid()}`;
        await post(ctx, lines, [...seed(ok, `wes-l-${uid()}`), ...seed(no, `noedit-l-${uid()}`)]);
        await post(ctx, inbox, [...seed(ok, `wes-i-${uid()}`), ...seed(no, `noedit-i-${uid()}`)]);

        await editAndCancel(page, await openLines(ok), ok, `lines-${shot}`);
        await refused(page, await openLines(no), `lines-${shot}`);
        await editAndCancel(page, await openInbox(ok), ok, `inbox-${shot}`);
        await refused(page, await openInbox(no), `inbox-${shot}`);
      });
    }
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await ctx.close();
  }
});
