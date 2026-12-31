import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Locator, type Page, type Request } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lines e Inbox sin conexión (como WhatsApp): un texto escrito sin red queda en el chat con el reloj ("en cola"),
 * sobrevive a recargar, se puede borrar antes de que salga y sale solo al volver la red, en orden y una sola vez
 * (también con dos pestañas abiertas). Si el servidor lo rechaza, queda como no enviado con reintentar. Los archivos
 * necesitan conexión. Contra el WhatsApp falso (GROUPS_FAKE=1); nombres y números inventados.
 *
 * La caída de la red se simula con context.setOffline(true). Recargar sin red necesita el service worker (build de
 * producción en CI, o NEXT_PUBLIC_SW_DEV=1 con E2E_SW=1 local).
 */

const SHOTS = process.env.E2E_SHOTS_DIR;
const uid = () => Math.random().toString(36).slice(2, 8);
const OPEN_MS = 90_000;
const withSw = Boolean(process.env.CI || process.env.E2E_SW);

test.describe.configure({ timeout: 240_000 });

/** Los POST de envío de mensajes de las pestañas, con su clientId. */
function watchSends(pages: Page[], path: RegExp): Array<{ body: string; clientId: string }> {
  const sends: Array<{ body: string; clientId: string }> = [];
  const onRequest = (r: Request) => {
    if (r.method() !== 'POST' || !path.test(new URL(r.url()).pathname)) return;
    const data = (r.postDataJSON() ?? {}) as { body?: string; clientId?: string };
    sends.push({ body: String(data.body ?? ''), clientId: String(data.clientId ?? '') });
  };
  for (const p of pages) p.on('request', onRequest);
  return sends;
}

const bubble = (page: Page, text: string): Locator => page.getByTestId('wa-message').filter({ hasText: text });

/** Espera a que el service worker controle la página y tenga guardada la vista actual. */
async function cacheCurrentView(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) await page.reload({ waitUntil: 'networkidle' });
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.reload({ waitUntil: 'networkidle' });
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          for (const name of await caches.keys()) {
            if (!name.includes('-pages-')) continue;
            if (await (await caches.open(name)).match(location.href)) return true;
          }
          return false;
        }),
      { timeout: 30_000 },
    )
    .toBe(true);
}

/** Sin scroll lateral en el ancho actual. */
async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

/**
 * La hora y lo que va con ella (ticks, reintentar) no pisan el texto: si el último renglón comparte línea con el pie,
 * el texto termina antes de que empiece el pie. Antes, el botón de reintentar no tenía lugar reservado y la hora de un
 * mensaje que no salió quedaba encima de la última palabra.
 */
async function timeClearOfText(b: Locator) {
  const r = await b.evaluate((el) => {
    const p = el.querySelector('.wa-text');
    const foot = el.querySelector('.gr-msg-foot');
    if (!p || !foot) return null;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let last: Text | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n.textContent ?? '').trim()) last = n as Text;
    if (!last) return null;
    const range = document.createRange();
    const len = (last.textContent ?? '').trimEnd().length;
    range.setStart(last, len - 1);
    range.setEnd(last, len);
    const text = range.getBoundingClientRect();
    const kids = [...foot.children].map((c) => c.getBoundingClientRect()).filter((x) => x.width > 0);
    const left = Math.min(...kids.map((x) => x.left));
    const top = Math.min(...kids.map((x) => x.top));
    const bottom = Math.max(...kids.map((x) => x.bottom));
    return { sameLine: text.bottom > top && text.top < bottom, textRight: text.right, footLeft: left };
  });
  expect(r).not.toBeNull();
  if (r!.sameLine) expect(r!.textRight).toBeLessThanOrEqual(r!.footLeft + 1);
}

// ---------------------------------------------------------------- Lines

interface NumberInfo {
  id: string;
  webhookUrl: string;
}

async function fakeNumber(request: APIRequestContext): Promise<NumberInfo> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Offline ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return { id, webhookUrl: info.webhookUrl };
}

const linesDm = () => `549${Date.now().toString().slice(-9)}${Math.floor(Math.random() * 9)}@c.us`;

async function linesInbound(request: APIRequestContext, n: NumberInfo, chatId: string, body: string, senderName: string) {
  const res = await request.post(new URL(n.webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName, providerMessageId: `of-${uid()}`, body, timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

async function openLinesChat(page: Page, name: string) {
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.locator('.gr-row', { hasText: name }).click({ timeout: OPEN_MS });
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: OPEN_MS });
  await expect(linesComposer(page)).toBeVisible({ timeout: OPEN_MS });
  await page.waitForLoadState('networkidle');
}

const linesComposer = (page: Page) => page.getByRole('textbox', { name: 'WhatsApp', exact: true });
const LINES_SEND = /^\/api\/groups\/chats\/[^/]+\/messages$/;

async function lineChat(request: APIRequestContext): Promise<string> {
  const n = await fakeNumber(request);
  const name = `Vera${uid()}`;
  await linesInbound(request, n, linesDm(), 'hola', name);
  return name;
}

test.describe('Lines sin conexión', () => {
  test('sin red: dos textos en cola, uno se borra antes de salir; al volver la red salen en orden y una vez, también con otra pestaña abierta', async ({ page, context, request }) => {
    const name = await lineChat(request);
    await openLinesChat(page, name);
    // Otra pestaña con el mismo chat.
    const other = await context.newPage();
    await openLinesChat(other, name);
    const sends = watchSends([page, other], LINES_SEND);

    await context.setOffline(true);
    const one = `uno ${uid()}`;
    const drop = `borrar ${uid()}`;
    const two = `dos ${uid()}`;
    for (const text of [one, drop, two]) {
      await linesComposer(page).fill(text);
      await linesComposer(page).press('Enter');
      await expect(bubble(page, text)).toHaveAttribute('data-status', 'queued');
    }
    await expect(bubble(page, one).locator('.wa-ticks.is-queued')).toBeVisible();
    // La otra pestaña también los ve en cola.
    await expect(bubble(other, two)).toHaveAttribute('data-status', 'queued');
    // Sin red los textos no piden nada al servidor.
    expect(sends).toEqual([]);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-lines-queued.png` });

    // Borrar uno antes de que salga: menú de la burbuja (clic derecho), Esc lo cierra y un clic afuera también.
    await bubble(page, drop).click({ button: 'right' });
    await expect(page.getByTestId('menu-remove')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('menu-remove')).toHaveCount(0);
    await bubble(page, drop).click({ button: 'right' });
    await expect(page.getByTestId('menu-remove')).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(page.getByTestId('menu-remove')).toHaveCount(0);
    await bubble(page, drop).click({ button: 'right' });
    await page.getByTestId('menu-remove').click();
    await expect(bubble(page, drop)).toHaveCount(0);
    await expect(bubble(other, drop)).toHaveCount(0);

    // Vuelve la red: salen solos, en orden, una vez cada uno (entre las dos pestañas).
    await context.setOffline(false);
    await expect(bubble(page, one)).not.toHaveAttribute('data-unsent', 'true', { timeout: 30_000 });
    await expect(bubble(page, two)).not.toHaveAttribute('data-unsent', 'true', { timeout: 30_000 });
    await expect(bubble(page, two)).not.toHaveAttribute('data-status', /queued|pending/);
    expect(sends.map((s) => s.body)).toEqual([one, two]);
    expect(new Set(sends.map((s) => s.clientId)).size).toBe(2);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(bubble(page, one)).toHaveCount(1);
    await expect(bubble(page, two)).toHaveCount(1);
    await expect(bubble(page, drop)).toHaveCount(0);
    await other.close();
  });

  test('si el servidor lo rechaza al volver la red, queda como no enviado con reintentar', async ({ page, context, request }) => {
    const name = await lineChat(request);
    await openLinesChat(page, name);
    await context.setOffline(true);
    const text = `rechazado ${uid()}`;
    await linesComposer(page).fill(text);
    await linesComposer(page).press('Enter');
    await expect(bubble(page, text)).toHaveAttribute('data-status', 'queued');
    let reject = true;
    await page.route('**/api/groups/chats/*/messages', (route) =>
      route.request().method() === 'POST' && reject ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_input' }) }) : route.continue(),
    );
    await context.setOffline(false);
    await expect(bubble(page, text)).toHaveAttribute('data-status', 'failed', { timeout: 30_000 });
    const retry = bubble(page, text).locator('.wa-retry');
    await expect(retry).toBeVisible();
    await timeClearOfText(bubble(page, text));
    reject = false;
    await retry.click();
    await expect(bubble(page, text)).not.toHaveAttribute('data-unsent', 'true', { timeout: 30_000 });
    await page.unroute('**/api/groups/chats/*/messages');
  });

  test('recargar sin red: la bandeja y el chat abren, los textos en cola siguen ahí y salen al volver la red', async ({ page, context, request }) => {
    test.skip(!withSw, 'Recargar sin red necesita el service worker (CI=1, o E2E_SW=1 con NEXT_PUBLIC_SW_DEV=1).');
    const name = await lineChat(request);
    await openLinesChat(page, name);
    await cacheCurrentView(page);
    const sends = watchSends([page], LINES_SEND);

    await context.setOffline(true);
    const one = `uno ${uid()}`;
    const two = `dos ${uid()}`;
    for (const text of [one, two]) {
      await linesComposer(page).fill(text);
      await linesComposer(page).press('Enter');
      await expect(bubble(page, text)).toHaveAttribute('data-status', 'queued');
    }
    await page.reload();
    // Nada de "necesita conexión" a pantalla completa: el chat abre con lo guardado.
    await expect(page.locator('main[data-zs-offline]')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: 30_000 });
    await expect(bubble(page, one)).toHaveAttribute('data-status', 'queued');
    await expect(bubble(page, two)).toHaveAttribute('data-status', 'queued');
    await expect(page.getByTestId('offline-status')).toBeVisible({ timeout: 20_000 });
    await noSideScroll(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-lines-reload.png` });

    await context.setOffline(false);
    await expect(bubble(page, two)).not.toHaveAttribute('data-unsent', 'true', { timeout: 30_000 });
    await expect(bubble(page, one)).not.toHaveAttribute('data-unsent', 'true');
    expect(sends.map((s) => s.body)).toEqual([one, two]);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(bubble(page, one)).toHaveCount(1);
    await expect(bubble(page, two)).toHaveCount(1);
    const texts = await page.getByTestId('wa-message').allInnerTexts();
    expect(texts.findIndex((t) => t.includes(one))).toBeLessThan(texts.findIndex((t) => t.includes(two)));
  });
});

// ---------------------------------------------------------------- Inbox

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function linkWhatsapp(request: APIRequestContext): Promise<{ id: string; secret: string }> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  return { id: String(row.id), secret: String(row.webhook_secret) };
}

const inboxDm = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}2@s.whatsapp.net`;

async function inboxChat(request: APIRequestContext): Promise<string> {
  const acc = await linkWhatsapp(request);
  const name = `Ana ${uid()}`;
  const chatId = inboxDm();
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.secret}`, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `of-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok()).toBe(true);
  return name;
}

const inboxComposer = (page: Page) => page.getByRole('textbox', { name: 'Message' });
const INBOX_SEND = /^\/api\/inbox\/threads\/[^/]+\/messages$/;

async function openInboxChat(page: Page, name: string) {
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click({ timeout: OPEN_MS });
  await expect(inboxComposer(page)).toBeVisible({ timeout: OPEN_MS });
  await page.waitForLoadState('networkidle');
}

test.describe('Inbox sin conexión', () => {
  test('sin red: dos textos en cola, uno se borra antes de salir; al volver la red salen en orden y una vez, también con otra pestaña abierta', async ({ page, context, request }) => {
    const name = await inboxChat(request);
    await openInboxChat(page, name);
    const other = await context.newPage();
    await openInboxChat(other, name);
    const sends = watchSends([page, other], INBOX_SEND);

    await context.setOffline(true);
    const one = `uno ${uid()}`;
    const drop = `borrar ${uid()}`;
    const two = `dos ${uid()}`;
    for (const text of [one, drop, two]) {
      await inboxComposer(page).fill(text);
      await inboxComposer(page).press('Enter');
      await expect(bubble(page, text)).toHaveAttribute('data-status', 'queued');
    }
    await expect(bubble(page, one).locator('.wa-ticks.is-queued')).toBeVisible();
    await expect(bubble(other, two)).toHaveAttribute('data-status', 'queued');
    expect(sends).toEqual([]);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-inbox-queued.png` });

    await bubble(page, drop).click({ button: 'right' });
    await expect(page.getByTestId('menu-remove')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('menu-remove')).toHaveCount(0);
    await bubble(page, drop).click({ button: 'right' });
    await expect(page.getByTestId('menu-remove')).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(page.getByTestId('menu-remove')).toHaveCount(0);
    await bubble(page, drop).click({ button: 'right' });
    await page.getByTestId('menu-remove').click();
    await expect(bubble(page, drop)).toHaveCount(0);
    await expect(bubble(other, drop)).toHaveCount(0);

    await context.setOffline(false);
    await expect(bubble(page, one)).not.toHaveAttribute('data-unsent', 'true', { timeout: 30_000 });
    await expect(bubble(page, two)).not.toHaveAttribute('data-unsent', 'true', { timeout: 30_000 });
    await expect(bubble(page, two)).not.toHaveAttribute('data-status', /queued|pending/);
    expect(sends.map((s) => s.body)).toEqual([one, two]);
    expect(new Set(sends.map((s) => s.clientId)).size).toBe(2);
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click({ timeout: OPEN_MS });
    await expect(bubble(page, one)).toHaveCount(1);
    await expect(bubble(page, two)).toHaveCount(1);
    await expect(bubble(page, drop)).toHaveCount(0);
    await other.close();
  });

  test('si el servidor lo rechaza al volver la red, queda como no enviado con reintentar', async ({ page, context, request }) => {
    const name = await inboxChat(request);
    await openInboxChat(page, name);
    await context.setOffline(true);
    const text = `rechazado ${uid()}`;
    await inboxComposer(page).fill(text);
    await inboxComposer(page).press('Enter');
    await expect(bubble(page, text)).toHaveAttribute('data-status', 'queued');
    let reject = true;
    await page.route('**/api/inbox/threads/*/messages', (route) =>
      route.request().method() === 'POST' && reject ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_input' }) }) : route.continue(),
    );
    await context.setOffline(false);
    await expect(bubble(page, text)).toHaveAttribute('data-status', 'failed', { timeout: 30_000 });
    const retry = bubble(page, text).locator('.wa-retry');
    await expect(retry).toBeVisible();
    await timeClearOfText(bubble(page, text));
    reject = false;
    await retry.click();
    await expect(bubble(page, text)).not.toHaveAttribute('data-unsent', 'true', { timeout: 30_000 });
    await page.unroute('**/api/inbox/threads/*/messages');
  });

  test('recargar sin red: Inbox abre el chat, los textos en cola siguen ahí y salen al volver la red', async ({ page, context, request }) => {
    test.skip(!withSw, 'Recargar sin red necesita el service worker (CI=1, o E2E_SW=1 con NEXT_PUBLIC_SW_DEV=1).');
    const name = await inboxChat(request);
    await openInboxChat(page, name);
    await cacheCurrentView(page);
    // La vista guardada abre con el chat elegido (?t=...): se vuelve a elegir si no quedó abierto.
    if (!(await inboxComposer(page).isVisible())) await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click();
    await expect(inboxComposer(page)).toBeVisible();
    const sends = watchSends([page], INBOX_SEND);

    await context.setOffline(true);
    const one = `uno ${uid()}`;
    const two = `dos ${uid()}`;
    for (const text of [one, two]) {
      await inboxComposer(page).fill(text);
      await inboxComposer(page).press('Enter');
      await expect(bubble(page, text)).toHaveAttribute('data-status', 'queued');
    }
    await page.reload();
    await expect(page.locator('main[data-zs-offline]')).toHaveCount(0);
    if (!(await inboxComposer(page).isVisible())) await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click({ timeout: 30_000 });
    await expect(bubble(page, one)).toHaveAttribute('data-status', 'queued', { timeout: 30_000 });
    await expect(bubble(page, two)).toHaveAttribute('data-status', 'queued');
    await expect(page.getByTestId('offline-status')).toBeVisible({ timeout: 20_000 });
    await noSideScroll(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-inbox-reload.png` });

    await context.setOffline(false);
    await expect(bubble(page, two)).not.toHaveAttribute('data-unsent', 'true', { timeout: 30_000 });
    await expect(bubble(page, one)).not.toHaveAttribute('data-unsent', 'true');
    expect(sends.map((s) => s.body)).toEqual([one, two]);
  });
});

// ---------------------------------------------------------------- Mobile y archivos

test.describe('390 de ancho', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Lines: la cola sin red se ve bien y sin scroll lateral', async ({ page, context, request }) => {
    const name = await lineChat(request);
    await openLinesChat(page, name);
    await context.setOffline(true);
    const text = `en cola ${uid()}`;
    await linesComposer(page).fill(text);
    await linesComposer(page).press('Enter');
    await expect(bubble(page, text)).toHaveAttribute('data-status', 'queued');
    await noSideScroll(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-lines-390.png` });
    await context.setOffline(false);
    await expect(bubble(page, text)).not.toHaveAttribute('data-unsent', 'true', { timeout: 30_000 });
  });

  test('Inbox: la cola sin red se ve bien y sin scroll lateral', async ({ page, context, request }) => {
    const name = await inboxChat(request);
    await openInboxChat(page, name);
    await context.setOffline(true);
    const text = `en cola ${uid()}`;
    await inboxComposer(page).fill(text);
    await inboxComposer(page).press('Enter');
    await expect(bubble(page, text)).toHaveAttribute('data-status', 'queued');
    await noSideScroll(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-inbox-390.png` });
    await context.setOffline(false);
    await expect(bubble(page, text)).not.toHaveAttribute('data-unsent', 'true', { timeout: 30_000 });
  });
});

// ---------------------------------------------------------------- Archivos sin red

/** Una foto chica (PNG de 2x2). */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');

/** El clientId de un envío de archivo: en el JSON (Lines, y archivos grandes de Inbox) o en el formulario (Inbox). */
function clientIdOf(r: Request): string {
  const type = (r.headers()['content-type'] ?? '').toLowerCase();
  if (type.startsWith('application/json')) {
    const json = (r.postDataJSON() ?? {}) as { clientId?: string; media?: unknown };
    return json.media || new URL(r.url()).pathname.endsWith('/media') ? String(json.clientId ?? '') : '';
  }
  // Un formulario con el archivo (Inbox, por XHR): Chromium no le da el cuerpo a Playwright cuando lleva un Blob.
  // Solo llevan formulario los envíos de archivos, así que cuenta igual aunque no se lea el clientId.
  if (type.startsWith('multipart/form-data')) {
    return /name="clientId"\r\n\r\n([\w-]+)/.exec(r.postDataBuffer()?.toString('latin1') ?? '')?.[1] ?? 'form';
  }
  return '';
}

/** Los POST de archivos de las pestañas, con su clientId. */
function watchFileSends(pages: Page[], path: RegExp): string[] {
  const ids: string[] = [];
  const onRequest = (r: Request) => {
    if (r.method() !== 'POST' || !path.test(new URL(r.url()).pathname)) return;
    const id = clientIdOf(r);
    if (id) ids.push(id);
  };
  for (const p of pages) p.on('request', onRequest);
  return ids;
}

/** Lo que todavía no salió (en un chat nuevo, solo lo de la prueba). Una foto y un documento: dos fotos seguidas se juntan en un álbum. */
const unsentPhotos = (page: Page) => page.locator('[data-testid="wa-message"][data-unsent="true"]');
/** Un PDF mínimo. */
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const photos = (page: Page) => page.getByTestId('wa-message').filter({ has: page.locator('img') });

/** Cuántos archivos guardó el navegador para la cola sin conexión (lib/offline-files.ts). */
function storedFiles(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const req = indexedDB.open('zs-outbox-files');
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('files')) {
            db.close();
            return resolve(0);
          }
          const c = db.transaction('files').objectStore('files').count();
          c.onsuccess = () => {
            db.close();
            resolve(c.result);
          };
        };
        req.onerror = () => resolve(0);
      }),
  );
}

/**
 * Como quien va a adjuntar: se acerca al "+" y la vista previa de adjuntos queda bajada (components/groups/wa/AttachMenu.tsx),
 * así abre aunque la red se corte enseguida. Sin esto, la precarga de cuando el navegador queda libre puede no haber
 * llegado todavía cuando el test corta la red.
 */
async function warmAttach(page: Page) {
  const wrap = page.locator('.wa-attach-wrap').first();
  await wrap.hover();
  await expect(wrap).toHaveAttribute('data-ready', '1');
}

async function attachOffline(page: Page, input: Locator, name: string) {
  const pdf = name.endsWith('.pdf');
  await input.setInputFiles({ name, mimeType: pdf ? 'application/pdf' : 'image/png', buffer: pdf ? PDF : PNG });
  const send = page.getByTestId('attach-send');
  await expect(send).toBeEnabled();
  await send.click();
  await expect(send).toHaveCount(0);
}

test.describe('Archivos sin red', () => {
  test('Lines: una foto y un documento mandados sin red quedan en cola, el documento se borra antes de salir y la foto sale sola al volver la red, una vez', async ({ page, context, request }) => {
    const name = await lineChat(request);
    await openLinesChat(page, name);
    const sends = watchFileSends([page], LINES_SEND);
    await warmAttach(page);
    await context.setOffline(true);
    await attachOffline(page, page.locator('input[type=file]').first(), 'uno.png');
    await attachOffline(page, page.locator('input[type=file]').first(), 'dos.pdf');
    await expect(unsentPhotos(page)).toHaveCount(2);
    await expect(unsentPhotos(page).first()).toHaveAttribute('data-status', 'queued');
    await expect(unsentPhotos(page).first().locator('.wa-ticks.is-queued')).toBeVisible();
    // La copia local se ve mientras espera.
    expect(await unsentPhotos(page).first().locator('img').first().getAttribute('src')).toMatch(/^blob:/);
    await expect.poll(() => storedFiles(page)).toBe(2);
    expect(sends).toEqual([]);
    await noSideScroll(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-lines-file.png` });

    // Borrar la segunda antes de que salga (menú de la burbuja: Esc y un clic afuera lo cierran).
    await unsentPhotos(page).nth(1).click({ button: 'right' });
    await expect(page.getByTestId('menu-remove')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('menu-remove')).toHaveCount(0);
    await unsentPhotos(page).nth(1).click({ button: 'right' });
    await expect(page.getByTestId('menu-remove')).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(page.getByTestId('menu-remove')).toHaveCount(0);
    await unsentPhotos(page).nth(1).click({ button: 'right' });
    await page.getByTestId('menu-remove').click();
    await expect(unsentPhotos(page)).toHaveCount(1);
    await expect.poll(() => storedFiles(page)).toBe(1);

    await context.setOffline(false);
    await expect(unsentPhotos(page)).toHaveCount(0, { timeout: 30_000 });
    expect(sends).toHaveLength(1);
    // Ya salió: el navegador no guarda más el archivo.
    await expect.poll(() => storedFiles(page)).toBe(0);
    await page.reload({ waitUntil: 'networkidle' });
    await expect(photos(page)).toHaveCount(1, { timeout: OPEN_MS });
  });

  test('Inbox: una foto mandada sin red queda en cola y sale sola al volver la red, una vez', async ({ page, context, request }) => {
    const name = await inboxChat(request);
    await openInboxChat(page, name);
    const sends = watchFileSends([page], /^\/api\/inbox\/threads\/[^/]+\/media$/);
    await warmAttach(page);
    await context.setOffline(true);
    await attachOffline(page, page.locator('.ib-wa-attach input[type=file]').first(), 'uno.png');
    await expect(unsentPhotos(page)).toHaveCount(1);
    await expect(unsentPhotos(page)).toHaveAttribute('data-status', 'queued');
    await expect(unsentPhotos(page).locator('.wa-ticks.is-queued')).toBeVisible();
    expect(await unsentPhotos(page).locator('img').first().getAttribute('src')).toMatch(/^blob:/);
    await expect.poll(() => storedFiles(page)).toBe(1);
    expect(sends).toEqual([]);
    await noSideScroll(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-inbox-file.png` });

    // El menú de la burbuja en cola ofrece borrarla; Esc y un clic afuera lo cierran.
    await unsentPhotos(page).click({ button: 'right' });
    await expect(page.getByTestId('menu-remove')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('menu-remove')).toHaveCount(0);
    await unsentPhotos(page).click({ button: 'right' });
    await expect(page.getByTestId('menu-remove')).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(page.getByTestId('menu-remove')).toHaveCount(0);

    await context.setOffline(false);
    await expect(unsentPhotos(page)).toHaveCount(0, { timeout: 30_000 });
    expect(sends).toHaveLength(1);
    await expect.poll(() => storedFiles(page)).toBe(0);
  });

  test('Lines: recargar sin red, la foto en cola sigue ahí (guardada en el navegador) y sale al volver la red', async ({ page, context, request }) => {
    test.skip(!withSw, 'Recargar sin red necesita el service worker (CI=1, o E2E_SW=1 con NEXT_PUBLIC_SW_DEV=1).');
    const name = await lineChat(request);
    await openLinesChat(page, name);
    await cacheCurrentView(page);
    const sends = watchFileSends([page], LINES_SEND);
    await warmAttach(page);
    await context.setOffline(true);
    await attachOffline(page, page.locator('input[type=file]').first(), 'guardada.png');
    await expect(unsentPhotos(page)).toHaveCount(1);
    await expect.poll(() => storedFiles(page)).toBe(1);
    await page.reload();
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: 30_000 });
    await expect(unsentPhotos(page)).toHaveCount(1, { timeout: 20_000 });
    await expect(unsentPhotos(page)).toHaveAttribute('data-status', 'queued');
    // La copia local sale de lo guardado.
    await expect(unsentPhotos(page).locator('img').first()).toHaveAttribute('src', /^blob:/);
    await context.setOffline(false);
    await expect(unsentPhotos(page)).toHaveCount(0, { timeout: 30_000 });
    expect(sends).toHaveLength(1);
  });
});

test.describe('Archivos sin red a 390', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Lines e Inbox: la foto en cola se ve bien y sin scroll lateral', async ({ page, context, request }) => {
    const line = await lineChat(request);
    await openLinesChat(page, line);
    await warmAttach(page);
    await context.setOffline(true);
    await attachOffline(page, page.locator('input[type=file]').first(), 'chica.png');
    await expect(unsentPhotos(page)).toHaveAttribute('data-status', 'queued');
    await noSideScroll(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-lines-file-390.png` });
    await context.setOffline(false);
    await expect(unsentPhotos(page)).toHaveCount(0, { timeout: 30_000 });

    const chat = await inboxChat(request);
    await openInboxChat(page, chat);
    await warmAttach(page);
    await context.setOffline(true);
    await attachOffline(page, page.locator('.ib-wa-attach input[type=file]').first(), 'chica.png');
    await expect(unsentPhotos(page)).toHaveAttribute('data-status', 'queued');
    await noSideScroll(page);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/offline-inbox-file-390.png` });
    await context.setOffline(false);
    await expect(unsentPhotos(page)).toHaveCount(0, { timeout: 30_000 });
  });
});

