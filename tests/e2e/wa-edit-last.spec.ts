import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lines e Inbox, dos costumbres de WhatsApp al escribir, con el WhatsApp falso (GROUPS_FAKE=1):
 * - flecha arriba con el campo vacío edita tu último mensaje (lib/wa-edit-last.ts);
 * - en el teléfono, al escribir, el botón de emojis le deja su lugar al campo (styles/wa-mobile.css).
 * Nombres y números inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const OPEN_MS = 90_000;

test.describe.configure({ timeout: 240_000 });

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

const inbound = (p: string, name: string, body: string) => ({
  type: 'message',
  chatId: `${p}@s.whatsapp.net`,
  isGroup: false,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: `el-${uid()}`,
  body,
  timestamp: new Date().toISOString(),
});

async function linesChat(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Edita ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const name = `Vera${uid()}`;
  const res = await request.post(new URL(info.webhookUrl).pathname, { data: { events: [inbound(phone(), name, 'hola')] } });
  expect(res.ok(), await res.text()).toBe(true);
  return name;
}

async function inboxChat(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  let hook = '';
  try {
    const rows = (await db.execute("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'")).rows as unknown as Array<Record<string, unknown>>;
    hook = `/api/inbox/webhook/${String(rows[0].id)}/${String(rows[0].webhook_secret)}`;
  } finally {
    db.close();
  }
  const name = `Wanda${uid()}`;
  const res = await request.post(hook, { data: { events: [inbound(phone(), name, 'hola')] } });
  expect(res.ok(), await res.text()).toBe(true);
  return name;
}

async function openLines(page: Page, name: string) {
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.locator('.gr-row', { hasText: name }).click({ timeout: OPEN_MS });
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: OPEN_MS });
  const field = page.getByLabel('WhatsApp', { exact: true });
  await expect(field).toBeVisible({ timeout: OPEN_MS });
  return field;
}

async function openInbox(page: Page, name: string) {
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click({ timeout: OPEN_MS });
  const field = page.locator('.ib-wa-thread .wa-composer textarea').first();
  await expect(field).toBeVisible({ timeout: OPEN_MS });
  return field;
}

test('Lines: flecha arriba con el campo vacío edita tu último mensaje', async ({ page, request }) => {
  const errors = watchErrors(page);
  const name = await linesChat(request);
  const field = await openLines(page, name);

  // Sin mensajes propios en el chat, la flecha no hace nada.
  await field.focus();
  await page.keyboard.press('ArrowUp');
  await expect(field).toHaveValue('');

  // El chat abrió con un mensaje sin leer: el separador está, y se va al responder (como en WhatsApp).
  await expect(page.locator('#wa-unread')).toBeVisible();
  const first = `primero ${uid()}`;
  await field.fill(first);
  await field.press('Enter');
  const bubble = page.locator('.gr-msg-out', { hasText: first });
  await expect(bubble.locator('.wa-ticks')).not.toContainText('Sending', { timeout: 15_000 });
  await expect(page.locator('#wa-unread')).toHaveCount(0);

  // Con texto en el campo, la flecha mueve el cursor: no edita.
  await field.fill('a medio escribir');
  await page.keyboard.press('ArrowUp');
  await expect(field).toHaveValue('a medio escribir');
  await field.fill('');

  // Con el campo vacío: el mensaje vuelve al campo para editarlo (el campo pasa a llamarse "Editar mensaje").
  const box = page.locator('.wa-composer textarea.wa-input');
  await page.keyboard.press('ArrowUp');
  await expect(box).toHaveValue(first);
  await expect(box).toBeFocused();
  const fixed = `corregido ${uid()}`;
  await box.fill(fixed);
  await box.press('Enter');
  await expect(page.locator('.gr-msg-out', { hasText: fixed })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.gr-msg-out', { hasText: first })).toHaveCount(0);
  await expect(box).toHaveValue('');
  // Esc sale de editar sin tocar el mensaje.
  await box.focus();
  await page.keyboard.press('ArrowUp');
  await expect(box).toHaveValue(fixed);
  await page.keyboard.press('Escape');
  await expect(box).toHaveValue('');
  await expect(page.locator('.gr-msg-out', { hasText: fixed })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Inbox: flecha arriba con el campo vacío edita tu último mensaje', async ({ page, request }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  const name = await inboxChat(request);
  const field = await openInbox(page, name);

  const first = `primero ${uid()}`;
  await field.fill(first);
  await field.press('Enter');
  const thread = page.locator('.ib-wa-thread');
  const bubble = thread.locator('.gr-msg-out', { hasText: first });
  await expect(bubble).toBeVisible({ timeout: 15_000 });
  // Al responder, el separador de lo sin leer se va.
  await expect(thread.locator('#wa-unread')).toHaveCount(0);
  await expect(bubble.locator('.wa-ticks')).not.toContainText('Sending', { timeout: 15_000 });

  await field.fill('a medio escribir');
  await page.keyboard.press('ArrowUp');
  await expect(field).toHaveValue('a medio escribir');
  await field.fill('');

  // La fila del chat en la lista: editar nunca deja el mensaje como borrador ("Borrador: …").
  const rowDraft = page.locator('.ib-item', { hasText: name }).locator('.wa-row-draft');
  await page.keyboard.press('ArrowUp');
  await expect(field).toHaveValue(first);
  await expect(thread.locator('.wa-editing')).toBeVisible();
  // Guardar la edición es un botón con el ícono de tilde, como en Lines.
  await expect(thread.getByTestId('composer-send').locator('svg')).toBeVisible();
  // Esc sale de editar: el campo vuelve vacío y la fila no queda con un borrador fantasma.
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('');
  await expect(thread.locator('.wa-editing')).toHaveCount(0);
  await expect(rowDraft).toHaveCount(0);
  await page.keyboard.press('ArrowUp');
  await expect(field).toHaveValue(first);
  const fixed = `corregido ${uid()}`;
  await field.fill(fixed);
  await field.press('Enter');
  await expect(thread.locator('.gr-msg-out', { hasText: fixed })).toBeVisible({ timeout: 15_000 });
  await expect(thread.locator('.gr-msg-out', { hasText: first })).toHaveCount(0);
  await expect(thread.locator('.wa-editing')).toHaveCount(0);
  await expect(field).toHaveValue('');
  await expect(rowDraft).toHaveCount(0);
  // Y tampoco se guarda en el servidor: al recargar, la fila sigue sin borrador.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('.ib-item', { hasText: name })).toBeVisible({ timeout: OPEN_MS });
  await expect(rowDraft).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('la ayuda de atajos lista la flecha arriba', async ({ page }) => {
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('wa-shortcuts').first()).toContainText('Edit your last message', { timeout: OPEN_MS });
});

// ---------------------------------------------------------------- El teléfono

async function phonePage(browser: Browser, baseURL: string | undefined): Promise<Page> {
  // Con el dedo (pointer: coarse), a 390 px: lo que mide un teléfono.
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  return ctx.newPage();
}

/** `gain`: cuánto más ancho queda el campo al escribir que vacío (en Lines aparece "enviar más tarde" y lo compensa). */
async function fieldGrows(page: Page, field: ReturnType<Page['locator']>, gain: number) {
  const bar = page.locator('.wa-composer .wa-bar');
  const emoji = bar.locator('.wa-emoji-wrap');
  await expect(emoji).toBeVisible();
  const empty = (await field.boundingBox())!.width;
  await field.fill('un texto algo más largo para ver cómo entra en el campo del teléfono');
  // Al escribir, el botón de emojis deja su lugar; el "+" sigue (disponibilidad, respuestas rápidas, archivos).
  await expect(emoji).toBeHidden();
  await expect(bar.locator('.wa-attach')).toBeVisible();
  const typing = (await field.boundingBox())!.width;
  expect(typing - empty).toBeGreaterThanOrEqual(gain);
  expect(typing).toBeGreaterThanOrEqual(225);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // Al vaciarlo vuelve.
  await field.fill('');
  await expect(emoji).toBeVisible();
}

test('teléfono, Lines: al escribir, el campo se queda con el ancho', async ({ browser, request, baseURL }) => {
  const name = await linesChat(request);
  const page = await phonePage(browser, baseURL);
  try {
    const field = await openLines(page, name);
    await fieldGrows(page, field, -6);
  } finally {
    await page.context().close();
  }
});

test('teléfono, Inbox: al escribir, el campo se queda con el ancho', async ({ browser, request, baseURL }) => {
  const name = await inboxChat(request);
  const page = await phonePage(browser, baseURL);
  try {
    const field = await openInbox(page, name);
    await fieldGrows(page, field, 40);
  } finally {
    await page.context().close();
  }
});
