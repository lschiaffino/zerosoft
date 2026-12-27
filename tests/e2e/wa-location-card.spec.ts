import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * La ubicación como en WhatsApp Web, en Lines y en Inbox: un lugar con nombre muestra el mapa, el nombre y la
 * dirección; un pin suelto, solo el mapa (con "Location" como nombre del link). Ninguna muestra las coordenadas
 * (antes salían debajo, como "-34.60000, -58.40000"). Nombres, números y lugares inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('wa-location-card');

const uid = () => Math.random().toString(36).slice(2, 8);
const PLACE = { lat: -34.6, lng: -58.4, name: 'Oficina de prueba', address: 'Calle Inventada 123' };
const PIN = { lat: -31.4, lng: -64.2 };
const COORDS = /-?\d{1,3}\.\d{4,}/;

function locationEvents(chatId: string, tag: string) {
  const base = { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: `Persona ${tag}`, body: '' };
  const at = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  return [
    { ...base, providerMessageId: `loc-a-${tag}`, location: PLACE, timestamp: at(2) },
    { ...base, providerMessageId: `loc-b-${tag}`, location: PIN, timestamp: at(1) },
  ];
}

async function checkCards(page: Page) {
  const cards = page.getByTestId('wa-location');
  await expect(cards).toHaveCount(2, { timeout: 60_000 });
  const place = cards.first();
  await expect(place.locator('strong')).toHaveText(PLACE.name);
  await expect(place).toContainText(PLACE.address);
  await expect(place).not.toHaveText(COORDS);
  // El pin suelto: solo el mapa, y el link se llama "Location".
  const pin = cards.last();
  await expect(pin).toHaveAccessibleName('Location');
  await expect(pin.locator('.wa-location-text')).toHaveCount(0);
  await expect(pin).toHaveAttribute('href', new RegExp(`mlat=${PIN.lat}&mlon=${PIN.lng}`));
}

async function linesChat(request: APIRequestContext, tag: string): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Loc ${tag}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const chatId = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}@c.us`;
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: locationEvents(chatId, tag) } });
  expect(res.ok(), await res.text()).toBe(true);
  return `Persona ${tag}`;
}

async function inboxChat(request: APIRequestContext, tag: string): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const db = e2eDb();
  let secret = '';
  try {
    const { rows } = await db.execute({ sql: 'SELECT webhook_secret FROM inbox_accounts WHERE id = ?', args: [account.id] });
    secret = String(rows[0].webhook_secret);
  } finally {
    db.close();
  }
  const chatId = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${account.id}/${secret}`, { data: { events: locationEvents(chatId, tag) } });
  expect(res.ok(), await res.text()).toBe(true);
  const read = e2eDb();
  try {
    const { rows } = await read.execute({ sql: 'SELECT id FROM inbox_threads WHERE external_id = ? ORDER BY created_at DESC LIMIT 1', args: [chatId] });
    return String(rows[0].id);
  } finally {
    read.close();
  }
}

for (const size of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`Lines: ubicación con nombre y pin suelto, sin coordenadas (${size.name})`, async ({ page, request }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: size.width, height: size.height });
    const name = await linesChat(request, uid());
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    await page.locator('.gr-row', { hasText: name }).click();
    await checkCards(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test(`Inbox: ubicación con nombre y pin suelto, sin coordenadas (${size.name})`, async ({ page, request }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: size.width, height: size.height });
    const thread = await inboxChat(request, uid());
    await page.goto(`/en/app/inbox?t=${thread}`);
    await checkCards(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}
