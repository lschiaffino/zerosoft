import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * Catálogo de productos en Lines y en Inbox, como el de WhatsApp Business (lib/wa-catalog.ts,
 * components/groups/wa/CatalogPanel.tsx y CatalogPicker.tsx), con el WhatsApp falso:
 * - en Ajustes se agrega un producto con foto (Esc cierra el diálogo sin guardar);
 * - en el chat, Adjuntar › Catálogo (y "/catalog") abre el selector con búsqueda; un producto sin foto deja su texto
 *   en el campo y uno con foto va a la vista previa con el nombre, el precio, la descripción y el link como pie, y se
 *   manda;
 * - Ajustes y el selector con nombres largos en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll de
 *   costado, hover estable y Esc que cierra.
 * Nombres y productos inventados; por rol, id y testid. Capturas en E2E_SHOTS_DIR (en CI, e2e-results/shots).
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('wa-catalog');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
// Una foto de 1x1 (PNG válido).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return errors;
}

/** Un chat de Lines con el número falso; devuelve su id. */
async function linesChat(request: APIRequestContext, name: string): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Shop ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 20_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const jid = `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;
  const ev = { type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: jid.replace(/@.*/, ''), senderName: name, providerMessageId: `e2e-${uid()}`, body: 'How much is it?' };
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [ev] } })).ok()).toBe(true);
  const [chat] = await query<{ id: string }>('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [id, jid]);
  return String(chat.id);
}

/** Vincula el WhatsApp falso de Inbox y devuelve un chat con un mensaje de la otra persona. */
async function inboxChat(request: APIRequestContext, name: string): Promise<string> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const [acc] = await query<{ id: string; webhook_secret: string }>("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const jid = `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;
  const ev = { type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: jid.replace(/@.*/, ''), senderName: name, providerMessageId: `e2e-${uid()}`, body: 'How much is it?', timestamp: new Date().toISOString() };
  expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [ev] } })).ok()).toBe(true);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
  return String(thread.id);
}

/** Agrega un producto con foto desde el panel de Ajustes (el de la página que esté abierta). */
async function addFromSettings(page: Page, product: { name: string; price: string; description: string; link: string; file: string }) {
  const panel = page.getByTestId('catalog-panel');
  await expect(panel).toBeVisible({ timeout: 120_000 });
  // Esc cierra el diálogo sin guardar nada.
  await panel.getByTestId('catalog-add').click();
  const dialog = page.getByRole('dialog', { name: 'New product' });
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('catalog-name').fill('Not saved');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(panel.getByTestId('catalog-row').filter({ hasText: 'Not saved' })).toHaveCount(0);

  await panel.getByTestId('catalog-add').click();
  await expect(dialog).toBeVisible();
  // El diálogo abre vacío (no quedó lo de recién).
  await expect(dialog.getByTestId('catalog-name')).toHaveValue('');
  await dialog.getByTestId('catalog-name').fill(product.name);
  await dialog.getByTestId('catalog-price').fill(product.price);
  await dialog.getByTestId('catalog-description').fill(product.description);
  await dialog.getByTestId('catalog-link').fill(product.link);
  await dialog.getByTestId('catalog-photo-input').setInputFiles({ name: product.file, mimeType: 'image/png', buffer: PNG });
  await expect(dialog.getByTestId('catalog-photo-file')).toContainText(product.file);
  await dialog.getByTestId('catalog-save').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const row = panel.getByTestId('catalog-row').filter({ hasText: product.name });
  await expect(row).toBeVisible();
  await expect(row.locator('img.wa-catalog-thumb')).toBeVisible();
}

/** Abre Adjuntar › Catálogo y devuelve el diálogo. */
async function openPicker(page: Page) {
  await page.getByRole('button', { name: 'Attach', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Catalog', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Send a product' });
  await expect(picker).toBeVisible();
  return picker;
}

test('Lines: a product with a photo from Settings goes to the preview with its caption and sends; one without a photo goes to the field', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const product = { name: `Trail shoe ${tag}`, price: '$ 120', description: 'Waterproof, sizes 38 to 45', link: 'shop.example.com/trail', file: `trail-${tag}.png` };
  const caption = `*${product.name}*\n${product.price}\n${product.description}\nhttps://shop.example.com/trail`;
  // Uno sin foto, por la API.
  const plain = await request.post('/api/groups/catalog', { data: { name: `Socks ${tag}`, price: '$ 9' } });
  expect(plain.status(), await plain.text()).toBe(201);
  // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de la pantalla.
  expect((await request.get('/api/groups/catalog', { timeout: 180_000 })).ok()).toBe(true);

  await page.goto('/en/app/lines/settings?tab=catalog', { waitUntil: 'networkidle' });
  await addFromSettings(page, product);

  const chatId = await linesChat(request, `Buyer ${tag}`);
  await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
  const field = page.locator('textarea.wa-input');
  await expect(field).toBeVisible({ timeout: 120_000 });

  // La búsqueda filtra; Esc cierra sin mandar nada.
  let picker = await openPicker(page);
  await expect(picker.getByTestId('catalog-pick')).toHaveCount(2);
  await picker.getByTestId('catalog-search').fill('socks');
  await expect(picker.getByTestId('catalog-pick')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();

  // Sin foto: el texto va al campo para revisarlo; no sale nada solo.
  picker = await openPicker(page);
  await picker.getByTestId('catalog-pick').filter({ hasText: `Socks ${tag}` }).click();
  await expect(picker).toBeHidden();
  await expect(field).toHaveValue(`*Socks ${tag}*\n$ 9`);
  await field.fill('');

  // "/catalog" abre el mismo selector.
  await field.click();
  await field.pressSequentially('/catalog');
  await expect(page.getByTestId('slash-menu').getByTestId('slash-item').first()).toContainText('/catalog');
  await field.press('Enter');
  picker = page.getByRole('dialog', { name: 'Send a product' });
  await expect(picker).toBeVisible();

  // Con foto: a la vista previa con el pie, y se manda.
  await picker.getByTestId('catalog-pick').filter({ hasText: product.name }).click();
  const preview = page.getByTestId('attach-preview');
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByTestId('attach-caption')).toHaveValue(caption);
  const send = page.getByTestId('attach-send');
  await expect(send).toBeEnabled({ timeout: 30_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/catalog-lines-preview.png` });
  await send.click();
  await expect(preview).toHaveCount(0);
  await expect
    // Las fotos salen sin nombre de archivo (como en WhatsApp): la última foto que salió en este chat.
    .poll(async () => (await query<{ status: string; body: string }>("SELECT status, body FROM groups_messages WHERE chat_id = ? AND direction = 'out' AND media_type LIKE 'image%' ORDER BY created_at DESC LIMIT 1", [chatId]))[0] ?? null, { timeout: 30_000 })
    .toMatchObject({ status: 'sent', body: caption });

  // Borrar desde Ajustes: pide confirmar y la fila se va.
  await page.goto('/en/app/lines/settings?tab=catalog', { waitUntil: 'networkidle' });
  const row = page.getByTestId('catalog-row').filter({ hasText: `Socks ${tag}` });
  await row.getByTestId('catalog-delete').click();
  await page.getByRole('dialog', { name: 'Delete product' }).getByTestId('catalog-delete-confirm').click();
  await expect(row).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Inbox: the same with a catalog of your own, sent on WhatsApp', async ({ page, request }) => {
  const errors = watchErrors(page);
  const tag = uid();
  const product = { name: `Desk lamp ${tag}`, price: '$ 45', description: 'Warm light', link: 'https://shop.example.com/lamp', file: `lamp-${tag}.png` };
  const caption = `*${product.name}*\n${product.price}\n${product.description}\n${product.link}`;
  for (const url of ['/api/inbox/catalog', '/api/inbox/state']) await request.get(url, { timeout: 180_000 });

  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  await expect(page.locator('[data-setting="inbox-catalog"]')).toBeVisible({ timeout: 120_000 });
  await addFromSettings(page, product);
  // Es de la persona: el catálogo de Lines del workspace no lo tiene.
  const lines = (await (await request.get('/api/groups/catalog')).json()) as { products: Array<{ name: string }> };
  expect(lines.products.map((p) => p.name)).not.toContain(product.name);

  const threadId = await inboxChat(request, `Client ${tag}`);
  for (const url of [`/api/inbox/threads/${threadId}`, '/api/inbox/state']) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  const field = page.getByTestId('composer-input');
  await expect(field).toBeVisible({ timeout: 180_000 });

  const picker = await openPicker(page);
  await picker.getByTestId('catalog-search').fill('lamp');
  await picker.getByTestId('catalog-pick').filter({ hasText: product.name }).click();
  const preview = page.getByTestId('attach-preview');
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview.getByTestId('attach-caption')).toHaveValue(caption);
  const send = page.getByTestId('attach-send');
  await expect(send).toBeEnabled({ timeout: 30_000 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/catalog-inbox-preview.png` });
  await send.click();
  await expect(preview).toHaveCount(0);
  await expect
    // Las fotos salen sin nombre de archivo (como en WhatsApp): la última foto que salió en este chat.
    .poll(async () => (await query<{ media_type: string; body: string }>("SELECT media_type, body FROM inbox_messages WHERE thread_id = ? AND from_me = 1 AND media_type = 'image' ORDER BY rowid DESC LIMIT 1", [threadId]))[0] ?? null, { timeout: 30_000 })
    .toMatchObject({ media_type: 'image', body: caption });
  expect(errors).toEqual([]);
});

test('Settings and the picker with long names, five looks, light and dark, 1280 and 390', async ({ page, request, baseURL }) => {
  const tag = uid();
  const long = `Extra wide ergonomic office chair with adjustable lumbar support and headrest ${tag}`;
  const description = 'Mesh back, aluminum base, five year warranty, assembly included in the price for every branch of the store.';
  for (const api of ['/api/groups/catalog', '/api/inbox/catalog']) {
    const a = await request.post(api, { multipart: { name: long, price: 'USD 1,299.99', description, link: 'https://shop.example.com/chairs/extra-wide-ergonomic', file: { name: `chair-${tag}.png`, mimeType: 'image/png', buffer: PNG } } });
    expect(a.status(), await a.text()).toBe(201);
    const b = await request.post(api, { data: { name: `Footrest ${tag}`, price: '$ 30' } });
    expect(b.status(), await b.text()).toBe(201);
  }
  const chatId = await linesChat(request, `Looks ${tag}`);
  const threadId = await inboxChat(request, `Looks ${tag}`);

  for (const [i, look] of LOOKS.entries()) {
    await switchLook(page, look, request);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        const name = `${look}-${theme}-${width}`;

        await page.goto('/en/app/lines/settings?tab=catalog', { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const row = page.getByTestId('catalog-row').filter({ hasText: long });
        await expect(row).toBeVisible({ timeout: 60_000 });
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/catalog-settings-lines-${name}.png`, fullPage: true, animations: 'disabled' });
        await row.getByTestId('catalog-edit').click();
        const dialog = page.getByRole('dialog', { name: 'Edit product' });
        await expect(dialog.getByTestId('catalog-name')).toHaveValue(long);
        await expect(dialog.getByTestId('catalog-photo-file')).toBeVisible();
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/catalog-edit-lines-${name}.png`, animations: 'disabled' });
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();

        for (const app of ['lines', 'inbox'] as const) {
          await page.goto(app === 'lines' ? `/en/app/lines/inbox/${chatId}` : `/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
          await expect(page.getByRole('button', { name: 'Attach', exact: true })).toBeVisible({ timeout: 120_000 });
          const picker = await openPicker(page);
          const picks = picker.getByTestId('catalog-pick');
          await expect(picks).toHaveCount(2);
          // El nombre largo no ensancha el diálogo; hover estable: pasar por una fila no mueve la otra.
          const box = (await picker.boundingBox())!;
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          // Que termine la entrada del diálogo (sube unos píxeles al abrir) antes de medir.
          await picker.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
          const before = (await picks.last().boundingBox())!;
          await picks.first().hover();
          expect((await picks.last().boundingBox())!.y).toBeCloseTo(before.y, 0);
          expect(await sideScroll(page)).toBeLessThanOrEqual(1);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/catalog-picker-${app}-${name}.png`, animations: 'disabled' });
          // Un clic afuera (en el telón) cierra, como Esc.
          await page.mouse.click(4, 4);
          await expect(picker).toBeHidden();
        }
      });
    }
  }
  await request.put('/api/profile/look', { data: { look: 'current' } });
});
