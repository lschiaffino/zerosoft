import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';

/**
 * Lines: "Borrar" en el menú de un mensaje, como WhatsApp Web e Inbox: un solo ítem que abre el diálogo de borrar
 * (components/groups/wa/DeleteMessageDialog.tsx). Esc lo cierra sin borrar; un mensaje recibido solo ofrece "Borrar
 * para mí". El mensaje sale del hilo enseguida, sigue sin verse al recargar y en la búsqueda del chat, y el resto del
 * chat queda igual. 1280 y 390, sin scroll lateral.
 * El resto del equipo lo sigue viendo: tests/unit/groups-hide-for-me.test.ts. Nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const FIRST_MS = 60_000;
const uid = () => Math.random().toString(36).slice(2, 8);

async function groupChat(page: Page, tag: string): Promise<string> {
  const request = page.request;
  await request.put('/api/groups/prefs', { data: { line: 'all' } });
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Borrar ${tag}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const base = { type: 'message', chatId: gid, isGroup: true, chatName: `Grupo ${tag}`, fromMe: false, senderPhone: `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`, senderName: `Ana ${tag}` };
  const at = (min: number) => new Date(Date.now() - (10 - min) * 60_000).toISOString();
  const res = await request.post(new URL(webhookUrl).pathname, {
    data: {
      events: [
        { ...base, providerMessageId: `k-${tag}`, body: `queda ${tag}`, timestamp: at(1) },
        { ...base, providerMessageId: `h-${tag}`, body: `se va ${tag}`, timestamp: at(2) },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const db = e2eDb();
  try {
    let id = '';
    await expect
      .poll(async () => (id = String((await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [numberId, gid] })).rows[0]?.id ?? '')))
      .not.toBe('');
    return id;
  } finally {
    db.close();
  }
}

for (const width of [1280, 390]) {
  test(`${width}px: Lines, borrar un mensaje para mí lo saca del hilo y de la búsqueda`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.setViewportSize({ width, height: width < 600 ? 844 : 800 });
    const tag = uid();
    const id = await groupChat(page, tag);
    await page.goto(`/en/app/lines/inbox/${id}`, { waitUntil: 'load' });
    const thread = page.locator('.gr-thread').first();
    const gone = thread.getByTestId('wa-message').filter({ hasText: `se va ${tag}` });
    const kept = thread.getByTestId('wa-message').filter({ hasText: `queda ${tag}` });
    await expect(gone).toBeVisible({ timeout: FIRST_MS });

    await gone.locator('.gr-bubble').first().click({ button: 'right' });
    const menu = page.locator('.gr-menu-list.is-portal[role="menu"]');
    await expect(menu).toBeVisible();
    const keys = await menu.getByRole('menuitem').evaluateAll((els) => els.map((el) => el.getAttribute('data-key')));
    expect(keys).toContain('delete');
    expect(keys).not.toContain('hide');
    expect(keys).not.toContain('deleteAll');
    await menu.getByTestId('menu-delete').click();
    await expect(menu).toHaveCount(0);
    const ask = page.getByTestId('delete-message-dialog');
    await expect(ask).toBeVisible();
    // Un mensaje recibido no se borra para todos; el foco arranca en Cancelar y Esc cierra sin borrar.
    await expect(ask.getByTestId('delete-message-for-everyone')).toHaveCount(0);
    await expect(ask.getByTestId('delete-message-cancel')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(ask).toBeHidden();
    await expect(gone).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    await gone.locator('.gr-bubble').first().click({ button: 'right' });
    await menu.getByTestId('menu-delete').click();
    const saved = page.waitForResponse((r) => r.url().includes('/api/groups/messages/') && r.request().method() === 'POST');
    await ask.getByTestId('delete-message-for-me').click();
    await expect(ask).toBeHidden();
    await expect(gone).toHaveCount(0);
    expect((await saved).ok()).toBe(true);
    await expect(kept).toBeVisible();

    // Al recargar sigue sin verse, y la búsqueda del chat no lo encuentra.
    await page.reload({ waitUntil: 'load' });
    await expect(kept).toBeVisible({ timeout: FIRST_MS });
    await expect(gone).toHaveCount(0);
    const search = await page.request.get(`/api/groups/chats/${id}/messages?q=${encodeURIComponent(tag)}`);
    const hits = ((await search.json()) as { hits: Array<{ snippet: string }> }).hits;
    expect(hits).toHaveLength(1);
    expect(hits[0].snippet).toContain('queda');

    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}
