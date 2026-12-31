import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Lines e Inbox: los resultados de la búsqueda (la fila de la lista, los otros mensajes debajo y la búsqueda dentro
 * del chat) se veían con los marcadores de WhatsApp: "*zafiro* listo" en vez de "zafiro listo". La fila normal ya los
 * sacaba. Ahora tampoco los muestran los resultados, y lo encontrado sigue marcado. 1280 claro y 390 oscuro, sin
 * scroll de costado. WhatsApp falso; nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('lines-inbox-search-format');

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const OPEN_MS = 90_000;
const MARKS = /[*_~`]/;

const SIZES = [
  { name: '1280 light', width: 1280, height: 860, theme: 'light' },
  { name: '390 dark', width: 390, height: 844, theme: 'dark' },
] as const;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

/** Tres mensajes con formato de WhatsApp; los dos últimos dicen la palabra. */
function events(from: string, name: string, word: string, tag: string) {
  const bodies = ['Hola, *buen día*', `_Mirá_ el ${word} ~viejo~`, `*${word}* listo para \`enviar\``];
  return bodies.map((body, i) => ({
    type: 'message',
    chatId: `${from}@s.whatsapp.net`,
    isGroup: false,
    fromMe: false,
    senderPhone: from,
    senderName: name,
    providerMessageId: `sf${i}-${tag}`,
    body,
    timestamp: new Date(Date.now() - (10 - i) * 60_000).toISOString(),
  }));
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function setup(page: Page, size: (typeof SIZES)[number], baseURL: string | undefined) {
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.context().addCookies([{ name: 'zs_theme', value: size.theme, url: baseURL ?? 'http://localhost:3210' }]);
}

/** La búsqueda dentro del chat: la lupa o, en el teléfono, el menú ⋯. Los resultados sin marcadores y con lo encontrado marcado. */
async function chatSearch(page: Page, thread: Locator, word: string, narrow: boolean) {
  if (narrow) {
    await thread.locator('.wa-head [aria-haspopup="menu"]').last().click();
    await page.getByTestId('menu-search').click();
  } else {
    await thread.getByTestId('chat-search-open').click();
  }
  const panel = page.getByTestId('chat-search');
  await panel.getByTestId('chat-search-input').fill(word);
  const hits = panel.getByTestId('chat-search-hit');
  await expect(hits).toHaveCount(2, { timeout: 30_000 });
  await expect(hits.filter({ hasText: `${word} listo para enviar` })).toHaveCount(1);
  await expect(hits.filter({ hasText: `Mirá el ${word} viejo` })).toHaveCount(1);
  for (const text of await hits.allInnerTexts()) expect(text).not.toMatch(MARKS);
  await expect(hits.first().locator('mark')).toHaveText(word);
  if (narrow) expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
}

async function linesSeed(request: APIRequestContext, word: string) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Formato ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const tag = uid();
  const from = phone();
  const name = `Vera${tag}`;
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: events(from, name, word, tag) } });
  expect(res.ok(), await res.text()).toBe(true);
  return { numberId, name };
}

for (const size of SIZES) {
  test(`Lines: los resultados de la búsqueda sin *asteriscos* (${size.name})`, async ({ page, request, baseURL }) => {
    await setup(page, size, baseURL);
    const errors = watchErrors(page);
    const word = `zafiro${uid()}`;
    const { numberId, name } = await linesSeed(request, word);
    try {
      await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
      await page.getByRole('searchbox', { name: 'Search chats and messages' }).fill(word);
      const row = page.locator('.gr-row', { hasText: name });
      await expect(row).toHaveCount(1, { timeout: OPEN_MS });
      // La fila: el mensaje más nuevo, sin marcadores, con la palabra marcada.
      const preview = row.locator('.gr-row-preview');
      await expect(preview).toContainText(`${word} listo para enviar`);
      expect(await preview.innerText()).not.toMatch(MARKS);
      await expect(preview.locator('b')).toHaveText(word);
      // Debajo, el otro mensaje que coincide.
      const hit = page.getByTestId('lines-search-hit');
      await expect(hit).toHaveCount(1);
      await expect(hit).toContainText(`Mirá el ${word} viejo`);
      expect(await hit.innerText()).not.toMatch(MARKS);
      await expect(hit.locator('b')).toHaveText(word);
      if (size.width < 720) expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
      await page.screenshot({ path: test.info().outputPath(`lines-list-${size.width}-${size.theme}.png`) });

      // Dentro del chat.
      await hit.click();
      const thread = page.locator('.wa-thread');
      await expect(thread.locator('.gr-msg', { hasText: `${word} listo` })).toBeVisible({ timeout: OPEN_MS });
      await chatSearch(page, thread, word, size.width < 720);
      await page.screenshot({ path: test.info().outputPath(`lines-chat-${size.width}-${size.theme}.png`) });
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
    }
  });
}

for (const size of SIZES) {
  test(`Inbox: los resultados de la búsqueda sin *asteriscos* (${size.name})`, async ({ page, request, baseURL }) => {
    await setup(page, size, baseURL);
    const errors = watchErrors(page);
    await request.post('/api/inbox/whatsapp', waLinkIp());
    await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
    const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
    const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);
    const tag = uid();
    const word = `zafiro${tag}`;
    const name = `Vera ${tag}`;
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: events(phone(), name, word, tag) } });
    expect(res.ok(), await res.text()).toBe(true);

    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await page.getByLabel('Search chats and messages').first().fill(word);
    const hits = page.getByTestId('inbox-search-hit');
    await expect(hits).toHaveCount(2, { timeout: OPEN_MS });
    await expect(hits.filter({ hasText: `${word} listo para enviar` })).toHaveCount(1);
    await expect(hits.filter({ hasText: `Mirá el ${word} viejo` })).toHaveCount(1);
    for (const text of await hits.locator('.ib-hit-text').allInnerTexts()) expect(text).not.toMatch(MARKS);
    await expect(hits.first().locator('mark')).toHaveText(word);
    if (size.width < 720) expect(await noSideScroll(page)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath(`inbox-list-${size.width}-${size.theme}.png`) });

    await page.getByLabel('Search chats and messages').first().fill('');
    await page.locator('.ib-item', { hasText: name }).locator('.ib-row-btn').click();
    const thread = page.locator('.ib-wa-thread');
    await expect(thread.locator('.gr-msg', { hasText: `${word} listo` })).toBeVisible({ timeout: OPEN_MS });
    await chatSearch(page, thread, word, size.width < 720);
    await page.screenshot({ path: test.info().outputPath(`inbox-chat-${size.width}-${size.theme}.png`) });
    expect(errors, errors.join('\n')).toEqual([]);
  });
}
