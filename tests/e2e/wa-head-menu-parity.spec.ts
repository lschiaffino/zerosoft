import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { waLinkIp } from './helpers/wa-link';

/**
 * El ⋯ de la cabecera del chat como el de WhatsApp Web, en Lines y en Inbox: los dos tienen Seleccionar mensajes y
 * Eliminar chat. En Lines, Eliminar chat pregunta (la misma confirmación que el menú de la fila), saca el chat de la
 * lista, vuelve a la lista y Deshacer lo trae. En Inbox, Seleccionar mensajes abre la barra de selección vacía. Con el
 * WhatsApp falso, a 1280 y a 390, sin scroll de costado. Nombres y textos inventados.
 */

test.describe.configure({ timeout: 240_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const msg = (jid: string, p: string, name: string, body: string) => ({
  type: 'message',
  chatId: jid,
  isGroup: false,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: `h-${uid()}`,
  body,
  timestamp: new Date().toISOString(),
});

const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
const item = (page: Page, key: string) => page.locator(`[role="menuitem"][data-key="${key}"]`);

test('Lines: el ⋯ de la cabecera elimina el chat, con Deshacer', async ({ page, request }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Menu ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect
      .poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
      .toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };

    for (const width of [1280, 390]) {
      const tag = uid();
      const p = phone();
      const jid = `${p}@s.whatsapp.net`;
      const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Menu Prueba ${tag}`, `hola ${tag}`)] } });
      expect(res.ok(), await res.text()).toBe(true);
      const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);

      await page.setViewportSize({ width, height: 860 });
      await page.goto('/en/app/lines/inbox', { waitUntil: 'domcontentloaded' });
      const row = page.locator(`[data-testid="chat-row"][data-chat-id="${chatId}"]`);
      await expect(row).toBeVisible({ timeout: 60_000 });
      await row.click();
      const head = page.locator('.wa-head').getByRole('button', { name: 'More chat actions', exact: true });
      await expect(head).toBeVisible({ timeout: 60_000 });

      // Seleccionar mensajes ya estaba; Eliminar chat va último y se cierra con Esc.
      await head.click();
      await expect(item(page, 'select')).toBeVisible();
      await expect(item(page, 'deleteChat')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(item(page, 'deleteChat')).toBeHidden();

      // Esc cancela: el chat sigue ahí.
      const confirm = page.getByRole('alertdialog');
      await head.click();
      await item(page, 'deleteChat').click();
      await expect(confirm).toBeVisible();
      await noSideScroll(page);
      await page.keyboard.press('Escape');
      await expect(confirm).toBeHidden();
      expect((await sql('SELECT hidden_at FROM groups_chats WHERE id = ?', [chatId]))[0].hidden_at).toBeNull();
      await expect(page).toHaveURL(new RegExp(`/app/lines/inbox/${chatId}`));

      // Confirmar lo saca de la lista y vuelve a la bandeja, como Eliminar chat del menú de la fila; Deshacer lo trae.
      await head.click();
      await item(page, 'deleteChat').click();
      await confirm.getByTestId('confirm-dialog-confirm').click();
      await expect.poll(async () => (await sql('SELECT hidden_at FROM groups_chats WHERE id = ?', [chatId]))[0].hidden_at).not.toBeNull();
      await expect(page).toHaveURL(/\/app\/lines\/inbox(\?|$)/);
      await expect(row).toHaveCount(0);
      await page.getByTestId('toast-action').click();
      await expect.poll(async () => (await sql('SELECT hidden_at FROM groups_chats WHERE id = ?', [chatId]))[0].hidden_at).toBeNull();
      await expect(row).toBeVisible();
      await noSideScroll(page);
    }
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: el ⋯ de la cabecera abre Seleccionar mensajes', async ({ page, request }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);

  for (const width of [1280, 390]) {
    const tag = uid();
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [msg(jid, p, `Menu Inbox ${tag}`, `hola ${tag}`)] } });
    expect(res.ok(), await res.text()).toBe(true);
    const [thread] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id LIKE ?', [String(acc.id), `%${p}%`]);

    await page.setViewportSize({ width, height: 860 });
    await page.goto(`/en/app/inbox?t=${String(thread.id)}`, { waitUntil: 'networkidle' });
    const head = page.locator('.ib-wa-thread .wa-head').getByRole('button', { name: 'More actions', exact: true });
    await expect(head).toBeVisible({ timeout: 60_000 });

    await head.click();
    await expect(item(page, 'select')).toBeVisible();
    await expect(item(page, 'delete')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(item(page, 'select')).toBeHidden();

    await head.click();
    await item(page, 'select').click();
    const bar = page.getByTestId('selection-bar');
    await expect(bar).toBeVisible();
    await noSideScroll(page);
    // Cancelar sale de la selección, como en WhatsApp.
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
  }
});
