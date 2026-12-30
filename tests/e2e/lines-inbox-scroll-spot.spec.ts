import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Volver a un chat lo abre donde se estaba leyendo (lib/chat-spot.ts), en Lines y en Inbox: se sube a mensajes
 * viejos de un chat, se abre otro y al volver se ve el mismo mensaje arriba, no el final. Sin nada leído de menos,
 * así no manda el separador de "sin leer". A 1280 en claro (pasando por la lista) y a 390 en oscuro (con la flecha
 * de volver), sin scroll lateral. Con SA_SHOTS=<carpeta> guarda capturas.
 *
 * Nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('lines-inbox-scroll-spot');

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(600_000);
  const ctx = await playwright.request.newContext({ baseURL: `http://localhost:${Number(process.env.E2E_PORT) || 3210}` });
  try {
    for (const url of ['/api/inbox/threads/warm', '/api/groups/chats/warm', '/api/groups/chats/warm/messages']) await ctx.get(url, { timeout: 280_000 }).catch(() => null);
  } finally {
    await ctx.dispose();
  }
});

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}${Math.floor(Math.random() * 10)}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Un chat largo (40 mensajes) y uno corto, de dos personas distintas. */
function events(tag: string) {
  const long = { from: phone(), name: `Rita Larga ${tag}` };
  const short = { from: phone(), name: `Beto Corto ${tag}` };
  const base = Date.now() - 3_600_000;
  const out = [];
  for (let i = 1; i <= 40; i++) {
    out.push({
      type: 'message',
      chatId: `${long.from}@s.whatsapp.net`,
      isGroup: false,
      fromMe: false,
      senderPhone: long.from,
      senderName: long.name,
      providerMessageId: `ss${i}-${tag}`,
      body: `Renglón ${i} de ${tag}: una línea de texto para tener algo que leer`,
      timestamp: new Date(base + i * 30_000).toISOString(),
    });
  }
  out.push({
    type: 'message',
    chatId: `${short.from}@s.whatsapp.net`,
    isGroup: false,
    fromMe: false,
    senderPhone: short.from,
    senderName: short.name,
    providerMessageId: `sb-${tag}`,
    body: `Hola ${tag}`,
    timestamp: new Date(base + 41 * 30_000).toISOString(),
  });
  return { long, short, out };
}

const SIZES = [
  { width: 1280, height: 860, theme: 'light' },
  { width: 390, height: 844, theme: 'dark' },
] as const;

/** El primer mensaje a la vista en la conversación abierta, y si está abajo de todo. */
async function spot(page: Page) {
  return page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('.wa-messages')!;
    const top = box.getBoundingClientRect().top;
    const first = Array.from(box.querySelectorAll<HTMLElement>('[id^="m-"]')).find((el) => el.getBoundingClientRect().bottom > top + 0.5);
    return { id: first?.id ?? '', text: first?.textContent ?? '', atEnd: box.scrollHeight - box.scrollTop - box.clientHeight < 80 };
  });
}

async function scrollUp(page: Page) {
  // Como una persona: rueda hacia arriba sobre la conversación.
  await page.locator('.wa-messages').hover();
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -400);
  await expect.poll(async () => (await spot(page)).atEnd).toBe(false);
}

async function roundTrip(page: Page, rows: { long: Locator; short: Locator }, back: Locator | null, ready: { long: Locator; short: Locator }) {
  if (back) await back.click();
  await rows.short.click();
  await expect(ready.short).toBeVisible({ timeout: 45_000 });
  if (back) await back.click();
  await rows.long.click();
  await expect(ready.long.first()).toBeAttached({ timeout: 45_000 });
}

async function check(page: Page, rows: { long: Locator; short: Locator }, back: Locator | null, ready: { long: Locator; short: Locator }, shot: string) {
  // La primera vez se lee todo (deja de haber "sin leer"), se va a otro chat y se vuelve.
  await rows.long.click();
  await expect(ready.long.first()).toBeAttached({ timeout: 45_000 });
  await roundTrip(page, rows, back, ready);
  await scrollUp(page);
  // Quieta: lo que se ve antes de irse.
  await page.waitForTimeout(400);
  const before = await spot(page);
  expect(before.text).toContain('Renglón');
  if (process.env.SA_SHOTS) await page.screenshot({ path: `${process.env.SA_SHOTS}/${shot}-before.png` });

  await roundTrip(page, rows, back, ready);
  await expect.poll(async () => (await spot(page)).id, { timeout: 15_000 }).toBe(before.id);
  expect((await spot(page)).atEnd).toBe(false);
  if (process.env.SA_SHOTS) await page.screenshot({ path: `${process.env.SA_SHOTS}/${shot}-after.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

for (const size of SIZES) {
  const narrow = size.width < 720;

  test(`Lines: volver a un chat lo abre donde se estaba leyendo (${size.width} ${size.theme})`, async ({ page, request, context, baseURL }) => {
    await context.addCookies([{ name: 'zs_theme', value: size.theme, url: baseURL! }]);
    await page.setViewportSize({ width: size.width, height: size.height });
    const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Lugar ${uid()}` } });
    expect(created.ok()).toBe(true);
    const { id: numberId } = (await created.json()) as { id: string };
    try {
      await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
      await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
      const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
      const tag = uid();
      const { long, short, out } = events(tag);
      const res = await request.post(new URL(webhookUrl).pathname, { data: { events: out } });
      expect(res.ok(), await res.text()).toBe(true);
      expect(await sql('SELECT id FROM groups_chats WHERE number_id = ?', [numberId])).toHaveLength(2);

      await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
      const thread = page.locator('.wa-thread');
      await check(
        page,
        { long: page.locator('a.gr-row', { hasText: long.name }), short: page.locator('a.gr-row', { hasText: short.name }) },
        narrow ? page.locator('.wa-thread .gr-back') : null,
        { long: thread.locator('.gr-msg', { hasText: `Renglón 40 de ${tag}` }), short: thread.locator('.gr-msg', { hasText: `Hola ${tag}` }) },
        `lines-${size.theme}-${size.width}`,
      );
    } finally {
      await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
    }
  });

  test(`Inbox: volver a un chat lo abre donde se estaba leyendo (${size.width} ${size.theme})`, async ({ page, request, context, baseURL }) => {
    await context.addCookies([{ name: 'zs_theme', value: size.theme, url: baseURL! }]);
    await page.setViewportSize({ width: size.width, height: size.height });
    await request.post('/api/inbox/whatsapp', waLinkIp());
    await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
    const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
    const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);
    const tag = uid();
    const { long, short, out } = events(tag);
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: out } });
    expect(res.ok(), await res.text()).toBe(true);

    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    const thread = page.locator('.ib-wa-thread');
    await check(
      page,
      { long: page.locator('.ib-item', { hasText: long.name }).locator('.ib-row-btn'), short: page.locator('.ib-item', { hasText: short.name }).locator('.ib-row-btn') },
      narrow ? page.locator('.ib-wa-thread .ib-wa-back') : null,
      { long: thread.getByRole('heading', { level: 2, name: long.name }), short: thread.getByRole('heading', { level: 2, name: short.name }) },
      `inbox-${size.theme}-${size.width}`,
    );
  });
}
