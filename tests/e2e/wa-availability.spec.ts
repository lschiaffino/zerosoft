import fs from 'fs';
import path from 'path';
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * "Compartir disponibilidad" en el campo de Lines y de Inbox (components/groups/wa/AvailabilityDialog.tsx):
 * se abre desde el menú + (o con /availability, o con el botón del correo), muestra los horarios libres de cinco
 * días hábiles sin lo ocupado de la persona (acá, un bloqueo de Cal), se cierra con Esc y tocando afuera, y
 * Insertar pone el texto en el campo sin mandarlo. 1280 y 390, los cinco aspectos en claro y oscuro, sin
 * scroll lateral ni horarios cortados. Con WA_AVAIL_SHOTS=<carpeta> guarda capturas. Datos inventados; el
 * navegador en UTC, como el servidor de CI.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}${Math.floor(Math.random() * 10)}`;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function person(browser: Browser, width: number, opts: { email?: string; theme?: 'light' | 'dark' } = {}): Promise<{ ctx: BrowserContext; page: Page; email: string }> {
  const email = opts.email ?? `avail-${uid()}@${uid()}.mail-e2e.test`;
  const baseURL = test.info().project.use.baseURL as string;
  const touch = width < 500;
  // Cada persona con su IP (como waLinkIp): /api/inbox/availability tiene tope por IP (60 por minuto) y en CI toda la
  // suite pega desde 127.0.0.1; las pasadas por aspecto lo agotaban (rate_limited) según qué otras specs cayeran cerca.
  const ctx = await browser.newContext({
    baseURL,
    timezoneId: 'UTC',
    locale: 'en-US',
    viewport: { width, height: touch ? 844 : 900 },
    hasTouch: touch,
    isMobile: touch,
    extraHTTPHeaders: waLinkIp().headers,
  });
  await ctx.addCookies([
    { name: 'zs_e2e_as', value: email, url: baseURL },
    ...(opts.theme ? [{ name: 'zs_theme', value: opts.theme, url: baseURL }] : []),
  ]);
  if (!opts.email) {
    const onb = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Avail', locale: 'en' } });
    expect(onb.ok(), await onb.text()).toBe(true);
    await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  }
  await warm(ctx);
  return { ctx, page: await ctx.newPage(), email };
}

/** Con `next dev` la ruta compila en el primer pedido (y otra vez si el servidor se reinicia): que no sea el del diálogo. */
async function warm(ctx: BrowserContext) {
  const now = Date.now();
  const res = await ctx.request.get(`/api/inbox/availability?from=${new Date(now).toISOString()}&to=${new Date(now + 86_400_000).toISOString()}`, { timeout: 180_000 });
  expect(res.ok(), await res.text()).toBe(true);
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function shot(target: Page | Locator, name: string) {
  const body = await target.screenshot();
  await test.info().attach(name, { body, contentType: 'image/png' });
  const dir = process.env.WA_AVAIL_SHOTS;
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.png`), body);
  }
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'scroll lateral').toBeLessThanOrEqual(0);
}

/** Un chat 1:1 en una línea falsa de Lines de la persona; devuelve su URL. */
async function linesChat(ctx: BrowserContext): Promise<string> {
  const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Avail ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const id = ((await created.json()) as { id: string }).id;
  await ctx.request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await ctx.request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const info = (await (await ctx.request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const from = phone();
  const name = `Ana ${uid()}`;
  const sent = await ctx.request.post(new URL(info.webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId: `${from}@c.us`, isGroup: false, fromMe: false, senderPhone: from, senderName: name, chatName: name, providerMessageId: `e2e-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(sent.ok()).toBe(true);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? LIMIT 1', [id]);
  return `/en/app/lines/inbox/${String(chat.id)}`;
}

/** El WhatsApp falso de Inbox de la persona, con un chat 1:1; devuelve el nombre del chat. */
async function inboxChat(ctx: BrowserContext, email: string): Promise<string> {
  await ctx.request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await ctx.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const from = phone();
  const title = `Beto ${uid()}`;
  const sent = await ctx.request.post(`/api/inbox/webhook/${String(row.id)}/${String(row.webhook_secret)}`, {
    data: { events: [{ type: 'message', chatId: `${from}@c.us`, isGroup: false, fromMe: false, senderPhone: from, senderName: title, chatName: title, providerMessageId: `e2e-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(sent.ok()).toBe(true);
  return title;
}

const dialog = (page: Page) => page.getByTestId('availability-dialog');

/** Abre el diálogo desde el menú + del campo de WhatsApp (Lines o Inbox). */
async function openFromPlus(page: Page, bar: Locator, touch: boolean) {
  const plus = bar.locator('.wa-attach');
  // A 390 con `next dev` el botón de Next tapa la esquina del campo: ahí, un clic del DOM; en CI, con el dedo.
  if (touch && !process.env.CI) await plus.evaluate((b) => (b as HTMLButtonElement).click());
  else await (touch ? plus.tap() : plus.click());
  const item = page.getByTestId('menu-availability');
  await (touch ? item.tap() : item.click());
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByTestId('availability-loading')).toHaveCount(0, { timeout: 60_000 });
}

/** Lo que tiene que verse bien en cualquier ancho y aspecto: el modal entra, nada se corta, sin scroll lateral. */
async function looksRight(page: Page) {
  await noSideScroll(page);
  const box = await page.locator('dialog.ui-modal[open]').boundingBox();
  const vp = page.viewportSize()!;
  expect(box, 'el modal').not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 1);
  // Ningún horario ni día cortado (el texto entra en su botón, en un renglón), ni un rango partido en la vista previa.
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.wa-av-slot, .wa-av-dnum, .wa-av-range, .wa-av-nw')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getClientRects().length > 1)
      .map((el) => el.textContent),
  );
  expect(cut, 'texto cortado').toEqual([]);
  const tabs = await page.getByTestId('availability-day').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tabs).size, 'los cinco días en una fila').toBe(1);
}

/** El segundo día hábil siempre es futuro: tiene el horario entero salvo lo que se bloquee. */
async function secondDay(page: Page): Promise<string> {
  const date = await page.getByTestId('availability-day').nth(1).getAttribute('data-date');
  expect(date).toMatch(/^\d{4}-\d\d-\d\d$/);
  return date!;
}

const slot = (page: Page, iso: string) => dialog(page).locator(`[data-testid="availability-slot"][data-start="${iso}"]`);

test('Lines: elegir horarios libres e insertarlos en el campo (1280)', async ({ browser }) => {
  test.setTimeout(240_000);
  test.slow(process.env.E2E_DEV === '1');
  const { ctx, page } = await person(browser, 1280);
  const errors = watchErrors(page);
  const url = await linesChat(ctx);
  await page.goto(url, { waitUntil: 'networkidle' });
  const bar = page.locator('.wa-thread .wa-bar');
  const field = bar.getByTestId('composer-input');
  await expect(field).toBeVisible({ timeout: 60_000 });

  // Se abre desde el +, con el foco en el primer día; Esc cierra.
  await openFromPlus(page, bar, false);
  await expect(page.getByTestId('availability-day').first()).toBeFocused();
  await expect(page.getByTestId('availability-day')).toHaveCount(5);
  await expect(page.getByTestId('availability-connect')).toBeVisible();
  await expect(page.getByTestId('availability-insert')).toBeDisabled();
  const day = await secondDay(page);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);

  // Ocupado de 10 a 11 ese día (un bloqueo de Cal de la persona): esos horarios no se ofrecen.
  const block = await ctx.request.post('/api/calendar/blocked-slots', { data: { startsAt: `${day}T10:00:00.000Z`, endsAt: `${day}T11:00:00.000Z` } });
  expect(block.ok(), await block.text()).toBe(true);
  await openFromPlus(page, bar, false);
  // Las flechas pasan de un día a otro.
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('availability-day').nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(slot(page, `${day}T09:30:00.000Z`)).toBeVisible();
  await expect(slot(page, `${day}T10:00:00.000Z`)).toHaveCount(0);
  await expect(slot(page, `${day}T10:30:00.000Z`)).toHaveCount(0);
  await expect(dialog(page).getByTestId('availability-slot')).toHaveCount(16);

  // Elegir 9:30, 11:00 y 11:30: dos rangos en un renglón del día.
  for (const t of ['09:30', '11:00', '11:30']) await slot(page, `${day}T${t}:00.000Z`).click();
  await expect(slot(page, `${day}T11:00:00.000Z`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('availability-day').nth(1).locator('.wa-av-dcount')).toHaveText('3');
  const preview = page.getByTestId('availability-preview');
  await expect(preview).toBeVisible();
  const lines = ((await preview.textContent()) ?? '').split('\n');
  expect(lines).toHaveLength(2);
  expect(lines[0]).toContain('(UTC)');
  expect(lines[1]).toMatch(/9:30\sAM – 10:00\sAM, 11:00\sAM – 12:00\sPM$/);
  await looksRight(page);
  await shot(page, 'lines-1280-picked');

  // Otra página de días y de vuelta: lo elegido sigue.
  await page.getByTestId('availability-next').click();
  await expect(page.getByTestId('availability-prev')).toBeEnabled();
  await page.getByTestId('availability-prev').click();
  await expect(page.getByTestId('availability-count')).not.toHaveText('');

  // Insertar: el texto queda en el campo, sin mandarse, después de lo que había.
  await page.getByTestId('availability-insert').click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(field).toHaveValue(lines.join('\n'));
  await expect(field).toBeFocused();

  // Con /availability también se abre; tocar afuera lo cierra.
  await field.fill('/availability');
  await expect(page.getByRole('listbox')).toBeVisible();
  await field.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog(page)).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('Inbox: WhatsApp a 390 y correo a 1280, el mismo diálogo', async ({ browser }) => {
  test.setTimeout(300_000);
  test.slow(process.env.E2E_DEV === '1');
  const phoneP = await person(browser, 390);
  const errors = watchErrors(phoneP.page);
  const title = await inboxChat(phoneP.ctx, phoneP.email);
  const page = phoneP.page;
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: title }).locator('.ib-row-btn').tap();
  const thread = page.locator('.ib-wa-thread');
  const bar = thread.locator('.wa-bar');
  const field = bar.getByTestId('composer-input');
  await expect(field).toBeVisible({ timeout: 90_000 });
  await field.fill('Hi!');
  await openFromPlus(page, bar, true);
  await looksRight(page);
  const day = await secondDay(page);
  await page.getByTestId('availability-day').nth(1).tap();
  await page.getByTestId('availability-whole-day').tap();
  await expect(dialog(page).getByTestId('availability-slot').first()).toHaveAttribute('aria-pressed', 'true');
  // El día entero de 9 a 18 es un solo rango.
  await expect(page.getByTestId('availability-preview')).toContainText(/9:00\sAM – 6:00\sPM/);
  await expect(slot(page, `${day}T17:30:00.000Z`)).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'inbox-390-whole-day');
  await page.getByTestId('availability-insert').tap();
  await expect(dialog(page)).toHaveCount(0);
  await expect(field).toHaveValue(/^Hi!\n.+\(UTC\):\n.+9:00\sAM – 6:00\sPM$/);
  await noSideScroll(page);
  expect(errors, errors.join('\n')).toEqual([]);
  await phoneP.ctx.close();

  // Correo: el botón del campo, a 1280.
  const desk = await person(browser, 1280);
  const deskErrors = watchErrors(desk.page);
  await desk.page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await desk.page.getByTestId('inbox-gmail-card').getByRole('link', { name: /Connect (another )?Gmail/ }).click();
  await expect(desk.page.getByTestId('inbox-gmail-card').getByRole('button', { name: 'Sync now' }).first()).toBeVisible({ timeout: 30_000 });
  await desk.page.getByTestId('inbox-gmail-card').getByRole('button', { name: 'Sync now' }).first().click();
  await expect(desk.page.getByTestId('inbox-gmail-card').getByText(/Synced/).first()).toBeVisible({ timeout: 30_000 });
  await desk.page.goto('/en/app/inbox/v/email', { waitUntil: 'networkidle' });
  await desk.page.locator('.ib-item').first().locator('.ib-row-btn').click();
  const mail = desk.page.getByTestId('ib-composer-input');
  await expect(mail).toBeVisible({ timeout: 30_000 });
  await desk.page.getByTestId('ib-availability').click();
  await expect(dialog(desk.page)).toBeVisible();
  await expect(desk.page.getByTestId('availability-loading')).toHaveCount(0, { timeout: 30_000 });
  await looksRight(desk.page);
  await dialog(desk.page).getByTestId('availability-slot').first().click();
  await shot(desk.page, 'inbox-1280-email');
  await desk.page.getByTestId('availability-insert').click();
  await expect(mail).toHaveValue(/\(UTC\):\n.+ – .+/);
  expect(deskErrors, deskErrors.join('\n')).toEqual([]);
  await desk.ctx.close();
});

// Un test por aspecto y ancho (claro y oscuro adentro): los diez juntos pasaban el tiempo a 390.
for (const width of [1280, 390]) {
  for (const look of LOOKS) {
  test(`aspecto ${look}, claro y oscuro: nada se corta (${width})`, async ({ browser }) => {
    test.setTimeout(240_000);
    test.slow(process.env.E2E_DEV === '1');
    const owner = await person(browser, width);
    const url = await linesChat(owner.ctx);
    const touch = width < 500;
    {
      const set = await owner.ctx.request.put('/api/profile/look', { data: { look } });
      expect(set.ok(), await set.text()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        await test.step(`${look} ${theme}`, async () => {
          const { ctx, page } = await person(browser, width, { email: owner.email, theme });
          const errors = watchErrors(page);
          await page.goto(url, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const bar = page.locator('.wa-thread .wa-bar');
          await expect(bar.getByTestId('composer-input')).toBeVisible({ timeout: 60_000 });
          await openFromPlus(page, bar, touch);
          await page.getByTestId('availability-day').nth(1).click();
          const slots = dialog(page).getByTestId('availability-slot');
          await slots.nth(2).click();
          await slots.nth(3).click();
          await expect(page.getByTestId('availability-preview')).toBeVisible();
          await looksRight(page);
          await shot(page, `look-${look}-${theme}-${width}`);
          await page.keyboard.press('Escape');
          await expect(dialog(page)).toHaveCount(0);
          expect(errors, errors.join('\n')).toEqual([]);
          await ctx.close();
        });
      }
    }
    await owner.ctx.close();
  });
  }
}
