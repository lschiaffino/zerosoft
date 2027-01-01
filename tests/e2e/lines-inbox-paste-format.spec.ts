import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { switchLook } from './helpers/look';

/**
 * Lines e Inbox: pegar texto con formato entra con el formato de WhatsApp. El Markdown que copia el botón de una IA
 * (**negrita**, ### título, [texto](url)) y el HTML de Docs o de una página (negrita, cursiva, listas) quedan como
 * *negrita*, _cursiva_, "- " y "texto (url)"; un Ctrl/⌘+Z vuelve a como estaba; Ctrl/⌘+Shift+V pega tal cual; el
 * texto sin formato se pega como siempre. Lo que sale se ve en negrita en la burbuja. Cinco aspectos a 390 (claro y
 * oscuro) sin scroll de costado. Textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('paste-format');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function linesPerson(browser: Browser, baseURL: string): Promise<{ ctx: BrowserContext; chat: string }> {
  const who = `lines-paste-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: who, url: baseURL }]);
  await ctx.request.get('/api/groups/numbers');
  await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [who]);
  expect((await ctx.request.post('/api/groups/sample', { data: { locale: 'en' } })).ok()).toBe(true);
  const rows = ((await (await ctx.request.get('/api/groups/chats?limit=100')).json()) as { rows: Array<{ id: string; name: string }> }).rows.filter((c) => c.name);
  expect(rows.length).toBeGreaterThan(0);
  return { ctx, chat: rows[0].id };
}

async function inboxChat(request: APIRequestContext): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);
  const chatId = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: `Persona ${uid()}`, providerMessageId: `pf-${uid()}`, body: 'hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const [t] = await sql('SELECT id FROM inbox_threads WHERE external_id = ? ORDER BY created_at DESC LIMIT 1', [chatId]);
  return String(t.id);
}

const composer = (page: Page) => page.getByTestId('composer-input').filter({ visible: true }).first();

async function ready(page: Page) {
  await expect(composer(page)).toBeVisible({ timeout: 90_000 });
  await expect(composer(page)).toBeEditable();
  await expect(page.getByTestId('composer-send')).toHaveCount(0);
}

/** Pega en el campo lo que dejaría el portapapeles (texto y, si hay, HTML), como Ctrl/⌘+V. */
async function paste(page: Page, data: { text: string; html?: string }) {
  await composer(page).evaluate((el, d) => {
    const area = el as HTMLTextAreaElement;
    area.focus();
    const dt = new DataTransfer();
    dt.setData('text/plain', d.text);
    if (d.html) dt.setData('text/html', d.html);
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    // Sin conversión, el navegador pegaría el texto plano: lo hacemos igual que él.
    if (area.dispatchEvent(ev)) document.execCommand('insertText', false, d.text);
  }, data);
}

const AI_MD = '### Plan\n\n**Goal:** ship the *new* menu\n\n* first step\n* see [the guide](https://example.com/guide)';
const AI_WA = '*Plan*\n\n*Goal:* ship the _new_ menu\n\n- first step\n- see the guide (https://example.com/guide)';
const DOCS_HTML =
  '<b style="font-weight:normal;" id="docs-internal-guid-x"><p style="margin-top:0pt;margin-bottom:0pt;"><span style="font-weight:700;">Hours</span><span style="font-weight:400;"> are 9 to 6</span></p><ul><li><span style="font-style:italic;">Saturday</span> closed</li></ul></b>';

async function flow(page: Page, sentTag: string) {
  const field = composer(page);

  // Markdown de una IA → formato de WhatsApp, y un ⌘/Ctrl+Z lo saca entero.
  await field.fill('');
  await paste(page, { text: AI_MD, html: '<h3>Plan</h3><p><strong>Goal:</strong> ship</p>' });
  await expect(field).toHaveValue(AI_WA);
  await field.press('ControlOrMeta+z');
  await expect(field).toHaveValue('');

  // HTML de Google Docs (negrita por estilo, el envoltorio normal, una lista) en medio de lo escrito.
  await field.fill('Info: ');
  await field.press('End');
  await paste(page, { text: 'Hours are 9 to 6\nSaturday closed', html: DOCS_HTML });
  await expect(field).toHaveValue('Info: *Hours* are 9 to 6\n- _Saturday_ closed');

  // Ctrl/⌘+Shift+V: tal cual.
  await field.fill('');
  await field.press('ControlOrMeta+Shift+v');
  await paste(page, { text: AI_MD });
  await expect(field).toHaveValue(AI_MD);

  // Texto sin formato: como siempre.
  await field.fill('');
  await paste(page, { text: 'hola *che* 2*3', html: '<p>hola *che* 2*3</p>' });
  await expect(field).toHaveValue('hola *che* 2*3');

  // Lo que sale se ve en negrita.
  await field.fill('');
  await paste(page, { text: `listo **${sentTag}**` });
  await expect(field).toHaveValue(`listo *${sentTag}*`);
  await field.press('Enter');
  await expect(field).toHaveValue('');
  await expect(page.getByTestId('wa-message').filter({ hasText: sentTag }).locator('strong')).toHaveText(sentTag, { timeout: 30_000 });
}

async function looks(page: Page, request: APIRequestContext, addTheme: (theme: string) => Promise<void>, url: string, name: string, testInfo: { outputPath: (p: string) => string }) {
  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'dark' : 'light';
    await switchLook(page, look, request);
    await addTheme(theme);
    await test.step(`${name} ${look}/${theme}/390`, async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(url, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await ready(page);
      await paste(page, { text: AI_MD });
      await expect(composer(page)).toHaveValue(AI_WA);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: testInfo.outputPath(`${name}-paste-${look}-${theme}-390.png`) });
      await composer(page).fill('');
    });
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
}

test('Lines: pegar con formato entra con el formato de WhatsApp', async ({ browser, baseURL }, testInfo) => {
  const { ctx, chat } = await linesPerson(browser, baseURL!);
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/en/app/lines/inbox/${chat}`, { waitUntil: 'networkidle' });
    await ready(page);
    await flow(page, `pst${uid()}`);
    await page.screenshot({ path: testInfo.outputPath('lines-paste-1280-light.png') });
    await looks(page, ctx.request, (theme) => ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]), `/en/app/lines/inbox/${chat}`, 'lines', testInfo);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('Inbox: pegar con formato entra con el formato de WhatsApp', async ({ page, request, context, baseURL }, testInfo) => {
  expect(email).toContain('@');
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const id = await inboxChat(request);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/en/app/inbox?t=${id}`, { waitUntil: 'networkidle' });
  await ready(page);
  await flow(page, `pst${uid()}`);
  await page.screenshot({ path: testInfo.outputPath('inbox-paste-1280-light.png') });
  await looks(page, request, (theme) => context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]), `/en/app/inbox?t=${id}`, 'inbox', testInfo);
  expect(errors).toEqual([]);
});
