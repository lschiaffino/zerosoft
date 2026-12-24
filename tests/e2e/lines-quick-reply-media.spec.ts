import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Respuestas guardadas con archivo, como las respuestas rápidas de WhatsApp Business: en Lines la respuesta rápida y
 * en Inbox el snippet llevan una foto, un video o un documento. Se elige en Ajustes, la lista lo muestra con un clip,
 * y al usarla ("/atajo" en Lines, ";atajo" en Inbox) el archivo va a la vista previa de adjuntos con el texto como
 * pie; se manda con el WhatsApp falso. Después, los editores y la lista con un nombre de archivo largo en los cinco
 * aspectos, claro y oscuro, a 1280 y 390, sin scroll de costado. Nombres y textos inventados; por rol, id y testid.
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('reply-media');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// En CI las capturas van a e2e-results/shots, que se sube como artifact (e2e-results-<parte>) para la QA visual,
// como en tests/e2e/lines-inbox-chat-looks.spec.ts.
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
// Una foto de 1x1 (PNG válido).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const DOC = Buffer.from('Price list\nCoffee 3\nTea 2\n');

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Lo que se pasa del ancho de la ventana (para el mensaje de un fallo): etiqueta, clases y borde derecho. */
const overflowing = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && el.getBoundingClientRect().width > 0 && !el.closest('nav'))
      .slice(0, 24)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')}:${Math.round(el.getBoundingClientRect().left)}-${Math.round(el.getBoundingClientRect().right)}`),
  );

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return errors;
}

/** Un chat de Lines con el número falso, abierto en la pantalla. */
async function linesChat(page: Page, request: APIRequestContext, name: string) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Media ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const chatId = `549${Date.now().toString().slice(-9)}${Math.floor(Math.random() * 9)}@c.us`;
  const res = await request.post(new URL(webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `e2e-${uid()}`, body: 'Do you have a menu?' }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de la pantalla.
  expect((await request.get('/api/groups/chats', { timeout: 180_000 })).ok()).toBe(true);
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.locator('.gr-row', { hasText: name }).click({ timeout: 120_000 });
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: 60_000 });
}

/** Vincula el WhatsApp falso de Inbox y devuelve un chat con un mensaje de la otra persona. */
async function inboxChat(request: APIRequestContext, name: string): Promise<string> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const [acc] = await query<{ id: string; webhook_secret: string }>("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const jid = `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;
  const ev = { type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: jid.replace(/@.*/, ''), senderName: name, providerMessageId: `e2e-${uid()}`, body: 'Can you send the prices?', timestamp: new Date().toISOString() };
  expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [ev] } })).ok()).toBe(true);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
  return String(thread.id);
}

test('Lines: a quick reply with a photo, saved in Settings, goes to the preview with its text and sends', async ({ page, request }) => {
  const errors = watchErrors(page);
  const shortcut = `menu${uid()}`;
  const text = 'Here is our menu for today.';
  const file = `menu-${uid()}.png`;

  // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de guardar.
  for (const url of ['/api/groups/quick-replies', '/api/groups/quick-replies/none/media']) await request.get(url, { timeout: 180_000 });
  await page.goto('/en/app/lines/settings?tab=quick', { waitUntil: 'networkidle' });
  const form = page.getByTestId('quick-reply-form');
  await expect(form).toBeVisible({ timeout: 120_000 });
  await form.getByTestId('quick-reply-shortcut').fill(shortcut);
  await form.getByTestId('quick-reply-body').fill(text);
  await form.getByTestId('quick-reply-media-input').setInputFiles({ name: file, mimeType: 'image/png', buffer: PNG });
  await expect(form.getByTestId('quick-reply-media-file')).toContainText(file);
  await form.getByTestId('quick-reply-save').click();
  const row = page.getByTestId('quick-reply-row').filter({ hasText: `/${shortcut}` });
  await expect(row.getByTestId('saved-media-tag')).toContainText(file, { timeout: 60_000 });
  // El formulario queda vacío para la próxima.
  await expect(form.getByTestId('quick-reply-media-add')).toBeVisible();

  await linesChat(page, request, `Menu ${uid()}`);
  const field = page.locator('textarea.wa-input');
  await field.click();
  await field.pressSequentially(`/${shortcut}`);
  const option = page.getByTestId('slash-menu').getByRole('option', { name: new RegExp(`^/${shortcut},`) });
  await expect(option.getByTestId('slash-insert-file')).toContainText(file);
  await field.press('Enter');

  // El archivo en la vista previa, con el texto como pie; el campo queda vacío.
  const preview = page.getByTestId('attach-preview');
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByTestId('attach-caption')).toHaveValue(text);
  const send = page.getByTestId('attach-send');
  await expect(send).toBeEnabled({ timeout: 30_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/lines-quick-media-preview.png` });
  await send.click();
  await expect(preview).toHaveCount(0);
  await expect
    .poll(async () => (await query<{ status: string; body: string }>('SELECT status, body FROM groups_messages WHERE media_name = ?', [file]))[0] ?? null, { timeout: 30_000 })
    .toMatchObject({ status: 'sent', body: text });

  // Sacarle el archivo desde Ajustes: la fila queda sin clip.
  await page.goto('/en/app/lines/settings?tab=quick', { waitUntil: 'networkidle' });
  await row.getByTestId('quick-reply-edit').click();
  await expect(form.getByTestId('quick-reply-media-file')).toContainText(file);
  await form.getByTestId('quick-reply-media-remove').click();
  await form.getByTestId('quick-reply-save').click();
  await expect(row).toBeVisible();
  await expect(row.getByTestId('saved-media-tag')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Inbox: a snippet with a document goes to the preview with its text and sends on WhatsApp', async ({ page, request }) => {
  const errors = watchErrors(page);
  const shortcut = `prices${uid()}`;
  const title = `Prices ${uid()}`;
  const file = `price-list-${uid()}.txt`;

  for (const url of ['/api/inbox/snippets', '/api/inbox/state', '/api/inbox/snippets/none/media']) await request.get(url, { timeout: 180_000 });
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const section = page.locator('[data-setting="inbox-snippets"]');
  await expect(section).toBeVisible({ timeout: 120_000 });
  await section.getByTestId('inbox-snippet-new').click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('#ib-sn-title').fill(title);
  await dialog.locator('#ib-sn-key').fill(shortcut);
  // Solo el archivo, sin texto: se puede guardar igual.
  await dialog.getByTestId('inbox-snippet-media-input').setInputFiles({ name: file, mimeType: 'text/plain', buffer: DOC });
  await expect(dialog.getByTestId('inbox-snippet-media-file')).toContainText(file);
  await expect(dialog.getByTestId('inbox-snippet-save')).toBeEnabled();
  await dialog.getByTestId('inbox-snippet-save').click();
  await expect(dialog).toBeHidden();
  const row = section.getByTestId('inbox-snippet-row').filter({ hasText: title });
  await expect(row.getByTestId('saved-media-tag')).toContainText(file, { timeout: 60_000 });

  const threadId = await inboxChat(request, `Nora ${uid()}`);
  for (const url of [`/api/inbox/threads/${threadId}`, '/api/inbox/state']) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  const field = page.getByTestId('composer-input');
  await expect(field).toBeVisible({ timeout: 180_000 });
  await field.click();
  await field.pressSequentially('Hi, here they are');
  await field.pressSequentially(` ;${shortcut}`);
  const list = page.getByRole('listbox', { name: 'Snippets' });
  await expect(list.getByTestId('saved-media-tag')).toContainText(file);
  await field.press('Enter');

  const preview = page.getByTestId('attach-preview');
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByTestId('attach-doc')).toContainText(file);
  // Lo escrito antes del snippet pasa a ser el pie del archivo.
  await expect(preview.getByTestId('attach-caption')).toHaveValue('Hi, here they are ');
  const send = page.getByTestId('attach-send');
  await expect(send).toBeEnabled({ timeout: 30_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/inbox-snippet-media-preview.png` });
  await send.click();
  await expect(preview).toHaveCount(0);
  await expect
    .poll(async () => (await query<{ media_type: string }>('SELECT media_type FROM inbox_messages WHERE thread_id = ? AND media_name = ?', [threadId, file]))[0] ?? null, { timeout: 30_000 })
    .toMatchObject({ media_type: 'document' });
  expect(errors).toEqual([]);
});

test('the file in the editors and lists, five looks, light and dark, 1280 and 390', async ({ browser, baseURL, request }) => {
  const long = `price-list-for-the-whole-summer-season-with-every-branch-${uid()}.pdf`;
  // Una respuesta rápida y un snippet con un nombre de archivo largo, guardados por la API (multipart).
  const qr = await request.post('/api/groups/quick-replies', {
    multipart: { shortcut: `long${uid()}`, body: 'Here is the full price list for the season.', file: { name: long, mimeType: 'application/pdf', buffer: DOC } },
  });
  expect(qr.ok(), await qr.text()).toBe(true);
  const sn = await request.post('/api/inbox/snippets', {
    multipart: { title: `Season ${uid()}`, body: 'Here is the full price list for the season.', file: { name: long, mimeType: 'application/pdf', buffer: DOC } },
  });
  expect(sn.ok(), await sn.text()).toBe(true);
  const { snippet } = (await sn.json()) as { snippet: { id: string; media?: { name: string } } };
  expect(snippet.media?.name).toBe(long);
  // El archivo se baja por la ruta del snippet.
  const got = await request.get(`/api/inbox/snippets/${snippet.id}/media`);
  expect(got.status()).toBe(200);
  expect(Buffer.from(await got.body())).toEqual(DOC);

  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
        await ctx.addCookies([
          { name: 'zs_e2e_as', value: email, url: baseURL! },
          { name: 'zs_theme', value: theme, url: baseURL! },
        ]);
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        const page = await ctx.newPage();
        await page.goto('/en/app/lines/settings?tab=quick', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const row = page.getByTestId('quick-reply-row').filter({ has: page.getByTestId('saved-media-tag') }).first();
        await expect(row).toBeVisible({ timeout: 60_000 });
        await row.getByTestId('quick-reply-edit').click();
        const fileRow = page.getByTestId('quick-reply-media-file');
        await expect(fileRow).toContainText(long.slice(0, 10));
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/reply-media-lines-${look}-${theme}-${width}.png`, fullPage: true, animations: 'disabled' });
        // El nombre largo se corta con puntos: ni la fila ni la página se pasan del ancho (si no, qué se pasa).
        const box = (await fileRow.boundingBox())!;
        expect(box.x + box.width, (await overflowing(page)).join(' | ')).toBeLessThanOrEqual(width + 1);
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);

        await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
        const section = page.locator('[data-setting="inbox-snippets"]');
        await expect(section).toBeVisible({ timeout: 60_000 });
        const srow = section.getByTestId('inbox-snippet-row').filter({ has: page.getByTestId('saved-media-tag') }).first();
        await srow.getByTestId('inbox-snippet-edit').click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByTestId('inbox-snippet-media-file')).toBeVisible();
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/reply-media-inbox-${look}-${theme}-${width}.png`, animations: 'disabled' });
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);
        // Esc cierra el editor sin guardar.
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await ctx.close();
      });
    }
  }
});

/** Contraste entre el color del texto y el fondo que tiene detrás (el primero no transparente hacia arriba). */
async function contrast(el: Locator): Promise<number> {
  return el.evaluate((node) => {
    const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    let bg: HTMLElement | null = node as HTMLElement;
    while (bg) {
      const c = rgb(getComputedStyle(bg).backgroundColor);
      if (c.length >= 3 && (c.length < 4 || c[3] > 0.5)) break;
      bg = bg.parentElement;
    }
    const a = lum(rgb(getComputedStyle(node).color));
    const b = lum(rgb(getComputedStyle(bg ?? document.body).backgroundColor));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
}

test('retro: the highlighted saved reply stays readable, in Lines and Inbox, light and dark', async ({ page, request, context, baseURL }) => {
  const linesKey = `retro${uid()}`;
  const inboxKey = `retro${uid()}`;
  const qr = await request.post('/api/groups/quick-replies', { multipart: { shortcut: linesKey, body: 'Here is the price list.', file: { name: 'price-list.pdf', mimeType: 'application/pdf', buffer: DOC } } });
  expect(qr.ok(), await qr.text()).toBe(true);
  const sn = await request.post('/api/inbox/snippets', { multipart: { title: `Retro ${uid()}`, shortcut: inboxKey, body: 'Here is the price list.', file: { name: 'price-list.pdf', mimeType: 'application/pdf', buffer: DOC } } });
  expect(sn.ok(), await sn.text()).toBe(true);
  expect((await request.put('/api/profile/look', { data: { look: 'retro' } })).ok()).toBe(true);
  try {
    await linesChat(page, request, `Retro ${uid()}`);
    const linesUrl = page.url();
    const threadId = await inboxChat(request, `Retro ${uid()}`);
    for (const theme of ['light', 'dark']) {
      await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      // Lines: "/atajo" marca la respuesta; su nombre, su texto y su archivo se leen sobre la selección.
      await page.goto(linesUrl, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', 'retro');
      const field = page.locator('textarea.wa-input');
      await expect(field).toBeVisible({ timeout: 60_000 });
      await field.click();
      await field.pressSequentially(`/${linesKey}`);
      const option = page.getByTestId('slash-menu').getByRole('option', { name: new RegExp(`^/${linesKey},`) });
      await expect(option).toHaveAttribute('aria-selected', 'true');
      for (const part of [option.locator('strong'), option.locator('.slash-desc'), option.getByTestId('slash-insert-file')]) {
        expect(await contrast(part), `Lines ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
      await field.fill('');

      // Inbox: ";atajo", lo mismo con el título, el texto y el archivo del snippet.
      await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
      const box = page.getByTestId('composer-input');
      await expect(box).toBeVisible({ timeout: 120_000 });
      await box.click();
      await box.pressSequentially(`;${inboxKey}`);
      const picked = page.getByRole('listbox', { name: 'Snippets' }).getByRole('option', { selected: true });
      await expect(picked).toBeVisible();
      for (const part of [picked.locator('.ib-snippet-title'), picked.locator('.ib-snippet-body'), picked.getByTestId('saved-media-tag')]) {
        expect(await contrast(part), `Inbox ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
      await box.fill('');
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
