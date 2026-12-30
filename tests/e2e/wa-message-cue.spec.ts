import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lines e Inbox: enterarse de un mensaje nuevo con la pestaña atrás, como en WhatsApp Web. La cuenta de no leídos va
 * en el título y en el ícono de la pestaña, y suena un tono corto cuando llega un mensaje. Con el WhatsApp falso
 * (GROUPS_FAKE=1); nombres y números inventados.
 *
 * El sonido se genera en el navegador (dos osciladores): la prueba cuenta los osciladores creados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const OPEN_MS = 90_000;

test.describe.configure({ timeout: 240_000 });

async function countSounds(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __cueNotes: number };
    w.__cueNotes = 0;
    const Ctx = window.AudioContext;
    if (!Ctx) return;
    const original = Ctx.prototype.createOscillator;
    Ctx.prototype.createOscillator = function patched(this: AudioContext) {
      w.__cueNotes += 1;
      return original.call(this);
    };
  });
}
const notes = (page: Page) => page.evaluate(() => (window as unknown as { __cueNotes: number }).__cueNotes);
const badge = (page: Page) =>
  page.evaluate(() => {
    const l = document.head.querySelector<HTMLLinkElement>('link[rel~="icon"][data-zs-badge]');
    return l ? { text: l.dataset.zsBadge ?? '', href: (l.getAttribute('href') ?? '').slice(0, 22), type: l.getAttribute('type') } : null;
  });
/** La cuenta que lleva el título: "(3) Inbox · Lines" → 3; sin cuenta, 0. */
const titleCount = async (page: Page) => Number(/^\((\d+)\+?\) /.exec(await page.title())?.[1] ?? 0);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

// ---------------------------------------------------------------- Lines

async function fakeNumber(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Cue ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return new URL(info.webhookUrl).pathname;
}

async function inbound(request: APIRequestContext, hook: string, p: string, name: string, body: string) {
  const res = await request.post(hook, {
    data: { events: [{ type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `cue-${uid()}`, body, timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

test('Lines: la cuenta en el título y en el ícono, y un sonido cuando llega un mensaje', async ({ page, request }) => {
  const errors = watchErrors(page);
  await countSounds(page);
  const hook = await fakeNumber(request);
  const [a, b] = [`Nora${uid()}`, `Omar${uid()}`];
  const [pa, pb] = [phone(), phone()];
  await inbound(request, hook, pa, a, 'hola');
  await inbound(request, hook, pb, b, 'buenas');

  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await expect(page.locator('.gr-row', { hasText: a })).toBeVisible({ timeout: OPEN_MS });
  // Dos chats sin leer (o más, si otra prueba dejó los suyos): la cuenta va adelante del título y sobre el ícono.
  await expect.poll(() => titleCount(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  await expect(page).toHaveTitle(/^\(\d+\+?\) .+ · Lines$/);
  await expect.poll(async () => (await badge(page))?.text ?? '', { timeout: 20_000 }).toMatch(/^\d+\+?$/);
  expect(await badge(page)).toMatchObject({ href: 'data:image/png;base64,', type: 'image/png' });
  // Abrir la app no suena: lo que ya estaba sin leer no es nuevo.
  expect(await notes(page)).toBe(0);

  // Llega un mensaje a un chat de la lista: suena (dos notas).
  const text = `nuevo ${uid()}`;
  await inbound(request, hook, pa, a, text);
  await expect(page.locator('.gr-row', { hasText: a })).toContainText(text, { timeout: 20_000 });
  await expect.poll(() => notes(page), { timeout: 10_000 }).toBe(2);

  // Con el sonido apagado en este navegador, el próximo no suena (y la cuenta sigue en la pestaña).
  await page.evaluate(() => window.localStorage.setItem('zs.wa.sound', 'off'));
  const quiet = `callado ${uid()}`;
  await inbound(request, hook, pb, b, quiet);
  await expect(page.locator('.gr-row', { hasText: b })).toContainText(quiet, { timeout: 20_000 });
  await expect.poll(() => titleCount(page)).toBeGreaterThanOrEqual(2);
  expect(await notes(page)).toBe(2);
  await page.evaluate(() => window.localStorage.removeItem('zs.wa.sound'));

  // Al leer todo lo propio de esta prueba la cuenta baja; al salir de Lines el ícono vuelve a ser el de siempre.
  const before = await titleCount(page);
  await page.locator('.gr-row', { hasText: a }).click();
  await expect(page.getByRole('heading', { level: 2, name: a })).toBeVisible({ timeout: OPEN_MS });
  await expect.poll(() => titleCount(page), { timeout: 20_000 }).toBeLessThan(before);
  expect(errors).toEqual([]);
});

test('Lines: el interruptor del sonido en Ajustes queda guardado en este navegador', async ({ page }) => {
  await countSounds(page);
  await page.goto('/en/app/lines/settings?tab=apps', { waitUntil: 'networkidle' });
  const toggle = page.getByTestId('wa-cue-sound');
  await expect(toggle).toBeChecked({ timeout: OPEN_MS });
  await toggle.uncheck();
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem('zs.wa.sound'))).toBe('off');
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('wa-cue-sound')).not.toBeChecked();
  // Prenderlo de nuevo suena una vez, para saber cómo es.
  await page.getByTestId('wa-cue-sound').check();
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem('zs.wa.sound'))).toBeNull();
  await expect.poll(() => notes(page)).toBe(2);
  // A 390 px el ajuste entra sin scroll lateral.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByTestId('wa-cue-sound')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

// ---------------------------------------------------------------- Inbox

async function inboxHook(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const rows = (await db.execute("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'")).rows as unknown as Array<Record<string, unknown>>;
    return `/api/inbox/webhook/${String(rows[0].id)}/${String(rows[0].webhook_secret)}`;
  } finally {
    db.close();
  }
}

test('Inbox: la cuenta en el título y en el ícono, y un sonido cuando llega un WhatsApp', async ({ page, request }) => {
  const errors = watchErrors(page);
  await countSounds(page);
  const hook = await inboxHook(request);
  const [a, b] = [`Pilar${uid()}`, `Quino${uid()}`];
  const [pa, pb] = [phone(), phone()];
  await inbound(request, hook, pa, a, 'hola');
  await inbound(request, hook, pb, b, 'buenas');

  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await expect(page.locator('.ib-item', { hasText: a })).toBeVisible({ timeout: OPEN_MS });
  await expect.poll(() => titleCount(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
  await expect(page).toHaveTitle(/^\(\d+\+?\) .+ · Inbox$/);
  await expect.poll(async () => (await badge(page))?.text ?? '', { timeout: 20_000 }).toMatch(/^\d+\+?$/);
  expect(await notes(page)).toBe(0);

  const text = `nuevo ${uid()}`;
  await inbound(request, hook, pa, a, text);
  await expect(page.locator('.ib-item', { hasText: a })).toContainText(text, { timeout: 20_000 });
  await expect.poll(() => notes(page), { timeout: 10_000 }).toBe(2);

  // El interruptor está en Ajustes › Notificaciones, y apagarlo vale para este navegador.
  await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
  const toggle = page.getByTestId('wa-cue-sound');
  await expect(toggle).toBeChecked({ timeout: OPEN_MS });
  await toggle.uncheck();
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem('zs.wa.sound'))).toBe('off');
  expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- Vistas previas de los avisos

/**
 * "Mostrar vistas previas" de los avisos, como en WhatsApp Web: un interruptor de este navegador en Ajustes de las
 * dos apps (el service worker lo usa para no mostrar el texto; eso lo cubre tests/unit/sw-push-previews.test.ts).
 */
for (const app of [
  { name: 'Lines', url: '/en/app/lines/settings?tab=apps' },
  { name: 'Inbox', url: '/en/app/inbox/settings' },
]) {
  test(`${app.name}: Mostrar vistas previas queda guardado en este navegador`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(app.url, { waitUntil: 'networkidle' });
    const toggle = page.getByTestId('wa-push-previews');
    await expect(toggle).toBeChecked({ timeout: OPEN_MS });
    await toggle.uncheck();
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('zs.wa.pushPreviews'))).toBe('off');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('wa-push-previews')).not.toBeChecked({ timeout: OPEN_MS });
    await page.getByTestId('wa-push-previews').check();
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('zs.wa.pushPreviews'))).toBeNull();
    // A 390 px el ajuste entra sin scroll lateral.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(page.getByTestId('wa-push-previews')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}
