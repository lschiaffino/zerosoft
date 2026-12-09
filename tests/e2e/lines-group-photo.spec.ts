import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { ensureDetailsTab } from './helpers/details-tab';
import { solidPng } from './helpers/png';

/**
 * Lines, la foto del grupo como en WhatsApp Web e Inbox: la foto grande de la info del chat abre Ver la foto, Subir
 * una foto y Sacar la foto (Esc y un clic afuera cierran el menú). La foto nueva va a WhatsApp, se ve enseguida y
 * se abre en grande. La fila "Agregar foto" de Ajustes del grupo ya no se repite en el panel del chat. Si el grupo
 * solo deja editar la info a los admins y la línea es un miembro común, la foto solo se ve. A 1280 y 390, sin
 * scroll lateral. Línea falsa, nombres inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('lines-group-photo');

const uid = () => Math.random().toString(36).slice(2, 8);
// Una foto de verdad (64 px): el Avatar toma una de 1x1 por "un punto sin imagen" y, al cargar, vuelve al ícono.
const PNG = solidPng(64);

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const sideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function linesGroup(request: APIRequestContext) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Linea ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const tag = uid();
  const gid = `1203636${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const title = `Grupo foto ${tag}`;
  const res = await request.post(new URL(webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId: gid, isGroup: true, chatName: title, fromMe: false, senderPhone: '15550001401', senderName: `Persona ${tag}`, providerMessageId: `gp-${tag}`, body: `Hola ${tag}` }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, gid]);
  const [num] = await sql('SELECT phone FROM groups_numbers WHERE id = ?', [numberId]);
  return { numberId, chatId: String(chat.id), title, me: String(num.phone ?? '') };
}

for (const size of [
  { name: 'desktop', width: 1280, height: 860 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`Lines: la foto del grupo se ve y se cambia desde la info, como en WhatsApp (${size.name})`, async ({ page, request }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    const g = await linesGroup(request);
    try {
      const openInfo = async () => {
        await page.goto(`/en/app/lines/inbox/${g.chatId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('.wa-thread').getByRole('heading', { level: 2, name: g.title })).toBeVisible({ timeout: 45_000 });
        await ensureDetailsTab(page, 'info', () => page.locator('.gr-thread-head .wa-head-avatar').first().click());
        return page.locator('.gr-details');
      };
      let panel = await openInfo();
      const photo = panel.getByTestId('group-photo');
      const trigger = photo.getByRole('button').first();
      await expect(trigger).toBeVisible();
      // La fila de la foto de Ajustes del grupo no se repite en el panel del chat.
      await expect(panel.getByTestId('lines-group-settings')).toBeAttached();
      await expect(panel.getByTestId('lines-group-photo-row')).toHaveCount(0);

      // Sin foto: subir (sin ver ni sacar). Esc cierra y el foco vuelve a la foto; un clic afuera también cierra.
      await trigger.click();
      const menu = page.getByRole('menu');
      await expect(menu.getByTestId('menu-upload')).toBeVisible();
      await expect(menu.getByTestId('menu-view')).toHaveCount(0);
      await expect(menu.getByTestId('menu-remove')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect(menu).toBeVisible();
      await panel.getByRole('heading', { level: 3 }).first().click();
      await expect(menu).toBeHidden();

      // Subir una foto: va a WhatsApp y se ve enseguida.
      const saved = (r: { url(): string; request(): { method(): string } }) => r.url().endsWith(`/api/groups/chats/${g.chatId}/group`) && r.request().method() === 'POST';
      const uploaded = page.waitForResponse(saved, { timeout: 180_000 });
      await photo.getByTestId('group-photo-input').setInputFiles({ name: 'grupo.png', mimeType: 'image/png', buffer: PNG });
      expect((await uploaded).ok()).toBe(true);
      await expect.poll(async () => String((await sql('SELECT picture_url FROM groups_chats WHERE id = ?', [g.chatId]))[0].picture_url ?? ''), { timeout: 60_000 }).not.toBe('');
      await expect(photo.locator('img')).toBeVisible();
      // Y sigue ahí ya cargada (no vuelve al ícono del grupo).
      await expect(photo.locator('img')).toHaveJSProperty('naturalWidth', 64);
      if (process.env.GP_SHOTS) {
        await trigger.hover();
        await page.screenshot({ path: `${process.env.GP_SHOTS}/lines-group-photo-${size.width}.png` });
      }

      // Con foto: Ver la foto la abre en grande (Esc la cierra) y Sacar la foto la quita (la línea falsa puede).
      await trigger.click();
      await menu.getByTestId('menu-view').click();
      const viewer = page.getByRole('dialog').filter({ has: page.locator('img') }).last();
      await expect(viewer).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(viewer).toBeHidden();
      if (size.width < 720) expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      await trigger.click();
      const removed = page.waitForResponse(saved, { timeout: 180_000 });
      await menu.getByTestId('menu-remove').click();
      expect((await removed).ok()).toBe(true);
      await expect.poll(async () => String((await sql('SELECT picture_url FROM groups_chats WHERE id = ?', [g.chatId]))[0].picture_url ?? ''), { timeout: 60_000 }).toBe('');
      await expect(photo.locator('img')).toHaveCount(0);

      // Miembro común de un grupo que solo deja editar a los admins: la foto solo se ve, sin menú.
      if (!g.me) test.skip(true, 'la línea falsa no tiene teléfono');
      await sql("UPDATE groups_members SET role = 'member' WHERE chat_id = ? AND phone = ?", [g.chatId, g.me]);
      await sql('UPDATE groups_chats SET locked = 1 WHERE id = ?', [g.chatId]);
      panel = await openInfo();
      await expect(panel.locator('.wa-details-head')).toBeVisible();
      await expect(panel.getByTestId('group-photo')).toHaveCount(0);
      if (size.width < 720) expect(await sideScroll(page)).toBeLessThanOrEqual(0);
      expect(errors, errors.join('\n')).toEqual([]);
    } finally {
      await request.delete(`/api/groups/numbers/${g.numberId}`).catch(() => null);
    }
  });
}
