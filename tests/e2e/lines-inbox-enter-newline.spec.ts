import { devices, expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * En el teléfono, Enter en el campo del chat hace un renglón nuevo, como WhatsApp en el celular, y se manda con el
 * botón (Lines e Inbox, components/groups/wa/keyboard.ts enterSends). Antes Enter mandaba y no había forma de escribir
 * un mensaje de varios renglones con el teclado del teléfono. En la computadora Enter sigue mandando.
 * WhatsApp falso; nombres inventados.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('enter-newline');
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const msg = (jid: string, p: string, name: string) => ({
  type: 'message',
  chatId: jid,
  isGroup: false,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: `en-${uid()}`,
  body: 'Me pasás la dirección?',
  timestamp: new Date(Date.now() - 5_000).toISOString(),
});

/** Un chat nuevo en Lines; devuelve su URL. */
async function linesChat(request: APIRequestContext): Promise<{ url: string; cleanup: () => Promise<unknown> }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Enter ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Enter Lines ${uid()}`)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);
  return { url: `/en/app/lines/inbox/${chatId}`, cleanup: () => request.delete(`/api/groups/numbers/${numberId}`).catch(() => null) };
}

/** Un chat nuevo de WhatsApp en Inbox; devuelve su URL. */
async function inboxChat(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, `Enter Inbox ${uid()}`)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);
  return `/en/app/inbox?t=${threadId}`;
}

const SEND_RE = /\/api\/(groups\/chats|inbox\/threads)\/[^/]+\/messages$/;

/** Teléfono: Enter hace un renglón nuevo sin mandar; el botón manda los dos renglones juntos. */
async function phoneFlow(page: Page, baseURL: string, url: string, tag: string) {
  for (const theme of ['light', 'dark'] as const) {
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const input = page.getByTestId('composer-input');
    await expect(input).toBeEditable({ timeout: 120_000 });
    const posts: string[] = [];
    const watch = (r: { method: () => string; url: () => string }) => {
      if (r.method() === 'POST' && SEND_RE.test(r.url())) posts.push(r.url());
    };
    page.on('request', watch);
    const first = `Calle Falsa 123 ${uid()}`;
    // Hasta que el campo ya responde (en `next dev` lo escrito antes de hidratar se pierde).
    await expect(async () => {
      await input.tap();
      await input.fill(first);
      // Que no lo pise el borrador que se carga al abrir el chat.
      await page.waitForTimeout(1_500);
      await expect(input).toHaveValue(first, { timeout: 2_000 });
    }).toPass({ timeout: 120_000 });
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await input.pressSequentially('Piso 2');
    await expect(input).toHaveValue(`${first}\nPiso 2`);
    // Enter no mandó nada.
    await page.waitForTimeout(500);
    expect(posts, `${tag} ${theme}: Enter mandó el mensaje`).toEqual([]);
    const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(side, `${tag} ${theme}: scroll de costado`).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/enter-newline-${tag}-${theme}-390.png`, animations: 'disabled' });

    const sent = page.waitForRequest((r) => r.method() === 'POST' && SEND_RE.test(r.url()));
    await page.locator('.wa-composer .wa-send').first().tap();
    expect(((await sent).postDataJSON() as { body: string }).body).toBe(`${first}\nPiso 2`);
    await expect(input).toHaveValue('');
    page.off('request', watch);
  }
}

test.describe('en el teléfono', () => {
  // Un teléfono con el dedo (sin defaultBrowserType: no se puede cambiar dentro de un describe).
  const { userAgent, deviceScaleFactor } = devices['Pixel 7'];
  test.use({ userAgent, deviceScaleFactor, isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test('Lines: Enter hace un renglón nuevo y el botón manda', async ({ page, request, baseURL }) => {
    const chat = await linesChat(request);
    try {
      await phoneFlow(page, baseURL!, chat.url, 'lines');
    } finally {
      await chat.cleanup();
    }
  });

  test('Inbox: Enter hace un renglón nuevo y el botón manda', async ({ page, request, baseURL }) => {
    await phoneFlow(page, baseURL!, await inboxChat(request), 'inbox');
  });
});

test.describe('en la computadora', () => {
  test('Lines e Inbox: Enter manda, Shift+Enter hace un renglón nuevo', async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const chat = await linesChat(request);
    try {
      for (const url of [chat.url, await inboxChat(request)]) {
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        const input = page.getByTestId('composer-input');
        await expect(input).toBeEditable({ timeout: 120_000 });
        const first = `Hola ${uid()}`;
        await expect(async () => {
          await input.click();
          await input.fill(first);
          await expect(input).toHaveValue(first, { timeout: 2_000 });
        }).toPass({ timeout: 120_000 });
        await page.keyboard.press('End');
        await page.keyboard.press('Shift+Enter');
        await input.pressSequentially('chau');
        const sent = page.waitForRequest((r) => r.method() === 'POST' && SEND_RE.test(r.url()));
        await page.keyboard.press('Enter');
        expect(((await sent).postDataJSON() as { body: string }).body).toBe(`${first}\nchau`);
      }
    } finally {
      await chat.cleanup();
    }
  });
});
