import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Un link en la burbuja corta como en WhatsApp Web, en Inbox y en Lines (WhatsApp falso, GROUPS_FAKE=1), a 390:
 * si entra entero en un renglón pasa al siguiente sin partirse (antes `word-break: break-all` lo cortaba en
 * cualquier letra, "example.com/pe" y "dido" abajo), y un link más largo que la burbuja se corta para no
 * salirse de ella ni abrir scroll lateral. Cada mensaje lleva delante un texto de largo distinto, así alguno
 * deja el link justo al final del renglón. Los links no llevan guiones: el navegador
 * (y WhatsApp) corta después de un guion. Nombres, números y links inventados.
 */

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}${Math.floor(Math.random() * 10)}`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

/** Mensajes con el link corto detrás de 1 a 14 palabras, y uno con un link más largo que la burbuja. */
function bodies(tag: string) {
  const short = Array.from({ length: 14 }, (_, i) => `${'ok '.repeat(i + 1)}https://example.com/p${tag}x${i}`);
  const long = `largo https://example.com/${'x'.repeat(120)}${tag}z`;
  return { short, long };
}

function dm(who: { phone: string; name: string }, body: string, i: number) {
  return {
    type: 'message',
    chatId: `${who.phone}@s.whatsapp.net`,
    isGroup: false,
    fromMe: false,
    senderPhone: who.phone,
    senderName: who.name,
    providerMessageId: `e2e-${uid()}`,
    body,
    timestamp: new Date(Date.now() - (60 - i) * 1000).toISOString(),
  };
}

/** Cuántos renglones ocupa cada link, y si el link largo y su burbuja quedan dentro del ancho. */
async function check(page: Page, thread: Locator, tag: string, count: number) {
  const links = thread.locator('.wa-text').getByRole('link').filter({ hasText: `p${tag}x` });
  await expect(links).toHaveCount(count, { timeout: 60_000 });
  const lines = await links.evaluateAll((els) =>
    els.map((a) => {
      // Un link que entra en el ancho del texto ocupa un solo renglón.
      const text = a.closest('.wa-text') as HTMLElement;
      const rects = Array.from(a.getClientRects()).filter((r) => r.width > 0);
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
      probe.textContent = a.textContent;
      a.after(probe);
      const fits = probe.getBoundingClientRect().width <= text.clientWidth;
      probe.remove();
      return { rects: rects.length, fits };
    }),
  );
  const broken = lines.filter((l) => l.fits && l.rects > 1);
  expect(broken, JSON.stringify(lines)).toEqual([]);

  const long = thread.locator('.wa-text').getByRole('link').filter({ hasText: `${tag}z` });
  await expect(long).toHaveCount(1);
  const box = await long.evaluate((a) => {
    const bubble = a.closest('.gr-bubble') as HTMLElement;
    const r = a.getBoundingClientRect();
    const b = bubble.getBoundingClientRect();
    return { lines: a.getClientRects().length, right: r.right, bubbleRight: b.right };
  });
  expect(box.lines).toBeGreaterThan(1);
  expect(box.right).toBeLessThanOrEqual(box.bubbleRight + 0.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

async function linkInbox(request: APIRequestContext) {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [row] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  return async (list: unknown[]) => expect((await request.post(`/api/inbox/webhook/${row.id}/${row.webhook_secret}`, { data: { events: list } })).ok()).toBe(true);
}

test.describe('links en la burbuja a 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('Inbox: un link corto no se parte y uno largo no se sale de la burbuja', async ({ page, request }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    const send = await linkInbox(request);
    const tag = uid();
    const who = { phone: phone(), name: `Lia ${tag}` };
    const { short, long } = bodies(tag);
    await send([...short, long].map((b, i) => dm(who, b, i)));
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await page.locator('.ib-item', { hasText: who.name }).locator('.ib-row-btn').click();
    const thread = page.locator('.ib-wa-thread');
    await expect(thread.getByRole('heading', { level: 2, name: who.name })).toBeVisible({ timeout: 60_000 });
    await check(page, thread, tag, short.length);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('Lines: un link corto no se parte y uno largo no se sale de la burbuja', async ({ page, request }) => {
    test.setTimeout(180_000);
    const errors = watchErrors(page);
    const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Links ${uid()}` } });
    const id = ((await created.json()) as { id: string }).id;
    await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
    const tag = uid();
    const who = { phone: phone(), name: `Lia ${tag}` };
    const { short, long } = bodies(tag);
    expect((await request.post(new URL(info.webhookUrl).pathname, { data: { events: [...short, long].map((b, i) => dm(who, b, i)) } })).ok()).toBe(true);
    const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND kind = ?', [id, 'dm']);
    await page.goto(`/en/app/lines/inbox/${chat.id}`, { waitUntil: 'networkidle' });
    const thread = page.locator('.wa-thread');
    await expect(page.getByRole('heading', { level: 2, name: who.name })).toBeVisible({ timeout: 60_000 });
    await check(page, thread, tag, short.length);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});
