import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Ir a una fecha desde la búsqueda del chat (el calendario de "Buscar mensajes" de WhatsApp Web), en Lines y en
 * Inbox, con el WhatsApp falso. Un chat con mensajes de hace cinco días (más viejos que lo que carga al abrirse) y de
 * las últimas horas: elegir ese día lleva al primer mensaje del día; un día sin mensajes lo dice. En el teléfono el
 * panel se cierra al llegar. El panel con la fecha en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll de
 * costado, y el botón Ir del mismo alto que el campo de la fecha. Nombres, números y textos inventados; todo por testid, rol o clase.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('wa-jump-date');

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

/** "AAAA-MM-DD" del día de hace `n` días, en la hora local (la del navegador de los tests). */
function daysAgo(n: number): { day: string; noon: Date } {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(12, 0, 0, 0);
  const pad = (x: number) => String(x).padStart(2, '0');
  return { day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, noon: new Date(d) };
}

/** 20 mensajes de hace cinco días (el primero dice "Primero del día") y `recent` de las últimas horas. */
function history(chatId: string, from: string, name: string, tag: string, recent: number): Array<Record<string, unknown>> {
  const old = daysAgo(5).noon.getTime();
  const msg = (i: number, at: number, body: string) => ({
    type: 'message',
    chatId,
    isGroup: false,
    fromMe: i % 4 === 3,
    senderPhone: i % 4 === 3 ? '' : from,
    senderName: i % 4 === 3 ? '' : name,
    providerMessageId: `jd${i}-${tag}`,
    body,
    timestamp: new Date(at).toISOString(),
  });
  return [
    ...Array.from({ length: 20 }, (_, i) => msg(i, old + i * 60_000, i === 0 ? `Primero del día ${tag}` : `Viejo ${i} ${tag}`)),
    ...Array.from({ length: recent }, (_, i) => msg(20 + i, Date.now() - 2 * 3_600_000 + i * 15_000, `Reciente ${i} ${tag}`)),
  ];
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function openSearch(page: Page, thread: Locator, narrow: boolean) {
  if (!narrow) {
    await thread.getByTestId('chat-search-open').click();
    return;
  }
  await thread.locator('.wa-head [aria-haspopup="menu"]').last().click();
  await page.getByTestId('menu-search').click();
}

/** Ir mide lo mismo que el campo de la fecha (antes quedaba más bajo, en cada aspecto). */
async function goMatchesField(page: Page) {
  const panel = page.getByTestId('chat-search');
  const field = (await panel.getByTestId('chat-search-date-input').boundingBox())!;
  const go = (await panel.getByTestId('chat-search-date-go').boundingBox())!;
  expect(Math.abs(go.height - field.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(go.y + go.height - (field.y + field.height))).toBeLessThanOrEqual(1);
}

/** Abrir el calendario, elegir el día e ir. */
async function goToDay(page: Page, day: string) {
  const panel = page.getByTestId('chat-search');
  await expect(panel).toBeVisible();
  const toggle = panel.getByTestId('chat-search-date-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await panel.getByTestId('chat-search-date-input').fill(day);
  await panel.getByTestId('chat-search-date-go').click();
}

/** Lo mismo en las dos apps: un día sin mensajes lo dice; el día con mensajes lleva al primero. */
async function jumpFlow(page: Page, thread: Locator, tag: string, narrow: boolean) {
  await openSearch(page, thread, narrow);
  const panel = page.getByTestId('chat-search');
  await goToDay(page, daysAgo(3).day);
  await expect(panel.getByTestId('chat-search-date-none')).toBeVisible({ timeout: 30_000 });
  if (narrow) expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
  await goToDay(page, daysAgo(5).day);
  const first = thread.locator('.gr-msg', { hasText: `Primero del día ${tag}` });
  await expect(first).toBeInViewport({ timeout: 30_000 });
  if (narrow) await expect(panel).toBeHidden();
  else await expect(panel.getByTestId('chat-search-date-none')).toHaveCount(0);
}

async function linesChat(request: APIRequestContext, recent: number) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Fecha ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const tag = uid();
  const from = phone();
  const chatId = `${from}@s.whatsapp.net`;
  const events = history(chatId, from, `Olga Fecha ${tag}`, tag, recent);
  for (let i = 0; i < events.length; i += 60) {
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: events.slice(i, i + 60) } });
    expect(res.ok(), await res.text()).toBe(true);
  }
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, chatId]);
  return { numberId, chatId: String(chat.id), tag };
}

for (const size of [
  { name: 'desktop', width: 1280, height: 860 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`Lines: ir a una fecha desde la búsqueda del chat (${size.name})`, async ({ page, request }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    // Más de lo que carga el chat al abrirse: el día viejo hay que traerlo.
    const { numberId, chatId, tag } = await linesChat(request, 400);
    try {
      // Lo que pide el calendario: los mensajes de antes del día siguiente; el día viejo está ahí.
      const end = new Date(daysAgo(5).noon);
      end.setHours(24, 0, 0, 0);
      const probe = await request.get(`/api/groups/chats/${chatId}/messages?limit=500&before=${encodeURIComponent(end.toISOString())}`);
      expect(probe.ok(), await probe.text()).toBe(true);
      const old = ((await probe.json()) as { messages: Array<{ body: string }> }).messages;
      expect(old.map((m) => m.body)).toContain(`Primero del día ${tag}`);
      expect(old.some((m) => m.body.startsWith('Reciente'))).toBe(false);
      await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
      const thread = page.locator('.wa-thread');
      await expect(thread.locator('.gr-msg', { hasText: `Reciente 399 ${tag}` })).toBeVisible({ timeout: 45_000 });
      await jumpFlow(page, thread, tag, size.width < 720);
      expect(errors).toEqual([]);
    } finally {
      await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
    }
  });
}

test('Inbox: ir a una fecha desde la búsqueda del chat', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);
  const tag = uid();
  const from = phone();
  const name = `Olga Fecha ${tag}`;
  const events = history(`${from}@s.whatsapp.net`, from, name, tag, 180);
  for (let i = 0; i < events.length; i += 60) {
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: events.slice(i, i + 60) } });
    expect(res.ok(), await res.text()).toBe(true);
  }
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click();
  const thread = page.locator('.ib-wa-thread');
  await expect(thread.getByRole('heading', { level: 2, name })).toBeVisible({ timeout: 45_000 });
  await expect(thread.locator('.gr-msg', { hasText: `Reciente 179 ${tag}` })).toBeVisible({ timeout: 30_000 });
  await jumpFlow(page, thread, tag, false);
  await goMatchesField(page);
  expect(errors).toEqual([]);
});

test('el calendario de la búsqueda en los cinco aspectos, claro a 1280 y oscuro a 390', async ({ page, request, context, baseURL }, testInfo) => {
  const { numberId, chatId } = await linesChat(request, 10);
  try {
    for (const look of LOOKS) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await page.setViewportSize({ width, height: 844 });
        await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const thread = page.locator('.wa-thread');
        await openSearch(page, thread, width < 720);
        await goToDay(page, daysAgo(3).day);
        await expect(page.getByTestId('chat-search-date-none')).toBeVisible({ timeout: 30_000 });
        await goMatchesField(page);
        expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
        await page.screenshot({ path: testInfo.outputPath(`jump-date-${look}-${theme}-${width}.png`) });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});
