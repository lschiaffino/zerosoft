import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Campos para completar en snippets y respuestas rápidas, como Superhuman (lib/snippet-fields.ts,
 * components/ui/useSlashMenu.tsx): lo que queda entre llaves después de las variables del nombre queda marcado al
 * insertarlo, se escribe encima y Tab pasa al siguiente (Shift+Tab, al anterior). En un chat de WhatsApp de Inbox
 * con ";atajo" y en un chat de Lines con "/atajo", con los proveedores falsos; nada se manda solo. Después, la
 * ayuda de Ajustes en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll de costado. Nombres, números y
 * textos inventados; por rol, id y testid.
 */

test.describe.configure({ timeout: 420_000 });

const email = ownWorkspace('snippet-fields');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Lo marcado en el campo. */
const selected = (field: Locator) => field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd));
const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Vincula el WhatsApp falso de Inbox y devuelve un chat con un mensaje de la otra persona. */
async function inboxChat(request: APIRequestContext, name: string): Promise<string> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const [acc] = await query<{ id: string; webhook_secret: string }>("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const jid = `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;
  const ev = { type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: jid.replace(/@.*/, ''), senderName: name, providerMessageId: `e2e-${uid()}`, body: 'When can I come by?', timestamp: new Date().toISOString() };
  expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [ev] } })).ok()).toBe(true);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
  return String(thread.id);
}

/** Un chat de Lines con el número falso, abierto en la pantalla. */
async function linesChat(page: Page, request: APIRequestContext, name: string) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Fields ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const chatId = `549${Date.now().toString().slice(-9)}${Math.floor(Math.random() * 9)}@c.us`;
  const res = await request.post(new URL(webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName: name, providerMessageId: `e2e-${uid()}`, body: 'When can I come by?' }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de la pantalla.
  expect((await request.get('/api/groups/chats', { timeout: 180_000 })).ok()).toBe(true);
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.locator('.gr-row', { hasText: name }).click({ timeout: 120_000 });
  await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
}

test('Inbox: a snippet with fields selects the first one and Tab goes to the next', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const shortcut = `visit${uid()}`;
  const made = await request.post('/api/inbox/snippets', { data: { title: `Visit ${uid()}`, shortcut, body: 'Hi {first_name}, see you on {day} at {time}.' } });
  expect(made.ok(), await made.text()).toBe(true);
  const threadId = await inboxChat(request, 'Paula Ríos');
  const sent = async () => Number((await query<{ n: number }>('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [threadId]))[0].n);
  for (const url of [`/api/inbox/threads/${threadId}`, '/api/inbox/state']) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  const field = page.getByTestId('composer-input');
  await expect(field).toBeVisible({ timeout: 180_000 });
  await field.click();
  await field.pressSequentially(`;${shortcut}`);
  await expect(page.getByRole('listbox', { name: 'Snippets' })).toBeVisible();
  await field.press('Enter');
  // El nombre se completa solo; el primer campo queda marcado y se escribe encima.
  await expect(field).toHaveValue('Hi Paula, see you on {day} at {time}.');
  await expect.poll(() => selected(field)).toBe('{day}');
  await page.screenshot({ path: test.info().outputPath('inbox-field-selected.png') });
  await field.pressSequentially('Monday');
  await field.press('Tab');
  await expect.poll(() => selected(field)).toBe('{time}');
  await expect(field).toBeFocused();
  await field.pressSequentially('10:30');
  await expect(field).toHaveValue('Hi Paula, see you on Monday at 10:30.');
  expect(await sent()).toBe(0);
  expect(errors).toEqual([]);
});

test('Lines: a quick reply with fields fills with Tab and Shift+Tab', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const shortcut = `slot${uid()}`;
  const saved = await request.post('/api/groups/quick-replies', { data: { shortcut, body: 'We can see you on {day} at {time}. Does it work?' } });
  expect(saved.ok(), await saved.text()).toBe(true);
  await linesChat(page, request, `Rosa ${uid()}`);
  const field = page.locator('textarea.wa-input');
  await field.click();
  await field.pressSequentially(`/${shortcut}`);
  await expect(page.getByTestId('slash-menu')).toBeVisible();
  await field.press('Enter');
  await expect(field).toHaveValue('We can see you on {day} at {time}. Does it work?');
  await expect.poll(() => selected(field)).toBe('{day}');
  await page.screenshot({ path: test.info().outputPath('lines-field-selected.png') });
  // Tab al segundo, Shift+Tab de vuelta al primero.
  await field.press('Tab');
  await expect.poll(() => selected(field)).toBe('{time}');
  await field.press('Shift+Tab');
  await expect.poll(() => selected(field)).toBe('{day}');
  await field.pressSequentially('Friday');
  await field.press('Tab');
  await field.pressSequentially('9');
  await expect(field).toHaveValue('We can see you on Friday at 9. Does it work?');
  await expect(page.locator('.gr-msg-out')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the fields help in Settings, five looks, light and dark, 1280 and 390', async ({ browser, baseURL }) => {
  for (const [i, look] of LOOKS.entries()) {
    const theme = i % 2 === 0 ? 'light' : 'dark';
    for (const width of [1280, 390]) {
      await test.step(`${look}/${theme}/${width}`, async () => {
        const ctx = await browser.newContext({ baseURL, viewport: { width, height: width < 500 ? 844 : 900 } });
        await ctx.addCookies([
          { name: 'zs_e2e_as', value: email, url: baseURL! },
          { name: 'zs_theme', value: theme, url: baseURL! },
        ]);
        expect((await ctx.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        const page = await ctx.newPage();
        await page.goto('/en/app/inbox/settings', { waitUntil: 'networkidle' });
        const section = page.locator('[data-setting="inbox-snippets"]');
        await expect(section).toBeVisible({ timeout: 60_000 });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await section.getByTestId('inbox-snippet-new').click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.locator('#ib-sn-body')).toBeVisible();
        await page.screenshot({ path: test.info().outputPath(`inbox-${look}-${theme}-${width}.png`), animations: 'disabled' });
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();

        await page.goto('/en/app/lines/settings?tab=quick', { waitUntil: 'networkidle' });
        const help = page.locator('#gr-quick-fields');
        await expect(help).toBeVisible({ timeout: 60_000 });
        const box = (await help.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
        await page.screenshot({ path: test.info().outputPath(`lines-${look}-${theme}-${width}.png`), animations: 'disabled' });
        expect(await sideScroll(page)).toBeLessThanOrEqual(1);
        await ctx.close();
      });
    }
  }
});
