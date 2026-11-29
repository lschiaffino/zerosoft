import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Lines, envío a varios chats: el botón "Mencionar a todos en cada grupo" (@all) escribe la palabra y el envío
 * lleva la mención (lib/groups-broadcasts.ts: en cada grupo avisa a todos; en un chat 1:1 la palabra no sale).
 * Con el WhatsApp falso, a 1280 y 390, sin scroll lateral y con el botón de 40 px. Nombres y números inventados.
 * (Inbox no tiene envíos a varios chats: ahí @all está en el campo y en lo programado, tests/e2e/wa-mention-all.spec.ts.)
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54900${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

async function fakeLinesNumber(request: APIRequestContext) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Envío ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const post = async (list: unknown[]) => {
    const res = await request.post(new URL(info.webhookUrl).pathname, { data: { events: list } });
    expect(res.ok(), await res.text()).toBe(true);
  };
  return { id, post };
}

function message(chatId: string, sender: string, over: Record<string, unknown> = {}) {
  return {
    type: 'message',
    chatId,
    isGroup: chatId.endsWith('@g.us'),
    ...(chatId.endsWith('@g.us') ? { chatName: `Grupo ${uid()}` } : {}),
    fromMe: false,
    senderPhone: sender,
    senderName: 'Persona Cliente',
    providerMessageId: `e2e-${uid()}`,
    body: 'hola',
    timestamp: new Date().toISOString(),
    ...over,
  };
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

for (const width of [1280, 390]) {
  test(`Lines: @all en un envío a varios grupos (${width})`, async ({ page, request }) => {
    test.setTimeout(240_000);
    const n = await fakeLinesNumber(request);
    const tag = uid();
    const a = phone();
    const g1 = `1203630${Math.floor(10_000_000 + Math.random() * 89_999_999)}@g.us`;
    const g2 = `1203630${Math.floor(10_000_000 + Math.random() * 89_999_999)}@g.us`;
    await n.post([message(g1, a, { chatName: `Uno ${tag}` }), message(g2, a, { chatName: `Dos ${tag}` }), message(`${a}@s.whatsapp.net`, a)]);
    const list = (await (await request.get('/api/groups/chats')).json()) as { rows: Array<{ id: string; numberId: string }> };
    const ids = list.rows.filter((c) => c.numberId === n.id).map((c) => c.id);
    expect(ids.length).toBeGreaterThanOrEqual(3);

    await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
    await page.goto(`/en/app/lines/broadcasts/new?chats=${ids.join(',')}`, { waitUntil: 'networkidle' });
    const box = page.getByTestId('broadcast-mention-all');
    await expect(box).toBeVisible({ timeout: 90_000 });
    const button = box.getByRole('button', { name: /Mention everyone in each group/ });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await page.locator('textarea').first().fill('Reunión mañana ');
    await button.click();
    await expect(page.locator('textarea').first()).toHaveValue('Reunión mañana @all ');
    await noSideScroll(page);
    if (process.env.WA_MENTION_ALL_SHOTS) await page.screenshot({ path: `${process.env.WA_MENTION_ALL_SHOTS}/broadcast-all-${width}.png` });

    // El envío lleva "@all" como mención.
    const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/groups\/broadcasts$/.test(r.url()));
    await page.locator('form').getByRole('button', { name: /^Send to/ }).first().click();
    const payload = (await sent).postDataJSON() as { body: string; mentions?: Array<{ phone: string }> };
    expect(payload.body).toContain('@all');
    expect(payload.mentions).toEqual([expect.objectContaining({ phone: 'all' })]);
  });
}
