import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { ensureDetailsTab } from './helpers/details-tab';

/**
 * Ajustes de un grupo de WhatsApp en Inbox y en Lines, con el WhatsApp falso, como los permisos del grupo de
 * WhatsApp: quién manda mensajes, quién edita la info y los mensajes temporales. Cada cambio deja su aviso en el
 * chat. Si el grupo deja escribir solo a los admins y el número es un miembro común, el campo de mensaje cambia por
 * "Solo los admins pueden enviar mensajes" y los ajustes de admin quedan apagados. A 1280 y 390.
 *
 * Nombres y textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('wa-group-settings');

const uid = () => Math.random().toString(36).slice(2, 8);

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

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

function groupEvents(gid: string, title: string, tag: string) {
  return Array.from({ length: 2 }, (_, i) => ({
    type: 'message',
    chatId: gid,
    isGroup: true,
    chatName: title,
    fromMe: false,
    senderPhone: `1555000${1300 + i}`,
    senderName: `Persona ${i} ${tag}`,
    providerMessageId: `gs${i}-${tag}`,
    body: `Mensaje ${i} ${tag}`,
    timestamp: new Date(Date.now() - (2 - i) * 60_000).toISOString(),
  }));
}

async function inboxGroup(request: APIRequestContext) {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const [acc] = await sql('SELECT id, webhook_secret, address FROM inbox_accounts WHERE id = ?', [account.id]);
  const tag = uid();
  const gid = `1203634${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const title = `Grupo ajustes ${tag}`;
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: groupEvents(gid, title, tag) } });
  expect(res.ok(), await res.text()).toBe(true);
  const [thread] = await sql('SELECT id FROM inbox_threads WHERE external_id = ? ORDER BY created_at DESC LIMIT 1', [gid]);
  return { threadId: String(thread.id), title, me: String(acc.address ?? '').replace(/\D/g, '') || '15550000001' };
}

/** La cuenta pasa a ser un miembro común en lo guardado (la próxima lectura de WhatsApp queda para más tarde). */
async function inboxAsMember(threadId: string, me: string) {
  const [row] = await sql('SELECT info FROM inbox_threads WHERE id = ?', [threadId]);
  const info = (row.info ? JSON.parse(String(row.info)) : {}) as { participants?: Array<{ phone: string; role: string }> };
  const others = (info.participants ?? []).filter((p) => p.phone !== me);
  info.participants = [...others, { phone: me, role: 'member' }];
  await sql('UPDATE inbox_threads SET info = ?, info_at = ? WHERE id = ?', [JSON.stringify(info), new Date(Date.now() + 3600_000).toISOString(), threadId]);
}

for (const size of [
  { name: 'desktop', width: 1280, height: 860 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`Inbox: ajustes del grupo con su aviso, y solo admins escriben (${size.name})`, async ({ page, request }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const errors = watchErrors(page);
    const g = await inboxGroup(request);
    const openInfo = async () => {
      await page.goto(`/en/app/inbox?t=${g.threadId}`, { waitUntil: 'networkidle' });
      const thread = page.locator('.ib-wa-thread');
      await expect(thread.getByRole('heading', { level: 2, name: g.title })).toBeVisible({ timeout: 45_000 });
      await ensureDetailsTab(page, 'info', () => thread.locator('.wa-head-who').click());
      return { thread, panel: page.locator('.ib-wa-details') };
    };
    let { thread, panel } = await openInfo();
    const card = panel.getByTestId('group-settings');
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card.getByTestId('group-members-send')).toBeChecked();

    // Solo los admins mandan mensajes: el interruptor se apaga, queda guardado y deja el aviso.
    await card.getByTestId('group-members-send').click();
    await expect(card.getByTestId('group-members-send')).not.toBeChecked();
    await expect.poll(async () => JSON.parse(String((await sql('SELECT info FROM inbox_threads WHERE id = ?', [g.threadId]))[0].info)).announce, { timeout: 15_000 }).toBe(true);
    await expect
      .poll(async () => (await sql("SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND media_type = 'system' AND meta LIKE '%\"announce\"%'", [g.threadId]))[0].n)
      .toBe(1);
    // Mensajes temporales: 7 días.
    await card.getByTestId('group-ephemeral').selectOption('604800');
    await expect.poll(async () => JSON.parse(String((await sql('SELECT info FROM inbox_threads WHERE id = ?', [g.threadId]))[0].info)).ephemeral, { timeout: 15_000 }).toBe(604800);
    if (size.width < 720) expect(await sideScroll(page)).toBeLessThanOrEqual(0);
    if (process.env.GS_SHOTS) await page.screenshot({ path: `${process.env.GS_SHOTS}/inbox-settings-${size.width}.png` });

    // El aviso en el chat.
    if (size.width < 720) await panel.locator('.ib-wa-details-bar button').first().click();
    await expect(thread.getByTestId('wa-group-event').last()).toBeVisible({ timeout: 30_000 });
    await expect(thread.locator('textarea.wa-input')).toBeVisible();

    // Como miembro común: sin campo de mensaje y con los ajustes de admin apagados.
    await inboxAsMember(g.threadId, g.me);
    ({ thread, panel } = await openInfo());
    await expect(panel.getByTestId('group-members-send')).toBeDisabled();
    await expect(panel.getByTestId('group-members-edit')).toBeDisabled();
    await expect(panel.getByTestId('group-settings-admins-only')).toBeVisible();
    if (process.env.GS_SHOTS) await page.screenshot({ path: `${process.env.GS_SHOTS}/inbox-member-${size.width}.png` });
    if (size.width < 720) await panel.locator('.ib-wa-details-bar button').first().click();
    await expect(thread.getByTestId('wa-admins-only-bar')).toBeVisible();
    await expect(thread.locator('textarea.wa-input')).toHaveCount(0);
    if (size.width < 720) expect(await sideScroll(page)).toBeLessThanOrEqual(0);
    if (process.env.GS_SHOTS) await page.screenshot({ path: `${process.env.GS_SHOTS}/inbox-admins-only-${size.width}.png` });

    // El servidor tampoco deja cambiar quién escribe.
    const res = await request.post(`/api/inbox/threads/${g.threadId}/wa`, { data: { action: 'groupSettings', announce: false } });
    expect(res.status()).toBe(403);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

async function linesGroup(request: APIRequestContext) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Linea ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const tag = uid();
  const gid = `1203635${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const title = `Grupo Lines ajustes ${tag}`;
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: groupEvents(gid, title, tag) } });
  expect(res.ok(), await res.text()).toBe(true);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, gid]);
  const [num] = await sql('SELECT phone FROM groups_numbers WHERE id = ?', [numberId]);
  return { numberId, chatId: String(chat.id), title, me: String(num.phone ?? '') };
}

for (const size of [
  { name: 'desktop', width: 1280, height: 860 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`Lines: ajustes del grupo con su aviso, y solo admins escriben (${size.name})`, async ({ page, request }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const errors = watchErrors(page);
    const g = await linesGroup(request);
    try {
      const openInfo = async () => {
        await page.goto(`/en/app/lines/inbox/${g.chatId}`, { waitUntil: 'networkidle' });
        const thread = page.locator('.wa-thread');
        await expect(thread.getByRole('heading', { level: 2, name: g.title })).toBeVisible({ timeout: 45_000 });
        await ensureDetailsTab(page, 'info', () => page.locator('.gr-thread-head .wa-head-avatar').first().click());
        return { thread, panel: page.locator('.gr-details') };
      };
      let { thread, panel } = await openInfo();
      const settings = panel.getByTestId('lines-group-settings');
      await settings.scrollIntoViewIfNeeded();
      await expect(settings.getByTestId('lines-group-announce')).not.toBeChecked();
      await settings.getByTestId('lines-group-announce').check();
      await expect.poll(async () => Number((await sql('SELECT announce FROM groups_chats WHERE id = ?', [g.chatId]))[0].announce), { timeout: 15_000 }).toBe(1);
      await expect
        .poll(async () => (await sql("SELECT COUNT(*) AS n FROM groups_messages WHERE chat_id = ? AND direction = 'system' AND meta LIKE '%\"announce\"%'", [g.chatId]))[0].n)
        .toBe(1);
      if (size.width < 720) expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      if (process.env.GS_SHOTS) await page.screenshot({ path: `${process.env.GS_SHOTS}/lines-settings-${size.width}.png` });

      // Como miembro común: el aviso en lugar del campo; la nota interna sigue.
      if (g.me) await sql("UPDATE groups_members SET role = 'member' WHERE chat_id = ? AND phone = ?", [g.chatId, g.me]);
      else test.skip(true, 'la línea falsa no tiene teléfono');
      ({ thread, panel } = await openInfo());
      await expect(panel.getByTestId('lines-group-announce')).toBeDisabled();
      await expect(panel.getByTestId('lines-group-admins-only')).toBeVisible();
      if (size.width < 720) await page.keyboard.press('Escape');
      await expect(thread.getByTestId('wa-admins-only-bar')).toBeVisible({ timeout: 30_000 });
      if (process.env.GS_SHOTS) await page.screenshot({ path: `${process.env.GS_SHOTS}/lines-admins-only-${size.width}.png` });
      await expect(async () => {
        await thread.locator('.wa-mode-note').click();
        await expect(thread.getByTestId('wa-admins-only-bar')).toHaveCount(0, { timeout: 2_000 });
      }).toPass({ timeout: 60_000 });
      if (size.width < 720) expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      const res = await request.post(`/api/groups/chats/${g.chatId}/group`, { data: { action: 'settings', locked: true } });
      expect(res.status()).toBe(403);
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await request.delete(`/api/groups/numbers/${g.numberId}`).catch(() => null);
    }
  });
}
